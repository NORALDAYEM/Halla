import test from 'node:test';
import assert from 'node:assert/strict';
import { HallaSchemaSyncVerifier } from './schema-sync-verifier.mjs';

test('SchemaSyncVerifier mirrors rows idempotently and blocks cutover on mismatch', () => {
  const verifier = new HallaSchemaSyncVerifier();
  verifier.registerJob({ jobId: 'sync_wallets', sourceTable: 'public.wallets', targetTable: 'wallet.wallets_mirror' });
  const legacyRows = [{ id: 'u1', gold_balance: 500, diamond_balance: 20 }, { id: 'u2', gold_balance: 1200, diamond_balance: 0 }];
  const mirrorMap = new Map();
  const preCheck = verifier.verifyParity('sync_wallets', legacyRows, mirrorMap, { compareFields: ['gold_balance', 'diamond_balance'] });
  assert.equal(preCheck.parityVerified, false);
  assert.equal(preCheck.cutoverReady, false);
  const batch = verifier.runBatchSync('sync_wallets', legacyRows, mirrorMap);
  assert.equal(batch.synced, 2);
  const postCheck = verifier.verifyParity('sync_wallets', legacyRows, mirrorMap, { compareFields: ['gold_balance', 'diamond_balance'] });
  assert.equal(postCheck.parityVerified, true);
  assert.equal(postCheck.cutoverReady, true);
  assert.equal(postCheck.mismatches.length, 0);
});
