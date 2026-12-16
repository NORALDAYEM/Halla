import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { hashRoomPassword } from '../../security/http-security.mjs';

const DEFAULT_PURPLE_THEME = {
  id: 'halaa_default_purple',
  name: 'البنفسجي الزجاجي الافتراضي',
  category: 'free',
  version: 1,
  minAppVersion: '3.2.0',
  price: 0,
  durationDays: 0,
  active: true,
  scope: 'all',
  roomIds: [],
  previewUrl: '',
  backgroundUrl: '',
  colors: {
    bgDark: '#100820',
    purpleDark: '#240B46',
    purplePrimary: '#711AC5',
    purpleGlow: '#AC45FF',
    pinkGlow: '#E44CFF',
    gold: '#FFD166',
    textPrimary: '#FFFFFF',
    textSecondary: '#C9B9DE',
    speaking: '#28E89C',
    muted: '#FF496C',
  },
  glass: { opacity: 0.22, sheetOpacity: 0.78, blurSigma: 18, borderRadius: 20, borderOpacity: 0.28 },
  components: {
    micShape: 'circle', micFrameStyle: 'glass_glow', speakingEffect: 'pulse_ring',
    chatBubbleStyle: 'glass_pill', announcementStyle: 'compact_glass',
    giftPanelStyle: 'purple_glass', adminPanelStyle: 'purple_glass', iconPack: 'default_glass', fontFamily: 'default',
  },
  updatedAt: new Date().toISOString(),
};

const BUILTIN_THEMES = [
  DEFAULT_PURPLE_THEME,
  {
    ...DEFAULT_PURPLE_THEME, id: 'halaa_royal_gold', name: 'الملكي الذهبي', category: 'royal', price: 500, durationDays: 30,
    colors: { bgDark: '#140E05', purpleDark: '#2C1E09', purplePrimary: '#B7791F', purpleGlow: '#ECC94B', pinkGlow: '#F6AD55', gold: '#FFD166', textPrimary: '#FFFFFF', textSecondary: '#EAD9B7', speaking: '#28E89C', muted: '#FF496C' },
  },
  {
    ...DEFAULT_PURPLE_THEME, id: 'halaa_ocean_aurora', name: 'أورورا المحيط', category: 'premium', price: 250, durationDays: 30,
    colors: { bgDark: '#061320', purpleDark: '#0B2742', purplePrimary: '#0E7490', purpleGlow: '#22D3EE', pinkGlow: '#38BDF8', gold: '#FFD166', textPrimary: '#FFFFFF', textSecondary: '#BAE6FD', speaking: '#28E89C', muted: '#FF496C' },
  },
  {
    ...DEFAULT_PURPLE_THEME, id: 'halaa_ramadan_nights', name: 'ليالي موسمية', category: 'seasonal', price: 0, durationDays: 14,
    colors: { bgDark: '#0B0A1F', purpleDark: '#1B1745', purplePrimary: '#4F46E5', purpleGlow: '#818CF8', pinkGlow: '#F59E0B', gold: '#FFD166', textPrimary: '#FFFFFF', textSecondary: '#C7D2FE', speaking: '#28E89C', muted: '#FF496C' },
  },
];

const DEFAULT_DYNAMIC_MENUS = [
  { id: 'tool_games', label: 'الألعاب', icon: 'sports_esports', actionKey: 'open_games', position: 'more_grid', order: 1, color: '#AC45FF', visible: true, requiredRole: 'all', targetTiers: ['all'], roomScope: 'all', sheetTitle: 'ألعاب الغرفة' },
  { id: 'tool_music', label: 'الموسيقى', icon: 'music_note', actionKey: 'open_music', position: 'more_grid', order: 2, color: '#E44CFF', visible: true, requiredRole: 'all', targetTiers: ['all'], roomScope: 'all', sheetTitle: 'الموسيقى' },
  { id: 'tool_pk', label: 'منافسات PK', icon: 'bolt', actionKey: 'open_pk', position: 'more_grid', order: 3, color: '#FF496C', visible: true, requiredRole: 'all', targetTiers: ['all'], roomScope: 'all', sheetTitle: 'منافسات PK' },
  { id: 'tool_tasks', label: 'المهام', icon: 'task_alt', actionKey: 'open_tasks', position: 'more_grid', order: 4, color: '#28E89C', visible: true, requiredRole: 'all', targetTiers: ['all'], roomScope: 'all', sheetTitle: 'المهام اليومية' },
  { id: 'tool_store', label: 'المتجر', icon: 'storefront', actionKey: 'open_store', position: 'more_grid', order: 5, color: '#FFD166', visible: true, requiredRole: 'all', targetTiers: ['all'], roomScope: 'all', sheetTitle: 'المتجر' },
  { id: 'tool_bag', label: 'الحقيبة', icon: 'backpack', actionKey: 'open_bag', position: 'more_grid', order: 6, color: '#AC45FF', visible: true, requiredRole: 'all', targetTiers: ['all'], roomScope: 'all', sheetTitle: 'حقيبة الممتلكات' },
  { id: 'tool_themes', label: 'الثيمات', icon: 'palette', actionKey: 'open_themes', position: 'more_grid', order: 7, color: '#E44CFF', visible: true, requiredRole: 'all', targetTiers: ['all'], roomScope: 'all', sheetTitle: 'ثيمات الغرفة' },
  { id: 'tool_frames', label: 'الإطارات', icon: 'filter_frames', actionKey: 'open_frames', position: 'more_grid', order: 8, color: '#FFD166', visible: true, requiredRole: 'all', targetTiers: ['all'], roomScope: 'all', sheetTitle: 'الإطارات' },
  { id: 'tool_vehicles', label: 'المركبات', icon: 'directions_car', actionKey: 'open_vehicles', position: 'more_grid', order: 9, color: '#38BDF8', visible: true, requiredRole: 'all', targetTiers: ['all'], roomScope: 'all', sheetTitle: 'مركبات الدخول' },
  { id: 'tool_vote', label: 'التصويت', icon: 'poll', actionKey: 'open_vote', position: 'more_grid', order: 10, color: '#28E89C', visible: true, requiredRole: 'all', targetTiers: ['all'], roomScope: 'all', sheetTitle: 'تصويت الغرفة' },
  { id: 'tool_events', label: 'الفعاليات', icon: 'celebration', actionKey: 'open_events', position: 'more_grid', order: 11, color: '#F59E0B', visible: true, requiredRole: 'all', targetTiers: ['all'], roomScope: 'all', sheetTitle: 'الفعاليات' },
  { id: 'tool_friends', label: 'الأصدقاء', icon: 'people', actionKey: 'open_friends', position: 'more_grid', order: 12, color: '#818CF8', visible: true, requiredRole: 'all', targetTiers: ['all'], roomScope: 'all', sheetTitle: 'الأصدقاء' },
  { id: 'tool_vip', label: 'VIP / SVIP', icon: 'workspace_premium', actionKey: 'open_vip', position: 'more_grid', order: 13, color: '#FFD166', visible: true, requiredRole: 'all', targetTiers: ['all'], roomScope: 'all', sheetTitle: 'عضويات VIP و SVIP' },
  { id: 'tool_settings', label: 'إعدادات الغرفة', icon: 'settings', actionKey: 'open_room_admin', position: 'more_grid', order: 14, color: '#C9B9DE', visible: true, requiredRole: 'moderator', targetTiers: ['all'], roomScope: 'all', sheetTitle: 'لوحة إدارة الغرفة' },
];

const DEFAULT_GIFT_CATALOG = [
  { id: 'rose', name: 'وردة حمراء', category: 'normal', price: 10, emoji: '🌹', animated: false, effectType: 'float', mediaUrl: '' },
  { id: 'coffee', name: 'قهوة عربية', category: 'normal', price: 25, emoji: '☕', animated: false, effectType: 'float', mediaUrl: '' },
  { id: 'diamond', name: 'ماسة لامعة', category: 'special', price: 100, emoji: '💎', animated: true, effectType: 'sparkle', mediaUrl: '' },
  { id: 'bouquet', name: 'باقة فاخرة', category: 'special', price: 180, emoji: '💐', animated: true, effectType: 'sparkle', mediaUrl: '' },
  { id: 'crown', name: 'تاج ملكي', category: 'luxury', price: 500, emoji: '👑', animated: true, effectType: 'svga', mediaUrl: '' },
  { id: 'sports_car', name: 'سيارة رياضية', category: 'luxury', price: 5000, emoji: '🏎️', animated: true, effectType: 'svga', mediaUrl: '' },
  { id: 'castle', name: 'قصر الأحلام', category: 'royal', price: 12000, emoji: '🏰', animated: true, effectType: 'lottie', mediaUrl: '' },
  { id: 'vip_phoenix', name: 'عنقاء VIP', category: 'vip', price: 8000, emoji: '🦅', animated: true, effectType: 'svga', mediaUrl: '' },
  { id: 'eid_lantern', name: 'فانوس المناسبة', category: 'occasions', price: 300, emoji: '🏮', animated: true, effectType: 'lottie', mediaUrl: '' },
];

const DEFAULT_EMOJI_PACKS = [
  { id: 'pack_standard', name: 'الرموز العادية', category: 'standard', items: ['❤️', '😍', '😂', '😮', '😢', '👍', '👏', '🔥', '🎉', '👑', '🌹', '✨', '🙏', '💯', '🎶', '🎙️'] },
  { id: 'pack_halaa', name: 'رموز هلا الخاصة', category: 'halaa', items: ['💜', '⚡', '🌟', '🏆', '🎁', '💎', '🦋', '🌙', '🎵', '🫶'] },
  { id: 'pack_vip', name: 'رموز VIP', category: 'vip', items: ['👑', '🦁', '🐉', '🚀', '🏰', '💍', '🛸', '🎆'] },
  { id: 'pack_static', name: 'ملصقات ثابتة', category: 'static', items: ['مرحباً بالجميع 👋', 'أحلى غرفة 💜', 'عاش الصوت 🎙️', 'شكراً على الهدية 🎁', 'منورين ✨', 'كفو 🔥'] },
  { id: 'pack_animated', name: 'ملصقات متحركة', category: 'animated', items: ['🎊 احتفال!', '💫 دخول ملكي', '🔥 حماس عالي', '💎 دعم أسطوري', '🏆 بطل الغرفة'] },
];

const ALLOWED_ACTION_KEYS = new Set(DEFAULT_DYNAMIC_MENUS.map((m) => m.actionKey));

function defaultRoomRecord(roomId) {
  return {
    roomId, name: `غرفة ${roomId}`, avatarUrl: '', ownerId: null, ownerName: 'مالك الغرفة',
    description: 'مرحباً بكم في غرف هلا الصوتية، يرجى احترام الجميع.', category: 'دردشة صوتية',
    language: 'ar', country: 'SA', level: 1, badge: 'نجمة هلا', createdAt: new Date().toISOString(),
    welcomeMessage: 'مرحباً بك في هلا يرجى احترام بعضنا البعض والدردشة بطريقة لائقة تليق بالمجتمع.',
    rules: '1. الاحترام المتبادل.\n2. يمنع الإزعاج أو السبام.\n3. الالتزام بتعليمات المشرفين.',
    accessMode: 'public', passwordHash: '', maxMembers: 200, micCount: 5, micLayout: 'single_row',
    micSize: 'medium', directSeatEnabled: true, requireSeatApproval: false, lockedSeats: [],
    seatTierRestrictions: {}, ownerMicStyle: 'royal_gold', modMicStyle: 'purple_crown',
    chatPermission: 'all', allowImagesAndStickers: true, antiSpamIntervalMs: 1500, bannedWords: [],
    pinnedMessage: null, activeThemeId: DEFAULT_PURPLE_THEME.id, ownedThemeIds: [DEFAULT_PURPLE_THEME.id, 'halaa_ramadan_nights'],
    followers: [], moderators: {}, mutedChatUsers: [], mutedMicUsers: [], bannedUsers: {}, requests: [],
    announcements: [{ id: 'ann_welcome', senderId: 'system', senderName: 'إدارة الغرفة', senderAvatar: '', text: 'إشعار عام: مرحباً بالجميع في غرف هلا الصوتية 💜', color: '#AC45FF', effect: 'slide', scope: 'room', durationSec: 60, createdAt: new Date().toISOString() }],
    chatMessages: [], auditLog: [], stats: { supporters: {}, receivers: {}, activity: {} }, updatedAt: new Date().toISOString(),
  };
}

export function createVoiceRoomsRouter({ dataDir, sendJson, readJsonBody, authenticateAdminRequest, authorize, resolveUser, resolveOwner, roomRankings }) {
  const statePath = path.join(dataDir || path.join(process.cwd(), 'data'), 'voice-rooms-state.json');
  const state = {
    themes: BUILTIN_THEMES.map((t) => ({ ...t })), themeHistory: [],
    dynamicMenus: DEFAULT_DYNAMIC_MENUS.map((m) => ({ ...m })), giftCatalog: DEFAULT_GIFT_CATALOG.map((g) => ({ ...g })),
    emojiPacks: DEFAULT_EMOJI_PACKS.map((p) => ({ ...p })),
    champion: {
      enabled: true, title: 'مسابقة بطل الغرفة', subtitle: 'بطل الأسبوع', icon: 'crown', themeColor: '#FFD166',
      endsAt: new Date(Date.now() + 5 * 24 * 3600 * 1000).toISOString(),
      rules: 'يتم احتساب النقاط من الهدايا والتفاعل اليومي والوقت الفعلي على المايك.',
      prizes: [
        { rank: 1, title: 'إطار ملكي 30 يوم + 10,000 عملة', rewardCoins: 10000 },
        { rank: 2, title: 'إطار فضي 15 يوم + 5,000 عملة', rewardCoins: 5000 },
        { rank: 3, title: 'إطار برونزي 7 أيام + 2,500 عملة', rewardCoins: 2500 },
      ],
    },
    treasure: {
      enabled: true, title: 'كنز الحظ اليومي', chestStyle: 'royal_chest', cooldownMinutes: 60,
      conditionText: 'مكافأة مجانية مرتبطة بالنشاط اليومي والتواجد داخل الغرفة لمدة 10 دقائق دون أي رسوم.',
      rewards: [
        { id: 'r_coins_50', label: '50 عملة نشاط', type: 'coins', amount: 50 },
        { id: 'r_coins_100', label: '100 عملة نشاط', type: 'coins', amount: 100 },
        { id: 'r_frame_1d', label: 'إطار زجاجي لمدة يوم', type: 'frame', amount: 1 },
        { id: 'r_sticker', label: 'حزمة ملصقات هلا', type: 'sticker', amount: 1 },
      ],
      claimsByUser: {},
    },
    rooms: {}, privateMessages: {}, userBlocks: {}, reports: [],
  };

  function loadState() {
    try {
      if (fs.existsSync(statePath)) {
        const parsed = JSON.parse(fs.readFileSync(statePath, 'utf8'));
        if (parsed && typeof parsed === 'object') {
          if (Array.isArray(parsed.themes) && parsed.themes.length) state.themes = parsed.themes;
          if (Array.isArray(parsed.themeHistory)) state.themeHistory = parsed.themeHistory;
          if (Array.isArray(parsed.dynamicMenus) && parsed.dynamicMenus.length) state.dynamicMenus = parsed.dynamicMenus;
          if (Array.isArray(parsed.giftCatalog) && parsed.giftCatalog.length) state.giftCatalog = parsed.giftCatalog;
          if (Array.isArray(parsed.emojiPacks) && parsed.emojiPacks.length) state.emojiPacks = parsed.emojiPacks;
          if (parsed.champion) state.champion = { ...state.champion, ...parsed.champion };
          if (parsed.treasure) state.treasure = { ...state.treasure, ...parsed.treasure };
          if (parsed.rooms && typeof parsed.rooms === 'object') state.rooms = parsed.rooms;
          if (parsed.privateMessages && typeof parsed.privateMessages === 'object') state.privateMessages = parsed.privateMessages;
          if (parsed.userBlocks && typeof parsed.userBlocks === 'object') state.userBlocks = parsed.userBlocks;
        }
      }
    } catch {}
  }

  function saveState() {
    try {
      fs.mkdirSync(path.dirname(statePath), { recursive: true });
      fs.writeFileSync(statePath, JSON.stringify(state, null, 2), 'utf8');
    } catch {}
  }

  loadState();

  function getRoom(roomId) {
    const cleanId = String(roomId || 'halaa_main_room').trim() || 'halaa_main_room';
    if (!state.rooms[cleanId]) state.rooms[cleanId] = defaultRoomRecord(cleanId);
    const room = state.rooms[cleanId];
    if (resolveOwner) room.ownerId = resolveOwner(cleanId);
    return room;
  }

 function getVerifiedAdminActor(req) {
  if (typeof authenticateAdminRequest !== 'function') return null;
  try {
    const auth = authenticateAdminRequest(req);
    if (!auth || auth.ok === false) return null;
    const admin = auth.admin || auth.actor || (auth.ok ? auth : null);
    if (!admin) return null;
    return {
      userId: String(admin.id || admin.userId || '').trim(),
      userName: String(admin.username || admin.name || 'admin').trim(),
      role: admin.isSuperOwner ? 'super_owner' : String(admin.role || 'admin').trim().toLowerCase(),
      authenticated: true,
      isServerAdmin: true,
      request: req,
    };
  } catch {
    return null;
  }
}

function actorFromReq(req, body = {}) {
  const verifiedAdmin = getVerifiedAdminActor(req);
  if (verifiedAdmin && verifiedAdmin.userId) return verifiedAdmin;
  const serverUser = req.authUser || req.user || null;
  if (serverUser && (serverUser.id || serverUser.userId)) {
    return {
      userId: String(serverUser.id || serverUser.userId).trim(),
      userName: String(serverUser.name || serverUser.username || 'User').trim(),
      role: 'member',
      authenticated: true,
      isServerAdmin: false,
    };
  }
  return {
    userId: '',
    userName: String(req.headers['x-halaa-user-name'] || body.userName || body.actorName || 'Guest').trim(),
    role: 'member',
    authenticated: false,
    isServerAdmin: false,
  };
}

function hasRoomPermission(room, actor, permKey) {
  if (!actor || !actor.userId || !actor.authenticated) return false;
  if (actor.isServerAdmin) {
    try { authorize(actor.request,'rooms.manage',{type:'ROOM',resourceId:room.roomId}); return true; } catch { return false; }
  }
  if (room.ownerId === actor.userId) return true;
  const mod = room.moderators[actor.userId];
  return Boolean(mod && permKey && mod[permKey]);
}

  function pushAudit(room, actor, action, details = {}) {
    room.auditLog.unshift({ id: `aud_${crypto.randomBytes(6).toString('hex')}`, actorId: actor.userId || 'system', actorName: actor.userName || 'النظام', action, details, createdAt: new Date().toISOString() });
    if (room.auditLog.length > 200) room.auditLog.length = 200;
  }

  function buildLeaderboard(room, tab, period) {
    if (roomRankings && ['supporters','receivers','rooms','global'].includes(tab)) return roomRankings(room.roomId,tab,period);
    const multiplier = 1;
    if (tab === 'rooms' || tab === 'global') {
      return Object.values(state.rooms).map((r) => {
        const total = Object.values(r.stats.supporters || {}).reduce((acc, item) => acc + Number(item.points || 0), 0);
        return { id: r.roomId, name: r.name, avatarUrl: r.avatarUrl, level: r.level, points: Math.max(0, Math.round(total * multiplier)) };
      }).sort((a, b) => b.points - a.points).slice(0, 20);
    }
    const sourceMap = tab === 'receivers' ? room.stats.receivers : (tab === 'activity' || tab === 'members') ? room.stats.activity : room.stats.supporters;
    return Object.entries(sourceMap || {}).map(([id, entry]) => ({
      id, name: entry.name || id, avatarUrl: entry.avatarUrl || '', level: entry.level || 1,
      points: Math.max(0, Math.round(Number(entry.points || 0) * multiplier)),
    })).sort((a, b) => b.points - a.points).slice(0, 20);
  }

  async function handleRequest(req, res, urlObj) {
    const pathname = urlObj.pathname;
    const method = (req.method || 'GET').toUpperCase();
    if (!pathname.startsWith('/api/v1/voice-rooms') && !pathname.startsWith('/api/v1/admin/voice-rooms')) return false;

    try {
      if (!pathname.startsWith('/api/v1/admin/') && (method !== 'GET' || /private-messages|treasure|dynamic-menus/.test(pathname))) {
        const admin = getVerifiedAdminActor(req);
        if (!admin && (method !== 'GET' || /private-messages|treasure/.test(pathname) || req.headers.authorization)) {
          if (!resolveUser) throw Object.assign(new Error('Unauthorized'),{statusCode:401});
          req.authUser = await resolveUser(req);
        }
      }
      if (method === 'GET' && pathname === '/api/v1/voice-rooms/themes') {
        const roomId = urlObj.searchParams.get('roomId') || '';
        const room = roomId ? getRoom(roomId) : null;
        const activeTheme = state.themes.find((t) => t.id === (room?.activeThemeId || DEFAULT_PURPLE_THEME.id) && t.active !== false) || state.themes[0] || DEFAULT_PURPLE_THEME;
        sendJson(res, 200, { ok: true, activeTheme, themes: state.themes.filter((t) => t.active !== false), ownedThemeIds: room?.ownedThemeIds || [DEFAULT_PURPLE_THEME.id], defaultThemeId: DEFAULT_PURPLE_THEME.id });
        return true;
      }

      if (pathname === '/api/v1/admin/voice-rooms/themes') {
        authorize(req,method==='GET'?'dashboard.read':'rooms.manage');
        if (method === 'GET') { sendJson(res, 200, { ok: true, themes: state.themes, history: state.themeHistory.slice(0, 30) }); return true; }
        if (method === 'POST') {
          const body = await readJsonBody(req);
          const id = String(body.id || `theme_${crypto.randomBytes(4).toString('hex')}`).trim();
          const idx = state.themes.findIndex((t) => t.id === id);
          if (idx >= 0) { state.themeHistory.unshift({ ...state.themes[idx], archivedAt: new Date().toISOString() }); if (state.themeHistory.length > 50) state.themeHistory.length = 50; }
          const nextTheme = {
            ...DEFAULT_PURPLE_THEME, ...(idx >= 0 ? state.themes[idx] : {}), ...body, id,
            version: idx >= 0 ? Number(state.themes[idx].version || 1) + 1 : 1,
            colors: { ...DEFAULT_PURPLE_THEME.colors, ...(idx >= 0 ? state.themes[idx].colors : {}), ...(body.colors || {}) },
            glass: { ...DEFAULT_PURPLE_THEME.glass, ...(idx >= 0 ? state.themes[idx].glass : {}), ...(body.glass || {}) },
            components: { ...DEFAULT_PURPLE_THEME.components, ...(idx >= 0 ? state.themes[idx].components : {}), ...(body.components || {}) },
            updatedAt: new Date().toISOString(),
          };
          if (idx >= 0) state.themes[idx] = nextTheme; else state.themes.push(nextTheme);
          if (body.applyToAllRooms) Object.values(state.rooms).forEach((r) => { r.activeThemeId = id; });
          else if (Array.isArray(body.roomIds) && body.roomIds.length) body.roomIds.forEach((rid) => { getRoom(rid).activeThemeId = id; });
          saveState();
          sendJson(res, 200, { ok: true, theme: nextTheme });
          return true;
        }
      }

      if (method === 'POST' && pathname === '/api/v1/admin/voice-rooms/themes/restore') {
        authorize(req,method==='GET'?'dashboard.read':'rooms.manage');
        const body = await readJsonBody(req);
        const snap = state.themeHistory.find((h) => h.id === body.id && Number(h.version) === Number(body.version));
        if (!snap) { sendJson(res, 404, { ok: false, error: 'Theme version not found' }); return true; }
        const restored = { ...snap, version: Number(snap.version) + 1, updatedAt: new Date().toISOString() };
        delete restored.archivedAt;
        const idx = state.themes.findIndex((t) => t.id === restored.id);
        if (idx >= 0) state.themes[idx] = restored; else state.themes.push(restored);
        saveState();
        sendJson(res, 200, { ok: true, theme: restored });
        return true;
      }

      if (method === 'GET' && pathname === '/api/v1/voice-rooms/dynamic-menus') {
        const roomId = urlObj.searchParams.get('roomId') || '';
        const actor = actorFromReq(req);
        const role = roomId && hasRoomPermission(getRoom(roomId),actor,null) ? 'owner' : roomId && getRoom(roomId).moderators[actor.userId] ? 'moderator' : 'member';
        const menus = state.dynamicMenus
          .filter((m) => m.visible !== false)
          .filter((m) => m.roomScope === 'all' || (Array.isArray(m.roomIds) && m.roomIds.includes(roomId)))
          .filter((m) => m.requiredRole === 'all' || role === 'owner' || role === 'admin' || (m.requiredRole === 'moderator' && role === 'moderator'))
          .sort((a, b) => Number(a.order || 0) - Number(b.order || 0));
        sendJson(res, 200, { ok: true, menus });
        return true;
      }

      if (pathname === '/api/v1/admin/voice-rooms/dynamic-menus') {
        authorize(req,method==='GET'?'dashboard.read':'rooms.manage');
        if (method === 'GET') { sendJson(res, 200, { ok: true, menus: state.dynamicMenus, allowedActionKeys: Array.from(ALLOWED_ACTION_KEYS) }); return true; }
        if (method === 'POST') {
          const body = await readJsonBody(req);
          const incoming = Array.isArray(body.menus) ? body.menus : [body];
          for (const item of incoming) {
            if (!ALLOWED_ACTION_KEYS.has(item.actionKey)) { sendJson(res, 400, { ok: false, error: `Unsupported actionKey: ${item.actionKey}` }); return true; }
            const idx = state.dynamicMenus.findIndex((m) => m.id === item.id);
            if (idx >= 0) state.dynamicMenus[idx] = { ...state.dynamicMenus[idx], ...item }; else state.dynamicMenus.push(item);
          }
          state.dynamicMenus.sort((a, b) => Number(a.order || 0) - Number(b.order || 0));
          saveState();
          sendJson(res, 200, { ok: true, menus: state.dynamicMenus });
          return true;
        }
      }

      if (method === 'GET' && pathname === '/api/v1/voice-rooms/gifts/catalog') { sendJson(res, 200, { ok: true, gifts: state.giftCatalog }); return true; }
      if (method === 'GET' && pathname === '/api/v1/voice-rooms/emojis') { sendJson(res, 200, { ok: true, packs: state.emojiPacks }); return true; }

      if (method === 'POST' && pathname === '/api/v1/admin/voice-rooms/emojis') {
        authorize(req,method==='GET'?'dashboard.read':'rooms.manage');
        const body = await readJsonBody(req);
        if (body.id && Array.isArray(body.items)) {
          const idx = state.emojiPacks.findIndex((p) => p.id === body.id);
          if (idx >= 0) state.emojiPacks[idx] = { ...state.emojiPacks[idx], ...body }; else state.emojiPacks.push(body);
          saveState();
        }
        sendJson(res, 200, { ok: true, packs: state.emojiPacks });
        return true;
      }

      if (method === 'GET' && pathname === '/api/v1/voice-rooms/champion') {
        const room = getRoom(urlObj.searchParams.get('roomId') || 'halaa_main_room');
        const top10 = buildLeaderboard(room, 'supporters', 'week').slice(0, 10);
        sendJson(res, 200, { ok: true, champion: { ...state.champion, top10, currentChampion: top10[0] || null } });
        return true;
      }

      if (method === 'POST' && pathname === '/api/v1/admin/voice-rooms/champion') {
        authorize(req,method==='GET'?'dashboard.read':'rooms.manage');
        state.champion = { ...state.champion, ...(await readJsonBody(req)) };
        saveState();
        sendJson(res, 200, { ok: true, champion: state.champion });
        return true;
      }

      if (method === 'GET' && pathname === '/api/v1/voice-rooms/treasure') {
        const actor = actorFromReq(req);
        const userRecord = state.treasure.claimsByUser[actor.userId] || { count: 0, lastClaimAt: 0, history: [] };
        const cooldownMs = Number(state.treasure.cooldownMinutes || 60) * 60 * 1000;
        const remainingSec = Math.max(0, Math.ceil(((userRecord.lastClaimAt ? userRecord.lastClaimAt + cooldownMs : 0) - Date.now()) / 1000));
        sendJson(res, 200, {
          ok: true,
          treasure: {
            enabled: state.treasure.enabled, title: state.treasure.title, chestStyle: state.treasure.chestStyle,
            conditionText: state.treasure.conditionText, rewards: state.treasure.rewards,
            canClaim: state.treasure.enabled && remainingSec === 0, remainingSec, claimCount: userRecord.count, history: userRecord.history.slice(0, 20),
          },
        });
        return true;
      }

      if (method === 'POST' && pathname === '/api/v1/voice-rooms/treasure/claim') {
        const body = await readJsonBody(req);
        const actor = actorFromReq(req, body);
        if (!state.treasure.enabled) { sendJson(res, 403, { ok: false, error: 'كنز الحظ غير مفعل حاليًا' }); return true; }
        if (!actor.userId) { sendJson(res, 401, { ok: false, error: 'مطلوب تسجيل الدخول لاستلام المكافأة' }); return true; }
        const userRecord = state.treasure.claimsByUser[actor.userId] || { count: 0, lastClaimAt: 0, history: [] };
        const cooldownMs = Number(state.treasure.cooldownMinutes || 60) * 60 * 1000;
        const remainingMs = userRecord.lastClaimAt + cooldownMs - Date.now();
        if (remainingMs > 0) { sendJson(res, 429, { ok: false, error: 'يرجى الانتظار حتى انتهاء وقت الانتظار', remainingSec: Math.ceil(remainingMs / 1000) }); return true; }
        const picked = state.treasure.rewards[userRecord.count % state.treasure.rewards.length] || state.treasure.rewards[0];
        userRecord.count += 1;
        userRecord.lastClaimAt = Date.now();
        userRecord.history.unshift({ id: `claim_${crypto.randomBytes(4).toString('hex')}`, reward: picked, claimedAt: new Date().toISOString() });
        if (userRecord.history.length > 30) userRecord.history.length = 30;
        state.treasure.claimsByUser[actor.userId] = userRecord;
        saveState();
        sendJson(res, 200, { ok: true, reward: picked, claimCount: userRecord.count, history: userRecord.history.slice(0, 20) });
        return true;
      }

      if (method === 'POST' && pathname === '/api/v1/admin/voice-rooms/treasure') {
        authorize(req,method==='GET'?'dashboard.read':'rooms.manage');
        state.treasure = { ...state.treasure, ...(await readJsonBody(req)) };
        saveState();
        sendJson(res, 200, { ok: true, treasure: state.treasure });
        return true;
      }

      if (method === 'GET' && pathname === '/api/v1/voice-rooms/private-messages') {
        const actor = actorFromReq(req);
    if (!actor.authenticated || !actor.userId) {
      sendJson(res, 401, { ok: false, error: 'Unauthorized: authenticated user required' });
      return true;
    }
        const peerId = urlObj.searchParams.get('peerId') || '';
        const list = [];
        for (const [key, conv] of Object.entries(state.privateMessages)) {
          if (conv.participants.includes(actor.userId)) {
            if (!peerId || conv.participants.includes(peerId)) list.push({ id: key, ...conv, messages: conv.messages.slice(-50) });
          }
        }
        sendJson(res, 200, { ok: true, conversations: list, blockedUsers: state.userBlocks[actor.userId] || [] });
        return true;
      }

      if (method === 'POST' && pathname === '/api/v1/voice-rooms/private-messages') {
        const body = await readJsonBody(req);
        const actor = actorFromReq(req, body);
        const toUserId = String(body.toUserId || '').trim();
        const text = String(body.text || '').trim();
        if (!actor.userId || !toUserId || !text) { sendJson(res, 400, { ok: false, error: 'بيانات الرسالة الخاصة غير مكتملة' }); return true; }
        if ((state.userBlocks[toUserId] || []).includes(actor.userId)) { sendJson(res, 403, { ok: false, error: 'لا يمكن إرسال رسالة لهذا المستخدم' }); return true; }
        const key = [actor.userId, toUserId].sort().join('::');
        if (!state.privateMessages[key]) state.privateMessages[key] = { participants: [actor.userId, toUserId], peerName: body.toUserName || toUserId, messages: [] };
        const msg = { id: `pm_${crypto.randomBytes(5).toString('hex')}`, fromId: actor.userId, fromName: actor.userName, toId: toUserId, text: text.slice(0, 500), read: false, createdAt: new Date().toISOString() };
        state.privateMessages[key].messages.push(msg);
        if (state.privateMessages[key].messages.length > 200) state.privateMessages[key].messages.shift();
        saveState();
        sendJson(res, 200, { ok: true, message: msg });
        return true;
      }

      if (method === 'POST' && pathname === '/api/v1/voice-rooms/block') {
        const body = await readJsonBody(req);
        const actor = actorFromReq(req, body);
        const targetId = String(body.targetUserId || '').trim();
        if (!actor.userId || !targetId) { sendJson(res, 400, { ok: false, error: 'مطلوب معرف المستخدم' }); return true; }
        const set = new Set(state.userBlocks[actor.userId] || []);
        if (body.unblock) set.delete(targetId); else set.add(targetId);
        state.userBlocks[actor.userId] = Array.from(set);
        saveState();
        sendJson(res, 200, { ok: true, blockedUsers: state.userBlocks[actor.userId] });
        return true;
      }

      if (method === 'POST' && pathname === '/api/v1/voice-rooms/report') {
        const body = await readJsonBody(req);
        const actor = actorFromReq(req, body);
        const report = { id: `rep_${crypto.randomBytes(5).toString('hex')}`, reporterId: actor.userId || 'guest', roomId: String(body.roomId || ''), targetType: String(body.targetType || 'user'), targetId: String(body.targetId || ''), reason: String(body.reason || 'مخالفة').slice(0, 300), createdAt: new Date().toISOString() };
        state.reports.unshift(report);
        if (state.reports.length > 500) state.reports.length = 500;
        saveState();
        sendJson(res, 200, { ok: true, report });
        return true;
      }

      const roomMatch = pathname.match(/^\/api\/v1\/voice-rooms\/([^/]+)(\/.*)?$/);
      if (roomMatch) {
        const roomId = decodeURIComponent(roomMatch[1]);
        const sub = roomMatch[2] || '';
        const room = getRoom(roomId);

        if (method === 'GET' && (sub === '' || sub === '/state')) {
          const activeTheme = state.themes.find((t) => t.id === room.activeThemeId && t.active !== false) || state.themes[0] || DEFAULT_PURPLE_THEME;
          sendJson(res, 200, { ok: true, room: { ...room, passwordHash: undefined, hasPassword: Boolean(room.passwordHash), followersCount: room.followers.length, chatMessages: room.chatMessages.slice(-60), auditLog: room.auditLog.slice(0, 30) }, activeTheme });
          return true;
        }

        if (method === 'POST' && sub === '/follow') {
          const body = await readJsonBody(req);
          const actor = actorFromReq(req, body);
          const set = new Set(room.followers);
          if (set.has(actor.userId)) set.delete(actor.userId); else if (actor.userId) set.add(actor.userId);
          room.followers = Array.from(set);
          saveState();
          sendJson(res, 200, { ok: true, following: set.has(actor.userId), followersCount: room.followers.length });
          return true;
        }

        if (method === 'POST' && sub === '/settings') {
          const body = await readJsonBody(req);
          const actor = actorFromReq(req, body);
          if (!hasRoomPermission(room, actor, body.activeThemeId ? 'canChangeTheme' : null)) { sendJson(res, 403, { ok: false, error: 'ليست لديك صلاحية تعديل إعدادات الغرفة' }); return true; }
          const allowed = ['name', 'avatarUrl', 'description', 'category', 'language', 'country', 'welcomeMessage', 'rules', 'accessMode', 'maxMembers', 'micCount', 'micLayout', 'micSize', 'directSeatEnabled', 'requireSeatApproval', 'lockedSeats', 'seatTierRestrictions', 'ownerMicStyle', 'modMicStyle', 'chatPermission', 'allowImagesAndStickers', 'antiSpamIntervalMs', 'bannedWords', 'activeThemeId'];
          for (const key of allowed) if (body[key] !== undefined) room[key] = body[key];
          if (body.micCount !== undefined && ![5, 8, 10, 15, 20].includes(Number(body.micCount))) room.micCount = 5;
          if (body.micLayout !== undefined && !['single_row', 'zego_host_top'].includes(body.micLayout)) room.micLayout = 'single_row';
          if (typeof body.password === 'string') { if (body.password.length > 128) { sendJson(res, 400, { ok: false, error: 'كلمة مرور الغرفة طويلة جداً' }); return true; } room.passwordHash = body.password ? hashRoomPassword(body.password) : ''; }
          room.updatedAt = new Date().toISOString();
          pushAudit(room, actor, 'update_room_settings', { keys: Object.keys(body) });
          saveState();
          sendJson(res, 200, { ok: true, room: { ...room, passwordHash: undefined } });
          return true;
        }

        if (method === 'GET' && sub === '/leaderboard') {
          const tab = urlObj.searchParams.get('tab') || 'supporters';
          const period = urlObj.searchParams.get('period') || 'day';
          sendJson(res, 200, { ok: true, tab, period, items: buildLeaderboard(room, tab, period) });
          return true;
        }

        if (method === 'GET' && sub === '/requests') { sendJson(res, 200, { ok: true, requests: room.requests }); return true; }

        if (method === 'POST' && sub === '/requests') {
          const body = await readJsonBody(req);
          const actor = actorFromReq(req, body);
          const reqItem = { id: `req_${crypto.randomBytes(5).toString('hex')}`, type: String(body.type || 'mic'), userId: actor.userId || String(body.userId || ''), userName: actor.userName, userAvatar: String(body.userAvatar || ''), userLevel: Number(body.userLevel || 1), seatIndex: body.seatIndex ?? null, note: String(body.note || '').slice(0, 160), status: 'pending', createdAt: new Date().toISOString() };
          room.requests.unshift(reqItem);
          if (room.requests.length > 100) room.requests.length = 100;
          saveState();
          sendJson(res, 200, { ok: true, request: reqItem });
          return true;
        }

        if (method === 'POST' && sub === '/requests/resolve') {
          const body = await readJsonBody(req);
          const actor = actorFromReq(req, body);
          if (!hasRoomPermission(room, actor, 'canManageMics')) { sendJson(res, 403, { ok: false, error: 'ليست لديك صلاحية معالجة الطلبات' }); return true; }
          const target = room.requests.find((r) => r.id === body.requestId);
          if (!target) { sendJson(res, 404, { ok: false, error: 'الطلب غير موجود' }); return true; }
          target.status = body.decision === 'accept' ? 'accepted' : 'rejected';
          target.resolvedBy = actor.userId;
          target.resolvedAt = new Date().toISOString();
          pushAudit(room, actor, `request_${target.status}`, { requestId: target.id, type: target.type });
          saveState();
          sendJson(res, 200, { ok: true, request: target });
          return true;
        }

        if (method === 'GET' && sub === '/announcements') { sendJson(res, 200, { ok: true, announcements: room.announcements }); return true; }

        if (method === 'POST' && sub === '/announcements') {
          const body = await readJsonBody(req);
          const actor = actorFromReq(req, body);
          if (!hasRoomPermission(room, actor, 'canManageChat')) { sendJson(res, 403, { ok: false, error: 'ليست لديك صلاحية إدارة الإعلانات' }); return true; }
          if (body.action === 'delete' && body.id) { room.announcements = room.announcements.filter((a) => a.id !== body.id); }
          else {
            const ann = { id: body.id || `ann_${crypto.randomBytes(4).toString('hex')}`, senderId: actor.userId, senderName: actor.userName, senderAvatar: String(body.senderAvatar || ''), text: String(body.text || '').trim().slice(0, 300), color: String(body.color || '#AC45FF'), effect: String(body.effect || 'slide'), scope: body.scope === 'app' && actor.role === 'admin' ? 'app' : 'room', durationSec: Number(body.durationSec || 30), createdAt: new Date().toISOString() };
            const idx = room.announcements.findIndex((a) => a.id === ann.id);
            if (idx >= 0) room.announcements[idx] = ann; else room.announcements.unshift(ann);
            if (room.announcements.length > 30) room.announcements.length = 30;
          }
          pushAudit(room, actor, 'manage_announcement', { action: body.action || 'upsert' });
          saveState();
          sendJson(res, 200, { ok: true, announcements: room.announcements });
          return true;
        }

        if (method === 'GET' && sub === '/chat') {
          const limit = Math.min(100, Math.max(10, Number(urlObj.searchParams.get('limit') || 50)));
          sendJson(res, 200, { ok: true, messages: room.chatMessages.slice(-limit), pinnedMessage: room.pinnedMessage });
          return true;
        }

        if (method === 'POST' && sub === '/chat') {
          const body = await readJsonBody(req);
          const actor = actorFromReq(req, body);
          if (room.mutedChatUsers.includes(actor.userId)) { sendJson(res, 403, { ok: false, error: 'تم منعك من الكتابة في هذه الغرفة' }); return true; }
          const text = String(body.text || '').trim();
          if (!text) { sendJson(res, 400, { ok: false, error: 'الرسالة فارغة' }); return true; }
          const lower = text.toLowerCase();
          if (room.bannedWords.some((w) => w && lower.includes(String(w).toLowerCase()))) { sendJson(res, 400, { ok: false, error: 'تحتوي الرسالة على كلمات محظورة في الغرفة' }); return true; }
          const msg = { id: `msg_${crypto.randomBytes(5).toString('hex')}`, userId: actor.userId || 'guest', userName: actor.userName, userAvatar: String(body.userAvatar || ''), userBadge: String(body.userBadge || ''), nameColor: String(body.nameColor || '#FFFFFF'), bubbleStyle: String(body.bubbleStyle || 'default'), type: String(body.type || 'text'), text: text.slice(0, 400), replyTo: body.replyTo || null, mentions: Array.isArray(body.mentions) ? body.mentions : [], createdAt: new Date().toISOString() };
          room.chatMessages.push(msg);
          if (room.chatMessages.length > 300) room.chatMessages.shift();
          const act = room.stats.activity[msg.userId] || { name: msg.userName, avatarUrl: msg.userAvatar, level: 1, points: 0 };
          act.points += 5;
          room.stats.activity[msg.userId] = act;
          saveState();
          sendJson(res, 200, { ok: true, message: msg });
          return true;
        }

        if (method === 'POST' && sub === '/chat/moderate') {
          const body = await readJsonBody(req);
          const actor = actorFromReq(req, body);
          if (!hasRoomPermission(room, actor, 'canManageChat')) { sendJson(res, 403, { ok: false, error: 'ليست لديك صلاحية إدارة الدردشة' }); return true; }
          if (body.action === 'delete') room.chatMessages = room.chatMessages.filter((m) => m.id !== body.messageId);
          else if (body.action === 'pin') room.pinnedMessage = room.chatMessages.find((m) => m.id === body.messageId) || null;
          else if (body.action === 'unpin') room.pinnedMessage = null;
          pushAudit(room, actor, `chat_${body.action}`, { messageId: body.messageId });
          saveState();
          sendJson(res, 200, { ok: true, pinnedMessage: room.pinnedMessage });
          return true;
        }

        if (method === 'POST' && sub === '/moderators') {
          const body = await readJsonBody(req);
          const actor = actorFromReq(req, body);
          if (!hasRoomPermission(room, actor, null)) { sendJson(res, 403, { ok: false, error: 'فقط مالك الغرفة أو الإدارة يمكنهم تعديل المشرفين' }); return true; }
          const targetId = String(body.targetUserId || '').trim();
          if (!targetId) { sendJson(res, 400, { ok: false, error: 'مطلوب معرف العضو' }); return true; }
          if (body.action === 'remove') delete room.moderators[targetId];
          else room.moderators[targetId] = { userId: targetId, userName: String(body.targetUserName || targetId), roleName: String(body.roleName || 'مشرف'), canManageMics: body.canManageMics !== false, canKickBan: body.canKickBan !== false, canManageChat: body.canManageChat !== false, canChangeTheme: Boolean(body.canChangeTheme), canManageEvents: Boolean(body.canManageEvents), updatedAt: new Date().toISOString() };
          pushAudit(room, actor, `moderator_${body.action || 'assign'}`, { targetId });
          saveState();
          sendJson(res, 200, { ok: true, moderators: room.moderators });
          return true;
        }

        if (method === 'POST' && sub === '/members/action') {
          const body = await readJsonBody(req);
          const actor = actorFromReq(req, body);
          const action = String(body.action || '');
          const targetId = String(body.targetUserId || '').trim();
          const permNeeded = ['mute_chat', 'unmute_chat'].includes(action) ? 'canManageChat' : ['mute_mic', 'allow_speak', 'lock_seat', 'unlock_seat', 'remove_mic'].includes(action) ? 'canManageMics' : 'canKickBan';
          if (!hasRoomPermission(room, actor, permNeeded)) { sendJson(res, 403, { ok: false, error: 'ليست لديك صلاحية تنفيذ هذا الإجراء الإداري' }); return true; }
          if (action === 'mute_chat') room.mutedChatUsers = Array.from(new Set([...room.mutedChatUsers, targetId]));
          else if (action === 'unmute_chat') room.mutedChatUsers = room.mutedChatUsers.filter((id) => id !== targetId);
          else if (action === 'mute_mic') room.mutedMicUsers = Array.from(new Set([...room.mutedMicUsers, targetId]));
          else if (action === 'allow_speak') room.mutedMicUsers = room.mutedMicUsers.filter((id) => id !== targetId);
          else if (action === 'ban') room.bannedUsers[targetId] = { until: new Date(Date.now() + Math.max(1, Number(body.durationMinutes || 60)) * 60000).toISOString(), reason: String(body.reason || 'مخالفة قوانين الغرفة'), by: actor.userId };
          else if (action === 'unban') delete room.bannedUsers[targetId];
          else if (action === 'lock_seat') room.lockedSeats = Array.from(new Set([...room.lockedSeats, Number(body.seatIndex)]));
          else if (action === 'unlock_seat') room.lockedSeats = room.lockedSeats.filter((s) => s !== Number(body.seatIndex));
          pushAudit(room, actor, `member_${action}`, { targetId, seatIndex: body.seatIndex });
          saveState();
          sendJson(res, 200, { ok: true, lockedSeats: room.lockedSeats, mutedChatUsers: room.mutedChatUsers, mutedMicUsers: room.mutedMicUsers, bannedUsers: room.bannedUsers });
          return true;
        }
      }
      return false;
    } catch (err) {
      sendJson(res, err?.statusCode || err?.status || 500, { ok: false, error: err?.message || 'Voice rooms server error' });
      return true;
    }
  }

  // Account deletion: purge every trace of the user from voice-room state
  // (private messages, blocks, treasure claims, room memberships, chat,
  // announcements, audit entries, stats) and drop rooms they owned.
  // Safety reports about the user are kept with the target anonymized.
  function purgeUser(userId, ownedRoomIds = []) {
    const uid = String(userId || '');
    if (!uid) return { ok: false };
    const owned = new Set(ownedRoomIds.map(String));
    let privateConversations = 0;
    for (const [key, conv] of Object.entries(state.privateMessages || {})) {
      if (Array.isArray(conv?.participants) && conv.participants.includes(uid)) {
        delete state.privateMessages[key];
        privateConversations += 1;
      }
    }
    delete state.userBlocks[uid];
    for (const [owner, blocked] of Object.entries(state.userBlocks || {})) {
      if (Array.isArray(blocked)) state.userBlocks[owner] = blocked.filter((id) => id !== uid);
    }
    if (state.treasure?.claimsByUser) delete state.treasure.claimsByUser[uid];
    state.reports = (state.reports || [])
      .filter((report) => report.reporterId !== uid)
      .map((report) => (report.targetId === uid ? { ...report, targetId: 'deleted-user' } : report));
    let roomsRemoved = 0;
    for (const [roomId, room] of Object.entries(state.rooms || {})) {
      if (owned.has(roomId) || room.ownerId === uid) {
        delete state.rooms[roomId];
        roomsRemoved += 1;
        continue;
      }
      room.followers = (room.followers || []).filter((id) => id !== uid);
      room.mutedChatUsers = (room.mutedChatUsers || []).filter((id) => id !== uid);
      room.mutedMicUsers = (room.mutedMicUsers || []).filter((id) => id !== uid);
      if (room.moderators) delete room.moderators[uid];
      if (room.bannedUsers) delete room.bannedUsers[uid];
      room.requests = (room.requests || []).filter(
        (request) => request?.userId !== uid && request?.senderId !== uid && request?.actorId !== uid,
      );
      room.chatMessages = (room.chatMessages || []).filter(
        (message) => message?.senderId !== uid && message?.fromId !== uid && message?.userId !== uid,
      );
      room.announcements = (room.announcements || []).filter((item) => item?.senderId !== uid);
      if (room.pinnedMessage && [room.pinnedMessage.senderId, room.pinnedMessage.fromId, room.pinnedMessage.userId].includes(uid)) {
        room.pinnedMessage = null;
      }
      room.auditLog = (room.auditLog || [])
        .filter((entry) => entry?.actorId !== uid)
        .map((entry) => (entry?.details?.targetId === uid
          ? { ...entry, details: { ...entry.details, targetId: 'deleted-user' } }
          : entry));
      for (const bucket of ['supporters', 'receivers', 'activity']) {
        if (room.stats?.[bucket]) delete room.stats[bucket][uid];
      }
    }
    saveState();
    return { ok: true, privateConversations, roomsRemoved };
  }

  return { handleRequest, getRoom, purgeUser, state };
                  }
