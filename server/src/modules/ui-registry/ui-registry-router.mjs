function nowIso() {
  return new Date().toISOString();
}

function makeId(prefix) {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

export function createUiRegistryRouter({
  sendJson,
  readJsonBody,
  authenticateAdminRequest = null,
  auditService = null,
  controlSync = null,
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

  const giftCatalog = [
    { id: 'gift_rose', name: 'وردة', price: 10, xpValue: 20, icon: 'rose', enabled: true },
    { id: 'gift_crown', name: 'تاج ملكي', price: 100, xpValue: 250, icon: 'crown', enabled: true },
    { id: 'gift_falcon', name: 'صقر ذهبي', price: 500, xpValue: 1500, icon: 'falcon', enabled: true },
  ];

  const wallets = new Map([
    ['user_default', { userId: 'user_default', balance: 2500, currency: 'HALLA_COIN' }],
    ['user_101', { userId: 'user_101', balance: 1200, currency: 'HALLA_COIN' }],
    ['user_102', { userId: 'user_102', balance: 800, currency: 'HALLA_COIN' }],
  ]);

  const walletTransactions = [];
  const giftHistory = [];

  const userLevels = new Map([
    ['user_default', { userId: 'user_default', displayName: 'أنت', xp: 350, level: 2, badges: ['early_member', 'first_gift'] }],
    ['user_101', { userId: 'user_101', displayName: 'سارة', xp: 1850, level: 5, badges: ['top_host', 'vip_star'] }],
    ['user_102', { userId: 'user_102', displayName: 'خالد', xp: 920, level: 3, badges: ['active_chatter'] }],
  ]);

  const badgeCatalog = {
    early_member: { id: 'early_member', name: 'عضو مؤسس', description: 'انضم مبكراً للمنصة' },
    first_gift: { id: 'first_gift', name: 'أول هدية', description: 'أرسل أول هدية في المنصة' },
    top_host: { id: 'top_host', name: 'مضيف مميز', description: 'أدار غرفاً صوتية ناجحة' },
    vip_star: { id: 'vip_star', name: 'نجم VIP', description: 'وصل للمستوى الخامس' },
    active_chatter: { id: 'active_chatter', name: 'متفاعل نشط', description: 'نشر رسائل متفاعلة' },
  };

  function getOrCreateWallet(userId) {
    if (!wallets.has(userId)) {
      wallets.set(userId, { userId, balance: 1000, currency: 'HALLA_COIN' });
    }
    return wallets.get(userId);
  }

  function computeLevel(xp) {
    return Math.max(1, Math.floor(xp / 400) + 1);
  }

  function getOrCreateLevel(userId) {
    if (!userLevels.has(userId)) {
      userLevels.set(userId, { userId, displayName: userId, xp: 0, level: 1, badges: ['early_member'] });
    }
    const entry = userLevels.get(userId);
    entry.level = computeLevel(entry.xp);
    return entry;
  }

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

  function resolveUserId(req, url, body = null) {
    return (
      body?.userId ||
      body?.senderId ||
      url.searchParams.get('userId') ||
      req.headers['x-user-id'] ||
      'user_default'
    );
  }

  function getEffectiveManifest(role = 'user') {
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

    if (method === 'GET' && pathname === '/api/v1/ui/manifest') {
      const role = url.searchParams.get('role') || 'user';
      sendJson(res, 200, { ok: true, manifest: getEffectiveManifest(role) });
      return true;
    }

    if (method === 'PATCH' && pathname === '/api/v1/admin/ui/manifest') {
      const admin = authenticateAdminRequest ? authenticateAdminRequest(req) : { id: 'admin', role: 'admin' };
      if (authenticateAdminRequest && !admin) {
        sendJson(res, 401, { ok: false, error: 'Unauthorized admin request' });
        return true;
      }
      if (admin.role && admin.role !== 'admin' && admin.role !== 'super_admin' && !admin.isAdmin) {
        sendJson(res, 403, { ok: false, error: 'FORBIDDEN_ADMIN_PERMISSION' });
        return true;
      }

      const body = await readJsonBody(req);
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

      const updatedManifest = getEffectiveManifest('admin');
      emitRealtimeEvent('ui_manifest_updated', { version: manifest.version, manifest: updatedManifest });
      sendJson(res, 200, { ok: true, event: 'ui_manifest_updated', manifest: updatedManifest });
      return true;
    }

    if (method === 'GET' && pathname === '/api/v1/social/moments') {
      if (!requireFeature(res, 'moments')) return true;
      sendJson(res, 200, { ok: true, moments });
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
      const moment = {
        id: makeId('mom'),
        authorId: resolveUserId(req, url, body),
        authorName: body.authorName || 'مستخدم',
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
      const body = await readJsonBody(req);
      const userId = resolveUserId(req, url, body);
      const idx = moment.likedBy.indexOf(userId);
      if (idx === -1) {
        moment.likedBy.push(userId);
        moment.likesCount += 1;
      } else {
        moment.likedBy.splice(idx, 1);
        moment.likesCount = Math.max(0, moment.likesCount - 1);
      }
      sendJson(res, 200, { ok: true, moment });
      return true;
    }

    if (method === 'GET' && pathname === '/api/v1/social/chats') {
      if (!requireFeature(res, 'live_chat')) return true;
      sendJson(res, 200, { ok: true, chats });
      return true;
    }

    const chatMsgMatch = pathname.match(/^\/api\/v1\/social\/chats\/([^/]+)\/messages$/);
    if (chatMsgMatch) {
      if (!requireFeature(res, 'live_chat')) return true;
      const chatId = decodeURIComponent(chatMsgMatch[1]);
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
        const message = {
          id: makeId('msg'),
          chatId,
          senderId: resolveUserId(req, url, body),
          senderName: body.senderName || 'مستخدم',
          text,
          createdAt: nowIso(),
        };
        chatMessages.get(chatId).push(message);
        emitRealtimeEvent('chat_message_created', { chatId, message });
        sendJson(res, 201, { ok: true, message });
        return true;
      }
    }

    if (method === 'GET' && pathname === '/api/v1/gifts/catalog') {
      if (!requireFeature(res, 'gifts_store')) return true;
      sendJson(res, 200, { ok: true, gifts: giftCatalog.filter((g) => g.enabled) });
      return true;
    }

    if (method === 'POST' && pathname === '/api/v1/gifts/send') {
      if (!requireFeature(res, 'gifts_store')) return true;
      if (!requireFeature(res, 'wallet')) return true;
      if (!manifest.permissions.canSendGift) {
        sendJson(res, 403, { ok: false, error: 'PERMISSION_DENIED' });
        return true;
      }
      const body = await readJsonBody(req);
      const senderId = body.senderId || resolveUserId(req, url, body);
      const recipientId = body.recipientId || 'user_101';
      const quantity = Math.max(1, Number(body.quantity || 1));
      const gift = giftCatalog.find((g) => g.id === body.giftId && g.enabled);
      if (!gift) {
        sendJson(res, 404, { ok: false, error: 'Gift not found or disabled' });
        return true;
      }

      const totalCost = gift.price * quantity;
      const senderWallet = getOrCreateWallet(senderId);
      if (senderWallet.balance < totalCost) {
        sendJson(res, 400, { ok: false, error: 'INSUFFICIENT_BALANCE', balance: senderWallet.balance, required: totalCost });
        return true;
      }

      senderWallet.balance -= totalCost;
      const recipientWallet = getOrCreateWallet(recipientId);
      recipientWallet.balance += Math.floor(totalCost * 0.5);

      const tx = {
        id: makeId('tx'),
        type: 'gift_send',
        userId: senderId,
        targetUserId: recipientId,
        amount: -totalCost,
        giftId: gift.id,
        quantity,
        createdAt: nowIso(),
      };
      walletTransactions.unshift(tx);

      const xpEarned = gift.xpValue * quantity;
      const senderLevel = getOrCreateLevel(senderId);
      senderLevel.xp += xpEarned;
      senderLevel.level = computeLevel(senderLevel.xp);
      if (!senderLevel.badges.includes('first_gift')) {
        senderLevel.badges.push('first_gift');
      }

      const giftRecord = {
        id: makeId('grec'),
        senderId,
        recipientId,
        giftId: gift.id,
        giftName: gift.name,
        quantity,
        totalCost,
        xpEarned,
        createdAt: nowIso(),
      };
      giftHistory.unshift(giftRecord);

      emitRealtimeEvent('gift_sent', {
        giftRecord,
        senderBalance: senderWallet.balance,
        senderLevel,
      });

      sendJson(res, 200, {
        ok: true,
        event: 'gift_sent',
        giftRecord,
        wallet: senderWallet,
        levelProgress: senderLevel,
      });
      return true;
    }

    if (method === 'GET' && pathname === '/api/v1/wallet/balance') {
      if (!requireFeature(res, 'wallet')) return true;
      const userId = resolveUserId(req, url);
      sendJson(res, 200, { ok: true, wallet: getOrCreateWallet(userId) });
      return true;
    }

    if (method === 'GET' && pathname === '/api/v1/wallet/transactions') {
      if (!requireFeature(res, 'wallet')) return true;
      const userId = resolveUserId(req, url);
      const items = walletTransactions.filter((t) => t.userId === userId || t.targetUserId === userId);
      sendJson(res, 200, { ok: true, userId, transactions: items });
      return true;
    }

    if (method === 'POST' && pathname === '/api/v1/wallet/transfer') {
      if (!requireFeature(res, 'wallet')) return true;
      if (!manifest.permissions.canTransferWallet) {
        sendJson(res, 403, { ok: false, error: 'PERMISSION_DENIED' });
        return true;
      }
      const body = await readJsonBody(req);
      const fromUserId = body.fromUserId || resolveUserId(req, url, body);
      const toUserId = body.toUserId;
      const amount = Number(body.amount || 0);
      if (!toUserId || !Number.isFinite(amount) || amount <= 0) {
        sendJson(res, 400, { ok: false, error: 'Valid toUserId and positive amount are required' });
        return true;
      }
      if (fromUserId === toUserId) {
        sendJson(res, 400, { ok: false, error: 'Cannot transfer to the same wallet' });
        return true;
      }
      const fromWallet = getOrCreateWallet(fromUserId);
      if (fromWallet.balance < amount) {
        sendJson(res, 400, { ok: false, error: 'INSUFFICIENT_BALANCE', balance: fromWallet.balance });
        return true;
      }
      const toWallet = getOrCreateWallet(toUserId);
      fromWallet.balance -= amount;
      toWallet.balance += amount;

      const tx = {
        id: makeId('tx'),
        type: 'transfer',
        userId: fromUserId,
        targetUserId: toUserId,
        amount: -amount,
        createdAt: nowIso(),
      };
      walletTransactions.unshift(tx);
      emitRealtimeEvent('wallet_transferred', { fromUserId, toUserId, amount });
      sendJson(res, 200, { ok: true, transaction: tx, fromWallet, toWallet });
      return true;
    }

    if (method === 'GET' && pathname === '/api/v1/levels/progress') {
      if (!requireFeature(res, 'levels_vip')) return true;
      const userId = resolveUserId(req, url);
      const entry = getOrCreateLevel(userId);
      const nextLevelXp = entry.level * 400;
      const currentLevelBaseXp = (entry.level - 1) * 400;
      const progressPercent = Math.min(
        100,
        Math.round(((entry.xp - currentLevelBaseXp) / Math.max(1, nextLevelXp - currentLevelBaseXp)) * 100)
      );
      sendJson(res, 200, {
        ok: true,
        progress: { ...entry, nextLevelXp, progressPercent },
      });
      return true;
    }

    if (method === 'GET' && pathname === '/api/v1/levels/leaderboard') {
      if (!requireFeature(res, 'levels_vip')) return true;
      const leaderboard = Array.from(userLevels.values())
        .sort((a, b) => b.xp - a.xp)
        .map((entry, idx) => ({ rank: idx + 1, ...entry }));
      sendJson(res, 200, { ok: true, leaderboard });
      return true;
    }

    if (method === 'GET' && pathname === '/api/v1/badges/my') {
      if (!requireFeature(res, 'badges')) return true;
      const userId = resolveUserId(req, url);
      const entry = getOrCreateLevel(userId);
      const badges = entry.badges.map((id) => badgeCatalog[id] || { id, name: id, description: '' });
      sendJson(res, 200, { ok: true, userId, badges });
      return true;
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
    getGiftHistory: () => [...giftHistory],
  };
}
