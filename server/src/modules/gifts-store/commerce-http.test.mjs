import test from 'node:test';
import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import crypto from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const fixture = fileURLToPath(new URL('./test-fixtures/commerce-server.mjs',import.meta.url));
async function start(dir) {
  const socketPath=process.platform==='win32'?'//./pipe/halla-'+crypto.randomUUID():path.join(dir,crypto.randomUUID()+'.sock');
  const child=fork(fixture,[socketPath],{silent:true,env:{...process.env,HALAA_DB:path.join(dir,'test.sqlite'),HALAA_DATA_DIR:dir,
    ZEGO_SERVER_SECRET:'0123456789abcdef0123456789abcdef',SUPABASE_URL:'https://test.invalid',SUPABASE_PUBLISHABLE_KEY:'fixture',
    HALAA_SUPER_OWNER_USER:'qa_root',HALAA_SUPER_OWNER_PASS:'Fixture-only-pass2026!'}});
  let diagnostics='';child.stderr.on('data',chunk=>{diagnostics=(diagnostics+chunk).slice(-2048);});
  const ready=await Promise.race([once(child,'message'),once(child,'exit').then(([code])=>{throw new Error('Fixture exited '+code+' '+diagnostics);})]);
  assert.equal(ready[0],'ready');
  async function call(route,{token='alice',body,key,headers={},dropResponse=false}={}) {
    return new Promise((resolve,reject)=>{
      const req=http.request({socketPath,path:route,method:body?'POST':'GET',headers:{
        ...(token?{authorization:'Bearer '+token}:{}),...(key?{'Idempotency-Key':key}:{}),'content-type':'application/json',...headers
      }},res=>{
        if (dropResponse) {res.destroy();resolve({lost:true});return;}
        let text='';res.setEncoding('utf8');res.on('data',c=>text+=c);
        res.on('end',()=>{try {resolve({status:res.statusCode,body:JSON.parse(text)});} catch(e){reject(e);}});
      });
      req.on('error',reject);req.end(body?JSON.stringify(body):undefined);
    });
  }
  return {call,stop:async()=>{const done=once(child,'exit');child.kill();await done;}};
}

test('two real HTTP routes share one funded account, replay, grant, XP, outbox and restart',async t=>{
  const dir=await mkdtemp(path.join(os.tmpdir(),'halla-commerce-'));
  const db=new DatabaseSync(path.join(dir,'test.sqlite'));
  db.exec('CREATE TABLE settings(key TEXT PRIMARY KEY,value TEXT NOT NULL)');
  const legacy={entries:[{id:'opening',accountId:'alice',currency:'COINS',entryType:'CREDIT',amount:100,reason:'synthetic opening balance'}],replays:[]};
  db.prepare('INSERT INTO settings VALUES(?,?)').run('finance:ledger',JSON.stringify(legacy));
  let app;
  t.after(async()=>{if(app)await app.stop();db.close();await rm(dir,{recursive:true,force:true});});
  app=await start(dir);
  for(const token of ['alice','bob','carol']) assert.equal((await app.call('/api/zego-token',{token,body:{room:'r1'}})).status,200);
  const key='fixture-cross-route-01';
  const room={room:'r1',recipientId:'bob',giftId:'rose',idempotencyKey:key};
  const store={roomId:'r1',receiverId:'bob',toUserId:'bob',giftId:'gift_rose',currency:'HALLA_COIN',quantity:1};
  const [first,second]=await Promise.all([app.call('/api/gifts',{body:room}),app.call('/api/v1/gifts/send',{key,body:store})]);
  for(const receipt of [first,second]) assert.equal(receipt.status,200,JSON.stringify(receipt.body));
  assert.equal(first.body.transactionGroup,second.body.transactionGroup);
  assert.equal(first.body.eventId,second.body.eventId);
  assert.deepEqual([first.body.idempotentReplay,second.body.idempotentReplay].sort(),[false,true]);
  const replay=await app.call('/api/v1/gifts/send',{key,body:store});
  assert.equal(replay.body.idempotentReplay,true);assert.equal(replay.body.recipientId,'bob');
  assert.equal((await app.call('/api/v1/gifts/send',{key,body:{...store,receiverId:'carol',toUserId:'carol'}})).body.code,'IDEMPOTENCY_CONFLICT');
  const invalid=[
    [{giftId:'rose'},'INVALID_RECIPIENT'],[{giftId:'rose',recipientId:'nobody'},'RECIPIENT_NOT_FOUND'],
    [{...store,toUserId:'carol'},'CONFLICTING_ALIASES'],[{...store,senderId:'carol'},'SENDER_MISMATCH'],
    [{...store,quantity:99},'INSUFFICIENT_BALANCE'],
  ];
  for(const [body,code] of invalid) assert.equal((await app.call('/api/v1/gifts/send',{key:'fixture-rejected',body})).body.code,code);
  assert.equal((await app.call('/api/v1/gifts/send',{token:null,key,body:store})).status,401);
  const count=table=>{const qdb=new DatabaseSync(path.join(dir,'test.sqlite'));qdb.exec('PRAGMA busy_timeout = 10000;');try{return qdb.prepare('SELECT count(*) AS n FROM '+table).get().n;}finally{qdb.close();}};
  assert.equal(count('gift_operations'),1);assert.equal(count('gift_events'),1);
  await app.stop();app=null;app=await start(dir);
  assert.equal((await app.call('/api/gifts',{body:room})).body.transactionId,first.body.transactionId);
  assert.equal((await app.call('/api/wallet')).body.coins,90);
  assert.equal((await app.call('/api/wallet',{token:'bob'})).body.diamonds,5);
  assert.equal((await app.call('/api/v1/gifts/inventory',{token:'bob'})).body.items[0].quantity,1);
  assert.deepEqual((await app.call('/api/v1/gifts/inventory',{token:'carol'})).body.items,[]);
  assert.equal((await app.call('/api/v1/levels/progress')).body.progress.xp,20);
  assert.equal((await app.call('/api/gifts?room=r1')).body.gifts[0].effect,'rose');
  const entries=JSON.parse(db.prepare("SELECT value FROM settings WHERE key='finance:ledger'").get().value).entries;
  assert.equal(entries.filter(e=>e.accountId==='alice' && e.entryType==='DEBIT').length,1);
  assert.ok(entries.some(e=>e.id==='opening'));
  for(let i=0;i<60 && count('gift_inbox')<2;i++) await new Promise(r=>setTimeout(r,50));
  const events=(await app.call('/api/v1/gifts/events',{token:'bob'})).body.events;
  assert.equal(events.length,1);assert.equal(events[0].eventId,first.body.eventId);
  assert.equal(db.prepare("SELECT count(*) AS n FROM gift_delivery WHERE state='delivered'").get().n,2);
  assert.equal((await app.call('/api/v1/gifts/purchase',{key:'fixture-purchase',body:{giftId:'rose'}})).body.status,'purchased');
  assert.equal((await app.call('/api/v1/gifts/activate',{key:'fixture-equip',body:{giftId:'rose',active:true}})).body.status,'activated');
  await app.stop();app=null;app=await start(dir);
  assert.equal((await app.call('/api/v1/gifts/inventory')).body.equipped[0].giftId,'rose');
  assert.equal((await app.call('/api/wallet')).body.coins,80);
  assert.equal((await app.call('/api/v1/levels/progress')).body.progress.xp,20);
});

test('lost HTTP response, room ownership, guest preview, admin rights and immutable asset revisions',async t=>{
  const dir=await mkdtemp(path.join(os.tmpdir(),'halla-policy-'));
  const app=await start(dir);
  t.after(async()=>{await app.stop();await rm(dir,{recursive:true,force:true});});
  const admin=await app.call('/api/v1/auth/admin/login',{token:null,body:{username:'qa_root',password:'Fixture-only-pass2026!'}});
  assert.equal(admin.status,200,JSON.stringify(admin.body));
  const adminToken=admin.body.accessToken;
  const health=await app.call('/api/v1/admin/commerce/health',{token:adminToken});
  assert.equal(health.status,200,JSON.stringify(health.body));
  assert.equal(health.body.data.source,'sqlite:gift_delivery');assert.ok(health.body.data.observedAt);
  assert.equal((await app.call('/api/v1/admin/commerce/health',{token:'alice'})).status,401);
  assert.equal((await app.call('/api/v1/auth/admin/step-up',{token:adminToken,body:{password:'Fixture-only-pass2026!'}})).status,200);
  const item={code:'car',name:'Test vehicle',price:0,diamonds:0,xpValue:0,slot:'vehicle',previousVersion:0};
  const credentials={token:adminToken,headers:{'x-admin-reason':'Synthetic catalogue review'}};
  assert.equal((await app.call('/api/v1/admin/commerce/catalog',{...credentials,body:item})).status,200);
  assert.equal((await app.call('/api/v1/admin/commerce/catalog',{...credentials,body:item})).status,409);
  assert.equal((await app.call('/api/v1/admin/commerce/catalog',{token:'bob',body:item})).status,401);
  for(const token of ['alice','bob']) await app.call('/api/zego-token',{token,body:{room:'r1'}});
  const body={roomId:'r1',recipientId:'bob',giftId:'car'};
  assert.equal((await app.call('/api/gifts',{body,key:'lost-real-http',dropResponse:true})).lost,true);
  assert.equal((await app.call('/api/v1/gifts/send',{key:'lost-real-http',body})).body.idempotentReplay,true);
  assert.equal((await app.call('/api/v1/gifts/inventory',{token:'bob'})).body.items[0].quantity,1);
  const guest={token:null,headers:{'x-guest-id':'preview'}};
  await app.call('/api/zego-token',{...guest,body:{room:'r1'}});
  assert.equal((await app.call('/api/gifts',{...guest,body:{...body,giftId:'rose'},key:'guest-preview'})).body.status,'guest_preview');
  assert.equal((await app.call('/api/wallet',{token:'bob'})).body.diamonds,0);
  assert.equal((await app.call('/api/v1/gifts/inventory',{token:'bob'})).body.items.length,1);
  const settings={room:'r1',allowGuestGifts:false};
  assert.equal((await app.call('/api/rooms/config',{token:'alice',body:settings})).status,403);
  assert.equal((await app.call('/api/rooms/config',{token:'owner',body:settings})).status,200);
  assert.equal((await app.call('/api/gifts',{...guest,body,key:'guest-blocked'})).status,403);
  assert.equal((await app.call('/api/v1/gifts/activate',{token:'carol',body:{giftId:'car',active:true},key:'not-owned'})).body.code,'ITEM_NOT_OWNED');
  const room=(await app.call('/api/rooms',{body:{title:'اختبار',category:'دردشة'}})).body.id;
  const mod='/api/v1/voice-rooms/'+room+'/moderators';
  const grant={targetUserId:'bob',canManageMics:true,canManageChat:false};
  assert.equal((await app.call(mod,{token:'carol',body:{...grant,role:'owner',actorId:'alice'}})).status,403);
  assert.equal((await app.call(mod,{token:'alice',body:grant})).status,200);
  assert.equal((await app.call(mod,{token:'bob',body:{targetUserId:'carol'}})).status,403);
  assert.equal((await app.call('/api/v1/voice-rooms/private-messages',{token:null,body:{userId:'alice',toUserId:'bob',text:'x'}})).status,401);
  const pm=await app.call('/api/v1/voice-rooms/private-messages',{token:'bob',body:{userId:'alice',toUserId:'carol',text:'hello'}});
  assert.equal(pm.body.message.fromId,'bob');
  assert.equal((await app.call('/api/v1/admin/robot/telemetry',{token:adminToken})).status,503);
});

test('two server processes sharing SQLite serialize the same key and competing debits',async t=>{
  const dir=await mkdtemp(path.join(os.tmpdir(),'halla-two-writers-'));
  const db=new DatabaseSync(path.join(dir,'test.sqlite'));
  db.exec('CREATE TABLE settings(key TEXT PRIMARY KEY,value TEXT NOT NULL)');
  db.prepare('INSERT INTO settings VALUES(?,?)').run('finance:ledger',JSON.stringify({
    entries:[{accountId:'alice',entryType:'CREDIT',currency:'COINS',amount:20}],replays:[]}));
  const apps=[];
  t.after(async()=>{for(const app of apps) await app.stop();db.close();await rm(dir,{recursive:true,force:true});});
  apps.push(await start(dir));apps.push(await start(dir));
  for(const token of ['alice','bob']) await apps[0].call('/api/zego-token',{token,body:{room:'r1'}});
  const body={roomId:'r1',giftId:'rose',recipientId:'bob'};
  const submit=(i,key)=>apps[i].call(i===0?'/api/gifts':'/api/v1/gifts/send',{key,body});
  const [one,two]=await Promise.all([submit(0,'same-business-key'),submit(1,'same-business-key')]);
  assert.equal(one.status,200);assert.equal(two.status,200);
  assert.equal(one.body.transactionId,two.body.transactionId);
  const competing=await Promise.all([submit(0,'new-intent-one'),submit(1,'new-intent-two')]);
  assert.deepEqual(competing.map(r=>r.status).sort(),[200,409]);
  assert.equal(competing.find(r=>r.status===409).body.code,'INSUFFICIENT_BALANCE');
  assert.equal((await apps[0].call('/api/wallet')).body.coins,0);
  assert.equal((await apps[1].call('/api/v1/gifts/inventory',{token:'bob'})).body.items[0].quantity,2);
  assert.equal((await apps[0].call('/api/v1/levels/progress')).body.progress.xp,40);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM gift_events').get().n,2);
});
