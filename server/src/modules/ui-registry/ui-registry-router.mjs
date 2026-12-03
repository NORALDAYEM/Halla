function nowIso() {
  return new Date().toISOString();
}

function makeId(prefix) {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

function verifiedDisplayName(user) {
  const metadata = user?.user_metadata || user?.userMetadata || {};
  const candidates = [
    metadata.nickname,
    metadata.full_name,
    metadata.name,
    metadata.display_name,
    user?.email?.split('@')[0],
  ];
  for (const candidate of candidates) {
    const name = String(candidate || '').trim();
    if (name) return name.slice(0, 60);
  }
  return 'عضو هلا';
}

export function createUiRegistryRouter({
  sendJson,
  readJsonBody,
  authenticateAdminRequest = null,
  auditService = null,
  controlSync = null,
  handleCommerce = null,
  identity = null,
  manifestStore = null,
  authorizeConfig = null,
} = {}) {
  const subscribers = new Set();

  const manifest = {
    version: 1,
    updatedAt: nowIso(),
    screens: [
      { id: 'home', route: '/home', title: 'Home', enabled: true, requiredPermission: null, buttons: ['refresh', 'open_rooms'] },
      { id: 'rooms', route: '/rooms', title: 'Voice Rooms', enabled: true, requiredPermission: null, buttons: ['join_room', 'create_room'] },
      { id: 'moments', route: '/moments', title: 'Moments', enabled: true, requiredPermission: 'social.moments.view', buttons: ['create_moment', 'like_moment'] },
      { id: 'chats', route: '/chats', title: 'Live Chat', enabled: true, requiredPermission: 'social.chats.view', buttons: ['send_message'] },
      { id: 'gifts', route: '/gifts', title: 'Gifts Store', enabled: true, requiredPermission: 'gifts.view', buttons: ['send_gift'] },
      { id: 'wallet', route: '/wallet', title: 'Wallet', enabled: true, requiredPermission: 'wallet.view', buttons: ['transfer_coins'] },
      { id: 'levels', route: '/levels', title: 'Levels & Badges', enabled: true, requiredPermission: 'levels.view', buttons: ['view_leaderboard'] },
      { id: 'admin_ui', route: '/admin/ui', title: 'UI Control', enabled: true, requiredPermission: 'admin.ui.manage', buttons: ['save_manifest'] },
    ],
    tabs: [
      { id: 'tab_home', label: 'الرئيسية', route: '/home', icon: 'home', order: 1, enabled: true },
      { id: 'tab_rooms', label: 'الغرف', route: '/rooms', icon: 'mic', order: 2, enabled: true },
      { id: 'tab_moments', label: 'اللحظات', route: '/moments', icon: 'photo', order: 3, enabled: true },
      { id: 'tab_chats', label: 'الدردشة', route: '/chats', icon: 'chat', order: 4, enabled: true },
      { id: 'tab_wallet', label: 'المحفظة', route: '/wallet', icon: 'wallet', order: 5, enabled: true },
    ],
    features: {
      moments: { enabled: true, description: 'Social moments feed and likes' },
      live_chat: { enabled: true, description: 'Direct and room live messaging' },
      gifts_store: { enabled: true, description: 'Virtual gifts catalog and sending' },
      wallet: { enabled: true, description: 'User coin wallet and transfers' },
      levels_vip: { enabled: true, description: 'XP levels and leaderboard' },
      badges: { enabled: true, description: 'Achievement badges' },
      voice_rooms: { enabled: true, description: 'Audio rooms module' },
    },
    permissions: {
      canPostMoment: true,
      canLikeMoment: true,
      canSendChatMessage: true,
      canSendGift: true,
      canTransferWallet: true,
      canViewLeaderboard: true,
      canManageUiManifest: false,
    },
    themes: {
      activeThemeId: 'halla_royal_dark',
      mode: 'dark',
      primaryColor: '#6C47FF',
      accentColor: '#FFB800',
      availableThemes: ['halla_royal_dark', 'halla_light', 'ramadan_gold'],
    },
    systemMessages: [
      { id: 'welcome_banner', type: 'info', text: 'مرحباً بكم في منصة هلا', active: true },
    ],
  };

  const moments = [
    {
      id: 'mom_1',
      authorId: 'user_101',
      authorName: 'سارة',
      content: 'أجواء رائعة في الغرفة الصوتية اليوم!',
      mediaUrl: null,
      likesCount: 12,
      likedBy: [],
      createdAt: nowIso(),
    },
  ];

  const chats = [
    { id: 'chat_global', title: 'الدردشة العامة', type: 'group', updatedAt: nowIso() },
    { id: 'chat_vip', title: 'دردشة كبار الشخصيات', type: 'vip', updatedAt: nowIso() },
  ];

  const chatMessages = new Map([
    ['chat_global', [{ id: 'msg_1', chatId: 'chat_global', senderId: 'user_101', senderName: 'سارة', text: 'أهلاً بالجميع!', createdAt: nowIso() }]],
    ['chat_vip', []],
  ]);

  function emitRealtimeEvent(type, payload) {
    const evt = { type, payload, timestamp: nowIso() };
    for (const fn of subscribers) {
      try {
        fn(evt);
      } catch {
        // ignore subscriber errors
      }
    }
    if (controlSync && typeof controlSync.publish === 'function') {
      try {
        controlSync.publish(type, payload);
      } catch {
        // ignore sync errors
      }
    } else if (controlSync && typeof controlSync.emit === 'function') {
      try {
        controlSync.emit(type, payload);
      } catch {
        // ignore sync errors
      }
    }
    return evt;
  }

  function isFeatureEnabled(featureKey) {
    return manifest.features?.[featureKey]?.enabled !== false;
  }

  function requireFeature(res, featureKey) {
    if (!isFeatureEnabled(featureKey)) {
      sendJson(res, 403, {
        ok: false,
        error: 'FEATURE_DISABLED',
        feature: featureKey,
        message: `Feature '${featureKey}' is currently disabled by server configuration`,
      });
      return false;
    }
    return true;
  }

  function getEffectiveManifest(role = 'user') {
    const saved=manifestStore?.load();
    if (saved) Object.assign(manifest,saved);
    const isAdmin = role === 'admin' || role === 'super_admin';
    return {
      version: manifest.version,
      updatedAt: manifest.updatedAt,
      screens: manifest.screens.filter((s) => s.enabled && (isAdmin || s.id !== 'admin_ui')),
      allScreens: manifest.screens,
      tabs: manifest.tabs.filter((t) => t.enabled).sort((a, b) => a.order - b.order),
      features: manifest.features,
      permissions: {
        ...manifest.permissions,
        canPostMoment: isFeatureEnabled('moments') && manifest.permissions.canPostMoment,
        canLikeMoment: isFeatureEnabled('moments') && manifest.permissions.canLikeMoment,
        canSendChatMessage: isFeatureEnabled('live_chat') && manifest.permissions.canSendChatMessage,
        canSendGift: isFeatureEnabled('gifts_store') && isFeatureEnabled('wallet') && manifest.permissions.canSendGift,
        canTransferWallet: isFeatureEnabled('wallet') && manifest.permissions.canTransferWallet,
        canViewLeaderboard: isFeatureEnabled('levels_vip') && manifest.permissions.canViewLeaderboard,
        canManageUiManifest: isAdmin,
      },
      themes: manifest.themes,
      systemMessages: manifest.systemMessages.filter((m) => m.active !== false),
    };
  }

  async function handleRequest(req, res, url) {
    const method = (req.method || 'GET').toUpperCase();
    const pathname = url.pathname;
    if (handleCommerce && await handleCommerce(req,res,url)) return true;

    if (method === 'GET' && pathname === '/api/v1/ui/manifest') {
      let role = 'user';
      if (['admin','super_admin'].includes(url.searchParams.get('role'))) { authenticateAdminRequest(req); role='admin'; }
      sendJson(res, 200, { ok: true, manifest: getEffectiveManifest(role) });
      return true;
    }

    if (method === 'PATCH' && pathname === '/api/v1/admin/ui/manifest') {
      const admin = authorizeConfig?.(req);
      if (!admin) { sendJson(res,403,{ok:false,error:'FORBIDDEN'}); return true; }
      if (authenticateAdminRequest && !admin) {
        sendJson(res, 401, { ok: false, error: 'Unauthorized admin request' });
        return true;
      }
      if (admin.role && admin.role !== 'admin' && admin.role !== 'super_admin' && !admin.isAdmin) {
        sendJson(res, 403, { ok: false, error: 'FORBIDDEN_ADMIN_PERMISSION' });
        return true;
      }

      const body = await readJsonBody(req);
      getEffectiveManifest();
      const before=structuredClone(manifest);
      if (Array.isArray(body.screens)) manifest.screens = body.screens;
      if (Array.isArray(body.tabs)) manifest.tabs = body.tabs;
      if (body.features && typeof body.features === 'object') {
        for (const [key, val] of Object.entries(body.features)) {
          manifest.features[key] = { ...(manifest.features[key] || {}), ...val };
        }
      }
      if (body.permissions && typeof body.permissions === 'object') {
        manifest.permissions = { ...manifest.permissions, ...body.permissions };
      }
      if (body.themes && typeof body.themes === 'object') {
        manifest.themes = { ...manifest.themes, ...body.themes };
      }
      if (Array.isArray(body.systemMessages)) {
        manifest.systemMessages = body.systemMessages;
      }

      manifest.version += 1;
      manifest.updatedAt = nowIso();

      if (auditService && typeof auditService.log === 'function') {
        auditService.log({
          actor: admin.username || admin.id || 'admin',
          action: 'ui_manifest_updated',
          target: 'ui_manifest',
          metadata: { version: manifest.version },
        });
      }

      try { manifestStore?.save(manifest); } catch (err) {Object.assign(manifest,before);throw err;}
      const updatedManifest = getEffectiveManifest('admin');
      emitRealtimeEvent('ui_manifest_updated', { version: manifest.version, manifest: updatedManifest });
      sendJson(res, 200, { ok: true, event: 'ui_manifest_updated', manifest: updatedManifest });
      return true;
    }

    if (method === 'GET' && pathname === '/api/v1/social/moments') {
      if (!requireFeature(res, 'moments')) return true;
      let viewerId = '';
      if (typeof identity === 'function' && String(req.headers.authorization || '').startsWith('Bearer ')) {
        try {
          const viewer = await identity(req);
          viewerId = String(viewer?.id || viewer?.userId || '');
        } catch {
          // The moments feed stays public when an optional session has expired.
        }
      }
      const publicMoments = moments.map((moment) => {
        const { likedBy = [], ...publicMoment } = moment;
        return {
          ...publicMoment,
          liked: Boolean(viewerId && Array.isArray(likedBy) && likedBy.includes(viewerId)),
        };
      });
      sendJson(res, 200, { ok: true, moments: publicMoments });
      return true;
    }

    if (method === 'POST' && pathname === '/api/v1/social/moments') {
      if (!requireFeature(res, 'moments')) return true;
      if (!manifest.permissions.canPostMoment) {
        sendJson(res, 403, { ok: false, error: 'PERMISSION_DENIED' });
        return true;
      }
      const body = await readJsonBody(req);
      const content = String(body.content || '').trim();
      if (!content) {
        sendJson(res, 400, { ok: false, error: 'Moment content is required' });
        return true;
      }
      const user = await identity(req);
      const moment = {
        id: makeId('mom'),
        authorId: user.id,
        authorName: verifiedDisplayName(user),
        content,
        mediaUrl: body.mediaUrl || null,
        likesCount: 0,
        likedBy: [],
        createdAt: nowIso(),
      };
      moments.unshift(moment);
      emitRealtimeEvent('moment_created', { moment });
      sendJson(res, 201, { ok: true, moment });
      return true;
    }

    const likeMatch = pathname.match(/^\/api\/v1\/social\/moments\/([^/]+)\/like$/);
    if (method === 'POST' && likeMatch) {
      if (!requireFeature(res, 'moments')) return true;
      if (!manifest.permissions.canLikeMoment) {
        sendJson(res, 403, { ok: false, error: 'PERMISSION_DENIED' });
        return true;
      }
      const momentId = decodeURIComponent(likeMatch[1]);
      const moment = moments.find((m) => m.id === momentId);
      if (!moment) {
        sendJson(res, 404, { ok: false, error: 'Moment not found' });
        return true;
      }
      const userId = (await identity(req)).id;
      const idx = moment.likedBy.indexOf(userId);
      let liked;
      if (idx === -1) {
        moment.likedBy.push(userId);
        moment.likesCount += 1;
        liked = true;
      } else {
        moment.likedBy.splice(idx, 1);
        moment.likesCount = Math.max(0, moment.likesCount - 1);
        liked = false;
      }
      const { likedBy = [], ...publicMoment } = moment;
      sendJson(res, 200, { ok: true, moment: { ...publicMoment, liked } });
      return true;
    }

    if (method === 'GET' && pathname === '/api/v1/social/chats') {
      if (!requireFeature(res, 'live_chat')) return true;
      sendJson(res, 200, { ok: true, chats: chats.filter((chat) => chat.type !== 'vip') });
      return true;
    }

    const chatMsgMatch = pathname.match(/^\/api\/v1\/social\/chats\/([^/]+)\/messages$/);
    if (chatMsgMatch) {
      if (!requireFeature(res, 'live_chat')) return true;
      const chatId = decodeURIComponent(chatMsgMatch[1]);
      const chat = chats.find((item) => item.id === chatId);
      if (!chat) {
        sendJson(res, 404, { ok: false, error: 'Chat not found' });
        return true;
      }
      if (chat.type === 'vip') {
        sendJson(res, 403, { ok: false, error: 'لا يمكن فتح دردشة كبار الشخصيات قبل تفعيل التحقق من العضوية' });
        return true;
      }
      if (!chatMessages.has(chatId)) {
        chatMessages.set(chatId, []);
      }
      if (method === 'GET') {
        sendJson(res, 200, { ok: true, chatId, messages: chatMessages.get(chatId) });
        return true;
      }
      if (method === 'POST') {
        if (!manifest.permissions.canSendChatMessage) {
          sendJson(res, 403, { ok: false, error: 'PERMISSION_DENIED' });
          return true;
        }
        const body = await readJsonBody(req);
        const text = String(body.text || '').trim();
        if (!text) {
          sendJson(res, 400, { ok: false, error: 'Message text is required' });
          return true;
        }
        const user = await identity(req);
        const message = {
          id: makeId('msg'),
          chatId,
          senderId: user.id,
          senderName: verifiedDisplayName(user),
          text,
          createdAt: nowIso(),
        };
        chatMessages.get(chatId).push(message);
        emitRealtimeEvent('chat_message_created', { chatId, message });
        sendJson(res, 201, { ok: true, message });
        return true;
      }
    }

    return false;
  }

  return {
    handleRequest,
    subscribe(fn) {
      subscribers.add(fn);
      return () => subscribers.delete(fn);
    },
    getManifest: getEffectiveManifest,

  };
}
