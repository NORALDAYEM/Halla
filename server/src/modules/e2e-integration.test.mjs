import test from 'node:test';
import assert from 'node:assert/strict';
import { HallaModuleRegistry } from '../platform/module-registry.mjs';
import { HallaFaultIsolationSystem } from '../platform/fault-isolation.mjs';
import { HallaEventBus, HALLA_DOMAIN_EVENTS } from '../platform/event-bus.mjs';
import { HallaCentralCommunicationEngine } from '../platform/communication-engine.mjs';
import { HallaWalletCommerceService } from './wallet-commerce/wallet-commerce.service.mjs';
import { HallaGiftsStoreService } from './gifts-store/gifts-store.service.mjs';
import { HallaLevelsVipService } from './levels-vip/levels-vip.service.mjs';
import {
  AccessControlService,
  RISK_LEVELS,
  INITIAL_ROLES,
  INITIAL_PERMISSIONS,
} from './access-control/access-control.service.mjs';
import { AuditService } from './audit/audit.service.mjs';
import { HallaThemeEngineService, DEFAULT_VALID_THEME } from './themes/theme-engine.service.mjs';
import { HallaBackupRecoveryService } from './backup-recovery/backup-recovery.service.mjs';
import { HallaFeatureFlagEngine } from './feature-flags/feature-flag-engine.service.mjs';
import { HallaSocialDomainService } from './social/social-domain.service.mjs';

test('E2E Integration: Wallet -> CommunicationEngine -> GiftsStore -> EventBus -> LevelsVip', async () => {
  const registry = new HallaModuleRegistry();
  const isolation = new HallaFaultIsolationSystem();
  const eventBus = new HallaEventBus();
  const engine = new HallaCentralCommunicationEngine({
    moduleRegistry: registry,
    faultIsolation: isolation,
    eventBus,
  });

  const wallet = new HallaWalletCommerceService({ eventBus });
  engine.registerContract({
    moduleId: 'wallet',
    contractName: 'debit',
    version: '1.8.0',
    isFinancialOrSecurityCritical: true,
    handler: (payload, ctx) => wallet.debit({ ...payload, idempotencyKey: ctx.idempotencyKey }),
  });

  const capturedEvents = [];
  eventBus.subscribe(HALLA_DOMAIN_EVENTS.GIFT_SENT, 'e2e-audit', (ev) => {
    capturedEvents.push(ev.type);
  });
  eventBus.subscribe(HALLA_DOMAIN_EVENTS.LEVEL_UPGRADED, 'e2e-audit', (ev) => {
    capturedEvents.push(ev.type);
  });

  const gifts = new HallaGiftsStoreService({ communicationEngine: engine, eventBus });
  const levels = new HallaLevelsVipService({ eventBus });

  await wallet.credit({
    userId: 'e2e-sender-1',
    amount: 200,
    currency: 'GOLD',
    reason: 'e2e_recharge',
    idempotencyKey: 'e2e-credit-001',
  });

  const sent = await gifts.sendGift({
    senderId: 'e2e-sender-1',
    recipientId: 'e2e-host-1',
    roomId: 'e2e-room-1',
    giftId: 'rose_glass',
    quantity: 2,
    idempotencyKey: 'e2e-gift-001',
  });

  assert.equal(sent.totalCost, 20);
  assert.equal(wallet.getBalance('e2e-sender-1', 'GOLD'), 180);
  assert.equal(gifts.getUserInventory('e2e-host-1').rose_glass, 2);

  const xpResult = await levels.addExperience({ userId: 'e2e-sender-1', xpDelta: 1500 });
  assert.equal(xpResult.level, 2);
  assert.equal(xpResult.leveledUp, true);

  assert.ok(capturedEvents.includes(HALLA_DOMAIN_EVENTS.GIFT_SENT));
  assert.ok(capturedEvents.includes(HALLA_DOMAIN_EVENTS.LEVEL_UPGRADED));
});

test('EventBus Contracts: frozen 14 domain events, idempotency deduplication, DLQ replay, and unsubscribe', async () => {
  assert.equal(Object.isFrozen(HALLA_DOMAIN_EVENTS), true);
  const expectedEventKeys = [
    'USER_CREATED',
    'USER_UPDATED',
    'ROOM_CREATED',
    'ROOM_JOINED',
    'ROOM_LEFT',
    'VOICE_CONNECTED',
    'GIFT_SENT',
    'WALLET_DEBITED',
    'RECHARGE_COMPLETED',
    'THEME_ACTIVATED',
    'GAME_COMPLETED',
    'LEVEL_UPGRADED',
    'PERMISSION_CHANGED',
    'USER_BANNED',
  ];
  for (const key of expectedEventKeys) {
    assert.equal(typeof HALLA_DOMAIN_EVENTS[key], 'string');
    assert.ok(HALLA_DOMAIN_EVENTS[key].length > 0);
  }

  const eventBus = new HallaEventBus();
  let handledCount = 0;
  const unsubscribe = eventBus.subscribe(HALLA_DOMAIN_EVENTS.ROOM_JOINED, 'room-tracker', () => {
    handledCount += 1;
  });

  const first = await eventBus.publish({
    type: HALLA_DOMAIN_EVENTS.ROOM_JOINED,
    sourceModule: 'voice-rooms',
    payload: { roomId: 'r-100', userId: 'u-100' },
    idempotencyKey: 'idem-room-join-1',
  });
  assert.equal(first.deliveries[0].status, 'delivered');
  assert.equal(handledCount, 1);

  const duplicate = await eventBus.publish({
    type: HALLA_DOMAIN_EVENTS.ROOM_JOINED,
    sourceModule: 'voice-rooms',
    payload: { roomId: 'r-100', userId: 'u-100' },
    idempotencyKey: 'idem-room-join-1',
  });
  assert.equal(duplicate.deliveries[0].status, 'deduplicated');
  assert.equal(handledCount, 1);

  unsubscribe();
  await eventBus.publish({
    type: HALLA_DOMAIN_EVENTS.ROOM_JOINED,
    sourceModule: 'voice-rooms',
    payload: { roomId: 'r-100', userId: 'u-101' },
    idempotencyKey: 'idem-room-join-2',
  });
  assert.equal(handledCount, 1);

  let shouldFail = true;
  eventBus.subscribe(HALLA_DOMAIN_EVENTS.THEME_ACTIVATED, 'flaky-consumer', () => {
    if (shouldFail) {
      throw new Error('transient consumer failure');
    }
  });

  const failedPublish = await eventBus.publish({
    type: HALLA_DOMAIN_EVENTS.THEME_ACTIVATED,
    sourceModule: 'themes',
    payload: { themeId: 'glass-v2' },
    idempotencyKey: 'idem-theme-1',
  });
  assert.equal(failedPublish.deliveries[0].status, 'dlq');
  assert.equal(eventBus.getStatus().deadLetterCount, 1);

  shouldFail = false;
  const replay = await eventBus.replayDeadLetters();
  assert.equal(replay.replayed, 1);
  assert.equal(replay.remaining, 0);
});

test('Admin Permissions & Audit Immutability: RBAC denial, audit hash chain, and tamper resistance', async () => {
  assert.ok(RISK_LEVELS && typeof RISK_LEVELS === 'object');
  assert.ok(INITIAL_ROLES);
  assert.ok(INITIAL_PERMISSIONS);

  const auditService = new AuditService();
  const rbac = new AccessControlService({ auditService });

  const unprivilegedActor = { id: 'actor-no-perms', roles: [] };
  assert.equal(
    rbac.hasPermissionRaw(unprivilegedActor, 'finance.payout.approve', { type: 'GLOBAL' }).allowed,
    false,
  );

  await assert.rejects(
    async () =>
      rbac.authorize({
        actor: unprivilegedActor,
        session: null,
        action: 'finance.payout.approve',
        scope: { type: 'GLOBAL' },
      }),
  );

  auditService.record({
    actorId: 'admin-auditor',
    action: 'E2E_SECURITY_CHECK',
    outcome: 'ALLOW',
  });
  auditService.recordSecurityEvent({
    severity: 'HIGH',
    eventType: 'UNAUTHORIZED_ADMIN_ATTEMPT',
    actorId: 'actor-no-perms',
    details: { targetAction: 'finance.payout.approve' },
  });

  assert.ok(auditService.listLogs().length >= 1);
  assert.ok(auditService.listSecurityEvents({ severity: 'HIGH' }).length >= 1);

  const integrity = auditService.verifyChainIntegrity();
  assert.ok(integrity === true || (typeof integrity === 'object' && integrity.valid !== false));

  assert.throws(() => auditService.deleteLog());
  assert.throws(() => auditService.updateLog());
});

test('Balance Protection & Idempotency Regression: prevent negative balances and duplicate mutations', async () => {
  const eventBus = new HallaEventBus();
  const wallet = new HallaWalletCommerceService({ eventBus });

  await wallet.credit({
    userId: 'u-guard-1',
    amount: 50,
    currency: 'GOLD',
    reason: 'initial_topup',
    idempotencyKey: 'topup-guard-1',
  });
  assert.equal(wallet.getBalance('u-guard-1', 'GOLD'), 50);

  await assert.rejects(
    () =>
      wallet.debit({
        userId: 'u-guard-1',
        amount: 999,
        currency: 'GOLD',
        reason: 'overdraft_attempt',
        idempotencyKey: 'overdraft-guard-1',
      }),
    /Insufficient GOLD balance/,
  );
  assert.equal(wallet.getBalance('u-guard-1', 'GOLD'), 50);

  await wallet.debit({
    userId: 'u-guard-1',
    amount: 20,
    currency: 'GOLD',
    reason: 'valid_purchase',
    idempotencyKey: 'purchase-guard-1',
  });
  const afterFirstDebit = wallet.getBalance('u-guard-1', 'GOLD');
  assert.equal(afterFirstDebit, 30);

  await wallet.debit({
    userId: 'u-guard-1',
    amount: 20,
    currency: 'GOLD',
    reason: 'valid_purchase',
    idempotencyKey: 'purchase-guard-1',
  });
  assert.equal(wallet.getBalance('u-guard-1', 'GOLD'), afterFirstDebit);

  const summary = wallet.getWalletSummary('u-guard-1');
  assert.ok(summary && typeof summary === 'object');
});

test('Domain Services Regression Smoke: Theme, Backup, FeatureFlags, and Social services instantiate cleanly', () => {
  const registry = new HallaModuleRegistry();
  const eventBus = new HallaEventBus();

  const themeService = new HallaThemeEngineService({ eventBus });
  const backupService = new HallaBackupRecoveryService({ eventBus });
  const flagEngine = new HallaFeatureFlagEngine({ moduleRegistry: registry, eventBus });
  const socialService = new HallaSocialDomainService({ eventBus });

  assert.ok(DEFAULT_VALID_THEME && typeof DEFAULT_VALID_THEME === 'object');
  assert.ok(themeService);
  assert.ok(backupService);
  assert.ok(flagEngine);
  assert.ok(socialService);
});
