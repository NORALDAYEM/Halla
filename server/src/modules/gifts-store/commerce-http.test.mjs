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
    HALAA_SUPER_OWNER_USER:'',HALAA_SUPER_OWNER_PASS:''}});
  const ready=await Promise.race([once(child,'message'),once(child,'exit').then(([code])=>{throw new Error('Fixture exited '+code);})]);
  assert.equal(ready[0],'ready');
  async function call(route,{token='alice',body,key,headers={}}={}) {
    return new Promise((resolve,reject)=>{
      const req=http.request({socketPath,path:route,method:body?'POST':'GET',headers:{
        ...(token?{authorization:'Bearer '+token}:{}),...(key?{'Idempotency-Key':key}:{}),'content-type':'application/json',...headers
      }},res=>{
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
  const count=table=>db.prepare('SELECT count(*) AS n FROM '+table).get().n;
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
