import crypto from 'node:crypto';

export const USER_APP_FORBIDDEN_BALANCE_FIELDS = Object.freeze([
  'balance',
  'newBalance',
  'setBalance',
  'overrideBalance',
  'directBalance',
  'goldBalance',
  'diamondBalance',
  'coinsBalance',
]);

export const FINANCIAL_ABAC_ROLES = Object.freeze({
  SUPER_OWNER: { level: 1, maxAmount: Number.POSITIVE_INFINITY, permissions: ['*'] },
  GENERAL_MANAGER: { level: 10, maxAmount: 100000, permissions: ['finance.wallet.read', 'finance.wallet.credit', 'finance.wallet.debit', 'finance.outbox.manage'] },
  FINANCE_DIRECTOR: { level: 25, maxAmount: 50000, permissions: ['finance.wallet.read', 'finance.wallet.credit', 'finance.wallet.debit', 'finance.outbox.manage'] },
  SECURITY_DIRECTOR: { level: 25, maxAmount: 10000, permissions: ['finance.wallet.read', 'finance.outbox.manage'] },
  ADMIN: { level: 30, maxAmount: 10000, permissions: ['finance.wallet.read', 'finance.wallet.credit', 'finance.wallet.debit'] },
  USER: { level: 95, maxAmount: 0, permissions: ['wallet.self.read', 'wallet.self.spend'] },
  GUEST: { level: 100, maxAmount: 0, permissions: [] },
});

function createFinancialError(message, statusCode = 400, code = 'FINANCIAL_ERROR') {
  const err = new Error(message);
  err.statusCode = statusCode;
  err.code = code;
  return err;
}

function stableStringify(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  const keys = Object.keys(value).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify(value[k])}`).join(',')}}`;
}

function sha256(input) {
  return crypto.createHash('sha256').update(String(input)).digest('hex');
}

export function validateIdempotencyKey(key) {
  if (typeof key !== 'string' || !/^[a-zA-Z0-9:._-]{6,128}$/.test(key.trim())) {
    throw createFinancialError('Valid idempotencyKey (6-128 safe chars) is required', 400, 'INVALID_IDEMPOTENCY_KEY');
  }
  return key.trim();
}

export function assertNotClientBalanceMutation({ payload = {}, actor = null, source = null } = {}) {
  const normalizedSource = String(source || payload?.source || payload?.clientType || '').toUpperCase();
  const role = String(actor?.role || (actor?.isSuperOwner ? 'SUPER_OWNER' : '')).toUpperCase();
  const isUserOrigin = normalizedSource === 'USER_APP' || normalizedSource === 'MOBILE_USER_APP' || role === 'USER' || role === 'GUEST';
  if (!isUserOrigin) return true;

  for (const field of USER_APP_FORBIDDEN_BALANCE_FIELDS) {
    if (payload && Object.prototype.hasOwnProperty.call(payload, field) && payload[field] !== undefined) {
      throw createFinancialError(
        `Direct balance modification field '${field}' is strictly forbidden from user app`,
        403,
        'FORBIDDEN_CLIENT_BALANCE_MUTATION'
      );
    }
  }
  if (payload?.bypassServerLedger || payload?.directBalanceEdit || payload?.clientCalculatedBalance !== undefined) {
    throw createFinancialError(
      'Client-side balance calculation or override is strictly forbidden',
      403,
      'FORBIDDEN_CLIENT_BALANCE_MUTATION'
    );
  }
  return true;
}

export class HallaFinancialOutboxEngine {
  constructor({ eventBus = null, auditService = null, maxRetries = 3, baseBackoffMs = 25 } = {}) {
    this.eventBus = eventBus;
    this.auditService = auditService;
    this.maxRetries = Math.max(1, Number(maxRetries) || 3);
    this.baseBackoffMs = Math.max(0, Number(baseBackoffMs) || 25);

    this.idempotencyStore = new Map();
    this.ledgerEntries = [];
    this.outbox = [];
    this.processedEventKeys = new Set();
    this.deadLetterQueue = [];
    this.auditLogs = [];
    this._lastAuditHash = 'GENESIS';
  }

  recordAudit({
    actorId = 'system',
    actorRole = 'SYSTEM',
    action,
    resourceType = 'FINANCIAL_TX',
    targetId = null,
    status = 'SUCCESS',
    reason = '',
    idempotencyKey = null,
    metadata = {},
  }) {
    const timestamp = new Date().toISOString();
    const prevHash = this._lastAuditHash;
    const base = {
      auditId: `faud_${crypto.randomUUID()}`,
      timestamp,
      actorId,
      actorRole,
      action,
      resourceType,
      targetId,
      status,
      reason,
      idempotencyKey,
      metadata,
      prevHash,
    };
    const hash = sha256(stableStringify(base));
    const entry = Object.freeze({ ...base, hash });
    this._lastAuditHash = hash;
    this.auditLogs.push(entry);

    if (this.auditService && typeof this.auditService.record === 'function') {
      try {
        this.auditService.record({
          actorId,
          action,
          permissionUsed: action,
          resourceType,
          targetId: targetId || 'GLOBAL',
          afterValue: metadata,
          reason: reason || action,
          sessionId: metadata?.sessionId || 'financial-outbox',
          result: status,
        });
      } catch {
        // Keep local immutable audit chain authoritative even if external audit logger rejects optional fields
      }
    } else if (this.auditService && typeof this.auditService.log === 'function') {
      try {
        this.auditService.log({ actor: actorId, action, target: targetId, status, metadata });
      } catch {
        // Ignore optional external logger error
      }
    }
    return entry;
  }

  verifyAuditChain() {
    let expectedPrev = 'GENESIS';
    for (const entry of this.auditLogs) {
      if (entry.prevHash !== expectedPrev) return false;
      const { hash, ...rest } = entry;
      if (sha256(stableStringify(rest)) !== hash) return false;
      expectedPrev = hash;
    }
    return true;
  }

  assertFinancialAuthorization({
    actor = null,
    action,
    amount = 0,
    targetUserId = null,
    source = 'SERVER',
    stepUpVerified = false,
    requireStepUpAbove = 5000,
    scope = { type: 'GLOBAL' },
  } = {}) {
    const normalizedSource = String(source || 'SERVER').toUpperCase();
    const role = String(actor?.role || (actor?.isSuperOwner ? 'SUPER_OWNER' : 'GUEST')).toUpperCase();
    const actorId = actor?.id || actor?.userId || 'anonymous';
    const policy = FINANCIAL_ABAC_ROLES[role] || FINANCIAL_ABAC_ROLES.GUEST;

    if (normalizedSource === 'USER_APP' && (action === 'finance.wallet.credit' || action === 'finance.wallet.debit' || action === 'finance.outbox.manage')) {
      this.recordAudit({
        actorId,
        actorRole: role,
        action,
        targetId: targetUserId,
        status: 'DENIED',
        reason: 'USER_APP_CANNOT_EXECUTE_ADMIN_FINANCE_ACTION',
        metadata: { source: normalizedSource, amount },
      });
      throw createFinancialError('User app is forbidden from executing privileged balance mutations', 403, 'FORBIDDEN_USER_APP_FINANCE_ACTION');
    }

    const explicitPerms = Array.isArray(actor?.permissions) ? actor.permissions : [];
    const allowed =
      actor?.isSuperOwner === true ||
      policy.permissions.includes('*') ||
      policy.permissions.includes(action) ||
      explicitPerms.includes(action);

    if (!allowed) {
      this.recordAudit({
        actorId,
        actorRole: role,
        action,
        targetId: targetUserId,
        status: 'DENIED',
        reason: 'RBAC_PERMISSION_DENIED',
        metadata: { source: normalizedSource, amount, scope },
      });
      throw createFinancialError(`RBAC denied action '${action}' for role '${role}'`, 403, 'RBAC_DENIED');
    }

    const numericAmount = Number(amount) || 0;
    if (action === 'wallet.self.spend' && targetUserId && actorId !== targetUserId) {
      this.recordAudit({
        actorId,
        actorRole: role,
        action,
        targetId: targetUserId,
        status: 'DENIED',
        reason: 'ABAC_OWNERSHIP_MISMATCH',
        metadata: { source: normalizedSource, amount: numericAmount },
      });
      throw createFinancialError('ABAC ownership check failed: actor cannot spend from another user wallet', 403, 'ABAC_OWNERSHIP_DENIED');
    }

    if (action !== 'wallet.self.spend' && numericAmount > policy.maxAmount) {
      this.recordAudit({
        actorId,
        actorRole: role,
        action,
        targetId: targetUserId,
        status: 'DENIED',
        reason: 'ABAC_AMOUNT_LIMIT_EXCEEDED',
        metadata: { amount: numericAmount, maxAmount: policy.maxAmount },
      });
      throw createFinancialError(`ABAC amount limit exceeded (${numericAmount} > ${policy.maxAmount})`, 403, 'ABAC_LIMIT_EXCEEDED');
    }

    if (action !== 'wallet.self.spend' && numericAmount >= requireStepUpAbove && !stepUpVerified && !actor?.isSuperOwner) {
      this.recordAudit({
        actorId,
        actorRole: role,
        action,
        targetId: targetUserId,
        status: 'DENIED',
        reason: 'ABAC_PASSWORD_REAUTH_REQUIRED',
        metadata: { amount: numericAmount, requireStepUpAbove },
      });
      throw createFinancialError('ABAC policy requires password re-authentication for high-value financial operation', 403, 'ABAC_PASSWORD_REAUTH_REQUIRED');
    }

    return { allowed: true, actorId, role, action, scope };
  }

  executeAtomic({
    idempotencyKey,
    fingerprintPayload = {},
    actor = null,
    source = 'SERVER',
    action = 'finance.transaction',
    ledgerPairs = [],
    outboxEvent = null,
    snapshot = null,
    mutate = null,
    rollback = null,
  }) {
    const safeKey = validateIdempotencyKey(idempotencyKey);
    assertNotClientBalanceMutation({ payload: fingerprintPayload, actor, source });

    const payloadHash = sha256(stableStringify(fingerprintPayload));
    const existing = this.idempotencyStore.get(safeKey);
    if (existing) {
      if (existing.payloadHash !== payloadHash) {
        this.recordAudit({
          actorId: actor?.id || 'system',
          actorRole: actor?.role || 'SYSTEM',
          action,
          status: 'CONFLICT',
          reason: 'IDEMPOTENCY_PAYLOAD_MISMATCH',
          idempotencyKey: safeKey,
        });
        throw createFinancialError(`Idempotency conflict for key '${safeKey}'`, 409, 'IDEMPOTENCY_CONFLICT');
      }
      return { ...existing.result, deduplicated: true, idempotentReplay: true };
    }

    const prevLedgerLen = this.ledgerEntries.length;
    const prevOutboxLen = this.outbox.length;
    const externalSnapshot = typeof snapshot === 'function' ? snapshot() : null;

    try {
      const mutationResult = typeof mutate === 'function' ? mutate() : {};
      const txGroup = mutationResult?.txId || mutationResult?.transactionGroup || `ftx_${crypto.randomUUID()}`;
      const now = new Date().toISOString();

      for (const pair of ledgerPairs) {
        const amt = Number(pair.amount);
        if (!Number.isFinite(amt) || amt <= 0) {
          throw createFinancialError('Ledger entry amount must be a positive finite number', 400, 'INVALID_LEDGER_AMOUNT');
        }
        const currency = String(pair.currency || 'GOLD').toUpperCase();
        this.ledgerEntries.push(
          Object.freeze({
            entryId: `le_${crypto.randomUUID()}`,
            transactionGroup: txGroup,
            idempotencyKey: safeKey,
            accountId: pair.debitAccount,
            currency,
            entryType: 'DEBIT',
            amount: amt,
            reason: pair.reason || action,
            createdAt: now,
          }),
          Object.freeze({
            entryId: `le_${crypto.randomUUID()}`,
            transactionGroup: txGroup,
            idempotencyKey: safeKey,
            accountId: pair.creditAccount,
            currency,
            entryType: 'CREDIT',
            amount: amt,
            reason: pair.reason || action,
            createdAt: now,
          })
        );
      }

      let outboxRecord = null;
      if (outboxEvent && outboxEvent.type) {
        const eventKey = outboxEvent.eventKey || `${outboxEvent.sourceModule || 'finance'}:${outboxEvent.type}:${safeKey}`;
        outboxRecord = {
          outboxId: `obx_${crypto.randomUUID()}`,
          eventKey,
          idempotencyKey: safeKey,
          type: outboxEvent.type,
          sourceModule: outboxEvent.sourceModule || 'finance',
          payload: outboxEvent.payload || mutationResult,
          status: 'PENDING',
          attempts: 0,
          maxRetries: this.maxRetries,
          nextRetryAt: now,
          lastError: null,
          createdAt: now,
          deliveredAt: null,
        };
        this.outbox.push(outboxRecord);
      }

      const finalResult = {
        ...mutationResult,
        transactionGroup: txGroup,
        idempotencyKey: safeKey,
        outboxId: outboxRecord?.outboxId || null,
        deduplicated: false,
        idempotentReplay: false,
      };

      this.idempotencyStore.set(safeKey, {
        payloadHash,
        result: finalResult,
        createdAt: now,
      });

      this.recordAudit({
        actorId: actor?.id || actor?.userId || 'system',
        actorRole: actor?.role || (actor?.isSuperOwner ? 'SUPER_OWNER' : 'SYSTEM'),
        action,
        targetId: fingerprintPayload?.userId || fingerprintPayload?.targetUserId || null,
        status: 'SUCCESS',
        reason: fingerprintPayload?.reason || action,
        idempotencyKey: safeKey,
        metadata: { transactionGroup: txGroup, outboxId: outboxRecord?.outboxId || null },
      });

      return finalResult;
    } catch (err) {
      this.ledgerEntries.length = prevLedgerLen;
      this.outbox.length = prevOutboxLen;
      this.idempotencyStore.delete(safeKey);
      if (typeof rollback === 'function') {
        rollback(externalSnapshot);
      }
      this.recordAudit({
        actorId: actor?.id || actor?.userId || 'system',
        actorRole: actor?.role || 'SYSTEM',
        action,
        status: 'ROLLED_BACK',
        reason: err instanceof Error ? err.message : String(err),
        idempotencyKey: safeKey,
      });
      throw err;
    }
  }

  getLedgerBalance(accountId, currency = 'GOLD') {
    const cur = String(currency || 'GOLD').toUpperCase();
    let balance = 0;
    for (const entry of this.ledgerEntries) {
      if (entry.accountId === accountId && entry.currency === cur) {
        balance += entry.entryType === 'CREDIT' ? entry.amount : -entry.amount;
      }
    }
    return Number(balance.toFixed(2));
  }

  verifyLedgerZeroSum(currency = null) {
    const sums = new Map();
    for (const entry of this.ledgerEntries) {
      if (currency && entry.currency !== String(currency).toUpperCase()) continue;
      const cur = entry.currency;
      const delta = entry.entryType === 'CREDIT' ? entry.amount : -entry.amount;
      sums.set(cur, Number(((sums.get(cur) || 0) + delta).toFixed(2)));
    }
    for (const total of sums.values()) {
      if (Math.abs(total) > 0.0001) return false;
    }
    return true;
  }

  async dispatchOutbox({ eventBus = this.eventBus, handler = null, nowMs = Date.now() } = {}) {
    let delivered = 0;
    let deduplicated = 0;
    let retried = 0;
    let movedToDlq = 0;

    for (const item of this.outbox) {
      if (item.status !== 'PENDING' && item.status !== 'RETRY_SCHEDULED') continue;
      if (Date.parse(item.nextRetryAt) > nowMs && item.attempts > 0) continue;

      if (this.processedEventKeys.has(item.eventKey)) {
        item.status = 'DEDUPLICATED';
        item.deliveredAt = new Date().toISOString();
        deduplicated += 1;
        continue;
      }

      item.attempts += 1;
      try {
        if (typeof handler === 'function') {
          await handler(item);
        } else if (eventBus && typeof eventBus.publish === 'function') {
          const pubRes = await eventBus.publish({
            type: item.type,
            sourceModule: item.sourceModule,
            idempotencyKey: item.eventKey,
            payload: item.payload,
          });
          const failedDelivery = (pubRes?.deliveries || []).find((d) => d.status === 'dlq');
          if (failedDelivery) {
            throw new Error(failedDelivery.error || 'Subscriber delivery failed');
          }
        }
        this.processedEventKeys.add(item.eventKey);
        item.status = 'DELIVERED';
        item.lastError = null;
        item.deliveredAt = new Date().toISOString();
        delivered += 1;
      } catch (err) {
        item.lastError = err instanceof Error ? err.message : String(err);
        if (item.attempts >= item.maxRetries) {
          item.status = 'DEAD_LETTER';
          const dlqRecord = {
            dlqId: `fdlq_${crypto.randomUUID()}`,
            outboxId: item.outboxId,
            eventKey: item.eventKey,
            type: item.type,
            sourceModule: item.sourceModule,
            payload: item.payload,
            attempts: item.attempts,
            lastError: item.lastError,
            failedAt: new Date().toISOString(),
          };
          this.deadLetterQueue.push(dlqRecord);
          this.recordAudit({
            action: 'finance.outbox.dlq',
            resourceType: 'OUTBOX_EVENT',
            targetId: item.outboxId,
            status: 'DEAD_LETTER',
            reason: item.lastError,
            idempotencyKey: item.idempotencyKey,
            metadata: { attempts: item.attempts, eventKey: item.eventKey },
          });
          movedToDlq += 1;
        } else {
          item.status = 'RETRY_SCHEDULED';
          const backoffMs = this.baseBackoffMs * (2 ** (item.attempts - 1));
          item.nextRetryAt = new Date(nowMs + backoffMs).toISOString();
          retried += 1;
        }
      }
    }

    return {
      delivered,
      deduplicated,
      retried,
      movedToDlq,
      pendingCount: this.outbox.filter((o) => o.status === 'PENDING' || o.status === 'RETRY_SCHEDULED').length,
      dlqCount: this.deadLetterQueue.length,
    };
  }

  async replayDeadLetterQueue({ eventBus = this.eventBus, handler = null } = {}) {
    const remaining = [];
    let replayed = 0;
    let deduplicated = 0;

    for (const dlqItem of this.deadLetterQueue) {
      if (this.processedEventKeys.has(dlqItem.eventKey)) {
        deduplicated += 1;
        continue;
      }
      try {
        if (typeof handler === 'function') {
          await handler(dlqItem);
        } else if (eventBus && typeof eventBus.publish === 'function') {
          await eventBus.publish({
            type: dlqItem.type,
            sourceModule: dlqItem.sourceModule,
            idempotencyKey: dlqItem.eventKey,
            payload: dlqItem.payload,
          });
        }
        this.processedEventKeys.add(dlqItem.eventKey);
        const orig = this.outbox.find((o) => o.outboxId === dlqItem.outboxId);
        if (orig) {
          orig.status = 'DELIVERED';
          orig.lastError = null;
          orig.deliveredAt = new Date().toISOString();
        }
        replayed += 1;
      } catch (err) {
        dlqItem.attempts += 1;
        dlqItem.lastError = err instanceof Error ? err.message : String(err);
        remaining.push(dlqItem);
      }
    }

    this.deadLetterQueue = remaining;
    return { replayed, deduplicated, remaining: remaining.length };
  }

  getSnapshot() {
    return {
      idempotencyCount: this.idempotencyStore.size,
      ledgerEntryCount: this.ledgerEntries.length,
      ledgerZeroSumValid: this.verifyLedgerZeroSum(),
      outboxTotal: this.outbox.length,
      outboxPending: this.outbox.filter((o) => o.status === 'PENDING' || o.status === 'RETRY_SCHEDULED').length,
      outboxDelivered: this.outbox.filter((o) => o.status === 'DELIVERED' || o.status === 'DEDUPLICATED').length,
      deadLetterCount: this.deadLetterQueue.length,
      processedEventKeysCount: this.processedEventKeys.size,
      auditLogCount: this.auditLogs.length,
      auditChainValid: this.verifyAuditChain(),
      deadLetters: this.deadLetterQueue.slice(0, 50),
    };
  }
}
