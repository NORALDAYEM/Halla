import crypto from 'node:crypto';

export const HALLA_DOMAIN_EVENTS = Object.freeze({
  USER_CREATED: 'UserCreated',
  USER_UPDATED: 'UserUpdated',
  ROOM_CREATED: 'RoomCreated',
  ROOM_JOINED: 'RoomJoined',
  ROOM_LEFT: 'RoomLeft',
  VOICE_CONNECTED: 'VoiceConnected',
  GIFT_SENT: 'GiftSent',
  WALLET_DEBITED: 'WalletDebited',
  RECHARGE_COMPLETED: 'RechargeCompleted',
  THEME_ACTIVATED: 'ThemeActivated',
  GAME_COMPLETED: 'GameCompleted',
  LEVEL_UPGRADED: 'LevelUpgraded',
  PERMISSION_CHANGED: 'PermissionChanged',
  USER_BANNED: 'UserBanned',
});

export class HallaEventBus {
  constructor() {
    this.subscribers = new Map();
    this.processedKeys = new Set();
    this.deadLetterQueue = [];
    this.publishedLog = [];
  }
  subscribe(eventType, subscriberModule, handler) {
    if (!this.subscribers.has(eventType)) this.subscribers.set(eventType, []);
    this.subscribers.get(eventType).push({ subscriberModule, handler });
    return () => {
      const list = this.subscribers.get(eventType) || [];
      this.subscribers.set(eventType, list.filter((e) => e.handler !== handler));
    };
  }
  async publish({ type, version = '1.0.0', sourceModule, payload = {}, idempotencyKey = null, correlationId = null, eventId = null, timestamp = null, onlySubscriber = null, replacesAtomicFinancialTx = false }) {
    if (replacesAtomicFinancialTx) {
      const err = new Error('Async domain events cannot replace atomic financial transactions');
      err.code = 'ATOMIC_FINANCIAL_TX_REQUIRED';
      throw err;
    }
    if (!type || !sourceModule) throw new Error('Event requires both type and sourceModule');
    const event = {
      eventId: eventId || crypto.randomUUID(),
      type,
      version,
      timestamp: timestamp || new Date().toISOString(),
      sourceModule,
      correlationId: correlationId || crypto.randomUUID(),
      idempotencyKey: idempotencyKey || `${sourceModule}:${type}:${crypto.randomUUID()}`,
      payload,
    };
    this.publishedLog.unshift(event);
    if (this.publishedLog.length > 200) this.publishedLog.length = 200;
    const handlers = (this.subscribers.get(type) || []).filter(h => !onlySubscriber || h.subscriberModule === onlySubscriber);
    const deliveries = [];
    for (const { subscriberModule, handler } of handlers) {
      const deliveryKey = `${subscriberModule}:${event.idempotencyKey}`;
      if (!onlySubscriber && this.processedKeys.has(deliveryKey)) {
        deliveries.push({ subscriberModule, status: 'deduplicated' });
        continue;
      }
      try {
        await handler(event);
        if (!onlySubscriber) this.processedKeys.add(deliveryKey);
        deliveries.push({ subscriberModule, status: 'delivered' });
      } catch (err) {
        if (!onlySubscriber) this.deadLetterQueue.push({
          dlqId: crypto.randomUUID(),
          deliveryKey,
          subscriberModule,
          event,
          error: err instanceof Error ? err.message : String(err),
          failedAt: new Date().toISOString(),
          attempts: 1,
        });
        deliveries.push({ subscriberModule, status: 'dlq', error: err.message });
      }
    }
    return { event, deliveries };
  }
  async replayDeadLetters() {
    const remaining = [];
    let replayed = 0;
    let skipped = 0;
    for (const item of this.deadLetterQueue) {
      if (this.processedKeys.has(item.deliveryKey)) { skipped += 1; continue; }
      const handlers = (this.subscribers.get(item.event.type) || []).filter((h) => h.subscriberModule === item.subscriberModule);
      if (handlers.length === 0) { remaining.push(item); continue; }
      let delivered = false;
      for (const { handler } of handlers) {
        try {
          await handler(item.event);
          this.processedKeys.add(item.deliveryKey);
          replayed += 1;
          delivered = true;
        } catch (err) {
          item.attempts += 1;
          item.error = err instanceof Error ? err.message : String(err);
        }
      }
      if (!delivered) remaining.push(item);
    }
    this.deadLetterQueue = remaining;
    return { replayed, skipped, remaining: remaining.length };
  }
  getStatus() {
    return {
      totalPublishedRecent: this.publishedLog.length,
      deadLetterCount: this.deadLetterQueue.length,
      processedIdempotencyCount: this.processedKeys.size,
      deadLetters: this.deadLetterQueue.slice(0, 50),
    };
  }
}
