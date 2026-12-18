import test from 'node:test';
import assert from 'node:assert/strict';
import { CANONICAL_CURRENCIES, FinancialLedgerService } from './modules/finance/ledger.service.mjs';
import { createHallaModularPlatform } from './platform/module-control-router.mjs';

function ledger() {
  let saved = null;
  return new FinancialLedgerService({
    storage: { load: () => saved, save: (value) => { saved = value; } },
  });
}

test('canonical wallet summary and gift catalog come from the financial ledger', () => {
  const service = ledger();
  service.entries.push(
    { accountId: 'u1', currency: 'COINS', entryType: 'CREDIT', amount: 100 },
    { accountId: 'u1', currency: 'DIAMONDS', entryType: 'CREDIT', amount: 7 },
  );
  assert.deepEqual(service.getWalletSummary('u1'), {
    userId: 'u1',
    source: 'financial-ledger',
    coins: 100,
    diamonds: 7,
    currencies: CANONICAL_CURRENCIES,
    wallet: { currency: 'COINS', balance: 100, diamonds: 7 },
  });
  assert.deepEqual(service.listGiftCatalog().map((gift) => [gift.id, gift.price]), [['rose', 10], ['crown', 100], ['falcon', 500]]);
});

test('modular wallet route requires identity and reads the canonical ledger', async () => {
  const service = ledger();
  service.entries.push({ accountId: 'u1', currency: 'COINS', entryType: 'CREDIT', amount: 42 });
  let status;
  let payload;
  const platform = createHallaModularPlatform({
    sendJson: (res, code, body) => { status = code; payload = body; },
    identity: async (req) => {
      if (!req.headers.authorization) throw Object.assign(new Error('login required'), { status: 401 });
      return { id: 'u1' };
    },
    ledgerService: service,
  });
  const url = new URL('http://localhost/api/v1/wallet/balance?userId=someone-else');
  await platform.handleRequest({ method: 'GET', headers: {} }, {}, url);
  assert.equal(status, 401);
  await platform.handleRequest({ method: 'GET', headers: { authorization: 'Bearer x' } }, {}, url);
  assert.equal(status, 200);
  assert.equal(payload.userId, 'u1');
  assert.equal(payload.coins, 42);
  assert.equal(payload.source, 'financial-ledger');
});

test('GOLD is an independent currency and is not merged into COINS', () => {
  assert.equal(CANONICAL_CURRENCIES.GOLD.independent, true);
  assert.equal(CANONICAL_CURRENCIES.GOLD.source, 'core-sqlite-wallets');
  assert.notEqual(CANONICAL_CURRENCIES.GOLD.code, CANONICAL_CURRENCIES.COINS.code);
});
