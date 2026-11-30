import crypto from 'node:crypto';
import { HALLA_DOMAIN_EVENTS } from '../../platform/event-bus.mjs';

export class HallaGameEngineService {
  constructor({ communicationEngine = null, eventBus = null } = {}) {
    this.communicationEngine = communicationEngine;
    this.eventBus = eventBus;
    this.games = new Map();
    this.sessions = new Map();
    this.auditLog = [];
  }
  registerGame({ gameId, name, version = '1.0.0', enabled = true, settings = {}, rules = {}, requiredPermission = 'games.play', evaluateResult = null }) {
    if (!gameId || !name) throw new Error('gameId and name are required');
    const game = {
      gameId, name, version, enabled: Boolean(enabled), settings, rules, requiredPermission,
      evaluateResult: evaluateResult || ((input) => ({ winnerUserId: input.players?.[0] || null, rewardCoins: Number(settings.defaultRewardCoins || 0) })),
      createdAt: new Date().toISOString(),
    };
    this.games.set(gameId, game);
    return this.getGameMetadata(gameId);
  }
  setGameEnabled(gameId, enabled, { actor = 'admin' } = {}) {
    const game = this.games.get(gameId);
    if (!game) throw new Error(`Game not found: ${gameId}`);
    game.enabled = Boolean(enabled);
    this.auditLog.unshift({ timestamp: new Date().toISOString(), action: game.enabled ? 'game.enabled' : 'game.disabled', gameId, actor });
    return this.getGameMetadata(gameId);
  }
  removeGame(gameId, { actor = 'admin' } = {}) {
    const existed = this.games.delete(gameId);
    if (existed) this.auditLog.unshift({ timestamp: new Date().toISOString(), action: 'game.removed', gameId, actor });
    return { removed: existed, gameId };
  }
  getGameMetadata(gameId) {
    const game = this.games.get(gameId);
    if (!game) return null;
    return { gameId: game.gameId, name: game.name, version: game.version, enabled: game.enabled, settings: { ...game.settings }, rules: { ...game.rules }, requiredPermission: game.requiredPermission };
  }
  listCatalog({ includeDisabled = false } = {}) {
    const items = [];
    for (const game of this.games.values()) {
      if (!includeDisabled && !game.enabled) continue;
      items.push(this.getGameMetadata(game.gameId));
    }
    return items;
  }
  startSession({ gameId, roomId = null, players = [] }) {
    const game = this.games.get(gameId);
    if (!game) throw new Error(`Game not found: ${gameId}`);
    if (!game.enabled) { const err = new Error(`Game '${gameId}' is currently disabled`); err.code = 'GAME_DISABLED'; throw err; }
    const sessionId = crypto.randomUUID();
    const session = { sessionId, gameId, roomId, players: [...players], status: 'active', startedAt: new Date().toISOString(), result: null };
    this.sessions.set(sessionId, session);
    return session;
  }
  async completeSession(sessionId, { input = {}, actor = null } = {}) {
    const session = this.sessions.get(sessionId);
    if (!session) throw new Error(`Game session not found: ${sessionId}`);
    const game = this.games.get(session.gameId);
    if (!game) throw new Error(`Game not found: ${session.gameId}`);
    const result = await game.evaluateResult({ ...input, players: session.players, roomId: session.roomId });
    session.status = 'completed'; session.completedAt = new Date().toISOString(); session.result = result;
    if (this.eventBus) {
      await this.eventBus.publish({ type: HALLA_DOMAIN_EVENTS.GAME_COMPLETED, sourceModule: 'game_engine', idempotencyKey: `game_session:${sessionId}`, payload: { sessionId, gameId: session.gameId, roomId: session.roomId, result } });
    }
    if (this.communicationEngine && result?.winnerUserId && result?.rewardCoins > 0) {
      await this.communicationEngine.invoke({ callerModule: 'game_engine', targetModule: 'reward', contractName: 'grantGameReward', payload: { userId: result.winnerUserId, coins: result.rewardCoins, sessionId, gameId: session.gameId }, actor, idempotencyKey: `reward:${sessionId}` });
    }
    return session;
  }
}
