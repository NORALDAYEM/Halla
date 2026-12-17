import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {spawn} from 'node:child_process';
import {once} from 'node:events';

test('room and advert permissions are enforced by the server', async t=>{
  const accountUserId='123e4567-e89b-12d3-a456-426614174001';
  const recoverCalls=[];
  const auth=createServer(async (req,res)=>{
    const requestUrl=new URL(req.url,'http://auth.local');
    if(req.method==='POST'&&requestUrl.pathname==='/auth/v1/recover'){
      let raw='';for await(const chunk of req)raw+=chunk;
      recoverCalls.push({query:Object.fromEntries(requestUrl.searchParams),body:JSON.parse(raw||'{}'),apikey:req.headers.apikey});
      res.setHeader('content-type','application/json');return res.end('{}');
    }
    if(req.method==='POST'&&requestUrl.pathname==='/auth/v1/admin/users'){
      let raw='';for await(const chunk of req)raw+=chunk;const b=JSON.parse(raw||'{}');
      res.setHeader('content-type','application/json');
      if(req.headers.apikey!=='service-test'||b.email!=='new_user@users.halla.invalid'||b.email_confirm!==true){res.writeHead(400);return res.end('{}');}
      return res.end(JSON.stringify({id:'123e4567-e89b-12d3-a456-426614174002',email:b.email,email_confirmed_at:'today'}));
    }
    if(req.method==='POST'&&requestUrl.pathname==='/auth/v1/token'){
      let raw='';for await(const chunk of req)raw+=chunk;
      const credentials=JSON.parse(raw||'{}');
      res.setHeader('content-type','application/json');
      if(credentials.password==='Unconfirmed123!'){
        res.writeHead(400);return res.end(JSON.stringify({code:'email_not_confirmed',message:'Email not confirmed'}));
      }
      if(!((credentials.email==='nora@example.com'||credentials.email==='new_user@users.halla.invalid')&&credentials.password==='Password123!')){
        res.writeHead(400);return res.end(JSON.stringify({message:'Invalid login credentials'}));
      }
      return res.end(JSON.stringify({access_token:'username-login-access',refresh_token:'username-login-refresh',user:{id:accountUserId,email:'nora@example.com',email_confirmed_at:'today'}}));
    }
    const id=req.headers.authorization?.slice(7);
    if(!['host','guest','admin','uuiduser','account-seed','username-login-access','google-user','phone-user'].includes(id)){res.writeHead(401);return res.end();}
    res.setHeader('content-type','application/json');
    const userId=id==='uuiduser'?'123e4567-e89b-12d3-a456-426614174000':id==='account-seed'||id==='username-login-access'?accountUserId:id;
    const email=userId===accountUserId?'nora@example.com':null;
    if(id==='google-user')return res.end(JSON.stringify({id:'google-user-id',email:'g@example.com',email_confirmed_at:'today',app_metadata:{provider:'google'},identities:[{provider:'google',id:'g-sub-1',identity_data:{sub:'g-sub-1',email:'g@example.com'}}],user_metadata:{}}));
    if(id==='phone-user')return res.end(JSON.stringify({id:'phone-user-id',email:null,email_confirmed_at:null,phone:'966500000007',phone_confirmed_at:'today',app_metadata:{provider:'phone'},identities:[{provider:'phone',id:'phone-identity-1',identity_data:{sub:'phone-identity-1',phone:'966500000007'}}],user_metadata:{}}));
    res.end(JSON.stringify({id:userId,email,email_confirmed_at:'today',app_metadata:{halaa_admin:id==='admin',halaa_super_admin:id==='admin'},user_metadata:{nickname:'أحمد الحاج',username:userId===accountUserId?'nora_user':undefined}}));
  }).listen(0,'127.0.0.1');
  await once(auth,'listening');t.after(()=>auth.close());
  const port=31872, base='http://127.0.0.1:'+port;
  const proc=spawn(process.execPath,['app.mjs'],{env:{...process.env,PORT:String(port),ZEGO_SERVER_SECRET:'0123456789abcdef0123456789abcdef',HALAA_DB:':memory:',SUPABASE_URL:'http://127.0.0.1:'+auth.address().port,SUPABASE_PUBLISHABLE_KEY:'test',SUPABASE_SERVICE_ROLE_KEY:'service-test',HALAA_RECOVERY_DELIVERY_URL:'',HALAA_RECOVERY_DELIVERY_TOKEN:'',LIVEKIT_URL:'wss://localhost',LIVEKIT_API_KEY:'test',LIVEKIT_API_SECRET:'test-secret-used-only-for-unit-tests'}});
  t.after(()=>proc.kill());
  let logs='';proc.stderr.on('data',c=>logs+=c);
  for(let i=0;i<60;i++){if(proc.exitCode!==null)assert.fail(logs);try{await fetch(base+'/api/config');break;}catch{await new Promise(r=>setTimeout(r,100));}}
  const post=(path,id,data)=>fetch(base+'/api/'+path,{method:'POST',headers:{authorization:'Bearer '+id,'content-type':'application/json'},body:JSON.stringify(data)});
  const seededAccount=await post('users','account-seed',{username:'nora_user',display_name:'Nora'});
  assert.equal(seededAccount.status,200);
  assert.equal((await post('auth/username-login','unused',{identifier:'nora_user',password:'Unconfirmed123!'})).status,403);
  assert.equal((await post('auth/username-login','unused',{identifier:'nora_user',password:'WrongPass123!'})).status,401);
  const usernameLogin=await post('auth/username-login','unused',{identifier:'@NORA_USER',password:'Password123!'});
  assert.equal(usernameLogin.status,200);
  const usernameSession=await usernameLogin.json();
  assert.equal(usernameSession.userId,accountUserId);
  assert.equal(usernameSession.supabaseRefreshToken,'username-login-refresh');
  const registered=await post('auth/username-register','unused',{username:'New_User',password:'Password123!'});
  assert.equal(registered.status,201);assert.equal((await registered.json()).username,'new_user');
  assert.equal((await post('auth/username-register','unused',{username:'new_user',password:'Password123!'})).status,409);
  assert.equal((await post('auth/unified-login','unused',{provider:'email',identifier:'nora@example.com',password:'Password123!'})).status,403);
  const recovery=await post('auth/recovery/request','unused',{channel:'email',target:'nora@example.com'});
  assert.equal(recovery.status,403);const recoveryBody=await recovery.json();assert.match(recoveryBody.error,/متوقفة مؤقتاً/);
  const recoveryUnknown=await post('auth/recovery/request','unused',{channel:'email',target:'ghost@example.com'});
  assert.equal(recoveryUnknown.status,403);assert.deepEqual(recoverCalls,[]);
  const recoverySms=await post('auth/recovery/request','unused',{channel:'sms',target:'+966500000001'});
  assert.equal(recoverySms.status,403);
  for(let i=0;i<4;i++)assert.equal((await post('auth/username-login','unused',{identifier:'nora_user',password:'WrongPass123!'})).status,401);
  assert.equal((await post('auth/username-login','unused',{identifier:'nora_user',password:'WrongPass123!'})).status,429);
  assert.equal((await post('auth/username-login','unused',{identifier:'nora_user',password:'Password123!'})).status,429);
  const noToken=(path,data)=>fetch(base+'/api/'+path,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(data)});
  // Google/phone unified login by identifier alone must never mint a session,
  // and client-claimed isVerified/verifiedProof/userId are ignored.
  assert.equal((await noToken('auth/unified-login',{provider:'google',providerUid:'g-sub-1'})).status,401);
  assert.equal((await noToken('auth/unified-login',{provider:'phone',identifier:'+966500000007'})).status,403);
  assert.equal((await post('auth/unified-login','host',{provider:'google',providerUid:'g-sub-1',isVerified:true,verifiedProof:{userId:'google-user-id',provider:'google',providerUid:'g-sub-1'}})).status,403);
  assert.equal((await post('auth/session/sync','host',{provider:'google',providerUid:'g-sub-1',isVerified:true,userId:'google-user-id'})).status,403);
  assert.equal((await post('auth/session/sync','google-user',{provider:'google',providerUid:'someone-else',isVerified:true})).status,403);
  const synced=await post('auth/session/sync','google-user',{provider:'google',isVerified:false});
  assert.equal(synced.status,200);
  const syncedBody=await synced.json();
  assert.equal(syncedBody.userId,'google-user-id');assert.equal(syncedBody.providerUid,'g-sub-1');assert.equal(syncedBody.isVerified,true);
  const googleLogin=await post('auth/unified-login','google-user',{provider:'google'});
  assert.equal(googleLogin.status,200);assert.equal((await googleLogin.json()).userId,'google-user-id');
  const phoneLogin=await post('auth/unified-login','phone-user',{provider:'phone',identifier:'+966500000007'});
  assert.equal(phoneLogin.status,403);
  assert.equal((await post('auth/unified-login','phone-user',{provider:'phone',identifier:'+966500000099'})).status,403);
  const forgedGuest=await fetch(base+'/api/zego-token',{method:'POST',headers:{'content-type':'application/json','x-guest-id':'guest_forged'},body:JSON.stringify({room:'r1'})});
  assert.equal(forgedGuest.status,401);
  const guestSession=await (await fetch(base+'/api/guest-session',{method:'POST',headers:{'content-type':'application/json'},body:'{}'})).json();
  assert.match(guestSession.guestId,/^guest_[a-f0-9]{32}$/);
  const guestHeaders={'content-type':'application/json','x-guest-id':guestSession.guestId,'x-guest-token':guestSession.guestToken};
  const signedGuest=await (await fetch(base+'/api/zego-token',{method:'POST',headers:guestHeaders,body:JSON.stringify({room:'r1'})})).json();
  assert.equal(signedGuest.userID,guestSession.guestId);
  assert.equal(signedGuest.role,'listener');
  assert.equal(signedGuest.canPublish,true);assert.equal((await fetch(base+'/api/seat',{method:'POST',headers:guestHeaders,body:JSON.stringify({room:'r1',action:'take',index:1})})).status,200);assert.equal((await fetch(base+'/api/seat',{method:'POST',headers:guestHeaders,body:JSON.stringify({room:'r1',action:'release'})})).status,200);
  const health=await (await fetch(base+'/health')).json();
  assert.equal(health.ok,true);assert.equal(health.voice.configured,true);
  assert.equal((await fetch(base+'/api/zego/token?userID=admin&role=Host')).status,405);
  assert.equal((await post('zego/token','bad',{room:'r1'})).status,401);
  assert.equal((await post('zego/token','guest',{room:'r1',role:'Host'})).status,200);
  assert.equal((await post('voice','bad',{room:'r1'})).status,401);
  assert.equal((await post('zego-token','bad',{room:'r1'})).status,401);
  assert.equal((await post('zego-token','guest',{room:'unknown'})).status,404);
  const zego=await (await post('zego-token','guest',{room:'r1',userID:'admin'})).json();
  assert.equal(zego.userID,'guest');assert.equal(zego.role,'listener');assert.equal(zego.roomID,'halaa_r1');
  assert.equal(zego.providerUserID,'guest');assert.equal(zego.providerRoomID,'halaa199_r1');
  assert.ok(zego.token.startsWith('04'));
  assert.equal(zego.appID,828861219);
  const bytes=Buffer.from(zego.token.slice(2),'base64');
  const ivLength=bytes.readUInt16BE(8),iv=bytes.subarray(10,10+ivLength);
  const crypto=await import('node:crypto');
  const decipher=crypto.createDecipheriv('aes-256-cbc',Buffer.from('0123456789abcdef0123456789abcdef'),iv);
  const decrypted=JSON.parse(Buffer.concat([decipher.update(bytes.subarray(12+ivLength)),decipher.final()]));
  assert.equal(decrypted.user_id,'guest');
  assert.deepEqual(JSON.parse(decrypted.payload).privilege,{'1':1,'2':1});
  assert.equal(decrypted.expire-decrypted.ctime,900);
  const uuidSession=await (await post('zego-token','uuiduser',{room:'r1'})).json();
  assert.equal(uuidSession.userID,'123e4567-e89b-12d3-a456-426614174000');
  assert.equal(uuidSession.providerUserID,'123e4567e89b12d3a456426614174000');
  assert.equal(uuidSession.providerRoomID,'halaa199_r1');
  assert.equal(uuidSession.providerUserName,'ahmd_alhaj');
  const uuidBytes=Buffer.from(uuidSession.token.slice(2),'base64');
  const uuidIvLength=uuidBytes.readUInt16BE(8),uuidIv=uuidBytes.subarray(10,10+uuidIvLength);
  const uuidDecipher=crypto.createDecipheriv('aes-256-cbc',Buffer.from('0123456789abcdef0123456789abcdef'),uuidIv);
  const uuidToken=JSON.parse(Buffer.concat([uuidDecipher.update(uuidBytes.subarray(12+uuidIvLength)),uuidDecipher.final()]));
  assert.equal(uuidToken.user_id,uuidSession.providerUserID);
  assert.equal(JSON.parse(uuidToken.payload).room_id,uuidSession.providerRoomID);
  assert.equal((await post('seat','guest',{room:'r1',action:'take',index:0})).status,403);
  assert.equal((await post('seat','guest',{room:'r1',action:'take',index:1})).status,200);
  assert.equal((await post('seat','host',{room:'r1',action:'take',index:1})).status,409);
  const speaker=await (await post('zego-token','guest',{room:'r1'})).json();assert.equal(speaker.role,'speaker');
  assert.equal((await post('seat','guest',{room:'r1',action:'release'})).status,200);
  assert.equal((await (await post('zego-token','guest',{room:'r1'})).json()).role,'listener');
  assert.equal((await post('gifts','guest',{room:'r1',recipientId:'host',giftId:'rose',idempotencyKey:'request_1'})).status,404);
  const created=await post('rooms','host',{title:'غرفة اختبار',category:'شعر'});assert.equal(created.status,201);
  const {id:room}=await created.json();
  for(const [id,role,canPublish] of [['host','owner',true],['guest','listener',false]]){
    const result=await post('voice',id,{room});assert.equal(result.status,200);
    const payload=await result.json();assert.equal(payload.role,role);
    const jwt=JSON.parse(Buffer.from(payload.token.split('.')[1],'base64url'));assert.equal(jwt.video.canPublish,canPublish);assert.equal(jwt.video.room,'halaa-'+room);
  }
  assert.equal((await post('moderate','guest',{room,target:'host',action:'remove'})).status,403);
  assert.equal((await post('ad','guest',{})).status,403);
  const ad={enabled:true,title:'هلاا',badge:'جديد',subtitle:'غرف',cta:'دخول',imageIndex:0,motion:'fade',effect:'gold',start:20,end:10};
  assert.equal((await post('ad','admin',ad)).status,400);ad.end=30;
  assert.equal((await post('ad','admin',ad)).status,200);
  const config=await (await fetch(base+'/api/config')).json();assert.deepEqual(config.ad,ad);assert.equal(config.rooms[0].id,room);
});
