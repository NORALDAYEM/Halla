const MANAGER_ROLES = new Set(['owner', 'admin', 'moderator']);

function denied(code, error, statusCode = 403) {
  return { allowed: false, canPublish: false, code, error, statusCode };
}

export function isRoomBanActive(room, userId, now = Date.now()) {
  const ban = room?.bannedUsers?.[userId];
  if (!ban) return false;
  if (ban === true) return true;
  const until = Date.parse(ban.until || ban.expiresAt || '');
  return !Number.isFinite(until) || until > now;
}

export function evaluateVoiceRoomAccess({
  room = {}, userId, isGuest = false, role = 'listener', seated = false,
  allowGuestEntry = true, allowGuestMic = false, roomPassword = '',
  verifyPassword = () => false, now = Date.now(),
} = {}) {
  const manager = MANAGER_ROLES.has(role) || room.ownerId === userId || Boolean(room.moderators?.[userId]);
  if (!manager && isRoomBanActive(room, userId, now)) {
    return denied('ROOM_BANNED', 'تم منعك من دخول هذه الغرفة');
  }
  if (isGuest && allowGuestEntry === false && !manager) {
    return denied('GUEST_ENTRY_DISABLED', 'دخول الزائر للغرفة متوقف حالياً من الإدارة');
  }
  const mode = String(room.accessMode || 'public').toLowerCase();
  if (!manager && mode === 'closed') return denied('ROOM_CLOSED', 'هذه الغرفة مغلقة حالياً');
  if (!manager && mode === 'private' && isGuest) {
    return denied('ROOM_PRIVATE', 'هذه الغرفة خاصة بالأعضاء المسجلين');
  }
  if (!manager && ['friends', 'allowlist'].includes(mode)) {
    const allowed = Array.isArray(room.followers) && room.followers.includes(userId);
    if (!allowed) return denied('ROOM_RESTRICTED', 'الدخول لهذه الغرفة مقيد من الإدارة');
  }
  if (!manager && mode === 'password' && room.passwordHash) {
    if (!roomPassword) return denied('ROOM_PASSWORD_REQUIRED', 'يلزم إدخال كلمة مرور الغرفة', 401);
    if (!verifyPassword(roomPassword, room.passwordHash)) {
      return denied('ROOM_PASSWORD_INVALID', 'كلمة مرور الغرفة غير صحيحة', 401);
    }
  }
  const mutedMic = Array.isArray(room.mutedMicUsers) && room.mutedMicUsers.includes(userId);
  const canPublish = !mutedMic && (manager || !isGuest || allowGuestMic); // publish privilege up front, like appSign in the official ZEGO sample; UIKit seat logic gates the mic
  return {
    allowed: true,
    canPublish,
    mutedMic,
    manager,
    role: manager ? (role === 'listener' ? 'moderator' : role) : (seated ? 'speaker' : 'listener'),
  };
}

export function evaluateSeatTake({ room = {}, userId, index, access, now = Date.now() } = {}) {
  if (!access?.allowed) return access || denied('ROOM_FORBIDDEN', 'الدخول ممنوع');
  if (access.mutedMic && !access.manager) return denied('MIC_MUTED', 'الميكروفون مقفل من الإدارة');
  const locked = Array.isArray(room.lockedSeats) && room.lockedSeats.map(Number).includes(Number(index));
  if (locked && !access.manager) return denied('SEAT_LOCKED', 'هذا المقعد مقفل من الإدارة', 409);
  if (!access.manager && (room.directSeatEnabled === false || room.requireSeatApproval === true)) {
    const approved = Array.isArray(room.requests) && room.requests.some((request) =>
      request?.userId === userId && request?.status === 'accepted' &&
      ['mic', 'seat', 'invite'].includes(String(request.type || 'mic')) &&
      (request.seatIndex == null || Number(request.seatIndex) === Number(index)));
    if (!approved) return denied('SEAT_APPROVAL_REQUIRED', 'الصعود على المقعد يحتاج موافقة إدارة الغرفة');
  }
  return { allowed: true, canPublish: true, code: null, error: null, statusCode: 200, now };
}
