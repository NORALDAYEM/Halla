import test from 'node:test';
import assert from 'node:assert/strict';
import { HallaModuleRegistry } from '../platform/module-registry.mjs';
import { HallaEventBus } from '../platform/event-bus.mjs';
import { HallaThemeEngineService, DEFAULT_VALID_THEME } from './themes/theme-engine.service.mjs';
import { HallaBackupRecoveryService } from './backup-recovery/backup-recovery.service.mjs';
import { HallaFeatureFlagEngine } from './feature-flags/feature-flag-engine.service.mjs';
import { HallaSocialDomainService } from './social/social-domain.service.mjs';

test('ThemeEngine verifies package checksums and falls back to last valid theme on missing theme', async () => {
  const eventBus = new HallaEventBus();
  const themes = new HallaThemeEngineService({ eventBus });
  const payload = { themeId: 'ramadan_gold', name: 'Ramadan Gold Glass', version: '1.0.0', palette: { primary: '#D4AF37' } };
  const validSha = themes.computeChecksum(payload);
  const saved = themes.registerThemePackage({ ...payload, expectedSha256: validSha });
  assert.equal(saved.themeId, 'ramadan_gold');
  assert.throws(() => themes.registerThemePackage({ ...payload, themeId: 'corrupt', expectedSha256: 'badhash' }), /THEME_CHECKSUM_MISMATCH|integrity check failed/);
  const fallback = await themes.activateThemeForRoom({ roomId: 'room-7', themeId: 'non_existent_theme' });
  assert.equal(fallback.fallbackApplied, true);
  assert.equal(fallback.theme.themeId, 'ramadan_gold');
  assert.ok(DEFAULT_VALID_THEME.approved);
});

test('BackupRecovery blocks unsafe standalone wallet/users restore and requires dry-run before production', () => {
  const registry = new HallaModuleRegistry();
  const backup = new HallaBackupRecoveryService({ moduleRegistry: registry });
  const walletSnap = backup.createSnapshot({ scope: 'wallet', createdBy: 'super_owner' });
  const unsafePlan = backup.validateRestorePlan({ snapshotId: walletSnap.snapshotId });
  assert.equal(unsafePlan.allowed, false);
  assert.equal(unsafePlan.code, 'UNSAFE_STANDALONE_FINANCIAL_RESTORE');
  assert.throws(() => backup.executeProductionRestore({ snapshotId: walletSnap.snapshotId, coupledScopesIncluded: ['transactions', 'users'] }), /dry-run test first/);
  backup.runRestoreDryRun({ snapshotId: walletSnap.snapshotId, coupledScopesIncluded: ['transactions', 'users'] });
  const exec = backup.executeProductionRestore({ snapshotId: walletSnap.snapshotId, coupledScopesIncluded: ['transactions', 'users'] });
  assert.equal(exec.ok, true);
});

test('FeatureFlagEngine supports targeted cohorts, gradual rollout, and native binary update separation', () => {
  const engine = new HallaFeatureFlagEngine();
  engine.setFlag({ key: 'seasonal_ramadan_gifts', enabled: true, rolloutPercentage: 0, allowedUserIds: ['beta-user-1'] });
  assert.equal(engine.evaluateFlag('seasonal_ramadan_gifts', { userId: 'beta-user-1' }).active, true);
  assert.equal(engine.evaluateFlag('seasonal_ramadan_gifts', { userId: 'regular-user-2' }).active, false);
  engine.setFlag({ key: 'new_3d_room_engine', enabled: true, requiresAppUpdate: true, minAppVersion: '3.5.0' });
  const oldApp = engine.evaluateFlag('new_3d_room_engine', { userId: 'u1', appVersion: '3.2.0' });
  assert.equal(oldApp.active, false);
  assert.equal(oldApp.reason, 'APP_BINARY_UPDATE_REQUIRED');
});

test('SocialDomain enforces personal blocking across follow/friend operations', async () => {
  const eventBus = new HallaEventBus();
  const social = new HallaSocialDomainService({ eventBus });
  social.addFriend('u1', 'u2');
  social.blockUser('u1', 'u2');
  assert.throws(() => social.followUser('u2', 'u1'), /blocked/i);
  assert.throws(() => social.addFriend('u2', 'u1'), /block/i);
  const family = await social.registerFamily({ familyId: 'fam-1', name: 'Royal Halla', ownerUserId: 'u1' });
  assert.equal(family.ownerUserId, 'u1');
});
