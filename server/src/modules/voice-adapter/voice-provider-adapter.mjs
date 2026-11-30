import crypto from 'node:crypto';
import { HALLA_DOMAIN_EVENTS } from '../../platform/event-bus.mjs';

export class VoiceProviderAdapter {
  constructor({ providerName = 'ZEGOCLOUD', tokenGenerator = null, eventBus = null } = {}) {
    this.providerName = providerName;
    this.tokenGenerator = tokenGenerator;
    this.eventBus = eventBus;
    this.sessions = new Map();
    this.errorLog = [];
  }
  async connectRoom({ roomId, userId, role = 'listener' }) {
    if (!roomId || !userId) throw new Error('roomId and userId are required');
    const sessionId = crypto.randomUUID();
    const session = { sessionId, provider: this.providerName, roomId, userId, role, micEnabled: role === 'host' || role === 'speaker', connectionState: 'connected', connectedAt: new Date().toISOString(), updatedAt: new Date().toISOString() };
    this.sessions.set(sessionId, session);
    if (this.eventBus) {
      await this.eventBus.publish({ type: HALLA_DOMAIN_EVENTS.VOICE_CONNECTED, sourceModule: 'voice', payload: { sessionId, roomId, userId, role, provider: this.providerName } });
    }
    return session;
  }
  async issueToken({ roomId, userId, ttlSeconds = 3600 }) {
    if (!roomId || !userId) throw new Error('roomId and userId are required');
    if (this.tokenGenerator) return this.tokenGenerator({ roomId, userId, ttlSeconds });
    return { provider: this.providerName, roomId, userId, expiresInSeconds: ttlSeconds, tokenDelegatedToExistingEndpoint: '/api/token' };
  }
  toggleMicrophone(sessionId, enabled) {
    const session = this.sessions.get(sessionId);
    if (!session) throw new Error(`Voice session not found: ${sessionId}`);
    session.micEnabled = Boolean(enabled); session.updatedAt = new Date().toISOString();
    return { sessionId, micEnabled: session.micEnabled };
  }
  updateConnectionState(sessionId, state) {
    const session = this.sessions.get(sessionId);
    if (!session) throw new Error(`Voice session not found: ${sessionId}`);
    session.connectionState = state; session.updatedAt = new Date().toISOString();
    return { sessionId, connectionState: session.connectionState };
  }
  handleDisconnect(sessionId, { reason = 'client_disconnect' } = {}) {
    const session = this.sessions.get(sessionId);
    if (!session) return { sessionId, status: 'not_found' };
    session.connectionState = 'disconnected'; session.micEnabled = false; session.disconnectReason = reason; session.disconnectedAt = new Date().toISOString();
    return { sessionId, status: 'disconnected', reason };
  }
  recordVoiceError(error, context = {}) {
    this.errorLog.unshift({ timestamp: new Date().toISOString(), provider: this.providerName, message: error instanceof Error ? error.message : String(error), context });
    if (this.errorLog.length > 100) this.errorLog.length = 100;
  }
  getHealth() {
    const activeSessions = Array.from(this.sessions.values()).filter((s) => s.connectionState === 'connected').length;
    return { healthy: true, provider: this.providerName, activeSessions, recentErrorCount: this.errorLog.length };
  }
}
