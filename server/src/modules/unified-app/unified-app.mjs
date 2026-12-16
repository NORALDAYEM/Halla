export const UNIFIED_SCHEMA_VERSION = 1;
export const UNIFIED_ROUTES = Object.freeze([
  { id: 'home', path: '/', labelAr: 'الرئيسية', surface: 'mobile' },
  { id: 'login', path: '/login', labelAr: 'تسجيل الدخول', surface: 'mobile' },
  { id: 'rooms', path: '/rooms', labelAr: 'الغرف الصوتية', surface: 'mobile' },
  { id: 'room', path: '/rooms/:roomId', labelAr: 'غرفة صوتية', surface: 'mobile' },
  { id: 'profile', path: '/profile', labelAr: 'الملف الشخصي', surface: 'mobile' },
  { id: 'wallet', path: '/wallet', labelAr: 'المحفظة', surface: 'mobile' },
  { id: 'admin', path: '/admin', labelAr: 'الإدارة', surface: 'admin-web' },
]);

export function normalizeTheme(control) {
  const theme = control?.theme || {};
  const tokens = theme.tokens || {};
  return {
    themeId: theme.id || 'halaa_default',
    version: Number(control?.version || 1),
    status: theme.status || 'PUBLISHED',
    nameAr: theme.nameAr || 'هلا الافتراضي',
    colors: tokens.colors || {},
    typography: tokens.typography || {},
    buttons: tokens.buttons || {},
    cards: tokens.cards || {},
    spacing: tokens.spacing || {},
    animations: tokens.animations || {},
    assets: tokens.assets || {},
  };
}

export function deriveConfig(legacyConfig, settings = {}) {
  const legacy = legacyConfig?.value || {};
  const features = {
    ...(legacy.features || {}),
    voiceRooms: settings['rooms.enabled'] !== false,
    privateChat: settings['chat.privateEnabled'] !== false,
    guestLogin: settings['auth.guestLogin'] !== false,
    gifts: settings['economy.giftsEnabled'] !== false,
    vip: settings['vip.enabled'] !== false,
    agencies: settings['vip.agenciesEnabled'] !== false,
    games: {
      ...(legacy.features?.games || {}),
      ludo: settings['games.enabled'] !== false && settings['games.ludo'] !== false,
      billiards: settings['games.enabled'] !== false && settings['games.billiards'] !== false,
      chess: settings['games.enabled'] !== false && settings['games.chess'] !== false,
      domino: settings['games.enabled'] !== false && settings['games.domino'] !== false,
      tarneeb: settings['games.enabled'] !== false && settings['games.tarneeb'] !== false,
    },
  };
  return {
    version: Number(legacyConfig?.version || 1),
    value: {
      ...legacy,
      maintenanceMode: settings['app.maintenanceMode'] === true,
      maintenanceMessage: settings['app.maintenanceMessage'] || legacy.maintenanceMessage || '',
      minAppVersion: settings['app.minVersion'] || legacy.minAppVersion || '3.2.2',
      forceUpdate: settings['app.forceUpdate'] === true,
      announcement: settings['app.announcementEnabled'] ? (settings['app.announcement'] || '') : '',
      features,
      settings,
    },
  };
}

export function sessionDescriptor(user, adminActor = null) {
  if (adminActor) {
    return {
      authenticated: true,
      kind: 'admin',
      userId: String(adminActor.id),
      displayName: adminActor.username || 'ADMIN',
      roles: adminActor.roles || (adminActor.isSuperOwner ? ['SUPER_OWNER'] : []),
      permissions: adminActor.permissions || (adminActor.isSuperOwner ? ['*'] : []),
    };
  }
  if (!user?.id) return { authenticated: false, kind: 'guest', userId: null, displayName: null, roles: ['GUEST'], permissions: [] };
  const admin = user.isCentralAdmin === true || user.app_metadata?.halaa_admin === true;
  return {
    authenticated: true,
    kind: admin ? 'admin' : (user.isGuest ? 'guest' : 'member'),
    userId: String(user.id),
    displayName: user.user_metadata?.display_name || user.user_metadata?.nickname || user.email || null,
    roles: admin ? [user.isSuperOwner ? 'SUPER_OWNER' : 'ADMIN'] : [user.isGuest ? 'GUEST' : 'USER'],
    permissions: admin && user.isSuperOwner ? ['*'] : [],
  };
}

export function buildUnifiedBootstrap({ controlCenter, controlSync, user = null, adminActor = null }) {
  const control = controlCenter.publicBootstrap();
  const settings = control.settings || {};
  return {
    ok: true,
    schemaVersion: UNIFIED_SCHEMA_VERSION,
    globalVersion: controlSync.globalVersion,
    app: {
      id: 'halla',
      name: settings['app.name'] || 'هلا',
      slogan: settings['app.slogan'] || '',
      defaultLanguage: settings['app.defaultLanguage'] || 'ar',
      roomsPlatforms: ['android', 'ios'],
      adminSurface: 'admin-web',
      unifiedApi: true,
    },
    session: sessionDescriptor(user, adminActor),
    navigation: { routes: UNIFIED_ROUTES, initialRoute: user?.id || adminActor ? '/' : '/login' },
    realtime: {
      stream: '/api/v1/app/events/stream',
      missedEvents: '/api/v1/app/events',
      acknowledge: '/api/v1/app/events/ack',
      roomEvents: '/api/v1/rooms/:roomId/events',
      version: controlSync.globalVersion,
    },
    config: deriveConfig(controlSync.getCurrentConfig(), settings),
    theme: normalizeTheme(control),
    controlCenter: control,
    endpoints: {
      bootstrap: '/api/v1/app/bootstrap',
      modulesBootstrap: '/api/v1/app/modules-bootstrap',
      adminControlCenter: '/api/v1/admin/control-center',
    },
  };
}
