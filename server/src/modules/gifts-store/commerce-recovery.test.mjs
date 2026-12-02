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
