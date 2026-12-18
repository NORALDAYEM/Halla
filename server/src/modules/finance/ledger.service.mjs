import crypto from 'node:crypto';

function createError(message, statusCode) {
  const err = new Error(message);
  err.statusCode = statusCode;
  return err;
}

/**
 * Double-Entry Financial Ledger Service (Section 18)
 * - No direct balance overwrites
 * - Strict idempotencyKey deduplication (duplicate requests execute once only)
 * - Requires AccessControlService + ApprovalService verification
 */
export const CANONICAL_CURRENCIES = Object.freeze({
  COINS: Object.freeze({ code: 'COINS', source: 'financial-ledger', purpose: 'room gifts and coin balance' }),
  DIAMONDS: Object.freeze({ code: 'DIAMONDS', source: 'financial-ledger', purpose: 'gift recipient rewards' }),
  GOLD: Object.freeze({ code: 'GOLD', source: 'core-sqlite-wallets', purpose: 'badges, levels and gold transfers', independent: true }),
});

export const CANONICAL_GIFT_CATALOG = Object.freeze({
  rose: Object.freeze({ id: 'rose', name: 'وردة', coins: 10, price: 10, diamonds: 5, effect: 'rose', currency: 'COINS' }),
  crown: Object.freeze({ id: 'crown', name: 'تاج', coins: 100, price: 100, diamonds: 50, effect: 'crown', currency: 'COINS' }),
  falcon: Object.freeze({ id: 'falcon', name: 'صقر ذهبي', coins: 500, price: 500, diamonds: 250, effect: 'falcon', currency: 'COINS' }),
});

export class FinancialLedgerService {
  constructor({ accessControl, approvalService, auditService, storage }) {
    this.accessControl = accessControl;
    this.approvalService = approvalService;
    this.auditService = auditService;
    this.storage = storage;
    this.reload();
  }

  reload() {
    const saved = this.storage?.load?.();
    this.entries = saved?.entries || [];
    this.idempotencyCache = new Map(saved?.replays || []);
  }

  commit(entries, key, result) {
    const nextEntries = [...this.entries, ...entries];
    const nextCache = new Map(this.idempotencyCache).set(key, result);
    // Persist the entries and replay result together before exposing a new balance.
    this.storage?.save({ entries: nextEntries, replays: [...nextCache] });
    this.entries = nextEntries;
    this.idempotencyCache = nextCache;
  }

  sendGift({ senderId, recipientId, giftId, roomId, idempotencyKey }) {
    const catalog = CANONICAL_GIFT_CATALOG;
    const gift = Object.hasOwn(catalog,giftId) ? catalog[giftId] : null;
    if (!gift || !senderId || !recipientId || senderId === recipientId || !roomId ||
        typeof idempotencyKey !== 'string' || !/^[a-zA-Z0-9_-]{8,100}$/.test(idempotencyKey)) {
      throw createError('Invalid gift request', 400);
    }
    const key = `gift:${senderId}:${idempotencyKey}`;
    const previous = this.idempotencyCache.get(key);
    if (previous) {
      if (previous.recipientId !== recipientId || previous.giftId !== giftId || previous.roomId !== roomId) throw createError('Idempotency conflict',409);
      return {...previous, idempotentReplay:true};
    }
    if (this.getBalance(senderId,'COINS') < gift.coins) throw createError('الرصيد غير كافٍ',409);
    const transactionGroup = `gift_${crypto.randomUUID()}`, createdAt = new Date().toISOString();
    const result = { transactionGroup, senderId, recipientId, giftId, roomId, effect:gift.effect, createdAt, idempotentReplay:false };
    const entries = [
      [senderId,'COINS','DEBIT',gift.coins], ['SYSTEM_TREASURY','COINS','CREDIT',gift.coins],
      [recipientId,'DIAMONDS','CREDIT',gift.diamonds], ['SYSTEM_TREASURY','DIAMONDS','DEBIT',gift.diamonds],
    ].map(([accountId,currency,entryType,amount])=>({id:crypto.randomUUID(),transactionGroup,accountId,currency,entryType,amount,createdAt,reason:`gift:${giftId}`,idempotencyKey:key}));
    this.commit(entries,key,result);
    return result;
  }

  listGiftCatalog() {
    return Object.values(CANONICAL_GIFT_CATALOG).map((gift) => ({ ...gift }));
  }

  getWalletSummary(accountId) {
    const coins = this.getBalance(accountId, 'COINS');
    const diamonds = this.getBalance(accountId, 'DIAMONDS');
    return {
      userId: accountId,
      source: 'financial-ledger',
      coins,
      diamonds,
      currencies: CANONICAL_CURRENCIES,
      wallet: { currency: 'COINS', balance: coins, diamonds },
    };
  }

  getBalance(accountId, currency = 'COINS') {
    let balance = 0;
    for (const e of this.entries) {
      if (e.accountId === accountId && e.currency === currency) {
        balance += e.entryType === 'CREDIT' ? e.amount : -e.amount;
      }
    }
    return Number(balance.toFixed(2));
  }

  applyAdjustment(input) {
    if (!this.storage?.atomic) return this.adjust(input);
    return this.storage.atomic(() => {
      this.reload();
      return this.adjust(input);
    });
  }

  adjust({
    actor,
    session,
    targetUserId,
    currency = 'COINS',
    operation = 'CREDIT',
    amount,
    reason,
    idempotencyKey,
    approvalId,
    scope = { type: 'GLOBAL' },
  }) {
    if (!idempotencyKey || String(idempotencyKey).trim().length < 6) {
      throw createError('BAD_REQUEST: idempotencyKey is required for financial adjustments', 400);
    }

    if (/^(gift:|commerce:)/.test(idempotencyKey)) throw createError('Reserved operation key', 400);
    // Idempotent replay protection: return original result without double-applying
    if (this.idempotencyCache.has(idempotencyKey)) {
      const previous = this.idempotencyCache.get(idempotencyKey);
      if (previous.targetUserId !== targetUserId || previous.currency !== currency || previous.operation !== operation || previous.amount !== Number(amount) || !this.entries.some(e => e.idempotencyKey === idempotencyKey && e.actorAdminId === actor?.id && e.reason === reason)) throw createError('Idempotency conflict', 409);
      return {
        ...previous,
        idempotentReplay: true,
      };
    }

    if (!['CREDIT','DEBIT'].includes(operation) || !['COINS','DIAMONDS'].includes(currency) || !targetUserId ||
        !Number.isFinite(Number(amount)) || Number(amount)<=0 || !Number.isSafeInteger(Math.round(Number(amount)*100))) throw createError('Invalid adjustment',400);
    const op = operation;
    const action = op === 'CREDIT' ? 'finance.wallet.credit' : 'finance.wallet.debit';
    const numericAmount = Number(amount);

    // Verify independent approval bound to exact payload
    const payload = { targetUserId, currency, operation: op, amount: numericAmount };
    const approval = approvalId ? this.approvalService.verifyForExecution(approvalId, payload) : null;

    // Central authorization check (permission, MFA, limits, approval, self-approval)
    this.accessControl.authorize({
      actor,
      session,
      action,
      scope,
      amount: numericAmount,
      reason,
      approval,
    });

    if (op === 'DEBIT' && this.getBalance(targetUserId, currency) < numericAmount) {
      throw createError('CONFLICT: Insufficient user balance for debit', 409);
    }

    const beforeBalance = this.getBalance(targetUserId, currency);
    const txGroup = `tx_${crypto.randomUUID()}`;
    const now = new Date().toISOString();

    // Double-entry pair: user account + central treasury counterpart
    const userEntry = Object.freeze({
      id: `led_${crypto.randomUUID()}`,
      transactionGroup: txGroup,
      idempotencyKey,
      accountId: targetUserId,
      currency,
      entryType: op,
      amount: numericAmount,
      reason,
      actorAdminId: actor.id,
      approvalId: approval?.id || null,
      createdAt: now,
    });

    const treasuryEntry = Object.freeze({
      id: `led_${crypto.randomUUID()}`,
      transactionGroup: txGroup,
      idempotencyKey,
      accountId: 'SYSTEM_TREASURY',
      currency,
      entryType: op === 'CREDIT' ? 'DEBIT' : 'CREDIT',
      amount: numericAmount,
      reason,
      actorAdminId: actor.id,
      approvalId: approval?.id || null,
      createdAt: now,
    });


    const afterBalance = Number((beforeBalance + (op === 'CREDIT' ? numericAmount : -numericAmount)).toFixed(2));

    this.auditService.record({
      actorId: actor.id,
      action,
      permissionUsed: action,
      resourceType: 'WALLET',
      targetId: targetUserId,
      beforeValue: { balance: beforeBalance, currency },
      afterValue: { balance: afterBalance, currency, amount: numericAmount, operation: op },
      reason,
      sessionId: session.id,
      approvalId: approval?.id || null,
      result: 'SUCCESS',
    });

    const result = {
      transactionGroup: txGroup,
      targetUserId,
      currency,
      operation: op,
      amount: numericAmount,
      beforeBalance,
      afterBalance,
      idempotentReplay: false,
    };
    this.commit([userEntry, treasuryEntry], idempotencyKey, result);
    if (approval) this.approvalService.markExecuted(approval.id);
    return result;
  }
}
