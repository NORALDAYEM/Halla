import crypto from 'node:crypto';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { DatabaseSync } from 'node:sqlite';
import { AccessToken, RoomServiceClient, TrackSource } from 'livekit-server-sdk';
import { createCentralAdminSystem } from './src/central-admin-router.mjs';
import { initUsersDb, upsertUser, getUserFullProfile, listUsers, updateUser, setUserPermission, recordUserIp, registerUserRoom, getLevelsAndPermissions } from './src/users-db.mjs';
import { isIdriveConfigured, getIdriveConfig, uploadToIdrive, getFromIdrive, deleteFromIdrive, listFromIdrive } from './idrive-storage.mjs';
import { initHalaaCoreDb, loginWithIdentity, linkExternalAccount, unlinkExternalAccount, getMeProfile, getWalletBalance, getWalletTransactions, transferGold, adminAdjustGold, getLevelProgress, addUserXp, upsertLevelRule, listBadges, getUserBadges, purchaseBadge, adminGrantBadge, adminRevokeBadge, upsertBadge, createOrUpdatePrivateRoom, getUserRooms, manageRoomMember, getAdminDashboardSummary, getAuditLogs } from './src/halaa-core-db.mjs';
import { initAdminRbacDb, getRbacCatalog, listRoles, createOrUpdateRole, cloneRole, compareRoles, deleteRole, assignScopedRole, checkAdminPermission, freezeAdminAccount, listFeatureFlags, setFeatureFlag, getEconomySettings, updateEconomySettings, listTasks, upsertTask, listFrames, upsertFrame, addUserRestriction, listUserRestrictions, setRoomPermission, getRemoteConfig, setRemoteConfig } from './src/halaa-admin-rbac-db.mjs';
import { deleteAccount } from './src/modules/privacy/account-deletion.mjs';
import { launchReadiness } from './src/platform/launch-readiness.mjs';
import { RoomEventHub } from './src/modules/realtime/room-events.mjs';
import { PushService } from './src/modules/push/push.service.mjs';
import { SqliteGiftRepository } from './src/modules/gifts-store/sqlite-gift-repository.mjs';
import { SqliteBackupService } from './src/modules/backup-recovery/sqlite-backup.service.mjs';
import { BackupScheduler } from './src/modules/backup-recovery/backup-scheduler.mjs';
import { RateLimiter, clientIp as resolveClientIp, createGuestSession, detectMediaType, rateLimitError, timingSafeStringEqual, verifyGuestSession, verifyRoomPassword } from './src/security/http-security.mjs';
import { evaluateSeatTake, evaluateVoiceRoomAccess } from './src/modules/voice-rooms/voice-access.mjs';
import { SecretVault } from './src/modules/secrets/secret-vault.mjs';
import { initUnifiedAuthDb, assertUserNotRestricted, syncVerifiedIdentity, loginUnified, isLoginMethodEnabled, normalizeUsername, maskIdentifier, checkBruteForceLock, recordFailedLoginAttempt, clearFailedLoginAttempts, logLoginAttempt, listUserSessions, revokeAuthSession, revokeAllUserSessions, completeAccountRecovery, adminGetAuthOverview, adminSearchUsersByAnyIdentifier, adminSetAuthSetting, adminRestrictUser, adminGetLoginStats } from './src/modules/unified-auth/unified-auth-service.mjs';
import { requestRecoveryCode } from './src/modules/unified-auth/recovery-delivery.mjs';
const env = process.env;
let zegoAppId = Number(env.ZEGO_APP_ID || 828861219);
let zegoServerSecret = (env.ZEGO_SERVER_SECRET || '').trim();
const isZegoReady = () => Boolean(Number.isSafeInteger(zegoAppId) && zegoAppId > 0 && Buffer.byteLength(zegoServerSecret) === 32);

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

// Verified-proof helpers for social/phone unified login (kept separate from the main unified-auth import).
import { detectIdentifierType, deriveVerifiedIdentityFromSupabaseUser } from './src/modules/unified-auth/unified-auth-service.mjs';
const db = new DatabaseSync(env.HALAA_DB || 'halaa.sqlite');
db.exec('CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)');
initUsersDb(db); initUnifiedAuthDb(db);
initHalaaCoreDb(db);
initAdminRbacDb(db); const unifiedAuthStatus = (err) => { const c = err?.code || ''; if (['USER_RESTRICTED', 'LOGIN_METHOD_DISABLED', 'FORBIDDEN', 'IDENTITY_NOT_VERIFIED', 'IDENTITY_PROOF_REQUIRED'].includes(c)) return 403; if (['INVALID_CREDENTIALS', 'UNAUTHORIZED'].includes(c)) return 401; if (['ACCOUNT_TEMPORARILY_LOCKED', 'TOO_MANY_ATTEMPTS', 'RATE_LIMITED'].includes(c)) return 429; if (['CONFLICT', 'IDENTITY_ALREADY_LINKED'].includes(c)) return 409; return err?.status || err?.statusCode || 400; }; const withUnifiedAuth = async (fn) => { try { return await fn(); } catch (err) { if (!err.status && !err.statusCode) err.status = unifiedAuthStatus(err); throw err; } };
const clientIp = (req) => resolveClientIp(req);
const guestSessionSecret = env.HALAA_GUEST_SESSION_SECRET || crypto.randomBytes(32).toString('hex');
if (!env.HALAA_GUEST_SESSION_SECRET) console.warn('HALAA_GUEST_SESSION_SECRET is not set; guest sessions will reset on restart. Set a stable 32+ character secret in production.');
const guestSessionLimiter = new RateLimiter({ limit: 30, windowMs: 60_000 });
const roomTokenLimiter = new RateLimiter({ limit: 120, windowMs: 60_000 });
const seatLimiter = new RateLimiter({ limit: 120, windowMs: 60_000 });
const giftLimiter = new RateLimiter({ limit: 30, windowMs: 60_000 });
const mediaUploadLimiter = new RateLimiter({ limit: 30, windowMs: 60_000 });
const recoveryIpLimiter = new RateLimiter({ limit: 10, windowMs: 15 * 60_000 });
const recoveryTargetLimiter = new RateLimiter({ limit: 5, windowMs: 60 * 60_000 });
function enforceRateLimit(limiter, key) {
  const result = limiter.check(key);
  if (!result.allowed) throw rateLimitError(result);
}

const read = key => JSON.parse(db.prepare('SELECT value FROM settings WHERE key=?').get(key)?.value ?? 'null');
const write = (key, value) => db.prepare('INSERT OR REPLACE INTO settings VALUES (?,?)').run(key, JSON.stringify(value));
const authReady = Boolean(env.SUPABASE_URL && env.SUPABASE_PUBLISHABLE_KEY);
let livekitUrl = env.LIVEKIT_URL || '', livekitApiKey = env.LIVEKIT_API_KEY || '', livekitApiSecret = env.LIVEKIT_API_SECRET || '';
let live = null;
const refreshLiveKit = () => { live = authReady && livekitUrl && livekitApiKey && livekitApiSecret ? new RoomServiceClient(livekitUrl.replace(/^wss:/,'https:'),livekitApiKey,livekitApiSecret) : null; };
refreshLiveKit();
const isVoiceReady = () => Boolean(live);
const secretVault = new SecretVault({
  storage: { load: () => read('admin:secrets:v1') || {}, save: value => write('admin:secrets:v1', value) },
  onChange(key, value) {
    if (key === 'ZEGO_APP_ID') zegoAppId = Number(value || env.ZEGO_APP_ID || 828861219);
    if (key === 'ZEGO_SERVER_SECRET') zegoServerSecret = String(value || '').trim();
    if (key === 'LIVEKIT_URL') livekitUrl = value || '';
    if (key === 'LIVEKIT_API_KEY') livekitApiKey = value || '';
    if (key === 'LIVEKIT_API_SECRET') livekitApiSecret = value || '';
    if (key.startsWith('LIVEKIT_')) refreshLiveKit();
  },
});
zegoAppId = Number(secretVault.get('ZEGO_APP_ID') || 828861219);
zegoServerSecret = String(secretVault.get('ZEGO_SERVER_SECRET') || '').trim();
livekitUrl = secretVault.get('LIVEKIT_URL') || ''; livekitApiKey = secretVault.get('LIVEKIT_API_KEY') || ''; livekitApiSecret = secretVault.get('LIVEKIT_API_SECRET') || '';
refreshLiveKit();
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
function centralAdminIdentity(req) {
  const authorization = String(req.headers.authorization || '');
  if (!authorization.startsWith('Bearer ')) return null;
  try {
    const { actor } = centralAdmin.adminAuth.validateAccessToken(authorization.slice(7).trim());
    return {
      id: actor.id,
      email_confirmed_at: new Date().toISOString(),
      app_metadata: { halaa_admin: true },
      user_metadata: { username: actor.username, nickname: actor.username, display_name: actor.username },
      isCentralAdmin: true,
      isSuperOwner: actor.isSuperOwner === true,
    };
  } catch {
    return null;
  }
}
async function identity(req) {
  const authorization = req.headers.authorization || '';
  if (!authorization.startsWith('Bearer ')) fail(401,'سجّل الدخول أولاً');
  const centralAdminUser = centralAdminIdentity(req);
  if (centralAdminUser) return centralAdminUser;
  if (!authReady) fail(503,'خدمة الحسابات غير متصلة');
  const result = await fetch(new URL('/auth/v1/user',env.SUPABASE_URL), {headers:{authorization,apikey:env.SUPABASE_PUBLISHABLE_KEY},signal:AbortSignal.timeout(8000)});
  if (!result.ok) fail(401,'انتهت جلسة الدخول');
  const user = await result.json();
  if (!user.id || (!user.email_confirmed_at && !user.phone_confirmed_at)) fail(403,'أكّد حسابك أولاً');
  return user;
}
async function guestIdentity(req) {
  if ((req.headers.authorization || '').startsWith('Bearer ')) return identity(req);
  const guest = verifyGuestSession(String(req.headers['x-guest-token'] || ''), { secret: guestSessionSecret });
  if (!guest) fail(401, 'جلسة الضيف غير صالحة أو منتهية');
  const claimed = String(req.headers['x-guest-id'] || '').trim();
  if (claimed && claimed !== guest.id) fail(401, 'جلسة الضيف غير صالحة أو منتهية');
  return guest;
}

async function body(req) {
  const chunks=[]; let bytes=0;
  for await (const c of req) { bytes+=c.length; if(bytes>16384) fail(413,'الطلب كبير'); chunks.push(c); }
  try { return JSON.parse(Buffer.concat(chunks).toString()); } catch { fail(400,'بيانات غير صالحة'); }
}
function roomRole(user,room) {
  if (user.app_metadata?.halaa_admin === true || read('room:'+room)?.owner===user.id || db.prepare('SELECT owner_user_id FROM rooms WHERE room_id = ?').get(room)?.owner_user_id===user.id) return 'owner';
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
function zegoUserId(userId) {
  const value = String(userId || '');
  if (/^[A-Za-z0-9_]{1,64}$/.test(value)) return value;
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)) {
    return value.replaceAll('-', '');
  }
  const safe = value.replace(/[^A-Za-z0-9_]/g, '_');
  if (/^[A-Za-z0-9_]{1,64}$/.test(safe)) return safe;
  return `u_${crypto.createHash('sha256').update(value).digest('hex').slice(0, 30)}`;
}
function zegoRoomId(room) {
  const value = `halaa199_${room}`; // fresh namespace: old ZEGO rooms carry locked-seat state
  if (/^[A-Za-z0-9_]{1,64}$/.test(value)) return value;
  return `r_${crypto.createHash('sha256').update(value).digest('hex').slice(0, 30)}`;
}
const ARABIC_NAME_MAP = new Map(Object.entries({
  'ا':'a','أ':'a','إ':'i','آ':'a','ء':'','ؤ':'w','ئ':'y','ب':'b','ة':'h','ت':'t','ث':'th',
  'ج':'j','ح':'h','خ':'kh','د':'d','ذ':'dh','ر':'r','ز':'z','س':'s','ش':'sh','ص':'s','ض':'d',
  'ط':'t','ظ':'z','ع':'a','غ':'gh','ف':'f','ق':'q','ك':'k','ل':'l','م':'m','ن':'n','ه':'h',
  'و':'w','ى':'a','ي':'y','پ':'p','چ':'ch','ژ':'zh','گ':'g',
  '٠':'0','١':'1','٢':'2','٣':'3','٤':'4','٥':'5','٦':'6','٧':'7','٨':'8','٩':'9',
}));
function zegoUserName(name, userId) {
  let value = '';
  for (const character of String(name || '')) {
    const lower = character.toLowerCase();
    if (/^[a-z0-9]$/.test(lower)) value += lower;
    else if (ARABIC_NAME_MAP.has(character)) value += ARABIC_NAME_MAP.get(character);
    else if (/[\u064B-\u065F\u0670]/.test(character)) continue;
    else value += '_';
  }
  value = value.replace(/_+/g, '_').replace(/^_|_$/g, '').slice(0, 32);
  return value || `member_${zegoUserId(userId).slice(-8)}`;
}
const json=(res,status,data)=>{res.writeHead(status,{'content-type':'application/json; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff'});res.end(JSON.stringify(data));};
export function validAd(a) {
  if (!a || typeof a.enabled!=='boolean' || !['gold','diamond','shimmer','none'].includes(a.effect) || !['zoom','fade','pulse','static'].includes(a.motion)) return false;
  return ['title','subtitle','badge','cta'].every(k=>typeof a[k]==='string'&&a[k].trim().length>0&&a[k].length<=180)
    && Number.isInteger(a.imageIndex) && a.imageIndex>=0 && a.imageIndex<4
    && ['start','end'].every(k=>a[k]===null || Number.isFinite(a[k])) && (a.start===null || a.end===null || a.start<a.end);
}
const validRoom = room => typeof room === 'string' && (roomIds.has(room) || Boolean(read('room:'+room)) || Boolean(db.prepare("SELECT 1 FROM rooms WHERE room_id = ? AND status = 'active'").get(room)));
const backupService = new SqliteBackupService({
  db,
  storage: {
    isConfigured: isIdriveConfigured,
    upload: uploadToIdrive,
    get: getFromIdrive,
    list: listFromIdrive,
  },
});
// Scheduled encrypted backups: off unless HALAA_BACKUP_SCHEDULE_ENABLED=true
// and IDrive + HALAA_BACKUP_ENCRYPTION_KEY are configured (see
// backup-scheduler.mjs). Last-run result is exposed via the admin backup
// status endpoint; it never contains secrets.
const backupScheduler = new BackupScheduler({ backupService });
backupService.setScheduleStatusProvider(() => backupScheduler.status());
const CENTRAL_ACTION_RBAC = {
  'dashboard.read': ['dashboard', 'view'],
  'rooms.manage': ['voice_rooms', 'edit'],
  'games.config.update': ['events', 'edit'],
  'themes.publish': ['content', 'edit'],
  'config.update': ['remote_config', 'edit'],
  'approvals.read': ['audit_logs', 'view'],
  'finance.wallet.credit': ['wallets', 'grant'],
  'finance.wallet.debit': ['wallets', 'grant'],
  'finance.outbox.manage': ['wallets', 'edit'],
  'secrets.manage': ['system_settings', 'manage_settings'],
};
const giftRepository = new SqliteGiftRepository({ db });
const pushService = PushService.fromEnv({ db });
const roomEvents = new RoomEventHub();
const centralAdmin = createCentralAdminSystem({
  repository: giftRepository,
  read,
  roomCheck(user, roomId) { if (!validRoom(roomId)) fail(404, 'Room not found'); if (read('zego-ban:' + roomId + ':' + user.id)) fail(403, 'Room forbidden'); },
  policy({ user, recipientId, roomId, operation }) {
    if (operation === 'send' && centralAdmin.controlSync.getCurrentConfig().value.features.gifts === false) fail(503, 'الهدايا متوقفة مؤقتاً');
    if (roomId) {
      if (!validRoom(roomId)) fail(404, 'Room not found');
      if (recipientId && !read('member:' + recipientId)) fail(404, 'المستلم غير موجود');
      const config = getRoomConfig(roomId);
      const guest = Boolean(user.isGuest) || String(recipientId || '').startsWith('guest_');
      if (!config.allowGifts || (guest && !config.allowGuestGifts)) fail(403, 'هدايا الضيوف غير متاحة في هذه الغرفة');
      return guest;
    }
    return Boolean(user.isGuest);
  },
  authorizeExternal(actor, action) {
    const mapping = CENTRAL_ACTION_RBAC[action];
    if (!mapping) return true;
    const hasScope = db.prepare('SELECT 1 FROM admin_scopes WHERE admin_id = ? LIMIT 1').get(String(actor.id));
    if (!hasScope) return actor.isSuperOwner === true;
    return checkAdminPermission(db, { admin_id: actor.id, section: mapping[0], operation: mapping[1] }).allowed;
  },
  backupService,
  requireConfiguredMfa: true,
  adminCredentialStorage: { load: () => read('admin:credentials'), save: value => write('admin:credentials', value) },
  secretVault,
  identity,
  guestIdentity,
  roomOwner(roomId) { return read('room:'+roomId)?.owner || db.prepare('SELECT owner_user_id FROM rooms WHERE room_id = ?').get(roomId)?.owner_user_id || null; },
  ledgerStorage:{atomic:fn=>giftRepository.atomic(fn),load:()=>read('finance:ledger'),save:value=>write('finance:ledger',value)},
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
if (centralAdmin.superOwner?.id) {
  const rootScope = db.prepare("SELECT 1 FROM admin_scopes WHERE admin_id = ? AND role_key = 'super_admin' LIMIT 1").get(centralAdmin.superOwner.id);
  if (!rootScope) {
    assignScopedRole(db, {
      admin_id: centralAdmin.superOwner.id,
      role_key: 'super_admin',
      scope_type: 'global',
      granted_by: 'system_bootstrap',
    });
  }
}
const DEFAULT_ROOM_CONFIG = {micCount:9,roomLevel:1,levels:DEFAULT_ROOM_LEVELS,allowGuestMic:true,allowGuestEntry:true, allowGuestGifts:false,allowGifts:true,allowChat:true,welcomeMessage:'أهلاً بكم في غرفة هلاا الصوتية',roomTitleArabic:''};
const normalizeRoomConfig = (raw={}) => { const c = {...DEFAULT_ROOM_CONFIG,...(raw&&typeof raw==='object'?raw:{})}; const m = Number(c.micCount), l = Number(c.roomLevel); c.micCount = Number.isInteger(m)?Math.min(16,Math.max(2,m)):9; c.roomLevel = Number.isInteger(l)?Math.min(10,Math.max(1,l)):1; c.levels = Array.isArray(c.levels)&&c.levels.length?c.levels:DEFAULT_ROOM_LEVELS; c.allowGuestMic = Boolean(c.allowGuestMic); c.allowGuestEntry = Boolean(c.allowGuestEntry); c.allowGuestGifts = Boolean(c.allowGuestGifts); c.allowGifts = Boolean(c.allowGifts); c.allowChat = Boolean(c.allowChat); c.welcomeMessage = typeof c.welcomeMessage==='string'&&c.welcomeMessage.trim()?c.welcomeMessage:DEFAULT_ROOM_CONFIG.welcomeMessage; c.roomTitleArabic = typeof c.roomTitleArabic==='string'?c.roomTitleArabic:''; return c; };
if (!read('rooms-config:global')) write('rooms-config:global', DEFAULT_ROOM_CONFIG);
// 198: guest mic seeded false => guest token publish=0 => ZEGO refused seats.
if (!read('rooms-config:guest-mic-open-198')) { const g=read('rooms-config:global')||{}; write('rooms-config:global',{...g,allowGuestMic:true}); write('rooms-config:guest-mic-open-198',true); } const getRoomConfig = (room='') => { const g = read('rooms-config:global') || DEFAULT_ROOM_CONFIG; const r = room ? (read('rooms-config:'+room) || {}) : {}; return normalizeRoomConfig({...g,...r}); };
const server = createServer(async(req,res)=>{
  try {
    if (await centralAdmin.handleRequest(req, res)) return;
    const path=new URL(req.url,'http://localhost').pathname;
    const ensureTrustedAdminScope = (user) => {
      if (!user?.id) return;
      const metadata = user.app_metadata || {};
      const roleKey = user.isSuperOwner || metadata.halaa_super_admin === true || metadata.halaa_admin_role === 'super_admin'
        ? 'super_admin'
        : (typeof metadata.halaa_admin_role === 'string' ? metadata.halaa_admin_role : null);
      if (!roleKey || !listRoles(db).some((role) => role.role_key === roleKey)) return;
      const scopeExists = db.prepare('SELECT 1 FROM admin_scopes WHERE admin_id = ? LIMIT 1').get(String(user.id));
      if (!scopeExists) {
        assignScopedRole(db, { admin_id: user.id, role_key: roleKey, scope_type: 'global', granted_by: 'system_bootstrap' });
      }
    };
    const requireCoreAdmin = async () => {
      if ((req.headers.authorization || '').startsWith('Bearer ')) {
        const user = await identity(req);
        if (user.app_metadata?.halaa_admin !== true) fail(403, 'Forbidden');
        ensureTrustedAdminScope(user);
        return user.id;
      }
      const secret = env.HALAA_ADMIN_SECRET;
      if (env.HALAA_ALLOW_SHARED_ADMIN_SECRET === 'true' && timingSafeStringEqual(String(req.headers['x-admin-secret'] || ''), secret || '')) return 'admin_secret';
      fail(403, 'Forbidden');
    };
    const requireRbac = async (section, operation, scope = {}) => {
      const adminId = await requireCoreAdmin();
      const check = checkAdminPermission(db, { admin_id: adminId, section, operation, ...scope });
      if (!check.allowed) fail(403, check.reason || 'Forbidden');
      return { adminId, check };
    };
    if(req.method==='GET' && ['/health','/healthz'].includes(path)) { const readiness=launchReadiness({...env,ZEGO_APP_ID:String(zegoAppId),ZEGO_SERVER_SECRET:zegoServerSecret}); return json(res,200,{ok:true,service:'halaa-room-service',voice:{provider:'zego',configured:isZegoReady()},authConfigured:authReady,launchReady:readiness.ready,launchBlockers:readiness.blockers}); }
    if(path.startsWith('/api/') && req.headers.origin==='https://noraldayem.github.io'){
      res.setHeader('Access-Control-Allow-Origin',req.headers.origin);
      res.setHeader('Vary','Origin');
      if(req.method==='OPTIONS'){
        res.writeHead(204,{'Access-Control-Allow-Methods':'GET, POST, PATCH, DELETE, OPTIONS','Access-Control-Allow-Headers':'Content-Type, Authorization, x-guest-id, x-guest-token, Idempotency-Key'});
        return res.end();
      }
    }
    const MEDIA_CATEGORIES = ['badges', 'gifts', 'mic-shapes', 'mic-backgrounds', 'rooms', 'backgrounds', 'avatars', 'moments', 'files'];
    const isSafeMediaKey = (key) => typeof key === 'string' && key.startsWith('app-media/') && key.length > 10 && !key.includes('..') && !key.includes('\\') && !key.includes('\0');
    if (req.method === 'GET' && path.startsWith('/api/rooms/') && path.endsWith('/events')) {
      const roomId = decodeURIComponent(path.slice('/api/rooms/'.length, -'/events'.length));
      if (!validRoom(roomId)) fail(404, 'الغرفة غير موجودة');
      const user = await guestIdentity(req);
      if (read('zego-ban:' + roomId + ':' + user.id)) fail(403, 'الدخول ممنوع');
      const sinceId = Number(req.headers['last-event-id'] || new URL(req.url, 'http://localhost').searchParams.get('since') || 0);
      roomEvents.subscribe(roomId, req, res, { sinceId: Number.isFinite(sinceId) ? sinceId : 0 });
      return;
    }
    if (req.method === 'DELETE' && path === '/api/account') {
      const user = await identity(req);
      const data = await body(req);
      if (data.confirm !== 'DELETE') fail(400, 'confirm must be DELETE');
      try {
        const result = await deleteAccount(db, user.id, {
          supabaseUrl: env.SUPABASE_URL,
          serviceRoleKey: env.SUPABASE_SERVICE_ROLE_KEY,
          supabaseUser: !user.isCentralAdmin,
        });
        centralAdmin.ledgerService.reload();
        centralAdmin.purgeVoiceUser(user.id, result.ownedRoomIds);
        for (const roomId of result.seatsClearedRooms) roomEvents.publish(roomId, 'seats', { seats: read('seats:' + roomId) || {} });
        return json(res, 200, result);
      } catch (error) {
        if (error?.localDeleted) {
          centralAdmin.ledgerService.reload();
          centralAdmin.purgeVoiceUser(user.id, error.local?.ownedRoomIds || []);
          for (const roomId of error.local?.seatsClearedRooms || []) roomEvents.publish(roomId, 'seats', { seats: read('seats:' + roomId) || {} });
        }
        if (String(error?.code || '').startsWith('ACCOUNT_DELETION')) {
          return json(res, error.statusCode || 503, { ok: false, code: error.code, status: error.pending ? 'pending' : 'failed', pending: Boolean(error.pending), localDeleted: Boolean(error.localDeleted), error: error.message });
        }
        throw error;
      }
    }
    if (path === '/api/push/devices' && (req.method === 'POST' || req.method === 'DELETE')) {
      const user = await identity(req);
      const data = await body(req);
      const result = req.method === 'POST'
        ? pushService.registerDevice({ userId: user.id, token: data.token, platform: data.platform })
        : pushService.unregisterDevice({ userId: user.id, token: data.token });
      return json(res, 200, { ok: true, configured: pushService.configured, ...result });
    }
    if (req.method === 'POST' && path === '/api/push/send') {
      await requireRbac('notifications', 'create');
      const data = await body(req);
      if (typeof data.userId !== 'string' || !data.userId) fail(400, 'userId required');
      return json(res, 200, { ok: true, ...(await pushService.sendToUser(data.userId, data)) });
    }
    if(req.method === 'GET' && path === '/api/media/status') { await requireRbac('content', 'view'); const cfg = getIdriveConfig(); return json(res, 200, { configured: isIdriveConfigured(), bucket: cfg.bucket, region: cfg.region, endpoint: cfg.endpoint, categories: MEDIA_CATEGORIES }); }
    if(req.method === 'POST' && path === '/api/media/upload') { const { adminId } = await requireRbac('content', 'create'); enforceRateLimit(mediaUploadLimiter, adminId); if (!isIdriveConfigured()) return json(res, 503, { error: 'IDrive e2 is not configured' }); const chunks = []; let bytes = 0; for await (const c of req) { bytes += c.length; if (bytes > 14_000_000) fail(413, 'Payload too large'); chunks.push(c); } let data; try { data = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'); } catch { fail(400, 'Invalid JSON'); } const category = typeof data.category === 'string' ? data.category.trim() : ''; if (!MEDIA_CATEGORIES.includes(category)) return json(res, 400, { error: 'Invalid category' }); let rawB64 = typeof data.dataBase64 === 'string' ? data.dataBase64.trim() : ''; if (!rawB64) return json(res, 400, { error: 'Missing dataBase64' }); const m = rawB64.match(/^data:([^;]+);base64,(.*)$/i); if (m) rawB64 = m[2]; if (!/^[A-Za-z0-9+/=\s]+$/.test(rawB64)) return json(res, 400, { error: 'Invalid base64' }); const buf = Buffer.from(rawB64, 'base64'); if (!buf.length) return json(res, 400, { error: 'Empty file data' }); if (buf.length > 10_000_000) fail(413, 'File too large'); const detected = detectMediaType(buf); if (!detected) return json(res, 415, { error: 'Unsupported media type' }); const rawName = typeof data.filename === 'string' && data.filename.trim() ? data.filename.trim() : 'file'; const baseName = rawName.replace(/\.[^.]*$/, '').replace(/[^a-zA-Z0-9_-]/g, '_').replace(/^[._]+/, '').slice(0, 80) || 'file'; const safeName = `${baseName}.${detected.ext}`; const key = 'app-media/' + category + '/' + Date.now() + '-' + crypto.randomBytes(8).toString('hex') + '-' + safeName; await uploadToIdrive({ key, body: buf, contentType: detected.mime }); return json(res, 200, { ok: true, key, category, filename: safeName, contentType: detected.mime, size: buf.length, url: '/api/media/file/' + key }); }
    if (req.method === 'GET' && path === '/api/media/list') { await requireRbac('content', 'view'); if (!isIdriveConfigured()) return json(res, 503, { error: 'IDrive e2 is not configured' }); const cat = (new URL(req.url, 'http://localhost').searchParams.get('category') || '').trim(); if (cat && !MEDIA_CATEGORIES.includes(cat)) return json(res, 400, { error: 'Invalid category' }); const prefix = cat ? 'app-media/' + cat + '/' : 'app-media/'; const listed = await listFromIdrive(prefix); const files = (listed.items || []).filter((i) => isSafeMediaKey(i.key)).map((i) => ({ ...i, url: '/api/media/file/' + i.key })); return json(res, 200, { ok: true, prefix, files }); }
    if(req.method === 'GET' && path.startsWith('/api/media/file/')) { let key = ''; try { key = decodeURIComponent(path.slice('/api/media/file/'.length)); } catch { return json(res, 400, { error: 'Invalid key' }); } if (!isSafeMediaKey(key)) return json(res, 403, { error: 'Forbidden media path' }); if (!isIdriveConfigured()) return json(res, 503, { error: 'IDrive e2 is not configured' }); try { const file = await getFromIdrive(key); const detected = detectMediaType(file.body); if (!detected) return json(res, 415, { error: 'Unsupported media type' }); res.writeHead(200, { 'Content-Type': detected.mime, 'Content-Length': String(file.body.length), 'Cache-Control': 'public, max-age=31536000, immutable', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; sandbox", 'Content-Disposition': 'inline' }); return res.end(file.body); } catch (err) { if (String(err?.message || '').includes('(404)')) return json(res, 404, { error: 'File not found' }); return json(res, 502, { error: 'IDrive fetch failed' }); } }
    if(req.method === 'DELETE' && path.startsWith('/api/media/file/')) { await requireRbac('content', 'delete'); let key = ''; try { key = decodeURIComponent(path.slice('/api/media/file/'.length)); } catch { return json(res, 400, { error: 'Invalid key' }); } if (!isSafeMediaKey(key)) return json(res, 403, { error: 'Forbidden media path' }); if (!isIdriveConfigured()) return json(res, 503, { error: 'IDrive e2 is not configured' }); await deleteFromIdrive(key); return json(res, 200, { ok: true, deleted: true, key }); }
    if(req.method==='GET' && path==='/'){
      const content=await readFile(new URL('../index.html',import.meta.url));
      res.writeHead(200,{'content-type':'text/html; charset=utf-8','referrer-policy':'no-referrer'});return res.end(content);
} if(req.method==='GET' && path==='/api/rooms/config'){await requireRbac('voice_rooms','view');const room=new URL(req.url,'http://localhost').searchParams.get('room')||'';if(room&&!validRoom(room))fail(404,'Room not found');const cfg=getRoomConfig(room);const response={...cfg,maxMics:cfg.micCount,level:cfg.roomLevel};return json(res,200,{ok:true,room:room||'global',...response,config:response});}
if(req.method==='POST' && path==='/api/rooms/config'){const data=await body(req);const room=typeof data.room==='string'?data.room:(typeof data.roomId==='string'?data.roomId:'');if(room&&!validRoom(room))fail(404,'Room not found');const rawPatch=(data.config&&typeof data.config==='object')?data.config:data;let isRoomOwner=false;if(room){try{const caller=await identity(req);isRoomOwner=!caller.isGuest&&(read('room:'+room)?.owner===caller.id||db.prepare('SELECT owner_user_id FROM rooms WHERE room_id=?').get(room)?.owner_user_id===caller.id);}catch{}}if(isRoomOwner){const ownerKeys=['room','roomId','micCount','maxMics','allowGuestMic','allowGuestEntry','allowGuestGifts','allowGifts','allowChat','welcomeMessage','roomTitleArabic'];if(Object.keys(rawPatch).some(k=>!ownerKeys.includes(k)))fail(403,'Room owners may only edit their own room settings');}else await requireRbac('voice_rooms','edit');const patch={...rawPatch,micCount:rawPatch.micCount??rawPatch.maxMics,roomLevel:rawPatch.roomLevel??rawPatch.level};if(patch.micCount!==undefined){const m=Number(patch.micCount);if(!Number.isInteger(m)||m<2||m>16)fail(400,'micCount must be between 2 and 16');}if(patch.roomLevel!==undefined){const l=Number(patch.roomLevel);if(!Number.isInteger(l)||l<1||l>10)fail(400,'roomLevel must be between 1 and 10');}for(const k of ['allowGuestMic','allowGuestEntry','allowGuestGifts','allowGifts','allowChat'])if(patch[k]!==undefined&&typeof patch[k]!=='boolean')fail(400,`${k} must be a boolean`);if(patch.welcomeMessage!==undefined&&(typeof patch.welcomeMessage!=='string'||patch.welcomeMessage.length>500))fail(400,'welcomeMessage must be 500 characters or fewer');if(patch.roomTitleArabic!==undefined&&(typeof patch.roomTitleArabic!=='string'||patch.roomTitleArabic.length>100))fail(400,'roomTitleArabic must be 100 characters or fewer');if(patch.levels!==undefined&&(!Array.isArray(patch.levels)||patch.levels.length>10))fail(400,'levels must be an array of at most 10 entries');const key=room?'rooms-config:'+room:'rooms-config:global';const prev=read(key)||(room?{}:DEFAULT_ROOM_CONFIG);const allowed=['micCount','roomLevel','levels','allowGuestMic','allowGuestEntry','allowGuestGifts','allowGifts','allowChat','welcomeMessage','roomTitleArabic'];const next={...prev};for(const k of allowed)if(patch[k]!==undefined)next[k]=patch[k];write(key,room?next:normalizeRoomConfig(next));const cfg=getRoomConfig(room);const response={...cfg,maxMics:cfg.micCount,level:cfg.roomLevel};return json(res,200,{ok:true,room:room||'global',...response,config:response});}
    if(req.method==='GET' && path==='/api/presence')return json(res,200,await presence());
    if(req.method==='GET' && path==='/api/config') return json(res,200,{authUrl:env.SUPABASE_URL||'',publicKey:env.SUPABASE_PUBLISHABLE_KEY||'',voiceReady:isVoiceReady()||isZegoReady(),zegoAppId,zegoReady:isZegoReady(),ad:read('homeAd'),rooms:db.prepare("SELECT value FROM settings WHERE key LIKE 'room:%' ORDER BY rowid DESC LIMIT 200").all().map(row=>{const {id,title,category}=JSON.parse(row.value);return {id,title,category};})});
    if(req.method==='POST' && path==='/api/guest-session') { enforceRateLimit(guestSessionLimiter, clientIp(req) || 'unknown'); return json(res,200,{ok:true,...createGuestSession({secret:guestSessionSecret})}); }
    if(req.method==='GET' && path==='/api/zego/token') return json(res,405,{error:'Use authenticated POST'});
    if(req.method==='POST' && ['/api/zego-token','/api/zego/token'].includes(path)){
      if(!isZegoReady()) fail(503,'يرجى ضبط متغير ZEGO_SERVER_SECRET في إعدادات الخادم');
          const user=await guestIdentity(req); enforceRateLimit(roomTokenLimiter, user.id);
      if(centralAdmin.controlSync.getCurrentConfig().value.features.voiceRooms===false) fail(503,'الغرف متوقفة مؤقتاً للصيانة');
      const data=await body(req);
      const room=data.room ?? (typeof data.roomID==='string' ? data.roomID.replace(/^halaa_/,'') : '');
      if(typeof room!=='string'||!room||!validRoom(room)) fail(404,'الغرفة غير موجودة');
      const roomCfg=getRoomConfig(room);
      const roomID='halaa_'+room, userID=user.id;
      const providerRoomID=zegoRoomId(room);
      const providerUserID=zegoUserId(userID);
      const baseRole=user.isGuest ? 'listener' : roomRole(user,room);
      if(read('zego-ban:'+room+':'+userID)) return json(res,403,{error:'تم منعك من دخول هذه الغرفة',code:'ROOM_BANNED'});
      try { assertUserNotRestricted(db, userID); } catch (err) { return json(res,403,{error:err?.message || 'حسابك مقيد حالياً',code:'USER_RESTRICTED'}); }
      const seats=read('seats:'+room)||{};
      const seated=Object.values(seats).some(seat=>seat.userID===userID&&seat.expires>Date.now());
      const voiceRoom=centralAdmin.voiceRoom(room);
      const access=evaluateVoiceRoomAccess({room:voiceRoom,userId:userID,isGuest:user.isGuest,role:baseRole,seated,allowGuestEntry:roomCfg.allowGuestEntry,allowGuestMic:roomCfg.allowGuestMic,roomPassword:typeof data.roomPassword==='string'?data.roomPassword:'',verifyPassword:verifyRoomPassword});
      if(!access.allowed) return json(res,access.statusCode,{error:access.error,code:access.code});
      const role=access.role;
      for(const seat of Object.values(seats)) if(seat.userID===userID&&seat.expires>Date.now()) seat.expires=Date.now()+120000;
      write('seats:'+room,seats);
      write('member:'+userID,{id:userID})
      const cfg=getRoomConfig(room);const roomConfig={micCount:cfg.micCount,roomLevel:cfg.roomLevel,levels:cfg.levels,allowGifts:cfg.allowGifts,allowChat:cfg.allowChat,allowGuestMic:cfg.allowGuestMic,welcomeMessage:cfg.welcomeMessage,allowGuestEntry:cfg.allowGuestEntry};
    try { const ip = clientIp(req); const meta = user.user_metadata || {}; upsertUser(db, { id: user.id, username: meta.username || meta.full_name || meta.nickname || user.email || user.id, display_name: meta.full_name || meta.name || meta.nickname || user.email || user.id, email: user.email || null, phone: user.phone || null, last_ip: ip, last_login_at: new Date().toISOString() }); if (ip) recordUserIp(db, user.id, ip, 'zego-token', req.headers['user-agent'] || null); } catch {}
      const payload=JSON.stringify({room_id:providerRoomID,privilege:{1:1,2:access.canPublish?1:0},stream_id_list:null});
      const token=generateZegoToken04(zegoAppId,providerUserID,zegoServerSecret,900,payload);
      const userName=String(user.user_metadata?.nickname || user.user_metadata?.display_name || user.email?.split('@')[0] || 'عضو').slice(0,60);
      return json(res,200,{ok:true,roomConfig,appID:zegoAppId,roomID,userID,providerRoomID,providerUserID,providerUserName:zegoUserName(userName,userID),role,canPublish:access.canPublish,mutedMic:access.mutedMic,token,expiresIn:900,expiresAt:new Date(Date.now()+900000).toISOString(),renewAfterSeconds:600,userName});
    }
    if(req.method==='POST' && path==='/api/seat') {
      const user=await guestIdentity(req),data=await body(req); enforceRateLimit(seatLimiter, user.id);
      if(!validRoom(data.room)) fail(404,'الغرفة غير موجودة');
      if(read('zego-ban:'+data.room+':'+user.id)) return json(res,403,{error:'تم منعك من دخول هذه الغرفة',code:'ROOM_BANNED'});
      if(!['take','release'].includes(data.action)) fail(400,'عملية غير مدعومة');
      const seatCfg=getRoomConfig(data.room);
      if(data.action==='take' && user.isGuest && !seatCfg.allowGuestMic) return json(res,403,{error:'المشاركة بالمايك للضيوف غير متاحة في هذه الغرفة',code:'GUEST_MIC_DISABLED'});
    if(user.isGuest) write('member:'+user.id,{id:user.id});
      const seats=read('seats:'+data.room)||{};
      for(const [index,seat] of Object.entries(seats)) if(seat.expires<=Date.now()||seat.userID===user.id) delete seats[index];
      if(data.action==='take') {
        if(!Number.isInteger(data.index)||data.index<0||data.index>=getRoomConfig(data.room).micCount/*8 */)fail(400,'المقعد غير صالح');
        if(data.index===0&&roomRole(user,data.room)!=='owner') return json(res,403,{error:'مقعد المضيف محجوز',code:'HOST_SEAT_RESERVED'});
        if(seats[data.index]) return json(res,409,{error:'المقعد مشغول',code:'SEAT_OCCUPIED'});
        if(read('role:'+data.room+':'+user.id)==='listener') return json(res,403,{error:'الميكروفون مقفل من الإدارة',code:'MIC_MUTED'});
        const access=evaluateVoiceRoomAccess({room:centralAdmin.voiceRoom(data.room),userId:user.id,isGuest:user.isGuest,role:user.isGuest?'listener':roomRole(user,data.room),seated:true,allowGuestEntry:seatCfg.allowGuestEntry,allowGuestMic:seatCfg.allowGuestMic,roomPassword:typeof data.roomPassword==='string'?data.roomPassword:'',verifyPassword:verifyRoomPassword});
        const seatAccess=evaluateSeatTake({room:centralAdmin.voiceRoom(data.room),userId:user.id,index:data.index,access});
        if(!seatAccess.allowed) return json(res,seatAccess.statusCode,{error:seatAccess.error,code:seatAccess.code});
        seats[data.index]={userID:user.id,expires:Date.now()+120000};
      }
      write('seats:'+data.room,seats);
      roomEvents.publish(data.room, 'seats', { seats });
      return json(res,200,{ok:true,seats,canPublish:data.action==='take'});
    }
    if(req.method==='GET' && path==='/api/wallet') {
      const user=await identity(req);
      let gold=null; try { gold=getWalletBalance(db,user.id)?.gold_balance ?? null; } catch {}
      return json(res,200,{ok:true,...centralAdmin.ledgerService.getWalletSummary(user.id),gold,goldSource:'core-sqlite-wallets'});
    }
    if(path==='/api/gifts' && (req.method==='POST'||req.method==='GET')) {
      const user=await guestIdentity(req);
      const data=req.method==='POST'?await body(req):Object.fromEntries(new URL(req.url,'http://localhost').searchParams);
      if(!validRoom(data.room)) fail(404,'الغرفة غير موجودة');
      if(read('zego-ban:'+data.room+':'+user.id)) fail(403,'الدخول ممنوع');
    if(user.isGuest) write('member:'+user.id,{id:user.id});
      if(req.method==='GET') {
        const gifts=[...centralAdmin.ledgerService.idempotencyCache.values()].filter(g=>g.roomId===data.room&&g.giftId).slice(-50);
              return json(res,200,{gifts:[...gifts,...(read('guest-gifts:'+data.room)||[])].slice(-50)});
      }
      enforceRateLimit(giftLimiter, user.id);
      if(centralAdmin.controlSync.getCurrentConfig().value.features.gifts===false) fail(503,'الهدايا متوقفة مؤقتاً');
      if(typeof data.giftId!=='string'||!/^[A-Za-z0-9_-]{1,64}$/.test(data.giftId)) fail(400,'هدية غير صالحة');
      if(user.isGuest && !getRoomConfig(data.room).allowGuestGifts) fail(403,'هدايا الضيوف غير متاحة في هذه الغرفة');
      // Seat occupant ids are ZEGO provider ids (UUIDs lose their dashes);
      // map them back to the member id before the existence check.
      if(typeof data.recipientId==='string'&&!read('member:'+data.recipientId)&&/^[0-9a-f]{32}$/i.test(data.recipientId)){const uuid=data.recipientId.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/,'$1-$2-$3-$4-$5');if(read('member:'+uuid))data.recipientId=uuid;}
      if(typeof data.recipientId!=='string'||!read('member:'+data.recipientId)) fail(404,'المستلم غير موجود');
    if(user.isGuest||String(data.recipientId).startsWith('guest_')){
      const key='guest-gifts:'+data.room,list=read(key)||[],idem=typeof data.idempotencyKey==='string'&&data.idempotencyKey?data.idempotencyKey:null;
      const existing=idem?list.find(g=>g.idempotencyKey===idem):null;
      if(existing) return json(res,200,{ok:true,...existing,gift:existing,idempotent:true});
      const catalogGift=centralAdmin.ledgerService.listGiftCatalog().find(g=>g.id===data.giftId);
      if(!catalogGift) fail(400,'هدية غير صالحة');
      const gift={id:crypto.randomUUID(),transactionGroup:'guest_'+crypto.randomUUID(),status:'guest_preview',senderId:user.id,recipientId:data.recipientId,giftId:data.giftId,roomId:data.room,effect:catalogGift.effect,idempotencyKey:idem,isGuest:true,createdAt:Date.now()};
      list.push(gift);write(key,list.slice(-100));
      roomEvents.publish(data.room, 'gift', gift);
      return json(res,200,{ok:true,...gift,gift});
    }
      const receipt=centralAdmin.ledgerService.sendGift({senderId:user.id,recipientId:data.recipientId,giftId:data.giftId,roomId:data.room,idempotencyKey:data.idempotencyKey});
      roomEvents.publish(data.room, 'gift', receipt);
      return json(res,200,{ok:true,status:'sent',...receipt,wallet:centralAdmin.ledgerService.getWalletSummary(user.id).wallet});
    }
  const assertRolePermissionsDelegable = (permissions, adminId, actorRoleKey) => {
    if (!Array.isArray(permissions)) fail(400, 'permissions must be an array');
    if (actorRoleKey === 'super_admin') return;
    for (const permission of permissions) {
      if (permission?.allowed !== true && permission?.allowed !== 1) continue;
      const canGrant = checkAdminPermission(db, {
        admin_id: adminId,
        section: permission.section,
        operation: permission.operation,
        scope_type: 'global',
        scope_target: '*',
      });
      if (!canGrant.allowed) fail(403, 'FORBIDDEN_PERMISSION_DELEGATION');
    }
  };
  if (req.method === 'GET' && path === '/api/users/levels') {
    await requireRbac('users', 'view');
    return json(res, 200, getLevelsAndPermissions(db));
  }
  if (req.method === 'GET' && path === '/api/users') {
    await requireRbac('users', 'view');
    const q = new URL(req.url, 'http://localhost').searchParams;
    return json(res, 200, listUsers(db, {
      search: q.get('search') || q.get('q') || q.get('username') || q.get('email') || q.get('phone') || undefined,
      ip: q.get('ip') || undefined,
      country_code: q.get('country_code') || q.get('country') || undefined,
      gender: q.get('gender') || undefined,
      level: q.get('level') ? Number(q.get('level')) : undefined,
      role: q.get('role') || undefined,
      status: q.get('status') || undefined,
      limit: q.get('limit') ? Number(q.get('limit')) : undefined,
      offset: q.get('offset') ? Number(q.get('offset')) : undefined,
    }));
  }
  if (req.method === 'POST' && path === '/api/users') {
    const data = await body(req);
    const user = await identity(req);
    if (user.app_metadata?.halaa_admin === true) {
      const { check } = await requireRbac('users', 'create');
      if (data.id && getUserFullProfile(db, String(data.id))) fail(409, 'User already exists');
      if (data.role !== undefined && !['user', 'vip', 'moderator', 'admin', 'super_admin'].includes(data.role)) fail(400, 'Invalid user role');
      if (data.status !== undefined && !['active', 'suspended', 'banned'].includes(data.status)) fail(400, 'Invalid user status');
      if (['admin', 'super_admin'].includes(data.role) && check.role_key !== 'super_admin') fail(403, 'Only super_admin can create a privileged user role');
      if (data.status && data.status !== 'active') await requireRbac('moderation', 'ban');
      const saved = upsertUser(db, { ...data, last_ip: clientIp(req) });
      if (saved?.id) recordUserIp(db, saved.id, clientIp(req), 'admin-create', req.headers['user-agent'] || null, data.country_code || null);
      return json(res, 200, getUserFullProfile(db, saved.id) || saved);
    }
    if (typeof data.id === 'string' && data.id !== user.id) fail(403, 'Cannot sync another user profile');
    const metadata = user.user_metadata || {};
    const safeProfile = {
      id: user.id,
      username: data.username ?? metadata.username ?? metadata.nickname ?? user.email ?? user.id,
      display_name: data.display_name ?? metadata.full_name ?? metadata.name ?? metadata.nickname ?? user.email ?? user.id,
      email: user.email || null,
      phone: user.phone || null,
      gender: data.gender,
      country_code: data.country_code,
      country_name: data.country_name,
      facebook_id: data.facebook_id,
      google_id: data.google_id,
      gmail_email: data.gmail_email,
      last_ip: clientIp(req),
      last_login_at: new Date().toISOString(),
    };
    const saved = upsertUser(db, safeProfile);
    if (saved?.id) recordUserIp(db, saved.id, clientIp(req), 'sync', req.headers['user-agent'] || null, safeProfile.country_code || null);
    return json(res, 200, getUserFullProfile(db, saved.id) || saved);
  }
  const permMatch = path.match(/^\/api\/users\/([^/]+)\/permissions$/);
  if (req.method === 'POST' && permMatch) {
    const id = decodeURIComponent(permMatch[1]);
    const data = await body(req);
    const code = data.permissionCode || data.code || data.permission;
    if (typeof code !== 'string' || !code.trim()) fail(400, 'Permission code required');
    if (typeof data.granted !== 'boolean') fail(400, 'granted must be a boolean');
    const operation = data.granted ? 'grant' : 'revoke';
    const { adminId } = await requireRbac('permissions', operation);
    if (!getUserFullProfile(db, id)) fail(404, 'User not found');
    if (!db.prepare('SELECT 1 FROM permissions WHERE code = ?').get(code.trim())) fail(400, 'Unknown permission code');
    setUserPermission(db, id, code.trim(), data.granted, adminId);
    return json(res, 200, { ok: true, profile: getUserFullProfile(db, id) });
  }
  const userMatch = path.match(/^\/api\/users\/([^/]+)$/);
  if (req.method === 'GET' && userMatch) {
    await requireRbac('users', 'view');
    const profile = getUserFullProfile(db, decodeURIComponent(userMatch[1]));
    if (!profile) fail(404, 'User not found');
    return json(res, 200, profile);
  }
  if (req.method === 'PATCH' && userMatch) {
    const id = decodeURIComponent(userMatch[1]);
    const { adminId, check } = await requireRbac('users', 'edit');
    const patch = await body(req);
    if (id === adminId && ('role' in patch || 'status' in patch)) fail(403, 'Cannot change your own role or status');
    if (patch.role !== undefined && !['user', 'vip', 'moderator', 'admin', 'super_admin'].includes(patch.role)) fail(400, 'Invalid user role');
    if (patch.status !== undefined && !['active', 'suspended', 'banned'].includes(patch.status)) fail(400, 'Invalid user status');
    if (['admin', 'super_admin'].includes(patch.role) && check.role_key !== 'super_admin') {
      fail(403, 'Only super_admin can set a privileged user role');
    }
    if (patch.status !== undefined) await requireRbac('moderation', patch.status === 'active' ? 'unban' : 'ban');
    const updated = updateUser(db, id, patch);
    if (!updated) fail(404, 'User not found');
    return json(res, 200, getUserFullProfile(db, id) || updated);
  }
const resolveCoreUserId = async () => {
  if (!(req.headers.authorization || '').startsWith('Bearer ')) fail(401, 'Unauthorized');
  return (await identity(req)).id;
};

try {
  if (req.method === 'POST' && path === '/api/auth/session/sync') {
    const data = await body(req);
    // isVerified is derived from the server-verified Supabase session only.
    // Client-supplied userId/providerUid/identifier/isVerified are claims and
    // are never trusted (a claimed providerUid must match the derived one).
    const user = await identity(req);
    const link = deriveVerifiedIdentityFromSupabaseUser(user, {
      provider: data.provider, providerUid: data.providerUid || data.provider_uid,
    });
    return json(res, 200, await withUnifiedAuth(() => syncVerifiedIdentity(db, {
      userId: user.id, provider: link.provider, providerUid: link.providerUid,
      identifier: link.identifier, isVerified: true,
    })));
  }
  if (req.method === 'POST' && path === '/api/auth/username-register') {
    const data = await body(req);
    const username = normalizeUsername(data.username ?? data.identifier);
    if (!username) fail(400, 'اسم المستخدم يجب أن يكون 3-32 حرفاً إنجليزياً أو رقماً أو . _ -');
    if (typeof data.password !== 'string' || data.password.length < 6 || data.password.length > 1024) fail(400, 'كلمة المرور يجب أن تكون 6 أحرف على الأقل');
    if (!authReady || !env.SUPABASE_SERVICE_ROLE_KEY) fail(503, 'خدمة إنشاء الحسابات غير متصلة');
    enforceRateLimit(recoveryIpLimiter, 'register:' + (clientIp(req) || 'unknown'));
    if (db.prepare('SELECT id FROM users WHERE username = ? COLLATE NOCASE LIMIT 1').get(username)) fail(409, 'اسم المستخدم مستخدم بالفعل، اختر اسماً آخر');
    const syntheticEmail = `${username}@users.halla.invalid`;
    let createResponse;
    try {
      createResponse = await fetch(new URL('/auth/v1/admin/users', env.SUPABASE_URL), {
        method: 'POST',
        headers: { 'content-type': 'application/json', apikey: env.SUPABASE_SERVICE_ROLE_KEY, authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}` },
        body: JSON.stringify({ email: syntheticEmail, password: data.password, email_confirm: true, user_metadata: { username, nickname: String(data.displayName || username).slice(0, 60), gender: data.gender || '', country: data.country || '' } }),
        signal: AbortSignal.timeout(8000),
      });
    } catch { fail(503, 'تعذر الاتصال بخدمة الحسابات'); }
    const created = await createResponse.json().catch(() => null);
    if (!createResponse.ok || !created?.id) {
      if (createResponse.status === 422 || createResponse.status === 409) fail(409, 'اسم المستخدم مستخدم بالفعل، اختر اسماً آخر');
      fail(503, 'تعذر إنشاء الحساب الآن، حاول مرة أخرى');
    }
    upsertUser(db, { id: created.id, username, display_name: String(data.displayName || username).slice(0, 60), email: syntheticEmail, phone: null, last_ip: clientIp(req), last_login_at: new Date().toISOString() });
    const tokenResponse = await fetch(new URL('/auth/v1/token?grant_type=password', env.SUPABASE_URL), {
      method: 'POST', headers: { 'content-type': 'application/json', apikey: env.SUPABASE_PUBLISHABLE_KEY },
      body: JSON.stringify({ email: syntheticEmail, password: data.password }), signal: AbortSignal.timeout(8000),
    }).catch(() => null);
    const session = tokenResponse?.ok ? await tokenResponse.json().catch(() => null) : null;
    if (!session?.refresh_token) fail(503, 'تم إنشاء الحساب، سجّل الدخول باسم المستخدم');
    return json(res, 201, { ok: true, userId: created.id, username, supabaseRefreshToken: session.refresh_token });
  }
  if (req.method === 'POST' && path === '/api/auth/username-login') {
    const data = await body(req);
    const username = normalizeUsername(data.identifier);
    if (!username || typeof data.password !== 'string' || data.password.length < 1 || data.password.length > 1024) {
      fail(400, 'بيانات الدخول غير صالحة');
    }
    if (!authReady) fail(503, 'خدمة الحسابات غير متصلة');
    if (!isLoginMethodEnabled(db, 'username')) fail(403, 'طريقة تسجيل الدخول هذه متوقفة');

    const ipAddress = clientIp(req);
    const attemptLock = checkBruteForceLock(db, 'username', username);
    if (attemptLock.locked) {
      logLoginAttempt(db, {
        identifierMasked: maskIdentifier(username), provider: 'username', outcome: 'locked',
        failureReason: 'BRUTE_FORCE_LOCK', ipAddress,
      });
      fail(429, 'محاولات كثيرة. حاول مرة أخرى بعد قليل.');
    }
    const account = db.prepare(
      'SELECT id, email FROM users WHERE username = ? COLLATE NOCASE LIMIT 1'
    ).get(username);
    const email = typeof account?.email === 'string' && account.email.includes('@')
      ? account.email
      : `missing-${crypto.randomUUID()}@invalid.invalid`;
    let authResponse;
    try {
      authResponse = await fetch(new URL('/auth/v1/token?grant_type=password', env.SUPABASE_URL), {
        method: 'POST',
        headers: { 'content-type': 'application/json', apikey: env.SUPABASE_PUBLISHABLE_KEY },
        body: JSON.stringify({ email, password: data.password }),
        signal: AbortSignal.timeout(8000),
      });
    } catch {
      fail(503, 'تعذر الاتصال بخدمة الحسابات');
    }
    if (!authResponse.ok) {
      if (authResponse.status !== 400) {
        fail(authResponse.status === 429 ? 429 : 503, 'تعذر إتمام تسجيل الدخول الآن');
      }
      const authError = await authResponse.json().catch(() => null);
      if (authError?.code === 'email_not_confirmed' ||
          authError?.error_code === 'email_not_confirmed') {
        logLoginAttempt(db, {
          userId: account?.id, identifierMasked: maskIdentifier(username), provider: 'username',
          outcome: 'blocked', failureReason: 'EMAIL_NOT_CONFIRMED', ipAddress,
        });
        fail(403, 'الحساب يحتاج إلى تأكيد البريد الإلكتروني');
      }
      const attempt = recordFailedLoginAttempt(db, 'username', username);
      logLoginAttempt(db, {
        userId: account?.id, identifierMasked: maskIdentifier(username), provider: 'username',
        outcome: attempt.locked ? 'locked' : 'failed', failureReason: 'INVALID_PASSWORD', ipAddress,
      });
      fail(attempt.locked ? 429 : 401, attempt.locked
        ? 'محاولات كثيرة. حاول مرة أخرى بعد قليل.'
        : 'اسم المستخدم أو كلمة المرور غير صحيحة');
    }
    const authSession = await authResponse.json();
    const authUser = authSession?.user;
    if (!account || !authUser?.id || authUser.id !== account.id || !authSession.refresh_token) {
      const attempt = recordFailedLoginAttempt(db, 'username', username);
      logLoginAttempt(db, {
        userId: account?.id, identifierMasked: maskIdentifier(username), provider: 'username',
        outcome: attempt.locked ? 'locked' : 'failed', failureReason: 'INVALID_CREDENTIALS', ipAddress,
      });
      fail(attempt.locked ? 429 : 401, attempt.locked
        ? 'محاولات كثيرة. حاول مرة أخرى بعد قليل.'
        : 'اسم المستخدم أو كلمة المرور غير صحيحة');
    }
    if (!authUser.email_confirmed_at) fail(403, 'الحساب يحتاج إلى تأكيد البريد الإلكتروني');
    try {
      assertUserNotRestricted(db, authUser.id);
    } catch (error) {
      logLoginAttempt(db, {
        userId: authUser.id, identifierMasked: maskIdentifier(username), provider: 'username',
        outcome: 'blocked', failureReason: error.code || 'USER_RESTRICTED', ipAddress,
      });
      throw error;
    }
    clearFailedLoginAttempts(db, 'username', username);
    logLoginAttempt(db, {
      userId: authUser.id, identifierMasked: maskIdentifier(username), provider: 'username',
      outcome: 'success', ipAddress,
    });
    return json(res, 200, {
      ok: true,
      userId: authUser.id,
      supabaseRefreshToken: authSession.refresh_token,
    });
  }
  if (req.method === 'POST' && path === '/api/auth/unified-login') {
    const data = await body(req);
    const provider = String(data.provider || detectIdentifierType(data.identifier) || '').trim().toLowerCase();
    if (!['email', 'username', 'google', 'facebook', 'phone'].includes(provider)) {
      fail(400, 'طريقة تسجيل الدخول غير مدعومة');
    }
    // Explicit allowlist: client fields such as isVerified, verifiedProof or
    // userId in the body must never reach loginUnified.
    const login = {
      identifier: data.identifier ?? null, password: data.password ?? null, provider,
      providerUid: data.providerUid ?? data.provider_uid ?? null,
      ipAddress: clientIp(req), userAgent: req.headers['user-agent'] || '',
      deviceId: data.deviceId ?? data.device_id ?? null, platform: data.platform ?? null,
      deviceName: data.deviceName ?? data.device_name ?? null,
      rememberMe: Boolean(data.rememberMe ?? data.remember_me),
    };
    if (provider === 'email' || provider === 'phone') fail(403, 'الدخول بالبريد والهاتف متوقف مؤقتاً، استخدم اسم المستخدم');
    if (provider === 'username') {
      return json(res, 200, await withUnifiedAuth(() => loginUnified(db, login)));
    }
    // Google/Facebook/phone: the identifier alone proves nothing. Require a
    // Supabase access token (OAuth/OTP completed in the app), verify it
    // server-side via identity(), and derive the identity from that session.
    const user = await identity(req);
    const link = deriveVerifiedIdentityFromSupabaseUser(user, { provider, providerUid: login.providerUid });
    if (!isLoginMethodEnabled(db, provider)) fail(403, 'طريقة تسجيل الدخول هذه متوقفة');
    assertUserNotRestricted(db, user.id);
    syncVerifiedIdentity(db, {
      userId: user.id, provider: link.provider, providerUid: link.providerUid,
      identifier: link.identifier, isVerified: true,
    });
    return json(res, 200, await withUnifiedAuth(() => loginUnified(db, {
      ...login, providerUid: link.providerUid, identifier: login.identifier ?? link.identifier, verifiedProof: link,
    })));
  }
  if (req.method === 'GET' && path === '/api/auth/account-security') {
    const q = new URL(req.url, 'http://localhost').searchParams;
    const userId = await resolveCoreUserId({}, q);
    return json(res, 200, await withUnifiedAuth(() => ({ sessions: listUserSessions(db, userId) })));
  }
  if (req.method === 'POST' && path === '/api/auth/sessions/revoke') {
    const data = await body(req);
    const userId = await resolveCoreUserId(data);
    return json(res, 200, await withUnifiedAuth(() => revokeAuthSession(db, {
      ...data, user_id: userId, ip_address: clientIp(req)
    })));
  }
  if (req.method === 'POST' && path === '/api/auth/sessions/revoke-all') {
    const data = await body(req);
    const userId = await resolveCoreUserId(data);
    return json(res, 200, await withUnifiedAuth(() => revokeAllUserSessions(db, {
      ...data, user_id: userId, ip_address: clientIp(req)
    })));
  }
  if (req.method === 'POST' && path === '/api/auth/recovery/request') {
    const data = await body(req);
    enforceRateLimit(recoveryIpLimiter, clientIp(req) || 'unknown');
    const targetKey = crypto.createHash('sha256').update(String(data.channel || '') + ':' + String(data.target || '').trim().toLowerCase()).digest('hex');
    enforceRateLimit(recoveryTargetLimiter, targetKey);
    fail(403, 'استعادة الحساب بالبريد والهاتف متوقفة مؤقتاً'); const result = await requestRecoveryCode({ db, env, channel: data.channel, target: data.target });
    return json(res, result.status, result.body);
  }
  if (req.method === 'POST' && path === '/api/auth/recovery/complete') {
    const data = await body(req);
    return json(res, 200, await withUnifiedAuth(() => completeAccountRecovery(db, {
      ...data, ip_address: clientIp(req)
    })));
  }
  if (req.method === 'POST' && path === '/auth/login') { const data = await body(req); return json(res, 200, loginWithIdentity(db, { ...data, ip_address: clientIp(req) })); }
  if (req.method === 'POST' && path === '/auth/link-account') { const data = await body(req); const userId = await resolveCoreUserId(data); return json(res, 200, linkExternalAccount(db, { ...data, user_id: userId })); }
  if (req.method === 'POST' && path === '/auth/unlink-account') { const data = await body(req); const userId = await resolveCoreUserId(data); return json(res, 200, unlinkExternalAccount(db, { ...data, user_id: userId })); }
  if (req.method === 'GET' && path === '/users/me') { const q = new URL(req.url, 'http://localhost').searchParams; const userId = await resolveCoreUserId({}, q); const p = getMeProfile(db, userId); if (!p) fail(404, 'User not found'); return json(res, 200, p); }
  if (req.method === 'GET' && path === '/wallet/balance') { const q = new URL(req.url, 'http://localhost').searchParams; const userId = await resolveCoreUserId({}, q); return json(res, 200, getWalletBalance(db, userId)); }
  if (req.method === 'GET' && path === '/wallet/transactions') { const q = new URL(req.url, 'http://localhost').searchParams; const userId = await resolveCoreUserId(); return json(res, 200, { transactions: getWalletTransactions(db, userId, Number(q.get('limit') || 50), Number(q.get('offset') || 0)) }); }
  if (req.method === 'POST' && path === '/wallet/transfer') { const data = await body(req); const userId = await resolveCoreUserId(); const targetId = data.to_user_id || data.toUserId; const amount = Number(data.amount); if (typeof targetId !== 'string' || !targetId.trim()) fail(400, 'toUserId required'); if (!Number.isFinite(amount) || amount <= 0) fail(400, 'amount must be greater than zero'); if (targetId === userId) fail(400, 'Cannot transfer gold to the same user'); const balance = getWalletBalance(db, userId); if (balance.gold_balance < amount) fail(409, 'Insufficient gold balance'); return json(res, 200, transferGold(db, { to_user_id: targetId, from_user_id: userId, amount, reason: data.reason, room_id: data.room_id || data.roomId || null, idempotency_key: data.idempotency_key || data.idempotencyKey || null, metadata: data.metadata || {} })); }
  if (req.method === 'POST' && path === '/wallet/admin-adjustment') { const { adminId } = await requireRbac('wallets', 'grant'); const data = await body(req); return json(res, 200, adminAdjustGold(db, { ...data, amount_delta: data.amount_delta ?? data.amount, admin_actor_id: adminId, ip_address: clientIp(req) })); }
  if (req.method === 'GET' && path === '/levels/progress') { const q = new URL(req.url, 'http://localhost').searchParams; const userId = await resolveCoreUserId({}, q); return json(res, 200, getLevelProgress(db, userId)); }
  if (req.method === 'POST' && path === '/levels/xp') { const { adminId } = await requireRbac('users', 'edit'); const data = await body(req); if (typeof data.user_id !== 'string' || !data.user_id.trim()) fail(400, 'user_id required'); return json(res, 200, addUserXp(db, data.user_id, Number(data.xp_delta ?? data.xp ?? 0), data.reason || `admin:${adminId}`)); }
  if (req.method === 'POST' && path === '/admin/levels') { await requireRbac('users', 'edit'); const data = await body(req); return json(res, 200, upsertLevelRule(db, data)); }
  if (req.method === 'GET' && path === '/badges') return json(res, 200, { badges: listBadges(db) });
  if (req.method === 'GET' && path === '/badges/my') { const q = new URL(req.url, 'http://localhost').searchParams; const userId = await resolveCoreUserId({}, q); return json(res, 200, { badges: getUserBadges(db, userId) }); }
  if (req.method === 'POST' && path === '/badges/purchase') { const data = await body(req); const userId = await resolveCoreUserId(); return json(res, 200, purchaseBadge(db, { user_id: userId, badge_code: data.badge_code || data.badgeCode || data.badgeId, idempotency_key: data.idempotency_key || data.idempotencyKey || null })); }
  if (req.method === 'POST' && path === '/admin/badges') { await requireRbac('users', 'edit'); const data = await body(req); return json(res, 200, upsertBadge(db, data)); }
  if (req.method === 'POST' && path === '/admin/badges/grant') { const { adminId } = await requireRbac('users', 'edit'); const data = await body(req); return json(res, 200, adminGrantBadge(db, { ...data, granted_by: adminId })); }
  if (req.method === 'POST' && path === '/admin/badges/revoke') { const { adminId } = await requireRbac('users', 'edit'); const data = await body(req); return json(res, 200, adminRevokeBadge(db, { ...data, revoked_by: adminId })); }
  if (req.method === 'GET' && path === '/rooms/my') { const q = new URL(req.url, 'http://localhost').searchParams; const userId = await resolveCoreUserId({}, q); return json(res, 200, { rooms: getUserRooms(db, userId) }); }
  if (req.method === 'POST' && path === '/rooms/private') {
    const data = await body(req);
    const user = await identity(req);
    const userId = user.id;
    const roomName = data.title_ar || data.title || data.name;
    if (typeof roomName !== 'string' || !roomName.trim() || roomName.trim().length > 64) fail(400, 'Room name must contain 1 to 64 characters');
    let micCount = 8;
    // Every registered user may create their own room; ensure the local
    // profile exists first (username-only accounts may not be synced yet).
    try { const meta = user.user_metadata || {}; upsertUser(db, { id: userId, username: meta.username || meta.full_name || user.email || userId, display_name: meta.full_name || meta.nickname || meta.username || user.email || userId, email: user.email || null, phone: user.phone || null }); } catch {}
    if (user.app_metadata?.halaa_admin === true) {
      await requireRbac('voice_rooms', 'create');
    } else {
      const profile = getUserFullProfile(db, userId);
      if (!profile?.permissions?.some((permission) => permission.code === 'room.create' && permission.granted !== false)) fail(403, 'Room creation permission required');
      const roomLimit = Math.max(1, Number(profile.level_max_rooms) || 1);
      const micLimit = Math.max(2, Number(profile.level_max_mics) || 6);
      const ownedRooms = db.prepare("SELECT COUNT(*) AS count FROM rooms WHERE owner_user_id = ? AND status = 'active'").get(userId).count;
      if (ownedRooms >= roomLimit) fail(409, 'Room limit reached for the current level');
      micCount = Math.min(8, micLimit);
      if (data.mic_count !== undefined) {
        const requestedMicCount = Number(data.mic_count);
        if (!Number.isInteger(requestedMicCount) || requestedMicCount < 2 || requestedMicCount > micLimit) fail(400, 'Invalid room mic count for the current level');
        micCount = requestedMicCount;
      }
    }
    const createdRoom = createOrUpdatePrivateRoom(db, {
      owner_user_id: userId,
      title_ar: roomName.trim(),
      description: typeof data.description === 'string' ? data.description.trim() : '',
      category: typeof data.category === 'string' ? data.category.slice(0, 40) : 'general',
      privacy: 'private',
      max_members: data.max_members ?? data.maxMembers ?? 20,
      mic_count: micCount,
    });
    // Register as a live voice room so token/seat/owner checks work at once.
    write('room:'+createdRoom.room_id, { id: createdRoom.room_id, title: createdRoom.title_ar, category: createdRoom.category, owner: userId });
    write('rooms-config:'+createdRoom.room_id, { micCount, allowGuestMic: true, allowGuestEntry: true });
    const voiceRoom = centralAdmin.voiceRoom(createdRoom.room_id);
    Object.assign(voiceRoom, { name: createdRoom.title_ar, ownerId: userId, description: createdRoom.description || voiceRoom.description, category: createdRoom.category, accessMode: 'public', micCount, directSeatEnabled: true, requireSeatApproval: false, lockedSeats: [] });
    return json(res, 201, { ...createdRoom, id: createdRoom.room_id, title: createdRoom.title_ar, owner: userId });
  }
  if (req.method === 'POST' && path === '/rooms/members') {
    const data = await body(req);
    const user = await identity(req);
    const roomId = typeof data.room_id === 'string' ? data.room_id : '';
    if (!roomId) fail(400, 'room_id required');
    const room = db.prepare('SELECT owner_user_id FROM rooms WHERE room_id = ?').get(roomId);
    if (!room) fail(404, 'Room not found');
    let isAdmin = false;
    if (room.owner_user_id !== user.id) {
      if (user.app_metadata?.halaa_admin !== true) fail(403, 'Only the room owner may manage members');
      await requireRbac('voice_rooms', 'edit', { scope_type: 'room', scope_target: roomId });
      isAdmin = true;
    }
    const role = data.role || 'member';
    if (!['member', 'moderator', 'speaker', 'listener', 'owner'].includes(role)) fail(400, 'Invalid room member role');
    if (role === 'owner' && data.user_id !== room.owner_user_id) fail(403, 'Only the existing owner may keep the owner role');
    for (const key of ['can_speak', 'can_chat', 'banned']) {
      if (data[key] !== undefined && ![true, false, 0, 1].includes(data[key])) fail(400, `${key} must be a boolean`);
    }
    return json(res, 200, manageRoomMember(db, {
      ...data,
      role,
      assigned_by: user.id,
      actor_user_id: user.id,
      is_admin: isAdmin,
    }));
  }
  if (req.method === 'GET' && path === '/admin/users') { await requireRbac('users', 'view'); const q = new URL(req.url, 'http://localhost').searchParams; return json(res, 200, listUsers(db, { search: q.get('search') || '', role: q.get('role') || '', status: q.get('status') || '', limit: Number(q.get('limit') || 50), offset: Number(q.get('offset') || 0) })); }
  if (req.method === 'GET' && path === '/admin/dashboard-summary') { await requireRbac('dashboard', 'view'); return json(res, 200, getAdminDashboardSummary(db)); }
  if (req.method === 'GET' && path === '/admin/audit-logs') { await requireRbac('audit_logs', 'view'); const q = new URL(req.url, 'http://localhost').searchParams; return json(res, 200, { logs: getAuditLogs(db, { limit: Number(q.get('limit') || 100), action: q.get('action') || null, target_id: q.get('target_id') || null }) }); }
  if (req.method === 'GET' && path === '/admin/rbac/catalog') { await requireRbac('roles', 'view'); return json(res, 200, getRbacCatalog()); }
  if (req.method === 'GET' && path === '/admin/rbac/roles') { await requireRbac('roles', 'view'); return json(res, 200, { roles: listRoles(db) }); }
  if (req.method === 'POST' && path === '/admin/rbac/roles') {
    const data = await body(req);
    const roleKey = data.role_key || data.roleCode;
    const exists = listRoles(db).some((role) => role.role_key === roleKey);
    const { adminId, check } = await requireRbac('roles', exists ? 'edit' : 'create');
    if (roleKey === 'super_admin' && check.role_key !== 'super_admin') fail(403, 'FORBIDDEN_SUPER_ADMIN');
    assertRolePermissionsDelegable(data.permissions, adminId, check.role_key);
    return json(res, 200, createOrUpdateRole(db, { ...data, role_key: roleKey, actor_admin_id: adminId }));
  }
  if (req.method === 'POST' && path === '/admin/rbac/roles/clone') {
    const data = await body(req);
    const { adminId, check } = await requireRbac('roles', 'create');
    const targetRoleKey = data.target_role_key || data.targetKey;
    if (targetRoleKey === 'super_admin' && check.role_key !== 'super_admin') fail(403, 'FORBIDDEN_SUPER_ADMIN');
    const source = listRoles(db).find((role) => role.role_key === (data.source_role_key || data.sourceKey));
    if (!source) fail(404, 'Source role not found');
    assertRolePermissionsDelegable(source.permissions, adminId, check.role_key);
    return json(res, 200, cloneRole(db, data.source_role_key || data.sourceKey, targetRoleKey, { ...data, actor_admin_id: adminId }));
  }
  if (req.method === 'GET' && path === '/admin/rbac/roles/compare') {
    await requireRbac('roles', 'view');
    const q = new URL(req.url, 'http://localhost').searchParams;
    return json(res, 200, compareRoles(db, q.get('roleA') || q.get('a'), q.get('roleB') || q.get('b')));
  }
  const rbacRoleDelMatch = path.match(/^\/admin\/rbac\/roles\/([^/]+)$/);
  if (req.method === 'DELETE' && rbacRoleDelMatch) {
    const { adminId, check } = await requireRbac('roles', 'delete');
    const roleCode = decodeURIComponent(rbacRoleDelMatch[1]);
    if (roleCode === 'super_admin' && check.role_key !== 'super_admin') fail(403, 'FORBIDDEN_SUPER_ADMIN');
    return json(res, 200, deleteRole(db, roleCode, adminId));
  }
  if (req.method === 'POST' && path === '/admin/rbac/scopes') {
    const { adminId } = await requireRbac('roles', 'grant');
    const data = await body(req);
    if (String(data.admin_id || '') === String(adminId)) fail(403, 'Cannot assign or escalate your own role');
    const targetRole = listRoles(db).find((role) => role.role_key === data.role_key && role.is_active);
    if (!targetRole) fail(400, 'Active target role required');
    const scopeType = data.scope_type || 'global';
    const scopeTarget = scopeType === 'global' ? '*' : String(data.scope_target || '').trim();
    if (scopeType !== 'global' && !scopeTarget) fail(400, 'scope_target required for scoped role grants');
    for (const permission of targetRole.permissions) {
      if (!permission.allowed) continue;
      const allowedAtScope = checkAdminPermission(db, {
        admin_id: adminId,
        section: permission.section,
        operation: permission.operation,
        scope_type: scopeType,
        scope_target: scopeTarget,
      });
      if (!allowedAtScope.allowed) fail(403, 'FORBIDDEN_PERMISSION_DELEGATION');
    }
    return json(res, 200, assignScopedRole(db, { ...data, scope_type: scopeType, scope_target: scopeTarget, granted_by: adminId }));
  }
  if (req.method === 'POST' && path === '/admin/rbac/check') {
    const adminId = await requireCoreAdmin();
    const data = await body(req);
    return json(res, 200, checkAdminPermission(db, { ...data, admin_id: adminId }));
  }
  if (req.method === 'POST' && path === '/admin/rbac/freeze') {
    const { adminId } = await requireRbac('admins', 'edit');
    const data = await body(req);
    return json(res, 200, freezeAdminAccount(db, { ...data, actor_admin_id: adminId }));
  }
  if (req.method === 'GET' && path === '/api/admin/auth/overview') {
    await requireRbac('admins', 'view');
    return json(res, 200, { overview: adminGetAuthOverview(db), stats: adminGetLoginStats(db) });
  }
  if (req.method === 'GET' && path === '/api/admin/auth/search') {
    await requireRbac('users', 'view');
    const q = new URL(req.url, 'http://localhost').searchParams.get('q') || '';
    return json(res, 200, { users: adminSearchUsersByAnyIdentifier(db, q) });
  }
  if (req.method === 'POST' && path === '/api/admin/auth/settings') {
    const { adminId } = await requireRbac('admins', 'manage_settings');
    const data = await body(req);
    return json(res, 200, adminSetAuthSetting(db, { settingKey: data.settingKey, settingValue: data.settingValue, updatedBy: adminId }));
  }
  if (req.method === 'POST' && path === '/api/admin/auth/restrict') {
    const data = await body(req);
    if (typeof data.active !== 'boolean') fail(400, 'active must be a boolean');
    const { adminId } = await requireRbac('moderation', data.active ? 'ban' : 'unban');
    return json(res, 200, adminRestrictUser(db, { userId: data.userId, restrictionType: data.restrictionType, reason: data.reason, issuedBy: adminId, expiresAt: data.expiresAt, active: data.active }));
  }
  if (req.method === 'GET' && path === '/admin/feature-flags') {
    await requireRbac('feature_flags', 'view');
    return json(res, 200, { flags: listFeatureFlags(db) });
  }
  if (req.method === 'POST' && path === '/admin/feature-flags') {
    const data = await body(req);
    const flagKey = data.flag_key || data.flagKey;
    if (typeof data.enabled !== 'boolean') fail(400, 'enabled must be a boolean');
    const { adminId } = await requireRbac('feature_flags', data.enabled ? 'enable' : 'disable');
    return json(res, 200, setFeatureFlag(db, { flag_key: flagKey, enabled: data.enabled, reason: data.reason, warning_message: data.warning_message, updated_by: adminId }));
  }
  if (req.method === 'GET' && path === '/admin/economy') { await requireRbac('economy', 'view'); return json(res, 200, getEconomySettings(db)); }
  if (req.method === 'POST' && path === '/admin/economy') { const { adminId } = await requireRbac('economy', 'edit'); const data = await body(req); return json(res, 200, updateEconomySettings(db, { settings: data.settings || data, updated_by: adminId })); }
  if (req.method === 'GET' && path === '/admin/tasks') { await requireRbac('tasks', 'view'); return json(res, 200, { tasks: listTasks(db) }); }
  if (req.method === 'POST' && path === '/admin/tasks') { const { adminId } = await requireRbac('tasks', 'edit'); const data = await body(req); return json(res, 200, upsertTask(db, { ...data, updated_by: adminId })); }
  if (req.method === 'GET' && path === '/admin/frames') { await requireRbac('frames', 'view'); return json(res, 200, { frames: listFrames(db) }); }
  if (req.method === 'POST' && path === '/admin/frames') { const { adminId } = await requireRbac('frames', 'edit'); const data = await body(req); return json(res, 200, upsertFrame(db, { ...data, updated_by: adminId })); }
  if (req.method === 'GET' && path === '/admin/restrictions') { await requireRbac('moderation', 'view'); const q = new URL(req.url, 'http://localhost').searchParams; return json(res, 200, { restrictions: listUserRestrictions(db, q.get('user_id') || q.get('userId') || null) }); }
  if (req.method === 'POST' && path === '/admin/restrictions') {
    const data = await body(req);
    if (typeof data.active !== 'boolean') fail(400, 'active must be a boolean');
    const { adminId } = await requireRbac('moderation', data.active ? 'ban' : 'unban');
    return json(res, 200, addUserRestriction(db, { ...data, issued_by: adminId }));
  }
  if (req.method === 'POST' && path === '/admin/room-permissions') { const { adminId } = await requireRbac('voice_rooms', 'edit'); const data = await body(req); return json(res, 200, setRoomPermission(db, { ...data, updated_by: adminId })); }
  if (req.method === 'GET' && path === '/admin/remote-config') { await requireRbac('remote_config', 'view'); const q = new URL(req.url, 'http://localhost').searchParams; return json(res, 200, getRemoteConfig(db, q.get('key') || q.get('config_key') || null)); }
  if (req.method === 'POST' && path === '/admin/remote-config') { const { adminId } = await requireRbac('remote_config', 'edit'); const data = await body(req); return json(res, 200, setRemoteConfig(db, { ...data, updated_by: adminId })); }
} catch (e) { if (!e.status && !e.statusCode) e.status = String(e.message || '').startsWith('FORBIDDEN') ? 403 : 400; throw e; }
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
      await requireRbac('content', 'edit');
      if(!validAd(data)) fail(400,'تحقق من بيانات الإعلان ومواعيده');
      write('homeAd',data);return json(res,200,{ok:true});
    }
    if(!isVoiceReady()) fail(503,'خدمة الصوت غير متصلة');
    if(typeof data.room!=='string'||data.room.length>80||(!roomIds.has(data.room)&&!read('room:'+data.room))) fail(404,'لم تُفعّل هذه الغرفة على الخادم');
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
    const token=new AccessToken(livekitApiKey,livekitApiSecret,{identity:user.id,name:String(user.user_metadata?.display_name||'عضو').slice(0,60),ttl:'5m',metadata:JSON.stringify({role})});
    token.addGrant({roomJoin:true,room,...grant(role),canUpdateOwnMetadata:false});
    return json(res,200,{url:livekitUrl,token:await token.toJwt(),role});
  } catch(e){if(e.retryAfterSeconds)res.setHeader('Retry-After',String(e.retryAfterSeconds));return json(res,e.status||e.statusCode||503,{error:(e.status||e.statusCode)?e.message:'تعذر إتمام الاتصال بالخدمة'});}
});
server.listen(Number(env.PORT||3000),'0.0.0.0',()=>{ backupScheduler.start(); });
// Clean shutdown: stop scheduling, let an in-flight backup finish, then
// close HTTP. A hard deadline keeps a hung backup/connection from blocking
// the platform's restart forever.
let shuttingDown=false;
const shutdown=(signal)=>{ if(shuttingDown) return; shuttingDown=true; console.log('[shutdown] '+signal+': stopping backup scheduler and HTTP server'); const force=setTimeout(()=>process.exit(1),25000); force.unref(); server.closeIdleConnections?.(); Promise.allSettled([backupScheduler.stop(),new Promise(resolve=>server.close(()=>resolve()))]).then(()=>{ clearTimeout(force); process.exit(0); }); };
process.on('SIGTERM',()=>shutdown('SIGTERM'));
process.on('SIGINT',()=>shutdown('SIGINT'));
