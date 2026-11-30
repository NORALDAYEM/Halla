import crypto from 'node:crypto';
import { HALLA_DOMAIN_EVENTS } from '../../platform/event-bus.mjs';

export const DEFAULT_GIFTS_CATALOG = Object.freeze([
  { giftId: 'rose_glass', name: 'Glass Rose', price: 10, currency: 'GOLD', category: 'classic' },
  { giftId: 'royal_crown', name: 'Royal Crown', price: 500, currency: 'GOLD', category: 'vip' },
  { giftId: 'halaa_castle', name: 'Halla Castle', price: 2500, currency: 'GOLD', category: 'luxury' },
]);

export class HallaGiftsStoreService {
  constructor({ communicationEngine = null, eventBus = null } = {}) {
    this.communicationEngine = communicationEngine;
    this.eventBus = eventBus;
    this.gifts = new Map(DEFAULT_GIFTS_CATALOG.map((g) => [g.giftId, { ...g }]));
    this.inventories = new Map();
  }
  listGifts() { return Array.from(this.gifts.values()); }
  addGiftToCatalog(gift) {
    if (!gift?.giftId || !gift?.name || Number(gift.price) <= 0) throw new Error('Valid giftId, name, and positive price are required');
    this.gifts.set(gift.giftId, { ...gift });
    return this.gifts.get(gift.giftId);
  }
  getUserInventory(userId) {
    const map = this.inventories.get(userId);
    return map ? Object.fromEntries(map.entries()) : {};
  }
  _grantInventoryItem(userId, itemId, qty = 1) {
    if (!this.inventories.has(userId)) this.inventories.set(userId, new Map());
    const map = this.inventories.get(userId);
    map.set(itemId, (map.get(itemId) || 0) + qty);
  }
  async sendGift({ senderId, recipientId, roomId, giftId, quantity = 1, idempotencyKey = null }) {
    const gift = this.gifts.get(giftId);
    if (!gift) throw new Error(`Gift not found: ${giftId}`);
    const qty = Math.max(1, Number(quantity) || 1);
    const totalCost = gift.price * qty;
    if (!this.communicationEngine) throw new Error('CentralCommunicationEngine is required for gift transactions');
    const txKey = idempotencyKey || `gift:${senderId}:${recipientId}:${giftId}:${crypto.randomUUID()}`;
    await this.communicationEngine.invoke({
      callerModule: 'gift',
      targetModule: 'wallet',
      contractName: 'debit',
      payload: { userId: senderId, amount: totalCost, currency: gift.currency, reason: `gift:${giftId}` },
      idempotencyKey: txKey,
    });
    this._grantInventoryItem(recipientId, giftId, qty);
    if (this.eventBus) {
      await this.eventBus.publish({ type: HALLA_DOMAIN_EVENTS.GIFT_SENT, sourceModule: 'gift', idempotencyKey: txKey, payload: { senderId, recipientId, roomId, giftId, quantity: qty, totalCost } });
    }
    return { ok: true, giftId, quantity: qty, totalCost, txKey };
  }
}
