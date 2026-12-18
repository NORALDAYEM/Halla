import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {mkdtempSync,writeFileSync,readFileSync,rmSync} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {GiftCommerce} from './gift-commerce.mjs';
import {SqliteGiftRepository} from './sqlite-gift-repository.mjs';
import {FinancialLedgerService} from '../finance/ledger.service.mjs';
import {CommerceDelivery} from '../../platform/sqlite-commerce-delivery.mjs';
import {HallaEventBus} from '../../platform/event-bus.mjs';
import {rehearse} from '../../../scripts/rehearse-gift-migration.mjs';
import { HallaFinancialOutboxEngine } from '../../platform/financial-outbox.mjs';
import { HallaModuleRegistry } from '../../platform/module-registry.mjs';
import { HallaGiftsStoreService } from './gifts-store.service.mjs';
function files(t) {
  const dir=mkdtempSync(path.join(os.tmpdir(),'halla-recovery-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  return name=>path.join(dir,name);
}
function prepare(file) {
  const db=new DatabaseSync(file);
  db.exec('CREATE TABLE settings(key TEXT PRIMARY KEY,value TEXT NOT NULL)');
  const entries=[{id:'opening',accountId:'alice',currency:'COINS',entryType:'CREDIT',amount:1000}];
  const old={senderId:'alice',recipientId:'bob',roomId:'r1',giftId:'rose',effect:'rose',transactionGroup:'before-upgrade',createdAt:'2026-01-01'};
  db.prepare('INSERT INTO settings VALUES(?,?)').run('finance:ledger',JSON.stringify({entries,replays:[['gift:alice:legacy-01',old]]}));
  db.close();
}
function open(file,idrive) {
  const db=new DatabaseSync(file), repo=new SqliteGiftRepository({db,idrive});
  const read=key=>JSON.parse(db.prepare('SELECT value FROM settings WHERE key=?').get(key)?.value??'null');
  const ledger=new FinancialLedgerService({storage:{load:()=>read('finance:ledger'),save:v=>db.prepare("UPDATE settings SET value=? WHERE key='finance:ledger'").run(JSON.stringify(v))}});
  return {db,repo,service:new GiftCommerce({repository:repo,ledger,read,policy:()=>false})};
}
const send=(service,key='send-recovery',extra={})=>service.execute({user:{id:'alice'},operation:'send',keyHeader:key,body:{room:'r1',giftId:'rose',recipientId:'bob',...extra}});

test('post-commit stop, consumer failure, durable DLQ, replay and atomic projections',t=>{
  return (async()=>{
    const file=files(t)('recovery.sqlite');prepare(file);
    let app=open(file);
    const receipt=send(app.service);
    app.db.close(); // The process left no in-memory event queued for delivery.
    app=open(file);
    let now=1000;
    const broken=new CommerceDelivery({repository:app.repo,eventBus:new HallaEventBus(),now:()=>now,maxAttempts:2,consumers:{
      account_inbox:event=>{
        app.db.prepare('INSERT INTO gift_inbox VALUES(?,?)').run('bob',event.eventId);
        throw new Error('Consumer down after writing projection');
      },
      usage_stats:event=>app.db.prepare('INSERT INTO gift_usage VALUES(?,?,?)').run('rose',event.payload.status,1),
    }});
    await broken.drain();
    assert.equal(app.db.prepare('SELECT count(*) AS n FROM gift_inbox').get().n,0);
    assert.equal(app.db.prepare("SELECT state FROM gift_delivery WHERE consumer='account_inbox'").get().state,'retry');
    await broken.drain();
    assert.equal(app.db.prepare("SELECT attempts FROM gift_delivery WHERE consumer='account_inbox'").get().attempts,1);
    now+=10000;await broken.drain();app.db.close();
    app=open(file);
    const good=new CommerceDelivery({repository:app.repo,eventBus:new HallaEventBus(),now:()=>now});
    assert.equal(good.health().deliveries.find(r=>r.state==='dead').count,1);
    assert.equal(good.replay(receipt.eventId,'account_inbox').requeued,1);
    await good.drain();await good.drain();
    assert.equal(app.db.prepare('SELECT count(*) AS n FROM gift_inbox').get().n,2);
    assert.equal(app.db.prepare('SELECT count FROM gift_usage').get().count,1);
    assert.equal(app.repo.progress('alice').xp,20);
    assert.equal(app.repo.inventory('bob').items[0].quantity,1);
    assert.equal(app.service.wallet('alice').balance,990);
    assert.equal(app.db.prepare("SELECT count(*) AS n FROM gift_audit WHERE action LIKE 'delivered:%'").get().n,2);
    app.db.close();
  })();
});

test('catalog versions, asset read-back, resume after restart and one level reward',async t=>{
  const file=files(t), location=file('assets.sqlite');prepare(location);
  let corrupt=true;
  const object=file('object.bin');
  const idrive={getIdriveConfig:()=>({bucket:'test-only'}),isIdriveConfigured:()=>true,
    uploadToIdrive:async({body})=>writeFileSync(object,body),
    getFromIdrive:async()=>({body:corrupt?Buffer.from('wrong'):readFileSync(object)})};
  let app=open(location,idrive);
  const stage=await app.repo.stageAsset({filename:'rose.json',contentType:'application/json',dataBase64:Buffer.from('{"v":1}').toString('base64')});
  const item={code:'badge2',name:'Level badge',price:10,xpValue:0,diamonds:0,slot:'badge',previousVersion:0,assetId:stage.assetId};
  assert.equal(stage.state,'pending');
  assert.throws(()=>app.repo.updateCatalog(item),{code:'ASSET_UNVERIFIED'});
  await assert.rejects(app.repo.readAsset(stage.assetId),{code:'ASSET_NOT_FOUND'});
  app.db.close();corrupt=false;app=open(location,idrive);
  assert.equal((await app.repo.resumeAsset(stage.assetId)).state,'verified');
  assert.equal((await app.repo.readAsset(stage.assetId)).body.toString(),'{"v":1}');
  app.repo.updateCatalog(item);
  assert.equal(app.repo.updateCatalog({...item,previousVersion:1,price:12}).assetVersion,2);
  app.repo.setRule({id:'level-2',minLevel:2,rewardCode:'badge2'});
  send(app.service,'reach-two',{quantity:20});
  send(app.service,'reach-two',{quantity:20});
  send(app.service,'still-two');
  assert.equal(app.repo.inventory('alice').items.find(i=>i.giftId==='badge2').quantity,1);
  app.db.close();app=open(location,idrive);
  assert.equal(app.repo.catalog().find(g=>g.code==='badge2').assetVersion,2);
  assert.equal(app.db.prepare('SELECT count(*) AS n FROM gift_rule_grants').get().n,1);
  app.db.close();
});

test('migration copies and restores legacy ledger, immutable gift history and reviewed store snapshot',t=>{
  const file=files(t),source=file('old.sqlite'),candidate=file('new.sqlite'),archive=file('store.json');
  prepare(source);const before=readFileSync(source);
  writeFileSync(archive,JSON.stringify({archiveId:'fixture-close',accounts:[
    {userId:'alice',currency:'HALLA_COIN',balance:77,xp:8,reviewed:true},
    {userId:'bob',currency:'HALLA_COIN',balance:4,xp:0,reviewed:true}],
    transactions:[{id:'store1',userId:'alice',targetUserId:'bob',amount:-10}],gifts:[{id:'oldgift',senderId:'alice',recipientId:'bob'}]}));
  assert.equal(rehearse(source,candidate,archive).integrity,'ok');
  assert.throws(()=>rehearse(source,source));
  const app=open(candidate);
  assert.equal(app.service.wallet('alice').balance,1077);
  assert.equal(app.repo.progress('alice').xp,8);
  assert.equal(send(app.service,'legacy-01').transactionGroup,'before-upgrade');
  assert.equal(app.service.roomHistory('r1')[0].transactionGroup,'before-upgrade');
  assert.ok(app.service.history('alice').some(t=>t.id==='store1'));
  assert.equal(app.db.prepare('SELECT count(*) AS n FROM gift_events').get().n,0);
  app.db.close();
  rehearse(candidate,file('repeat.sqlite'),archive);
  const repeat=open(file('repeat.sqlite'));assert.equal(repeat.service.wallet('alice').balance,1077);repeat.db.close();
  const restore=new DatabaseSync(source,{readOnly:true});
  assert.ok(!restore.prepare("SELECT 1 FROM sqlite_master WHERE name='gift_inventory'").get());
  assert.equal(JSON.parse(restore.prepare("SELECT value FROM settings WHERE key='finance:ledger'").get().value).entries[0].amount,1000);
  restore.close();assert.deepEqual(readFileSync(source),before);
});
test('HallaGiftsStoreService persists state and DynamicRulesEngine db across restart', async (t) => {
  const file = files(t);
  const location = file('gifts-store.sqlite');
  let debitCount = 0;
  const communicationEngine = {
    async invoke({ contractName }) {
      if (contractName === 'debit') debitCount += 1;
      return { ok: true };
    },
  };
  const db = new DatabaseSync(location);
  const service = new HallaGiftsStoreService({ db, communicationEngine });
  assert.equal(service.rulesEngine.db, db);
  const fx = service.createEffect({
    code: 'fx_rose',
    name: 'Rose',
    priceCoins: 100,
    isActive: true,
    isPurchasable: true,
    currencyType: 'coins',
  });
  service.rulesEngine.createRule({
    code: 'rule_vip',
    name: 'VIP Rule',
    trigger_event: 'user.level_up',
    conditions: {},
    actions: [],
  });
  await service.buyEffect({ userId: 'u1', effectId: fx.id, quantity: 1, idempotencyKey: 'buy-1' });
  assert.equal(debitCount, 1);
  db.close();

  const db2 = new DatabaseSync(location);
  const service2 = new HallaGiftsStoreService({ db: db2, communicationEngine });
  assert.equal(service2.getEffect(fx.id).code, 'fx_rose');
  assert.ok(service2.getDynamicInventory('u1').some((i) => i.effectId === fx.id && i.quantity === 1));
  assert.ok(service2.rulesEngine.listRules().some((r) => r.code === 'rule_vip'));
  const replay = await service2.buyEffect({ userId: 'u1', effectId: fx.id, quantity: 1, idempotencyKey: 'buy-1' });
  assert.equal(replay.idempotentReplay, true);
  assert.equal(debitCount, 1);
  db2.close();

  assert.throws(() => new HallaGiftsStoreService({ strictPersistence: true }), { code: 'PERSISTENT_STORE_REQUIRED' });
});

test('HallaGiftsStoreService prevents concurrent double debit with same idempotencyKey', async () => {
  const db = new DatabaseSync(':memory:');
  let debitCount = 0;
  const communicationEngine = {
    async invoke({ contractName }) {
      if (contractName === 'debit') {
        debitCount += 1;
        await new Promise((r) => setTimeout(r, 25));
      }
      return { ok: true };
    },
  };
  const service = new HallaGiftsStoreService({ db, communicationEngine });
  const fx = service.createEffect({
    code: 'fx_star',
    name: 'Star',
    priceCoins: 50,
    isActive: true,
    isPurchasable: true,
    currencyType: 'coins',
  });
  const results = await Promise.allSettled([
    service.buyEffect({ userId: 'u2', effectId: fx.id, quantity: 1, idempotencyKey: 'same-key' }),
    service.buyEffect({ userId: 'u2', effectId: fx.id, quantity: 1, idempotencyKey: 'same-key' }),
  ]);
  assert.equal(debitCount, 1);
  const fulfilled = results.filter((r) => r.status === 'fulfilled');
  const rejected = results.filter((r) => r.status === 'rejected');
  assert.equal(fulfilled.length, 1);
  assert.equal(rejected.length, 1);
  assert.equal(rejected[0].reason?.code, 'IDEMPOTENCY_IN_PROGRESS');
  db.close();
});
test('FinancialOutbox recovers DLQ events without double debit and updates ModuleRegistry runtime health', async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'halla-outbox-dlq-'));
const db = new DatabaseSync(path.join(dir, 'outbox.sqlite'));
db.exec('PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 10000;');
try {
const outbox = new HallaFinancialOutboxEngine({ maxRetries: 2, baseBackoffMs: 0 });
const moduleRegistry = new HallaModuleRegistry();
outbox.executeAtomic({
idempotencyKey: 'dlq-recover-1',
fingerprintPayload: { amount: 150, currency: 'COINS' },
ledgerPairs: [{ debitAccount: 'wallet:alice', creditAccount: 'platform:escrow', amount: 150, currency: 'COINS', reason: 'gift_purchase' }],
outboxEvent: { type: 'gifts.purchased', payload: { orderId: 'ord-1', amount: 150 }, idempotencyKey: 'dlq-recover-1' },
});
let nowMs = Date.now();
  for (let i = 0; i < 10 && outbox.getSnapshot().deadLetterCount === 0; i += 1) {
nowMs += 60_000;
    await outbox.dispatchOutbox({
handler: async () => { throw new Error('downstream_unavailable'); },
nowMs,
});
}
const dlqSnapshot = outbox.getSnapshot();
assert.equal(dlqSnapshot.deadLetterCount, 1);
moduleRegistry.syncRuntimeHealth({ dbConnected: true, outboxSnapshot: dlqSnapshot });
assert.equal(moduleRegistry.getModuleControlCenterSnapshot().runtimeHealth.outbox.deadLetterCount, 1);
let deliveredCount = 0;
const replayResult = await outbox.replayDeadLetterQueue({
handler: async () => { deliveredCount += 1; },
});
assert.equal(replayResult.replayed, 1);
assert.equal(replayResult.remaining, 0);
assert.equal(deliveredCount, 1);
const recoveredSnapshot = outbox.getSnapshot();
assert.equal(recoveredSnapshot.ledgerZeroSumValid, true);
assert.equal(outbox.getLedgerBalance('wallet:alice', 'COINS'), -150);
assert.equal(outbox.getLedgerBalance('platform:escrow', 'COINS'), 150);
assert.equal(recoveredSnapshot.deadLetterCount, 0);
moduleRegistry.syncRuntimeHealth({ dbConnected: true, outboxSnapshot: recoveredSnapshot });
assert.equal(moduleRegistry.getModuleControlCenterSnapshot().runtimeHealth.outbox.deadLetterCount, 0);
} finally {
db.close();
rmSync(dir, { recursive: true, force: true });
}
});
test('HallaGiftsStoreService links effect assets to IDrive e2 storage and persists across restart', async () => {
const dir = mkdtempSync(path.join(os.tmpdir(), 'halla-idrive-effect-'));
const dbPath = path.join(dir, 'gifts.sqlite');
let db1 = new DatabaseSync(dbPath);
db1.exec('PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 10000;');
let db2 = null;
try {
const uploadedObjects = new Map();
const endpoint = 'https://' + 'idrive-e2.local';
const idrive = {
isIdriveConfigured: () => true,
getIdriveConfig: () => ({ bucket: 'halla-effects-bucket', endpoint }),
uploadToIdrive: async ({ key, body, contentType }) => {
uploadedObjects.set(key, { body, contentType });
return { key, bucket: 'halla-effects-bucket' };
},
getFromIdrive: async ({ key }) => uploadedObjects.get(key) || null,
};
const service1 = new HallaGiftsStoreService({ db: db1, idrive });
const fx = service1.createEffect({
code: 'fx_idrive_1',
name: 'IDrive Effect',
priceCoins: 100,
isActive: true,
isPurchasable: true,
currencyType: 'coins',
});
const uploadResult = await service1.uploadAsset({
filename: 'sparkle.svga',
contentType: 'application/octet-stream',
dataBase64: Buffer.from('svga-binary-payload').toString('base64'),
uploadedBy: 'admin-1',
effectId: fx.id,
});
const persisted1 = service1.getEffect(fx.id);
const expectedKey = uploadResult?.asset?.storageKey || uploadResult?.storageKey || persisted1.storageKey;
assert.ok(expectedKey);
assert.equal(persisted1.storageKey, expectedKey);
assert.equal(persisted1.storageBucket, 'halla-effects-bucket');
assert.equal(persisted1.cdnUrl, `${endpoint}/halla-effects-bucket/${expectedKey}`);
assert.ok(uploadedObjects.has(expectedKey));
db1.close();
db1 = null;
db2 = new DatabaseSync(dbPath);
db2.exec('PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 10000;');
const service2 = new HallaGiftsStoreService({ db: db2, idrive });
const persisted2 = service2.getEffect(fx.id);
assert.equal(persisted2.storageKey, expectedKey);
assert.equal(persisted2.storageBucket, 'halla-effects-bucket');
assert.equal(persisted2.cdnUrl, `${endpoint}/halla-effects-bucket/${expectedKey}`);
} finally {
if (db1) db1.close();
if (db2) db2.close();
rmSync(dir, { recursive: true, force: true });
}
});

test('seat gift recipient provider id credits the real member account',t=>{
  const file=files(t)('provider-recipient.sqlite');prepare(file);
  const app=open(file);
  const uuid='123e4567-e89b-12d3-a456-426614174000';
  app.db.prepare('INSERT INTO settings VALUES(?,?)').run('member:'+uuid,JSON.stringify({id:uuid}));
  const receipt=send(app.service,'provider-recipient-01',{giftId:'falcon',recipientId:uuid.replaceAll('-','')});
  assert.equal(receipt.recipientId,uuid);
  assert.equal(app.service.wallet(uuid).diamonds,250);
  assert.equal(app.repo.inventory(uuid).items[0].quantity,1);
  app.db.close();
});
