import test from 'node:test';
import assert from 'node:assert/strict';
import { HallaModuleRegistry } from '../platform/module-registry.mjs';
import { HallaFaultIsolationSystem } from '../platform/fault-isolation.mjs';
import { HallaEventBus, HALLA_DOMAIN_EVENTS } from '../platform/event-bus.mjs';
import { HallaCentralCommunicationEngine } from '../platform/communication-engine.mjs';
import { HallaWalletCommerceService } from './wallet-commerce/wallet-commerce.service.mjs';
import { HallaGiftsStoreService } from './gifts-store/gifts-store.service.mjs';
import { HallaLevelsVipService } from './levels-vip/levels-vip.service.mjs';

test('GiftsStore debits Wallet strictly via CentralCommunicationEngine and prevents insufficient funds', async () => {
  const registry = new HallaModuleRegistry();
  const isolation = new HallaFaultIsolationSystem();
  const eventBus = new HallaEventBus();
  const engine = new HallaCentralCommunicationEngine({ moduleRegistry: registry, faultIsolation: isolation, eventBus });
  const wallet = new HallaWalletCommerceService({ eventBus });
  engine.registerContract({
    moduleId: 'wallet', contractName: 'debit', version: '1.8.0', isFinancialOrSecurityCritical: true,
    handler: (payload, ctx) => wallet.debit({ ...payload, idempotencyKey: ctx.idempotencyKey }),
  });
  const giftEvents = [];
  eventBus.subscribe(HALLA_DOMAIN_EVENTS.GIFT_SENT, 'analytics', (ev) => { giftEvents.push(ev); });
  const gifts = new HallaGiftsStoreService({ communicationEngine: engine, eventBus });
  await wallet.credit({ userId: 'sender-1', amount: 100, currency: 'GOLD', reason: 'recharge' });
  const sent = await gifts.sendGift({ senderId: 'sender-1', recipientId: 'host-1', roomId: 'room-1', giftId: 'rose_glass', quantity: 3, idempotencyKey: 'gift-op-001' });
  assert.equal(sent.totalCost, 30);
  assert.equal(wallet.getBalance('sender-1', 'GOLD'), 70);
  assert.equal(gifts.getUserInventory('host-1').rose_glass, 3);
  assert.equal(giftEvents.length, 1);
  await assert.rejects(() => gifts.sendGift({ senderId: 'sender-1', recipientId: 'host-1', roomId: 'room-1', giftId: 'royal_crown', quantity: 1 }), /Insufficient GOLD balance/);
  assert.equal(wallet.getBalance('sender-1', 'GOLD'), 70);
});

test('LevelsVip emits LevelUpgraded event when XP crosses level threshold', async () => {
  const eventBus = new HallaEventBus();
  const upgrades = [];
  eventBus.subscribe(HALLA_DOMAIN_EVENTS.LEVEL_UPGRADED, 'notification', (ev) => upgrades.push(ev));
  const levels = new HallaLevelsVipService({ eventBus });
  const r1 = await levels.addExperience({ userId: 'u1', xpDelta: 1500 });
  assert.equal(r1.level, 2);
  assert.equal(r1.leveledUp, true);
  assert.equal(upgrades.length, 1);
  const vip = levels.setVipTier('u1', 3);
  assert.equal(vip.vipTier, 3);
});
