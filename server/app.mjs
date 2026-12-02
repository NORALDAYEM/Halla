import { SqliteGiftRepository, commerceError } from './src/modules/gifts-store/sqlite-gift-repository.mjs';
import crypto from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { DatabaseSync } from 'node:sqlite';
import { AccessToken, RoomServiceClient, TrackSource } from 'livekit-server-sdk';
import { createCentralAdminSystem } from './src/central-admin-router.mjs';
import { initUsersDb, upsertUser, getUserFullProfile, listUsers, updateUser, setUserPermission, recordUserIp, registerUserRoom, getLevelsAndPermissions } from './src/users-db.mjs';
import { isIdriveConfigured, getIdriveConfig, uploadToIdrive, getFromIdrive, deleteFromIdrive, listFromIdrive } from './idrive-storage.mjs';
import { initHalaaCoreDb, loginWithIdentity, linkExternalAccount, unlinkExternalAccount, getMeProfile, getWalletBalance, getWalletTransactions, transferGold, adminAdjustGold, getLevelProgress, addUserXp, upsertLevelRule, listBadges, getUserBadges, purchaseBadge, adminGrantBadge, adminRevokeBadge, upsertBadge, createOrUpdatePrivateRoom, getUserRooms, manageRoomMember, getAdminDashboardSummary, getAuditLogs } from './src/halaa-core-db.mjs';
import { initAdminRbacDb, getRbacCatalog, listRoles, createOrUpdateRole, cloneRole, compareRoles, deleteRole, assignScopedRole, checkAdminPermission, freezeAdminAccount, listFeatureFlags, setFeatureFlag, getEconomySettings, updateEconomySettings, listTasks, upsertTask, listFrames, upsertFrame, addUserRestriction, listUserRestrictions, setRoomPermission, getRemoteConfig, setRemoteConfig } from './src/halaa-admin-rbac-db.mjs';
import { detectIdentifierType, initUnifiedAuthDb, assertUserNotRestricted, syncVerifiedIdentity, loginUnified, listUserSessions, revokeAuthSession, revokeAllUserSessions, issueVerificationCode, completeAccountRecovery, adminGetAuthOverview, adminSearchUsersByAnyIdentifier, adminSetAuthSetting, adminRestrictUser, adminGetLoginStats } from './src/modules/unified-auth/unified-auth-service.mjs';
const env = process.env;
const zegoAppId = Number(env.ZEGO_APP_ID || 828861219);
const zegoServerSecret = (env.ZEGO_SERVER_SECRET || '').trim();
const zegoReady = Boolean(Number.isSafeInteger(zegoAppId) && zegoAppId > 0 && Buffer.byteLength(zegoServerSecret) === 32);

export function generateZegoToken04(appId, userId, secret, effectiveTimeInSeconds = 3600, payload = '') {
  if (!appId || typeof appId !== 'number') fail(500, 'ZEGO_APP_ID غير صالح');
  if (!userId || typeof userId !== 'string') fail(400, 'معرّف المستخدم غير صالح');
  if (!secret || secret.length !== 32) fail(503, 'يرجى ضبط متغير ZEGO_SERVER_SECRET (32 حرفاً) على الخادم');
  const createTime = Math.floor(Date.now() / 1000);
  const tokenInfo = {
    app_id: appId,
    user_id: userId,
    nonce: crypto.randomInt(2147483647),
    ctime: createTime,
    expire: createTime + effectiveTimeInSeconds,
    payload: payload || ''
  };
  const plainText = JSON.stringify(tokenInfo);
  const iv = crypto.randomBytes(16).toString('hex').slice(0, 16);
  const cipher = crypto.createCipheriv('aes-256-cbc', Buffer.from(secret, 'utf8'), Buffer.from(iv, 'utf8'));
  const encrypted = Buffer.concat([cipher.update(plainText, 'utf8'), cipher.final()]);

  const b1 = Buffer.alloc(8);
  b1.writeBigInt64BE(BigInt(tokenInfo.expire), 0);
  const b2 = Buffer.alloc(2);
  b2.writeUInt16BE(iv.length, 0);
  const b3 = Buffer.from(iv, 'utf8');
  const b4 = Buffer.alloc(2);
  b4.writeUInt16BE(encrypted.length, 0);

  return '04' + Buffer.concat([b1, b2, b3, b4, encrypted]).toString('base64');
}

const db = new DatabaseSync(env.HALAA_DB || 'halaa.sqlite');
db.exec('PRAGMA busy_timeout=5000');
db.exec('CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)');
initUsersDb(db); initUnifiedAuthDb(db);
initHalaaCoreDb(db);
initAdminRbacDb(db); const unifiedAuthStatus = (err) => { const c = err?.code || ''; if (['USER_RESTRICTED', 'LOGIN_METHOD_DISABLED', 'FORBIDDEN'].includes(c)) return 403; if (['INVALID_CREDENTIALS', 'UNAUTHORIZED'].includes(c)) return 401; if (['ACCOUNT_TEMPORARILY_LOCKED', 'TOO_MANY_ATTEMPTS', 'RATE_LIMITED'].includes(c)) return 429; if (['CONFLICT', 'IDENTITY_ALREADY_LINKED'].includes(c)) return 409; return err?.status || err?.statusCode || 400; }; const withUnifiedAuth = async (fn) => { try { return await fn(); } catch (err) { if (!err.status && !err.statusCode) err.status = unifiedAuthStatus(err); throw err; } };
function clientIp(req) { const xff = req.headers['x-forwarded-for']; if (xff) return String(Array.isArray(xff) ? xff[0] : xff).split(',')[0].trim(); const real = req.headers['x-real-ip'] || req.headers['cf-connecting-ip']; if (real) return String(real).trim(); return req.socket?.remoteAddress || ''; }
const read = key => JSON.parse(db.prepare('SELECT value FROM settings WHERE key=?').get(key)?.value ?? 'null');
const write = (key, value) => db.prepare('INSERT OR REPLACE INTO settings VALUES (?,?)').run(key, JSON.stringify(value));
const authReady = Boolean(env.SUPABASE_URL && env.SUPABASE_PUBLISHABLE_KEY);
const voiceReady = Boolean(authReady && env.LIVEKIT_URL && env.LIVEKIT_API_KEY && env.LIVEKIT_API_SECRET);
const live = voiceReady && new RoomServiceClient(env.LIVEKIT_URL.replace(/^wss:/,'https:'),env.LIVEKIT_API_KEY,env.LIVEKIT_API_SECRET);
let snapshot, expiresAt=0, pendingPresence;
async function presence(){
  if(!live) return {};
  if(snapshot && Date.now()<expiresAt)return snapshot;
  pendingPresence ||= live.listRooms().then(rooms=>{
    snapshot=Object.fromEntries(rooms.filter(r=>r.name.startsWith('halaa-')).map(r=>[r.name.slice(6),r.numParticipants]));
    expiresAt=Date.now()+10000;return snapshot;
  }).finally(()=>pendingPresence=null);
  return pendingPresence;
}
const roomIds = new Set(JSON.parse(env.HALAA_ROOM_IDS || '["r1","r2","r3","r4","r5","r6"]'));
function fail(status, message) { throw Object.assign(new Error(message), {status}); }
async function identity(req) {
  const authorization = req.headers.authorization || '';
  if (!authorization.startsWith('Bearer ')) fail(401,'سجّل الدخول أولاً');
  if (!authReady) fail(503,'خدمة الحسابات غير متصلة');
  const result = await fetch(new URL('/auth/v1/user',env.SUPABASE_URL), {headers:{authorization,apikey:env.SUPABASE_PUBLISHABLE_KEY},signal:AbortSignal.timeout(8000)});
  if (!result.ok) fail(401,'انتهت جلسة الدخول');
  const user = await result.json();
  if (!user.id || (!user.email_confirmed_at && !user.phone_confirmed_at)) fail(403,'أكّد بريدك أولاً');
  try { assertUserNotRestricted(db,user.id); } catch { throw commerceError('USER_RESTRICTED',403); }
  db.prepare('INSERT OR IGNORE INTO commerce_accounts VALUES(?)').run(user.id);
  return user;
}
async function guestIdentity(req) {
  if ((req.headers.authorization || '').startsWith('Bearer ')) return identity(req);
  const raw = String(req.headers['x-guest-id'] || '').trim().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
  const id = raw ? (raw.startsWith('guest_') ? raw : 'guest_' + raw) : 'guest_' + crypto.randomBytes(6).toString('hex');
  return { id, isGuest: true, user_metadata: { nickname: 'Guest' } };
}
async function body(req) {
  const chunks=[]; let bytes=0;
  for await (const c of req) { bytes+=c.length; if(bytes>16384) fail(413,'الطلب كبير'); chunks.push(c); }
  try { return JSON.parse(Buffer.concat(chunks).toString()); } catch { fail(400,'بيانات غير صالحة'); }
}
function publicProfilePatch(input) {
  return Object.fromEntries(['username','display_name','gender','country_code','country_name'].filter(k=>input[k]!==undefined).map(k=>[k,input[k]]));
}
function verifiedLink(user,data) {
  const provider=data.provider || user.app_metadata?.provider;
  const match=(user.identities || []).find(i=>i.provider===provider);
  if (!match) throw commerceError('IDENTITY_NOT_VERIFIED',403);
  const providerUid=match.identity_data?.sub || match.id;
  const requested=data.providerUid || data.provider_account_id;
  if (!providerUid || (requested && requested!==providerUid)) throw commerceError('IDENTITY_NOT_VERIFIED',403);
  return {provider,providerUid,identifier:match.identity_data?.email || match.identity_data?.phone || null};
}
function roomRole(user,room) {
  if (user.app_metadata?.halaa_admin === true || read('room:'+room)?.owner===user.id) return 'owner';
  const assigned = user.app_metadata?.halaa_rooms?.[room];
  if (assigned==='owner'||assigned==='moderator') return assigned;
  const override=read('role:'+room+':'+user.id);
  if(override==='listener'||override==='owner'||override==='moderator') return override;
  const seats=read('seats:'+room)||{};
  return Object.values(seats).some(s=>s.userID===user.id&&s.expires>Date.now())?'speaker':'listener';
}
function grant(role) {
  return {canSubscribe:true,canPublish:['owner','moderator','speaker'].includes(role),canPublishSources:[TrackSource.MICROPHONE],canPublishData:true};
}
const json=(res,status,data)=>{res.writeHead(status,{'content-type':'application/json; charset=utf-8','cache-control':'no-store'});res.end(JSON.stringify(data));};
export function validAd(a) {
  if (!a || typeof a.enabled!=='boolean' || !['gold','diamond','shimmer','none'].includes(a.effect) || !['zoom','fade','pulse','static'].includes(a.motion)) return false;
  return ['title','subtitle','badge','cta'].every(k=>typeof a[k]==='string'&&a[k].trim().length>0&&a[k].length<=180)
    && Number.isInteger(a.imageIndex) && a.imageIndex>=0 && a.imageIndex<4
    && ['start','end'].every(k=>a[k]===null || Number.isFinite(a[k])) && (a.start===null || a.end===null || a.start<a.end);
}
const validRoom = room => typeof room === 'string' && (roomIds.has(room) || Boolean(read('room:'+room)));
const repository = new SqliteGiftRepository({db});
function admit(user,room,ttl) {
  db.prepare('INSERT INTO gift_admissions VALUES(?,?,?,?) ON CONFLICT(room_id,user_id) DO UPDATE SET guest=excluded.guest,expires_at=excluded.expires_at')
    .run(room,user.id,Number(Boolean(user.isGuest)),Date.now()+ttl);
}
function checkRoom(user,room) {
  if (!validRoom(room)) throw commerceError('ROOM_NOT_FOUND',404);
  if (read('zego-ban:'+room+':'+user.id) || roomBan(room,user.id)) throw commerceError('ROOM_FORBIDDEN',403);
  if (user.isGuest && !getRoomConfig(room).allowGuestEntry) throw commerceError('GUEST_ENTRY_DISABLED',403);
}
function requireAdmission(user,room) {
  checkRoom(user,room);
  if (!db.prepare('SELECT 1 FROM gift_admissions WHERE room_id=? AND user_id=? AND expires_at>?').get(room,user.id,Date.now())) throw commerceError('ROOM_ADMISSION_REQUIRED',403);
}
function roomBan(room,id) {
  const ban=centralAdmin.voiceRoom(room).bannedUsers[id];
  return ban && Date.parse(ban.until)>Date.now();
}
function commercePolicy({user,recipientId,roomId,operation}) {
  const manifest=centralAdmin.manifest();
  if (manifest.features.wallet?.enabled===false || (operation!=='transfer' && (manifest.features.gifts_store?.enabled===false ||
      centralAdmin.controlSync.getCurrentConfig().value.features.gifts===false))) throw commerceError('FEATURE_DISABLED',503);
  if (operation==='transfer' && !manifest.permissions.canTransferWallet || operation==='send' && !manifest.permissions.canSendGift) throw commerceError('FORBIDDEN',403);
  let guest = Boolean(user.isGuest);
  if (roomId) {
    checkRoom(user,roomId);
    const admission=db.prepare('SELECT guest FROM gift_admissions WHERE room_id=? AND user_id=? AND expires_at>?');
    if (!admission.get(roomId,user.id,Date.now())) throw commerceError('ROOM_ADMISSION_REQUIRED',403);
    const recipient=admission.get(roomId,recipientId,Date.now());
    if (!recipient) throw commerceError('RECIPIENT_NOT_FOUND',404);
    if (read('zego-ban:'+roomId+':'+recipientId) || roomBan(roomId,recipientId)) throw commerceError('ROOM_FORBIDDEN',403);
    const config=getRoomConfig(roomId);
    guest ||= Boolean(recipient.guest);
    if (!config.allowGifts || (guest && !config.allowGuestGifts)) throw commerceError('ROOM_GIFTS_DISABLED',403);
  }
  if (recipientId && !guest && !db.prepare('SELECT 1 FROM commerce_accounts WHERE user_id=?').get(recipientId)) throw commerceError('RECIPIENT_NOT_FOUND',404);
  if (recipientId && !guest) try { assertUserNotRestricted(db,recipientId); } catch { throw commerceError('USER_RESTRICTED',403); }
  return guest;
}
const centralAdmin = createCentralAdminSystem({
  manifestStore:{load:()=>read('ui:manifest'),save:value=>write('ui:manifest',value)},
  repository, read, identity, guestIdentity, roomCheck:requireAdmission, policy:commercePolicy,
  roomOwner:room=>read('room:'+room)?.owner || null, dataDir:env.HALAA_DATA_DIR,
  ledgerStorage:{atomic:fn=>repository.atomic(fn),load:()=>read('finance:ledger'),save:value=>write('finance:ledger',value)},
  manageVoiceRoom(data) {
    if(!validRoom(data.room)) fail(404,'الغرفة غير موجودة');
    const target=data.target;
    if(typeof target!=='string'||target.length>128||!target) fail(400,'اختر مستخدماً');
    if(!['speaker','listener','ban','unban'].includes(data.action)) fail(400,'عملية غير مدعومة');
    if(['owner','moderator'].includes(read('role:'+data.room+':'+target)) || read('room:'+data.room)?.owner===target) fail(403,'لا يمكن تعديل رتبة إدارية');
    if(data.action==='ban'||data.action==='unban') write('zego-ban:'+data.room+':'+target,data.action==='ban');
    else write('role:'+data.room+':'+target,data.action);
    return {room:data.room,target,action:data.action};
  },
}); const DEFAULT_ROOM_LEVELS = [{level:1,name:'غرفة مبتدئة',micCount:9,maxVisitors:50,upgradePoints:0},{level:2,name:'غرفة نشطة',micCount:10,maxVisitors:100,upgradePoints:500},{level:3,name:'غرفة مميزة',micCount:12,maxVisitors:200,upgradePoints:2000},{level:4,name:'غرفة ذهبية',micCount:14,maxVisitors:500,upgradePoints:5000},{level:5,name:'غرفة ماسية',micCount:16,maxVisitors:1000,upgradePoints:10000}];
const DEFAULT_ROOM_CONFIG = {micCount:9,roomLevel:1,levels:DEFAULT_ROOM_LEVELS,allowGuestMic:true,allowGuestEntry:true, allowGuestGifts:true,allowGifts:true,allowChat:true,welcomeMessage:'أهلاً بكم في غرفة هلاا الصوتية',roomTitleArabic:''};
const normalizeRoomConfig = (raw={}) => { const c = {...DEFAULT_ROOM_CONFIG,...(raw&&typeof raw==='object'?raw:{})}; const m = Number(c.micCount), l = Number(c.roomLevel); c.micCount = Number.isInteger(m)?Math.min(16,Math.max(2,m)):9; c.roomLevel = Number.isInteger(l)?Math.min(10,Math.max(1,l)):1; c.levels = Array.isArray(c.levels)&&c.levels.length?c.levels:DEFAULT_ROOM_LEVELS; c.allowGuestMic = Boolean(c.allowGuestMic); c.allowGuestEntry = Boolean(c.allowGuestEntry); c.allowGuestGifts = Boolean(c.allowGuestGifts); c.allowGifts = Boolean(c.allowGifts); c.allowChat = Boolean(c.allowChat); c.welcomeMessage = typeof c.welcomeMessage==='string'&&c.welcomeMessage.trim()?c.welcomeMessage:DEFAULT_ROOM_CONFIG.welcomeMessage; c.roomTitleArabic = typeof c.roomTitleArabic==='string'?c.roomTitleArabic:''; return c; };
if (!read('rooms-config:global')) write('rooms-config:global', DEFAULT_ROOM_CONFIG); const getRoomConfig = (room='') => { const g = read('rooms-config:global') || DEFAULT_ROOM_CONFIG; const r = room ? (read('rooms-config:'+room) || {}) : {}; return normalizeRoomConfig({...g,...r}); };
const timer = setInterval(() => centralAdmin.delivery.drain().catch(() => {}), 250);
timer.unref();
export const server=createServer(async(req,res)=>{
  try {
    const path=new URL(req.url,'http://localhost').pathname;
    if(req.method==='GET' && ['/health','/healthz'].includes(path)) return json(res,200,{ok:true,service:'halaa-room-service',voice:{provider:'zego',configured:zegoReady},authConfigured:authReady,commerce:centralAdmin.delivery.health()});
    if(path.startsWith('/api/') && req.headers.origin==='https://noraldayem.github.io'){
      res.setHeader('Access-Control-Allow-Origin',req.headers.origin);
      res.setHeader('Vary','Origin');
      if(req.method==='OPTIONS'){
        res.writeHead(204,{'Access-Control-Allow-Methods':'GET, POST, DELETE, OPTIONS','Access-Control-Allow-Headers':'Content-Type, Authorization, x-guest-id, Idempotency-Key, X-Admin-Reason'});
        return res.end();
      }
    }
    const requireCoreAdmin = async () => { if ((req.headers.authorization || '').startsWith('Bearer ') && authReady) { const u = await identity(req); if (u.app_metadata?.halaa_admin !== true) fail(403, 'Forbidden'); return u.id; } const sec = env.HALAA_ADMIN_SECRET; if (sec && req.headers['x-admin-secret'] === sec) return String(req.headers['x-admin-id'] || 'admin'); fail(403, 'Forbidden'); };
    if (await centralAdmin.handleRequest(req,res)) return;
    const MEDIA_CATEGORIES = ['badges', 'gifts', 'mic-shapes', 'mic-backgrounds', 'rooms', 'backgrounds', 'avatars', 'moments', 'files'];
    const isSafeMediaKey = (key) => typeof key === 'string' && key.startsWith('app-media/') && key.length > 10 && !key.includes('..') && !key.includes('\\') && !key.includes('\0');
    if(req.method === 'GET' && path === '/api/media/status') { const cfg = getIdriveConfig(); return json(res, 200, { configured: isIdriveConfigured(), bucket: cfg.bucket, region: cfg.region, endpoint: cfg.endpoint, categories: MEDIA_CATEGORIES }); }
    if(req.method === 'POST' && path === '/api/media/upload') { if (!isIdriveConfigured()) return json(res, 503, { error: 'IDrive e2 is not configured' }); const chunks = []; let bytes = 0; for await (const c of req) { bytes += c.length; if (bytes > 26214400) fail(413, 'Payload too large'); chunks.push(c); } let data; try { data = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'); } catch { fail(400, 'Invalid JSON'); } const category = typeof data.category === 'string' ? data.category.trim() : ''; if (!MEDIA_CATEGORIES.includes(category)) return json(res, 400, { error: 'Invalid category' }); let rawB64 = typeof data.dataBase64 === 'string' ? data.dataBase64.trim() : ''; if (!rawB64) return json(res, 400, { error: 'Missing dataBase64' }); let detectedType = ''; const m = rawB64.match(/^data:([^;]+);base64,(.*)$/i); if (m) { detectedType = m[1]; rawB64 = m[2]; } const buf = Buffer.from(rawB64, 'base64'); if (!buf.length) return json(res, 400, { error: 'Empty file data' }); const rawName = typeof data.filename === 'string' && data.filename.trim() ? data.filename.trim() : 'file'; const safeName = rawName.replace(/[^a-zA-Z0-9._-]/g, '_').replace(/\.{2,}/g, '.').replace(/^[._]+/, '') || 'file'; const contentType = (typeof data.contentType === 'string' && data.contentType.trim()) || detectedType || 'application/octet-stream'; const key = 'app-media/' + category + '/' + Date.now() + '-' + safeName; await uploadToIdrive({ key, body: buf, contentType }); return json(res, 200, { ok: true, key, category, filename: safeName, contentType, size: buf.length, url: '/api/media/file/' + key }); }
    if (req.method === 'GET' && path === '/api/media/list') { if (!isIdriveConfigured()) return json(res, 503, { error: 'IDrive e2 is not configured' }); const cat = (new URL(req.url, 'http://localhost').searchParams.get('category') || '').trim(); if (cat && !MEDIA_CATEGORIES.includes(cat)) return json(res, 400, { error: 'Invalid category' }); const prefix = cat ? 'app-media/' + cat + '/' : 'app-media/'; const listed = await listFromIdrive(prefix); const files = (listed.items || []).filter((i) => isSafeMediaKey(i.key)).map((i) => ({ ...i, url: '/api/media/file/' + i.key })); return json(res, 200, { ok: true, prefix, files }); }
    if(req.method === 'GET' && path.startsWith('/api/media/file/')) { let key = ''; try { key = decodeURIComponent(path.slice('/api/media/file/'.length)); } catch { return json(res, 400, { error: 'Invalid key' }); } if (!isSafeMediaKey(key)) return json(res, 403, { error: 'Forbidden media path' }); if (!isIdriveConfigured()) return json(res, 503, { error: 'IDrive e2 is not configured' }); try { const file = await getFromIdrive(key); res.writeHead(200, { 'Content-Type': file.contentType || 'application/octet-stream', 'Content-Length': String(file.body.length), 'Cache-Control': 'public, max-age=31536000' }); return res.end(file.body); } catch (err) { if (String(err?.message || '').includes('(404)')) return json(res, 404, { error: 'File not found' }); return json(res, 502, { error: err?.message || 'IDrive fetch failed' }); } }
    if(req.method === 'DELETE' && path.startsWith('/api/media/file/')) { let key = ''; try { key = decodeURIComponent(path.slice('/api/media/file/'.length)); } catch { return json(res, 400, { error: 'Invalid key' }); } if (!isSafeMediaKey(key)) return json(res, 403, { error: 'Forbidden media path' }); if (!isIdriveConfigured()) return json(res, 503, { error: 'IDrive e2 is not configured' }); await deleteFromIdrive(key); return json(res, 200, { ok: true, deleted: true, key }); }
    if(req.method==='GET' && ['/','/halaa_voice_app.html','/halaa_mobile_screens_showcase.html'].includes(path)){
      const file=path.includes('showcase')?'halaa_mobile_screens_showcase.html':'halaa_voice_app.html';
      const content=await readFile(new URL('../'+file,import.meta.url));
      res.writeHead(200,{'content-type':'text/html; charset=utf-8','referrer-policy':'no-referrer'});return res.end(content);
    } if(req.method==='GET' && path==='/api/rooms/config'){const room=new URL(req.url,'http://localhost').searchParams.get('room')||'';if(room&&!validRoom(room))fail(404,'Room not found');const cfg=getRoomConfig(room);return json(res,200,{ok:true,room:room||'global',...cfg,config:cfg});}
    if(req.method==='POST' && path==='/api/rooms/config'){const data=await body(req);const room=typeof data.room==='string'?data.room:(typeof data.roomId==='string'?data.roomId:'');if(room&&!validRoom(room))fail(404,'Room not found');const actor=await identity(req);if(actor.app_metadata?.halaa_admin!==true && (!room || read('room:'+room)?.owner!==actor.id)) fail(403,'Forbidden');const patch=(data.config&&typeof data.config==='object')?data.config:data;if(patch.micCount!==undefined){const m=Number(patch.micCount);if(!Number.isInteger(m)||m<2||m>16)fail(400,'micCount must be between 2 and 16');}if(patch.roomLevel!==undefined){const l=Number(patch.roomLevel);if(!Number.isInteger(l)||l<1||l>10)fail(400,'roomLevel must be between 1 and 10');}const key=room?'rooms-config:'+room:'rooms-config:global';const prev=read(key)||(room?{}:DEFAULT_ROOM_CONFIG);const allowed=['micCount','roomLevel','levels','allowGuestMic','allowGuestEntry','allowGuestGifts','allowGifts','allowChat','welcomeMessage','roomTitleArabic'];const next={...prev};for(const k of allowed)if(patch[k]!==undefined)next[k]=patch[k];write(key,room?next:normalizeRoomConfig(next));const cfg=getRoomConfig(room);return json(res,200,{ok:true,room:room||'global',...cfg,config:cfg});}
    if(req.method==='GET' && path==='/api/presence')return json(res,200,await presence());
    if(req.method==='GET' && path==='/api/config') return json(res,200,{authUrl:env.SUPABASE_URL||'',publicKey:env.SUPABASE_PUBLISHABLE_KEY||'',voiceReady:voiceReady||zegoReady,zegoAppId,zegoReady,ad:read('homeAd'),rooms:db.prepare("SELECT value FROM settings WHERE key LIKE 'room:%' ORDER BY rowid DESC LIMIT 200").all().map(row=>{const {id,title,category}=JSON.parse(row.value);return {id,title,category};})});
    if(req.method==='GET' && path==='/api/zego/token') return json(res,405,{error:'Use authenticated POST'});
    if(req.method==='POST' && ['/api/zego-token','/api/zego/token'].includes(path)){
      if(!zegoReady) fail(503,'يرجى ضبط متغير ZEGO_SERVER_SECRET في إعدادات الخادم');
          const user=await guestIdentity(req);
      if(centralAdmin.controlSync.getCurrentConfig().value.features.voiceRooms===false) fail(503,'الغرف متوقفة مؤقتاً للصيانة');
      const data=await body(req);
      const room=data.room ?? (typeof data.roomID==='string' ? data.roomID.replace(/^halaa_/,'') : '');
      if(typeof room!=='string'||!room||(!roomIds.has(room)&&!read('room:'+room))) fail(404,'الغرفة غير موجودة');
      checkRoom(user,room);
      const roomID='halaa_'+room, userID=user.id, role=user.isGuest&&read('role:'+room+':'+userID)!=='listener'?'speaker':roomRole(user,room);
      if(read('zego-ban:'+room+':'+userID)) fail(403,'تم منع الدخول لهذه الغرفة'); try { assertUserNotRestricted(db, userID); } catch (err) { fail(403, err?.message || 'User is restricted'); }
const roomCfg=getRoomConfig(room); if(user.isGuest && roomCfg.allowGuestEntry===false) return json(res, 403, { error: 'دخول الزائر للغرفة متوقف حالياً من الإدارة', code: 'GUEST_ENTRY_DISABLED' });
      const seats=read('seats:'+room)||{};
      for(const seat of Object.values(seats)) if(seat.userID===userID&&seat.expires>Date.now()) seat.expires=Date.now()+60000;
      write('seats:'+room,seats);
      write('member:'+userID,{id:userID});
      admit(user,room,900000);
      const cfg=getRoomConfig(room);const roomConfig={micCount:cfg.micCount,roomLevel:cfg.roomLevel,levels:cfg.levels,allowGifts:cfg.allowGifts,allowChat:cfg.allowChat,allowGuestMic:cfg.allowGuestMic,welcomeMessage:cfg.welcomeMessage,allowGuestEntry:cfg.allowGuestEntry};
    try { const ip = clientIp(req); const meta = user.user_metadata || {}; upsertUser(db, { id: user.id, username: meta.username || meta.full_name || meta.nickname || user.email || user.id, display_name: meta.full_name || meta.name || meta.nickname || user.email || user.id, email: user.email || null, phone: user.phone || null, last_ip: ip, last_login_at: new Date().toISOString() }); if (ip) recordUserIp(db, user.id, ip, 'zego-token', req.headers['user-agent'] || null); } catch {}
      const payload=JSON.stringify({room_id:roomID,privilege:{1:1,2:grant(role).canPublish?1:0},stream_id_list:null});
      const token=generateZegoToken04(zegoAppId,userID,zegoServerSecret,900,payload);
      return json(res,200,{roomConfig,appID:zegoAppId,roomID,userID,role,token,expiresIn:900,userName:String(user.user_metadata?.nickname || user.user_metadata?.display_name || user.email?.split('@')[0] || 'عضو').slice(0,60)});
    }
    if(req.method==='POST' && path==='/api/seat') {
      const user=await guestIdentity(req),data=await body(req);
      if(!validRoom(data.room)) fail(404,'الغرفة غير موجودة');
      if(read('zego-ban:'+data.room+':'+user.id)) fail(403,'الدخول ممنوع');
      if(!['take','release'].includes(data.action)) fail(400,'عملية غير مدعومة');
    if(user.isGuest) write('member:'+user.id,{id:user.id});
      checkRoom(user,data.room);
      const seats=read('seats:'+data.room)||{};
      for(const [index,seat] of Object.entries(seats)) if(seat.expires<=Date.now()||seat.userID===user.id) delete seats[index];
      if(data.action==='take') {
        if(!Number.isInteger(data.index)||data.index<0||data.index>=getRoomConfig(data.room).micCount/*8 */)fail(400,'المقعد غير صالح');
        const controls=centralAdmin.voiceRoom(data.room);
        if (controls.lockedSeats.includes(data.index) || controls.mutedMicUsers.includes(user.id) || (user.isGuest && !getRoomConfig(data.room).allowGuestMic)) fail(403,'Microphone restricted');
        if(data.index===0&&roomRole(user,data.room)!=='owner') fail(403,'مقعد المضيف محجوز');
        if(seats[data.index]) fail(409,'المقعد مشغول');
        requireAdmission(user,data.room);
        if(read('role:'+data.room+':'+user.id)==='listener') fail(403,'الميكروفون مقفل من الإدارة');
        seats[data.index]={userID:user.id,expires:Date.now()+60000};
      }
      write('seats:'+data.room,seats);
      return json(res,200,{ok:true});
    }

  if(req.method==='GET' && path==='/api/users/levels') return json(res, 200, getLevelsAndPermissions(db));
  if(req.method==='GET' && path==='/api/users') { await requireCoreAdmin(); const q = new URL(req.url, 'http://localhost').searchParams; return json(res, 200, listUsers(db, { search: q.get('search') || q.get('q') || q.get('username') || q.get('email') || q.get('phone') || undefined, ip: q.get('ip') || undefined, country_code: q.get('country_code') || q.get('country') || undefined, gender: q.get('gender') || undefined, level: q.get('level') ? Number(q.get('level')) : undefined, role: q.get('role') || undefined, status: q.get('status') || undefined, limit: q.get('limit') ? Number(q.get('limit')) : undefined, offset: q.get('offset') ? Number(q.get('offset')) : undefined })); }
  if(req.method==='POST' && path==='/api/users') { const user=await identity(req); const input=await body(req); if(input.id && input.id!==user.id) fail(403,'Forbidden'); const data={...publicProfilePatch(input),id:user.id,email:user.email,phone:user.phone}; const ip=clientIp(req); const saved = upsertUser(db, { ...data, last_ip: ip }); if (saved?.id && ip) recordUserIp(db, saved.id, ip, data.action || 'register', req.headers['user-agent'] || null, data.country_code || null); return json(res, 200, getUserFullProfile(db, saved.id) || saved); }
  const permMatch = path.match(/^\/api\/users\/([^/]+)\/permissions$/);
  if(req.method==='POST' && permMatch) { const adminId=await requireCoreAdmin(); const id = decodeURIComponent(permMatch[1]); const data = await body(req); const code = data.code || data.permission; if(!code) fail(400, 'Permission code required'); const granted = data.granted !== undefined ? Boolean(data.granted) : true; setUserPermission(db, id, code, granted, adminId); return json(res, 200, { ok: true, profile: getUserFullProfile(db, id) }); }
  const userMatch = path.match(/^\/api\/users\/([^/]+)$/);
  if(req.method==='GET' && userMatch) { if((await identity(req)).id!==decodeURIComponent(userMatch[1])) await requireCoreAdmin(); const profile = getUserFullProfile(db, decodeURIComponent(userMatch[1])); if(!profile) fail(404, 'User not found'); return json(res, 200, profile); }
  if(req.method==='PATCH' && userMatch) { const id=decodeURIComponent(userMatch[1]); if((await identity(req)).id!==id) fail(403,'Forbidden'); const updated=updateUser(db,id,publicProfilePatch(await body(req))); if(!updated) fail(404, 'User not found'); return json(res, 200, getUserFullProfile(db, id) || updated); }
 const resolveCoreUserId = async () => (await identity(req)).id;
try { if (req.method === 'POST' && path === '/api/auth/session/sync') { const data = await body(req); const user=await identity(req); return json(res,200,await withUnifiedAuth(()=>syncVerifiedIdentity(db,{...verifiedLink(user,data),userId:user.id,isVerified:true}))); } if (req.method === 'POST' && path === '/api/auth/unified-login') { const data = await body(req); const provider=data.provider || detectIdentifierType(data.identifier);
    if (!['email','username'].includes(provider)) {
      const user=await identity(req);
      const link=verifiedLink(user,{...data,provider});
      const verified=db.prepare('SELECT user_id FROM auth_linked_accounts WHERE provider=? AND provider_uid=? AND is_verified=1').get(link.provider,link.providerUid);
      if (verified?.user_id!==user.id) fail(403,'Identity not linked');
      data.providerUid=link.providerUid; data.identifier=link.identifier;
    }
    return json(res,200,await withUnifiedAuth(()=>loginUnified(db,{...data,provider,ipAddress:clientIp(req),userAgent:req.headers['user-agent'] || ''}))); } if (req.method === 'GET' && path === '/api/auth/account-security') { const q = new URL(req.url, 'http://localhost').searchParams; const userId = await resolveCoreUserId({}, q); return json(res, 200, await withUnifiedAuth(() => ({ sessions: listUserSessions(db, userId) }))); } if (req.method === 'POST' && path === '/api/auth/sessions/revoke') { const data = await body(req); const userId = await resolveCoreUserId(data); return json(res, 200, await withUnifiedAuth(() => revokeAuthSession(db,{sessionId:data.sessionId || data.session_id,userId}))); } if (req.method === 'POST' && path === '/api/auth/sessions/revoke-all') { const data = await body(req); const userId = await resolveCoreUserId(data); return json(res, 200, await withUnifiedAuth(() => revokeAllUserSessions(db, { ...data, user_id: userId, ip_address: clientIp(req) }))); } if (req.method === 'POST' && path === '/api/auth/recovery/request') { const data = await body(req); if (!env.HALAA_RECOVERY_DELIVERY_URL?.startsWith('https://') || !env.HALAA_RECOVERY_DELIVERY_TOKEN) throw commerceError('RECOVERY_DELIVERY_UNAVAILABLE',503);
    if (!['email','sms','phone'].includes(data.channel)) throw commerceError('INVALID_CHANNEL');
    const issued=await withUnifiedAuth(()=>issueVerificationCode(db,{channel:data.channel,target:data.target,purpose:'recovery'}));
    const response=await fetch(env.HALAA_RECOVERY_DELIVERY_URL,{method:'POST',redirect:'error',signal:AbortSignal.timeout(8000),
      headers:{authorization:'Bearer '+env.HALAA_RECOVERY_DELIVERY_TOKEN,'content-type':'application/json'},
      body:JSON.stringify({channel:issued.channel,target:data.target,code:issued.code,expiresAt:issued.expiresAt})});
    if (!response.ok) throw commerceError('RECOVERY_DELIVERY_UNAVAILABLE',503);
    return json(res,202,{ok:true,targetMasked:issued.targetMasked,expiresAt:issued.expiresAt}); } if (req.method === 'POST' && path === '/api/auth/recovery/complete') { const data = await body(req); return json(res, 200, await withUnifiedAuth(() => completeAccountRecovery(db, { ...data, ip_address: clientIp(req) }))); }
  if (req.method === 'POST' && path === '/auth/login') { const user=await identity(req); const data=await body(req); return json(res,200,loginWithIdentity(db,{user_id:user.id,email:user.email,device_name:data.device_name,device_id:data.device_id,ip_address:clientIp(req)})); }
  if (req.method === 'POST' && path === '/auth/link-account') { const data = await body(req); const user=await identity(req); const link=verifiedLink(user,data); return json(res,200,linkExternalAccount(db,{user_id:user.id,provider:link.provider,provider_account_id:link.providerUid,provider_email:link.identifier,verified:1})); }
  if (req.method === 'POST' && path === '/auth/unlink-account') { const data = await body(req); const userId = await resolveCoreUserId(data); return json(res, 200, unlinkExternalAccount(db, { ...data, user_id: userId })); }
  if (req.method === 'GET' && path === '/users/me') { const q = new URL(req.url, 'http://localhost').searchParams; const userId = await resolveCoreUserId({}, q); const p = getMeProfile(db, userId); if (!p) fail(404, 'User not found'); return json(res, 200, p); }
  if (req.method === 'GET' && path === '/wallet/balance') { const q = new URL(req.url, 'http://localhost').searchParams; const userId = await resolveCoreUserId({}, q); return json(res, 200, getWalletBalance(db, userId)); }
  if (req.method === 'GET' && path === '/wallet/transactions') { const q = new URL(req.url, 'http://localhost').searchParams; const userId = await resolveCoreUserId({}, q); return json(res, 200, { transactions: getWalletTransactions(db, userId, Number(q.get('limit') || 50)) }); }
  if (req.method === 'POST' && path === '/wallet/transfer') { const data = await body(req); const userId = await resolveCoreUserId(data); return json(res, 200, transferGold(db, { ...data, from_user_id: userId })); }
  if (req.method === 'POST' && path === '/wallet/admin-adjustment') { const adminId = await requireCoreAdmin(); const data = await body(req); return json(res, 200, adminAdjustGold(db, { ...data, admin_actor_id: adminId, ip_address: clientIp(req) })); }
  if (req.method === 'GET' && path === '/levels/progress') { const q = new URL(req.url, 'http://localhost').searchParams; const userId = await resolveCoreUserId({}, q); return json(res, 200, getLevelProgress(db, userId)); }
  if (req.method === 'POST' && path === '/levels/xp') { await requireCoreAdmin(); const data = await body(req); const userId = data.user_id; return json(res, 200, addUserXp(db, userId, Number(data.xp_delta ?? data.xp ?? 0), data.reason || 'activity')); }
  if (req.method === 'POST' && path === '/admin/levels') { await requireCoreAdmin(); const data = await body(req); return json(res, 200, upsertLevelRule(db, data)); }
  if (req.method === 'GET' && path === '/badges') return json(res, 200, { badges: listBadges(db) });
  if (req.method === 'GET' && path === '/badges/my') { const q = new URL(req.url, 'http://localhost').searchParams; const userId = await resolveCoreUserId({}, q); return json(res, 200, { badges: getUserBadges(db, userId) }); }
  if (req.method === 'POST' && path === '/badges/purchase') { const data = await body(req); const userId = await resolveCoreUserId(data); return json(res, 200, purchaseBadge(db, { ...data, user_id: userId })); }
  if (req.method === 'POST' && path === '/admin/badges') { await requireCoreAdmin(); const data = await body(req); return json(res, 200, upsertBadge(db, data)); }
  if (req.method === 'POST' && path === '/admin/badges/grant') { const adminId = await requireCoreAdmin(); const data = await body(req); return json(res, 200, adminGrantBadge(db, { ...data, granted_by: adminId })); }
  if (req.method === 'POST' && path === '/admin/badges/revoke') { const adminId = await requireCoreAdmin(); const data = await body(req); return json(res, 200, adminRevokeBadge(db, { ...data, revoked_by: adminId })); }
  if (req.method === 'GET' && path === '/rooms/my') { const q = new URL(req.url, 'http://localhost').searchParams; const userId = await resolveCoreUserId({}, q); return json(res, 200, { rooms: getUserRooms(db, userId) }); }
  if (req.method === 'POST' && path === '/rooms/private') { const data = await body(req); const userId = await resolveCoreUserId(data); const existing=data.room_id && db.prepare('SELECT owner_user_id FROM rooms WHERE room_id=?').get(data.room_id); if(existing && existing.owner_user_id!==userId) fail(403,'Forbidden'); return json(res,200,createOrUpdatePrivateRoom(db,{...data,owner_user_id:userId})); }
  if (req.method === 'POST' && path === '/rooms/members') { const data = await body(req); const userId = await resolveCoreUserId(data); if(db.prepare('SELECT owner_user_id FROM rooms WHERE room_id=?').get(data.room_id)?.owner_user_id!==userId) fail(403,'Forbidden'); return json(res, 200, manageRoomMember(db, { ...data, assigned_by: userId })); }
  if (req.method === 'GET' && path === '/admin/users') { await requireCoreAdmin(); const q = new URL(req.url, 'http://localhost').searchParams; return json(res, 200, listUsers(db, { search: q.get('search') || '', role: q.get('role') || '', status: q.get('status') || '', limit: Number(q.get('limit') || 50), offset: Number(q.get('offset') || 0) })); }
  if (req.method === 'GET' && path === '/admin/dashboard-summary') { await requireCoreAdmin(); return json(res, 200, getAdminDashboardSummary(db)); }
  if (req.method === 'GET' && path === '/admin/audit-logs') { await requireCoreAdmin(); const q = new URL(req.url, 'http://localhost').searchParams; return json(res, 200, { logs: getAuditLogs(db, { limit: Number(q.get('limit') || 100), action: q.get('action') || null, target_id: q.get('target_id') || null }) }); }
const requireRbac = async (section, operation, scope = {}) => { const adminId = await requireCoreAdmin(); const check = checkAdminPermission(db, { admin_id: adminId, section, operation, ...scope }); if (!check.allowed) fail(403, check.reason || 'Forbidden'); return { adminId, check }; }; if (req.method === 'GET' && path === '/admin/rbac/catalog') { await requireRbac('roles', 'view'); return json(res, 200, getRbacCatalog()); } if (req.method === 'GET' && path === '/admin/rbac/roles') { await requireRbac('roles', 'view'); return json(res, 200, { roles: listRoles(db) }); } if (req.method === 'POST' && path === '/admin/rbac/roles') { const { adminId, check } = await requireRbac('roles', 'edit'); const data = await body(req); if ((data.role_key === 'super_admin' || data.roleCode === 'super_admin') && check.role_key !== 'super_admin') fail(403, 'FORBIDDEN_SUPER_ADMIN'); return json(res, 200, createOrUpdateRole(db, { ...data, role_key: data.role_key || data.roleCode, actor_admin_id: adminId })); } if (req.method === 'POST' && path === '/admin/rbac/roles/clone') { const { adminId, check } = await requireRbac('roles', 'create'); const data = await body(req); if ((data.target_role_key === 'super_admin' || data.targetKey === 'super_admin') && check.role_key !== 'super_admin') fail(403, 'FORBIDDEN_SUPER_ADMIN'); return json(res, 200, cloneRole(db, data.source_role_key || data.sourceKey, data.target_role_key || data.targetKey, { ...data, actor_admin_id: adminId })); } if (req.method === 'GET' && path === '/admin/rbac/roles/compare') { await requireRbac('roles', 'view'); const q = new URL(req.url, 'http://localhost').searchParams; return json(res, 200, compareRoles(db, q.get('roleA') || q.get('a'), q.get('roleB') || q.get('b'))); } const rbacRoleDelMatch = path.match(/^\/admin\/rbac\/roles\/([^/]+)$/); if (req.method === 'DELETE' && rbacRoleDelMatch) { const { adminId, check } = await requireRbac('roles', 'delete'); const roleCode = decodeURIComponent(rbacRoleDelMatch[1]); if (roleCode === 'super_admin' && check.role_key !== 'super_admin') fail(403, 'FORBIDDEN_SUPER_ADMIN'); return json(res, 200, deleteRole(db, roleCode, adminId)); } if (req.method === 'POST' && path === '/admin/rbac/scopes') { const { adminId } = await requireRbac('roles', 'edit'); const data = await body(req); return json(res, 200, assignScopedRole(db, { ...data, granted_by: data.granted_by || adminId })); } if (req.method === 'POST' && path === '/admin/rbac/check') { const adminId = await requireCoreAdmin(); const data = await body(req); return json(res, 200, checkAdminPermission(db, { ...data, admin_id: data.admin_id || adminId })); } if (req.method === 'POST' && path === '/admin/rbac/freeze') { const { adminId } = await requireRbac('admins', 'freeze'); const data = await body(req); return json(res, 200, freezeAdminAccount(db, { ...data, actor_admin_id: adminId })); }
    if (req.method === 'GET' && path === '/api/admin/auth/overview') { await requireCoreAdmin(); return json(res, 200, { overview: adminGetAuthOverview(db), stats: adminGetLoginStats(db) }); } if (req.method === 'GET' && path === '/api/admin/auth/search') { await requireCoreAdmin(); const q = new URL(req.url, 'http://localhost').searchParams.get('q') || ''; return json(res, 200, { users: adminSearchUsersByAnyIdentifier(db, q) }); } if (req.method === 'POST' && path === '/api/admin/auth/settings') { const adminId = await requireCoreAdmin(); const data = await body(req); return json(res, 200, adminSetAuthSetting(db, { settingKey: data.settingKey, settingValue: data.settingValue, updatedBy: data.updatedBy || adminId })); } if (req.method === 'POST' && path === '/api/admin/auth/restrict') { const adminId = await requireCoreAdmin(); const data = await body(req); return json(res, 200, adminRestrictUser(db, { userId: data.userId, restrictionType: data.restrictionType, reason: data.reason, issuedBy: data.issuedBy || adminId, expiresAt: data.expiresAt, active: data.active })); }
     if (req.method === 'GET' && path === '/admin/feature-flags') { await requireRbac('feature_flags', 'view'); return json(res, 200, { flags: listFeatureFlags(db) }); } if (req.method === 'POST' && path === '/admin/feature-flags') { const { adminId } = await requireRbac('feature_flags', 'toggle'); const data = await body(req); return json(res, 200, setFeatureFlag(db, { ...data, updated_by: adminId })); } if (req.method === 'GET' && path === '/admin/economy') { await requireRbac('economy', 'view'); return json(res, 200, getEconomySettings(db)); } if (req.method === 'POST' && path === '/admin/economy') { const { adminId } = await requireRbac('economy', 'edit'); const data = await body(req); return json(res, 200, updateEconomySettings(db, { settings: data.settings || data, updated_by: adminId })); } if (req.method === 'GET' && path === '/admin/tasks') { await requireRbac('tasks', 'view'); return json(res, 200, { tasks: listTasks(db) }); } if (req.method === 'POST' && path === '/admin/tasks') { const { adminId } = await requireRbac('tasks', 'edit'); const data = await body(req); return json(res, 200, upsertTask(db, data)); } if (req.method === 'GET' && path === '/admin/frames') { await requireRbac('frames', 'view'); return json(res, 200, { frames: listFrames(db) }); } if (req.method === 'POST' && path === '/admin/frames') { const { adminId } = await requireRbac('frames', 'edit'); const data = await body(req); return json(res, 200, upsertFrame(db, data)); } if (req.method === 'GET' && path === '/admin/restrictions') { await requireRbac('moderation', 'view'); const q = new URL(req.url, 'http://localhost').searchParams; return json(res, 200, { restrictions: listUserRestrictions(db, q.get('user_id') || q.get('userId') || null) }); } if (req.method === 'POST' && path === '/admin/restrictions') { const { adminId } = await requireRbac('moderation', 'ban'); const data = await body(req); return json(res, 200, addUserRestriction(db, { ...data, issued_by: data.issued_by || adminId })); } if (req.method === 'POST' && path === '/admin/room-permissions') { const { adminId } = await requireRbac('rooms', 'edit'); const data = await body(req); return json(res, 200, setRoomPermission(db, { ...data, updated_by: adminId })); } if (req.method === 'GET' && path === '/admin/remote-config') { await requireRbac('remote_config', 'view'); const q = new URL(req.url, 'http://localhost').searchParams; return json(res, 200, getRemoteConfig(db, q.get('key') || q.get('config_key') || null)); } if (req.method === 'POST' && path === '/admin/remote-config') { const { adminId } = await requireRbac('remote_config', 'edit'); const data = await body(req); return json(res, 200, setRemoteConfig(db, { ...data, updated_by: adminId })); }
} catch (e) { if (!e.status && !e.statusCode) e.status = 400; throw e; }
    if(req.method!=='POST' || !['/api/ad','/api/voice','/api/moderate','/api/rooms'].includes(path)) return json(res,404,{});
    const user=await identity(req), data=await body(req);
    if(path==='/api/rooms'){
      if(typeof data.title!=='string'||!data.title.trim()||data.title.length>64||!['دردشة','ألعاب','شعر','غناء','قرآن'].includes(data.category)) fail(400,'تحقق من اسم الغرفة وتصنيفها');
      const count=db.prepare("SELECT count(*) AS n FROM settings WHERE key LIKE 'room:%' AND json_extract(value,'$.owner')=?").get(user.id).n;
      if(count>=10) fail(409,'وصلت إلى الحد المسموح من الغرف');
      const id='room-'+crypto.randomUUID();
      write('room:'+id,{id,title:data.title.trim(),category:data.category,owner:user.id});
    try { const ip = clientIp(req); const meta = user.user_metadata || {}; upsertUser(db, { id: user.id, username: meta.username || meta.full_name || user.email || user.id, display_name: meta.full_name || meta.name || user.email || user.id, email: user.email || null, phone: user.phone || null, last_ip: ip }); if (ip) recordUserIp(db, user.id, ip, 'create-room', req.headers['user-agent'] || null); registerUserRoom(db, { room_id: id, owner_user_id: user.id, title_ar: data.title.trim(), category: data.category }); } catch {}
      return json(res,201,{id});
    }
    if(path==='/api/ad'){
      if(user.app_metadata?.halaa_admin!==true) fail(403,'تعديل الإعلان متاح للإدارة فقط');
      if(!validAd(data)) fail(400,'تحقق من بيانات الإعلان ومواعيده');
      write('homeAd',data);return json(res,200,{ok:true});
    }
    if(!voiceReady) fail(503,'خدمة الصوت غير متصلة');
    if(typeof data.room!=='string'||data.room.length>80||(!roomIds.has(data.room)&&!read('room:'+data.room))) fail(404,'لم تُفعّل هذه الغرفة على الخادم');
    checkRoom(user,data.room);
    const role=roomRole(user,data.room), room='halaa-'+data.room;
    if(path==='/api/moderate'){
      if(!['owner','moderator'].includes(role)) fail(403,'هذه العملية للمشرفين فقط');
      if(!['mute','remove','speaker','listener'].includes(data.action)||typeof data.target!=='string'||data.target===user.id) fail(400,'اختر مشاركاً آخر');
      const target=await live.getParticipant(room,data.target);
      const rank=JSON.parse(target.metadata||'{}').role;
      if(rank==='owner'||(role==='moderator'&&rank==='moderator')) fail(403,'الصلاحية غير كافية');
      if(data.action==='remove') await live.removeParticipant(room,data.target);
      else if(data.action==='speaker'||data.action==='listener'){
        if(rank==='moderator'||rank==='owner') fail(403,'لا يمكن تغيير رتبة إدارية من المقاعد');
        await live.updateParticipant(room,data.target,{metadata:JSON.stringify({role:data.action}),permission:grant(data.action)});
        write('role:'+data.room+':'+data.target,data.action);
      } else for(const track of target.tracks.filter(t=>t.source===TrackSource.MICROPHONE)) await live.mutePublishedTrack(room,data.target,track.sid,true);
      return json(res,200,{ok:true});
    }
    const token=new AccessToken(env.LIVEKIT_API_KEY,env.LIVEKIT_API_SECRET,{identity:user.id,name:String(user.user_metadata?.display_name||'عضو').slice(0,60),ttl:'5m',metadata:JSON.stringify({role})});
    token.addGrant({roomJoin:true,room,...grant(role),canUpdateOwnMetadata:false});
    const jwt=await token.toJwt();
    admit(user,data.room,300000);
    return json(res,200,{url:env.LIVEKIT_URL,token:jwt,role});
  } catch(e) {
    const status=e.status||e.statusCode||503;
    const error=status>=500 && !(e.status || e.statusCode) ? 'Service unavailable' : e.message;
    return json(res,status,{ok:false,error,code:typeof e.code==='string' && e.statusCode ? e.code : ({401:'UNAUTHORIZED',403:'FORBIDDEN',503:'SERVICE_UNAVAILABLE'})[status] || 'REQUEST_FAILED'});
  }
});
server.on('close', () => clearInterval(timer));
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  server.listen(Number(env.PORT||3000),'0.0.0.0');
}
