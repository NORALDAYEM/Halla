import crypto from 'node:crypto';
import { HALLA_DOMAIN_EVENTS } from '../../platform/event-bus.mjs';

export const WALLET_MODULE_META = Object.freeze({
  id: 'wallet',
  version: '1.8.0',
  schema: 'wallet',
  supportedCurrencies: ['GOLD', 'DIAMOND'],
});

export class HallaWalletCommerceService {
  constructor({ eventBus = null } = {}) {
    this.eventBus = eventBus;
    this.balances = new Map();
    this.ledger = [];
    this.processedTxKeys = new Map();
  }
  _key(userId, currency = 'GOLD') { return `${userId}:${String(currency).toUpperCase()}`; }
  getBalance(userId, currency = 'GOLD') { return this.balances.get(this._key(userId, currency)) || 0; }
  getWalletSummary(userId) {
    return { userId, moduleVersion: WALLET_MODULE_META.version, GOLD: this.getBalance(userId, 'GOLD'), DIAMOND: this.getBalance(userId, 'DIAMOND') };
  }
  async credit({ userId, amount, currency = 'GOLD', reason = 'recharge', idempotencyKey = null }) {
    const amt = Number(amount);
    if (!userId || !Number.isFinite(amt) || amt <= 0) throw new Error('Valid userId and positive amount are required');
    if (idempotencyKey && this.processedTxKeys.has(idempotencyKey)) return { ...this.processedTxKeys.get(idempotencyKey), deduplicated: true };
    const key = this._key(userId, currency);
    const before = this.balances.get(key) || 0;
    const after = before + amt;
    this.balances.set(key, after);
    const tx = { txId: crypto.randomUUID(), type: 'CREDIT', userId, currency: String(currency).toUpperCase(), amount: amt, balanceBefore: before, balanceAfter: after, reason, createdAt: new Date().toISOString() };
    this.ledger.unshift(tx);
    if (idempotencyKey) this.processedTxKeys.set(idempotencyKey, tx);
    if (this.eventBus && reason === 'recharge') {
      await this.eventBus.publish({ type: HALLA_DOMAIN_EVENTS.RECHARGE_COMPLETED, sourceModule: 'recharge', idempotencyKey: idempotencyKey || tx.txId, payload: tx });
    }
    return tx;
  }
  async debit({ userId, amount, currency = 'GOLD', reason = 'purchase', idempotencyKey = null }) {
    const amt = Number(amount);
    if (!userId || !Number.isFinite(amt) || amt <= 0) throw new Error('Valid userId and positive amount are required');
    if (idempotencyKey && this.processedTxKeys.has(idempotencyKey)) return { ...this.processedTxKeys.get(idempotencyKey), deduplicated: true };
    const key = this._key(userId, currency);
    const before = this.balances.get(key) || 0;
    if (before < amt) { const err = new Error(`Insufficient ${currency} balance for user '${userId}'`); err.code = 'INSUFFICIENT_FUNDS'; throw err; }
    const after = before - amt;
    this.balances.set(key, after);
    const tx = { txId: crypto.randomUUID(), type: 'DEBIT', userId, currency: String(currency).toUpperCase(), amount: amt, balanceBefore: before, balanceAfter: after, reason, createdAt: new Date().toISOString() };
    this.ledger.unshift(tx);
    if (idempotencyKey) this.processedTxKeys.set(idempotencyKey, tx);
    if (this.eventBus) {
      await this.eventBus.publish({ type: HALLA_DOMAIN_EVENTS.WALLET_DEBITED, sourceModule: 'wallet', idempotencyKey: idempotencyKey || tx.txId, payload: tx });
    }
    return tx;
  }
}
