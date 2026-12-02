import crypto from 'node:crypto';
import { HALLA_DOMAIN_EVENTS } from '../../platform/event-bus.mjs';
import { DynamicRulesEngine } from './dynamic-rules-engine.mjs';
import { HallaGiftsStoreRepository } from './gifts-store.repository.mjs';
import * as idriveStorage from '../../../idrive-storage.mjs';
export const DEFAULT_GIFTS_CATALOG = Object.freeze([
  { giftId: 'rose_glass', name: 'Glass Rose', price: 10, currency: 'GOLD', category: 'classic' },
  { giftId: 'royal_crown', name: 'Royal Crown', price: 500, currency: 'GOLD', category: 'vip' },
  { giftId: 'halaa_castle', name: 'Halla Castle', price: 2500, currency: 'GOLD', category: 'luxury' },
]);

export const EFFECT_CATEGORIES = Object.freeze([
  'gift', 'vehicle', 'entrance_effect', 'frame', 'badge',
  'chat_bubble', 'mic_ring', 'room_effect', 'theme', 'other',
]);

export const EFFECT_RARITIES = Object.freeze([
  'common', 'uncommon', 'rare', 'epic', 'legendary', 'mythic',
]);

export const ANIMATION_TYPES = Object.freeze([
  'lottie', 'svga', 'webp', 'gif', 'mp4', 'css', 'particle', 'none',
]);

function clone(value) {
  return value === undefined ? undefined : JSON.parse(JSON.stringify(value));
}

function createHttpError(message, statusCode = 400, code = 'EFFECT_ERROR') {
  const err = new Error(message);
  err.statusCode = statusCode;
  err.code = code;
  return err;
}

export class HallaGiftsStoreService {
  constructor({ communicationEngine = null, eventBus = null, rulesEngine = null, db = null, repository = null, idrive = idriveStorage, strictPersistence = (process.env.NODE_ENV === 'production') } = {}) {
    this.communicationEngine = communicationEngine;
    this.eventBus = eventBus;
    this.idrive = idrive;
    this.repository = repository || new HallaGiftsStoreRepository({ db, idrive: this.idrive });
    this.db = db || repository?.db || this.repository?.db || null;
    this.strictPersistence = Boolean(strictPersistence);
    
    this.gifts = new Map(DEFAULT_GIFTS_CATALOG.map((g) => [g.giftId, { ...g }]));
    this.inventories = new Map();

    // Dynamic Gift & Effects Engine state
    this.effects = new Map(); // id -> effect
    this.effectCodeIndex = new Map(); // code -> id
    this.effectVersions = new Map(); // effectId -> version[]
    this.effectRelations = new Map(); // effectId -> relation[]
    this.dynamicInventories = new Map(); // userId -> Map<effectId, inventoryEntry>
    this.effectStats = new Map(); // effectId -> stats
    this.idempotencyKeys = new Map(); // key -> { operationType, status, responsePayload, createdAt }
    this.assets = new Map(); // assetId -> { assetId, filename, contentType, buffer, sizeBytes, uploadedBy, createdAt }
    if (this.strictPersistence && !this._hasPersistentStore()) {
      throw createHttpError('Persistent database or repository is required in production mode', 503, 'PERSISTENT_STORE_REQUIRED');
    }
    if (this._isSqliteDb(this.db)) {
        this.db.exec('PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 10000;');
      this.db.exec('CREATE TABLE IF NOT EXISTS gifts_store_state (store_key TEXT PRIMARY KEY, payload TEXT NOT NULL, updated_at TEXT NOT NULL)');
      this._hydrateState();
    }
    
    this.rulesEngine = rulesEngine || new DynamicRulesEngine({
      db: this.db,
      repository: this.repository,
      giftsStoreService: this,
      eventBus: this.eventBus,
    });
  }

  _isSqliteDb(db) {
    return Boolean(db && typeof db.prepare === 'function' && typeof db.exec === 'function');
  }

  _hasPersistentStore() {
    return this._isSqliteDb(this.db) || Boolean(this.repository?.isDbConnected?.()) || Boolean(this.db && typeof this.db.query === 'function');
  }

  _hydrateState() {
    if (!this._isSqliteDb(this.db)) return;
    const row = this.db.prepare("SELECT payload FROM gifts_store_state WHERE store_key = 'main'").get();
    if (!row || !row.payload) return;
    const state = JSON.parse(row.payload);
    if (Array.isArray(state.gifts)) this.gifts = new Map(state.gifts);
    if (Array.isArray(state.inventories)) {
      this.inventories = new Map(
        state.inventories.map(([userId, entries]) => [userId, new Map(Array.isArray(entries) ? entries : [])])
      );
    }
    if (Array.isArray(state.effects)) this.effects = new Map(state.effects);
    if (Array.isArray(state.effectCodeIndex)) this.effectCodeIndex = new Map(state.effectCodeIndex);
    if (Array.isArray(state.effectVersions)) this.effectVersions = new Map(state.effectVersions);
    if (Array.isArray(state.effectRelations)) this.effectRelations = new Map(state.effectRelations);
    if (Array.isArray(state.dynamicInventories)) {
      this.dynamicInventories = new Map(
        state.dynamicInventories.map(([userId, entries]) => [userId, new Map(Array.isArray(entries) ? entries : [])])
      );
    }
    if (Array.isArray(state.effectStats)) this.effectStats = new Map(state.effectStats.map(([k, v]) => [k, { ...v, uniqueUsers: new Set(Array.isArray(v?.uniqueUsers) ? v.uniqueUsers : []) }]));
    if (Array.isArray(state.idempotencyKeys)) this.idempotencyKeys = new Map(state.idempotencyKeys);
    if (Array.isArray(state.assets)) {
      this.assets = new Map(
        state.assets.map(([assetId, a]) => {
          const { dataBase64, ...rest } = a || {};
          return [
            assetId,
            {
              ...rest,
              buffer: dataBase64 ? Buffer.from(dataBase64, 'base64') : (a?.buffer || Buffer.alloc(0)),
            },
          ];
        })
      );
    }
  }

  _persistState() {
    if (!this._isSqliteDb(this.db)) return;
    const payload = JSON.stringify({
      gifts: Array.from(this.gifts.entries()),
      inventories: Array.from(this.inventories.entries()).map(([userId, innerMap]) => [
        userId,
        Array.from(innerMap.entries()),
      ]),
      effects: Array.from(this.effects.entries()),
      effectCodeIndex: Array.from(this.effectCodeIndex.entries()),
      effectVersions: Array.from(this.effectVersions.entries()),
      effectRelations: Array.from(this.effectRelations.entries()),
      dynamicInventories: Array.from(this.dynamicInventories.entries()).map(([userId, innerMap]) => [
        userId,
        Array.from(innerMap.entries()),
      ]),
      effectStats: Array.from(this.effectStats.entries()).map(([k, v]) => [k, { ...v, uniqueUsers: Array.from(v?.uniqueUsers || []) }]),
      idempotencyKeys: Array.from(this.idempotencyKeys.entries()),
      assets: Array.from(this.assets.entries()).map(([assetId, a]) => {
        const { buffer, ...rest } = a || {};
        return [
          assetId,
          {
            ...rest,
            dataBase64: buffer ? Buffer.from(buffer).toString('base64') : (a?.dataBase64 || ''),
          },
        ];
      }),
    });
    const now = new Date().toISOString();
    this.db
      .prepare(
        "INSERT INTO gifts_store_state (store_key, payload, updated_at) VALUES ('main', ?, ?) ON CONFLICT(store_key) DO UPDATE SET payload = excluded.payload, updated_at = excluded.updated_at"
      )
      .run(payload, now);
  }
  
  // --- Legacy Gift Catalog & Sending ---
  listGifts() {
    return Array.from(this.gifts.values());
  }

  addGiftToCatalog(gift) {
    if (!gift?.giftId || !gift?.name || Number(gift.price) <= 0) {
      throw createHttpError('Valid giftId, name, and positive price are required', 400, 'INVALID_GIFT');
    }
    this.gifts.set(gift.giftId, { ...gift });
    this._persistState();
    return this.gifts.get(gift.giftId);
  }

  getUserInventory(userId) {
    const map = this.inventories.get(userId);
    return map ? Object.fromEntries(map.entries()) : {};
  }

  _grantInventoryItem(userId, itemId, qty = 1) {
    if (!this.inventories.has(userId)) this.inventories.set(userId, new Map());
    const map = this.inventories.get(userId);
    map.set(itemId, (map.get(itemId) || 0) + qty);
    this._persistState();
  }

  async sendGift({ senderId, recipientId, roomId, giftId, quantity = 1, idempotencyKey = null }) {
    return this._withIdempotency(idempotencyKey, 'send_gift', async () => {
    const gift = this.gifts.get(giftId);
    if (!gift) throw createHttpError(`Gift not found: ${giftId}`, 404, 'GIFT_NOT_FOUND');
    const qty = Number(quantity);
    if (!Number.isInteger(qty) || qty <= 0) throw createHttpError('Quantity must be a positive integer', 400, 'INVALID_QUANTITY');
    const totalPrice = gift.price * qty;

    if (this.communicationEngine) {
      const res = await this.communicationEngine.invoke({
        callerModule: 'gift',
        targetModule: 'wallet',
        contractName: 'debit',
        payload: { userId: senderId, amount: totalPrice, currency: gift.currency, reason: `gift:${giftId}` },
        idempotencyKey,
      });
      if (!res || res.ok === false) throw createHttpError(res?.error || 'Wallet debit failed', 402, 'WALLET_DEBIT_FAILED');
    }

    this._grantInventoryItem(recipientId, giftId, qty);
    const txId = crypto.randomUUID();
    if (this.eventBus) {
      this.eventBus.publish({ type: HALLA_DOMAIN_EVENTS.GIFT_SENT, sourceModule: 'gifts-store', idempotencyKey: idempotencyKey || txId, correlationId: txId, payload: {
        txId, senderId, recipientId, roomId, giftId, quantity: qty, totalPrice }
      });
    }
    return { txId, senderId, recipientId, roomId, giftId, quantity: qty, totalPrice, totalCost: totalPrice };
    });
  }

  // --- Dynamic Effects CRUD & Versioning ---
  _resolveEffectId(idOrCode) {
    if (this.effects.has(idOrCode)) return idOrCode;
    if (this.effectCodeIndex.has(idOrCode)) return this.effectCodeIndex.get(idOrCode);
    return null;
  }

  _ensureEffect(idOrCode) {
    const id = this._resolveEffectId(idOrCode);
    if (!id) throw createHttpError(`Effect not found: ${idOrCode}`, 404, 'EFFECT_NOT_FOUND');
    return this.effects.get(id);
  }

  _recordVersion(effect, { changeSummary = 'Update', changedBy = 'system', isRollback = false, rollbackFromVersion = null } = {}) {
    if (!this.effectVersions.has(effect.id)) this.effectVersions.set(effect.id, []);
    const versions = this.effectVersions.get(effect.id);
    const entry = {
      id: crypto.randomUUID(),
      effectId: effect.id,
      versionNumber: effect.currentVersion,
      snapshot: clone(effect),
      changeSummary,
      changedBy,
      isRollback,
      rollbackFromVersion,
      createdAt: new Date().toISOString(),
    };
    versions.push(entry);
    return clone(entry);
  }

  _getOrCreateStats(effectId) {
    if (!this.effectStats.has(effectId)) {
      this.effectStats.set(effectId, {
        effectId,
        viewsCount: 0,
        purchasesCount: 0,
        giftsSentCount: 0,
        equipsCount: 0,
        triggersCount: 0,
        totalCoinsSpent: 0,
        totalDiamondsSpent: 0,
        uniqueUsers: new Set(),
        updatedAt: new Date().toISOString(),
      });
    }
    return this.effectStats.get(effectId);
  }

  createEffect(payload = {}, actorId = 'system') {
    const code = String(payload.code || '').trim();
    const name = String(payload.name || '').trim();
    if (!code || !name) {
      throw createHttpError('Effect code and name are required', 400, 'INVALID_EFFECT');
    }
    if (this.effectCodeIndex.has(code)) {
      throw createHttpError(`Effect code already exists: ${code}`, 409, 'DUPLICATE_EFFECT_CODE');
    }
    const category = payload.category || 'gift';
    if (!EFFECT_CATEGORIES.includes(category)) {
      throw createHttpError(`Invalid category: ${category}`, 400, 'INVALID_CATEGORY');
    }
    const rarity = payload.rarity || 'common';
    if (!EFFECT_RARITIES.includes(rarity)) {
      throw createHttpError(`Invalid rarity: ${rarity}`, 400, 'INVALID_RARITY');
    }
    const animationType = payload.animationType || payload.animation_type || 'lottie';
    if (!ANIMATION_TYPES.includes(animationType)) {
      throw createHttpError(`Invalid animationType: ${animationType}`, 400, 'INVALID_ANIMATION_TYPE');
    }

    const now = new Date().toISOString();
    const id = payload.id || crypto.randomUUID();
    const effect = {
      id,
      code,
      name,
      nameAr: payload.nameAr ?? payload.name_ar ?? name,
      description: payload.description ?? '',
      descriptionAr: payload.descriptionAr ?? payload.description_ar ?? '',
      category,
      rarity,
      isActive: payload.isActive ?? payload.is_active ?? true,
      isFeatured: payload.isFeatured ?? payload.is_featured ?? false,
      sortOrder: Number(payload.sortOrder ?? payload.sort_order ?? 0),
      tags: Array.isArray(payload.tags) ? [...payload.tags] : [],
      metadata: payload.metadata && typeof payload.metadata === 'object' ? clone(payload.metadata) : {},
      animationType,
      assetUrl: payload.assetUrl ?? payload.asset_url ?? null,
      previewUrl: payload.previewUrl ?? payload.preview_url ?? null,
      thumbnailUrl: payload.thumbnailUrl ?? payload.thumbnail_url ?? null,
      soundUrl: payload.soundUrl ?? payload.sound_url ?? null,
      storageKey: payload.storageKey ?? payload.storage_key ?? null,
      storageBucket: payload.storageBucket ?? payload.storage_bucket ?? null,
      cdnUrl: payload.cdnUrl ?? payload.cdn_url ?? null,
      durationMs: Number(payload.durationMs ?? payload.duration_ms ?? 3000),
      fps: Number(payload.fps ?? 30),
      loopCount: Number(payload.loopCount ?? payload.loop_count ?? 1),
      isFullscreen: Boolean(payload.isFullscreen ?? payload.is_fullscreen ?? false),
      layerZIndex: Number(payload.layerZIndex ?? payload.layer_z_index ?? 100),
      scaleFactor: Number(payload.scaleFactor ?? payload.scale_factor ?? 1.0),
      positionAnchor: payload.positionAnchor ?? payload.position_anchor ?? 'center',
      kineticConfig: clone(payload.kineticConfig ?? payload.kinetic_config ?? {}),
      priceCoins: Number(payload.priceCoins ?? payload.price_coins ?? 0),
      priceDiamonds: Number(payload.priceDiamonds ?? payload.price_diamonds ?? 0),
      originalPriceCoins: payload.originalPriceCoins ?? payload.original_price_coins ?? null,
      discountPercent: Number(payload.discountPercent ?? payload.discount_percent ?? 0),
      currencyType: payload.currencyType ?? payload.currency_type ?? 'coins',
      isPurchasable: payload.isPurchasable ?? payload.is_purchasable ?? true,
      isGiftable: payload.isGiftable ?? payload.is_giftable ?? true,
      isTradeable: Boolean(payload.isTradeable ?? payload.is_tradeable ?? false),
      isRefundable: Boolean(payload.isRefundable ?? payload.is_refundable ?? false),
      cashbackPercent: Number(payload.cashbackPercent ?? payload.cashback_percent ?? 0),
      creatorSharePercent: Number(payload.creatorSharePercent ?? payload.creator_share_percent ?? 0),
      minLevel: Number(payload.minLevel ?? payload.min_level ?? 0),
      maxLevel: payload.maxLevel ?? payload.max_level ?? null,
      minVipTier: Number(payload.minVipTier ?? payload.min_vip_tier ?? 0),
      requiredBadgeId: payload.requiredBadgeId ?? payload.required_badge_id ?? null,
      requiredMembership: payload.requiredMembership ?? payload.required_membership ?? null,
      allowedRoles: Array.isArray(payload.allowedRoles ?? payload.allowed_roles) ? [...(payload.allowedRoles ?? payload.allowed_roles)] : [],
      allowedCountries: Array.isArray(payload.allowedCountries ?? payload.allowed_countries) ? [...(payload.allowedCountries ?? payload.allowed_countries)] : [],
      maxPerUser: payload.maxPerUser ?? payload.max_per_user ?? null,
      totalSupply: payload.totalSupply ?? payload.total_supply ?? null,
      remainingSupply: payload.remainingSupply ?? payload.remaining_supply ?? payload.totalSupply ?? payload.total_supply ?? null,
      validFrom: payload.validFrom ?? payload.valid_from ?? null,
      validUntil: payload.validUntil ?? payload.valid_until ?? null,
      eligibilityRules: clone(payload.eligibilityRules ?? payload.eligibility_rules ?? {}),
      currentVersion: 1,
      createdBy: actorId,
      updatedBy: actorId,
      createdAt: now,
      updatedAt: now,
    };

    this.effects.set(id, effect);
    this.effectCodeIndex.set(code, id);
    this.effectRelations.set(id, []);
    this._recordVersion(effect, { changeSummary: 'Initial version', changedBy: actorId });
    this._getOrCreateStats(id);
    this._persistState();
    return clone(effect);
  }

  getEffect(idOrCode) {
    return clone(this._ensureEffect(idOrCode));
  }

  listEffects(filters = {}) {
    let items = Array.from(this.effects.values());
    if (filters.category) items = items.filter((e) => e.category === filters.category);
    if (filters.rarity) items = items.filter((e) => e.rarity === filters.rarity);
    if (filters.isActive !== undefined) {
      const active = filters.isActive === true || filters.isActive === 'true';
      items = items.filter((e) => e.isActive === active);
    }
    if (filters.isFeatured !== undefined) {
      const featured = filters.isFeatured === true || filters.isFeatured === 'true';
      items = items.filter((e) => e.isFeatured === featured);
    }
    if (filters.tag) items = items.filter((e) => e.tags.includes(filters.tag));
    if (filters.search) {
      const q = String(filters.search).toLowerCase();
      items = items.filter((e) =>
        e.name.toLowerCase().includes(q)
        || e.code.toLowerCase().includes(q)
        || (e.nameAr && e.nameAr.toLowerCase().includes(q)));
    }
    items.sort((a, b) => a.sortOrder - b.sortOrder || a.createdAt.localeCompare(b.createdAt));
    const offset = Math.max(0, Number(filters.offset || 0));
    const limit = filters.limit ? Math.max(1, Number(filters.limit)) : items.length;
    return items.slice(offset, offset + limit).map(clone);
  }

  updateEffect(idOrCode, updates = {}, actorId = 'system', changeSummary = 'Update effect') {
    const existing = this._ensureEffect(idOrCode);
    const immutableKeys = new Set(['id', 'code', 'createdAt', 'createdBy', 'currentVersion']);
    const next = { ...existing };
    for (const [k, v] of Object.entries(updates)) {
      if (!immutableKeys.has(k) && v !== undefined) {
        next[k] = typeof v === 'object' && v !== null ? clone(v) : v;
      }
    if (updates.storage_key !== undefined && updates.storageKey === undefined) next.storageKey = updates.storage_key;
    if (updates.storage_bucket !== undefined && updates.storageBucket === undefined) next.storageBucket = updates.storage_bucket;
    if (updates.cdn_url !== undefined && updates.cdnUrl === undefined) next.cdnUrl = updates.cdn_url;
    }
    if (next.category && !EFFECT_CATEGORIES.includes(next.category)) {
      throw createHttpError(`Invalid category: ${next.category}`, 400, 'INVALID_CATEGORY');
    }
    if (next.rarity && !EFFECT_RARITIES.includes(next.rarity)) {
      throw createHttpError(`Invalid rarity: ${next.rarity}`, 400, 'INVALID_RARITY');
    }
    next.currentVersion = existing.currentVersion + 1;
    next.updatedBy = actorId;
    next.updatedAt = new Date().toISOString();

    this.effects.set(existing.id, next);
    this._recordVersion(next, { changeSummary, changedBy: actorId });
    this._persistState();
    return clone(next);
  }

  deleteEffect(idOrCode, actorId = 'system', { hard = false } = {}) {
    const existing = this._ensureEffect(idOrCode);
    if (hard) {
      this.effects.delete(existing.id);
      this.effectCodeIndex.delete(existing.code);
      this._persistState();
      return { deleted: true, hard: true, id: existing.id };
    }
    const updated = this.updateEffect(existing.id, { isActive: false }, actorId, 'Soft delete effect');
    this._persistState();
    return { deleted: true, hard: false, effect: updated };
  }

  listEffectVersions(idOrCode) {
    const existing = this._ensureEffect(idOrCode);
    const list = this.effectVersions.get(existing.id) || [];
    return [...list].sort((a, b) => b.versionNumber - a.versionNumber).map(clone);
  }

  rollbackEffect(idOrCode, targetVersion, actorId = 'system') {
    const existing = this._ensureEffect(idOrCode);
    const versions = this.effectVersions.get(existing.id) || [];
    const targetNum = Number(targetVersion);
    const match = versions.find((v) => v.versionNumber === targetNum);
    if (!match) {
      throw createHttpError(`Version ${targetVersion} not found for effect ${existing.id}`, 404, 'VERSION_NOT_FOUND');
    }
    const restored = clone(match.snapshot);
    restored.currentVersion = existing.currentVersion + 1;
    restored.updatedBy = actorId;
    restored.updatedAt = new Date().toISOString();
    this.effects.set(existing.id, restored);
    this._recordVersion(restored, {
      changeSummary: `Rollback to v${targetNum}`,
      changedBy: actorId,
      isRollback: true,
      rollbackFromVersion: targetNum,
    });
    this._persistState();
    return clone(restored);
  }

  // --- Relations ---
  addEffectRelation(idOrCode, payload = {}) {
    const existing = this._ensureEffect(idOrCode);
    if (!payload.targetType || !payload.targetId) {
      throw createHttpError('targetType and targetId are required', 400, 'INVALID_RELATION');
    }
    const relations = this.effectRelations.get(existing.id) || [];
    const relation = {
      id: crypto.randomUUID(),
      effectId: existing.id,
      targetType: payload.targetType,
      targetId: String(payload.targetId),
      relationCardinality: payload.relationCardinality || 'many_to_many',
      relationRole: payload.relationRole || 'unlock',
      quantity: Number(payload.quantity ?? 1),
      durationHours: payload.durationHours ?? null,
      priority: Number(payload.priority ?? 0),
      conditions: clone(payload.conditions ?? {}),
      metadata: clone(payload.metadata ?? {}),
      isActive: payload.isActive ?? true,
      validFrom: payload.validFrom ?? null,
      validUntil: payload.validUntil ?? null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    relations.push(relation);
    this.effectRelations.set(existing.id, relations);
    this._persistState();
    return clone(relation);
  }

  listEffectRelations(idOrCode, filters = {}) {
    const existing = this._ensureEffect(idOrCode);
    let relations = this.effectRelations.get(existing.id) || [];
    if (filters.targetType) relations = relations.filter((r) => r.targetType === filters.targetType);
    if (filters.relationRole) relations = relations.filter((r) => r.relationRole === filters.relationRole);
    return relations.map(clone);
  }

  removeEffectRelation(idOrCode, relationId) {
    const existing = this._ensureEffect(idOrCode);
    const relations = this.effectRelations.get(existing.id) || [];
    const idx = relations.findIndex((r) => r.id === relationId);
    if (idx === -1) throw createHttpError(`Relation not found: ${relationId}`, 404, 'RELATION_NOT_FOUND');
    const [removed] = relations.splice(idx, 1);
    this.effectRelations.set(existing.id, relations);
    this._persistState();
    return { removed: true, relation: clone(removed) };
  }

  getEffectsByTarget(targetType, targetId) {
    const results = [];
    for (const [effectId, relations] of this.effectRelations.entries()) {
      const matched = relations.filter((r) => r.isActive && r.targetType === targetType && r.targetId === String(targetId));
      if (matched.length > 0 && this.effects.has(effectId)) {
        results.push({ effect: clone(this.effects.get(effectId)), relations: matched.map(clone) });
      }
    }
    return results;
  }

  // --- Catalog & Eligibility ---
  checkEligibility(effect, userContext = {}) {
    const reasons = [];
    const now = Date.now();
    if (!effect.isActive) reasons.push('EFFECT_INACTIVE');
    if (effect.validFrom && Date.parse(effect.validFrom) > now) reasons.push('NOT_YET_VALID');
    if (effect.validUntil && Date.parse(effect.validUntil) < now) reasons.push('EXPIRED');
    if (effect.remainingSupply !== null && effect.remainingSupply <= 0) reasons.push('OUT_OF_STOCK');

    const level = Number(userContext.level ?? 0);
    if (effect.minLevel && level < effect.minLevel) reasons.push('MIN_LEVEL_REQUIRED');
    if (effect.maxLevel !== null && level > effect.maxLevel) reasons.push('MAX_LEVEL_EXCEEDED');

    const vipTier = Number(userContext.vipTier ?? 0);
    if (effect.minVipTier && vipTier < effect.minVipTier) reasons.push('MIN_VIP_REQUIRED');

    if (effect.allowedRoles?.length > 0 && userContext.role && !effect.allowedRoles.includes(userContext.role)) {
      reasons.push('ROLE_NOT_ALLOWED');
    }
    if (effect.allowedCountries?.length > 0 && userContext.country && !effect.allowedCountries.includes(userContext.country)) {
      reasons.push('COUNTRY_NOT_ALLOWED');
    }
    return { eligible: reasons.length === 0, reasons };
  }

  getCatalogForUser(userContext = {}) {
    const activeEffects = this.listEffects({ isActive: true });
    return activeEffects.map((effect) => ({
      ...effect,
      eligibility: this.checkEligibility(effect, userContext),
    }));
  }

  // --- Dynamic Inventory ---
  getDynamicInventory(userId) {
    const userMap = this.dynamicInventories.get(userId);
    if (!userMap) return [];
    const now = Date.now();
    const list = [];
    for (const entry of userMap.values()) {
      const expired = entry.expiresAt ? Date.parse(entry.expiresAt) < now : false;
      list.push({
        ...clone(entry),
        expired,
        effect: this.effects.has(entry.effectId) ? clone(this.effects.get(entry.effectId)) : null,
      });
    }
    return list;
  }

  grantEffectToUser(userId, idOrCode, {
    quantity = 1,
    sourceType = 'admin_grant',
    sourceRuleId = null,
    sourceReferenceId = null,
    durationHours = null,
    metadata = {},
  } = {}) {
    if (!userId) throw createHttpError('userId is required', 400, 'INVALID_USER');
    const effect = this._ensureEffect(idOrCode);
    const qty = Number(quantity);
    if (!Number.isInteger(qty) || qty <= 0) throw createHttpError('quantity must be a positive integer', 400, 'INVALID_QUANTITY');

    if (!this.dynamicInventories.has(userId)) this.dynamicInventories.set(userId, new Map());
    const userMap = this.dynamicInventories.get(userId);
    const existing = userMap.get(effect.id);
    const now = new Date();
    const expiresAt = durationHours ? new Date(now.getTime() + Number(durationHours) * 3600 * 1000).toISOString() : null;

    if (existing) {
      existing.quantity += qty;
      existing.isActive = true;
      if (expiresAt) existing.expiresAt = expiresAt;
      existing.updatedAt = now.toISOString();
      this._persistState();
      return clone(existing);
    }

    const entry = {
      id: crypto.randomUUID(),
      userId,
      effectId: effect.id,
      sourceType,
      sourceRuleId,
      sourceReferenceId,
      quantity: qty,
      isEquipped: false,
      equippedSlot: null,
      acquiredAt: now.toISOString(),
      expiresAt,
      isActive: true,
      metadata: clone(metadata),
      createdAt: now.toISOString(),
      updatedAt: now.toISOString(),
    };
    userMap.set(effect.id, entry);
    this._persistState();
    return clone(entry);
  }

  // --- Atomic Buy / Send / Activate with Idempotency-Key ---
  async _withIdempotency(idempotencyKey, operationType, fn) {
    if (idempotencyKey) {
      if (this._isSqliteDb(this.db)) this._hydrateState();
      const existing = this.idempotencyKeys.get(idempotencyKey);
      if (!existing && this.repository?.isDbConnected?.()) {
        const dbExisting = await this.repository.getIdempotencyKey(idempotencyKey);
        if (dbExisting) {
          const opType = dbExisting.operationType || dbExisting.operation_type;
          if (opType !== operationType) {
            throw createHttpError('Idempotency key used for different operation', 409, 'IDEMPOTENCY_CONFLICT');
          }
          if (dbExisting.status === 'processing') {
            throw createHttpError('Operation already in progress', 409, 'IDEMPOTENCY_IN_PROGRESS');
          }
          if (dbExisting.status === 'completed') {
            return { ...clone(dbExisting.responsePayload || dbExisting.response_payload), idempotentReplay: true };
          }
        }
      }
      if (existing) {
        if (existing.operationType !== operationType) {
          throw createHttpError('Idempotency key used for different operation', 409, 'IDEMPOTENCY_CONFLICT');
        }
        if (existing.status === 'processing') {
          throw createHttpError('Operation already in progress', 409, 'IDEMPOTENCY_IN_PROGRESS');
        }
        if (existing.status === 'completed') {
          return { ...clone(existing.responsePayload), idempotentReplay: true };
        }
      }
      this.idempotencyKeys.set(idempotencyKey, {
        operationType,
        status: 'processing',
        responsePayload: null,
        createdAt: new Date().toISOString(),
      });
this._persistState();
      if (this.repository?.isDbConnected?.()) { try { await this.repository.saveIdempotencyKey({ idempotencyKey, operationType, status: 'processing', responsePayload: null, errorMessage: null }); } catch (dbErr) { console.error('[GiftsStoreService] Failed to persist idempotency key:', dbErr?.message || dbErr); } }
    }

    try {
      const result = await fn();
      if (idempotencyKey) {
        this.idempotencyKeys.set(idempotencyKey, {
          operationType,
          status: 'completed',
          responsePayload: clone(result),
          createdAt: new Date().toISOString(),
        });
        this._persistState();
        if (this.repository?.isDbConnected?.()) { try { await this.repository.saveIdempotencyKey({ idempotencyKey, operationType, status: 'completed', responsePayload: clone(result), errorMessage: null }); } catch (dbErr) { console.error('[GiftsStoreService] Failed to persist idempotency key:', dbErr?.message || dbErr); } }
      }
      return result;
    } catch (err) {
      if (idempotencyKey) {
        this.idempotencyKeys.set(idempotencyKey, {
          operationType,
          status: 'failed',
          errorMessage: err.message,
          createdAt: new Date().toISOString(),
        });
        this._persistState();
        if (this.repository?.isDbConnected?.()) { try { await this.repository.saveIdempotencyKey({ idempotencyKey, operationType, status: 'failed', responsePayload: null, errorMessage: err.message }); } catch (dbErr) { console.error('[GiftsStoreService] Failed to persist idempotency key:', dbErr?.message || dbErr); } }
      }
      throw err;
    }
  }

  async buyEffect({ userId, effectId, quantity = 1, idempotencyKey = null, userContext = {} } = {}) {
    return this._withIdempotency(idempotencyKey, 'buy', async () => {
      if (!userId) throw createHttpError('userId is required', 400, 'INVALID_USER');
      const effect = this._ensureEffect(effectId);
      const qty = Number(quantity);
      if (!Number.isInteger(qty) || qty <= 0) throw createHttpError('quantity must be a positive integer', 400, 'INVALID_QUANTITY');
      if (!effect.isPurchasable) throw createHttpError('Effect is not purchasable', 400, 'NOT_PURCHASABLE');

      const eligibility = this.checkEligibility(effect, userContext);
      if (!eligibility.eligible) {
        throw createHttpError(`User not eligible: ${eligibility.reasons.join(', ')}`, 403, 'NOT_ELIGIBLE');
      }
      if (effect.remainingSupply !== null && effect.remainingSupply < qty) {
        throw createHttpError('Insufficient remaining supply', 409, 'INSUFFICIENT_SUPPLY');
      }

      const userMap = this.dynamicInventories.get(userId);
      const currentOwned = userMap?.get(effect.id)?.quantity || 0;
      if (effect.maxPerUser !== null && currentOwned + qty > effect.maxPerUser) {
        throw createHttpError('Exceeds maxPerUser limit', 409, 'MAX_PER_USER_EXCEEDED');
      }

      const useDiamonds = effect.currencyType === 'diamonds';
      const unitPrice = useDiamonds ? effect.priceDiamonds : effect.priceCoins;
      const totalPrice = effect.currencyType === 'free' ? 0 : unitPrice * qty;

      if (totalPrice > 0 && this.communicationEngine) {
        const debitRes = await this.communicationEngine.invoke({
          callerModule: 'gift',
          targetModule: 'wallet',
          contractName: 'debit',
          payload: {
            userId,
            amount: totalPrice,
            currency: useDiamonds ? 'DIAMONDS' : 'COINS',
            reason: `effect:buy:${effect.code}`,
          },
          idempotencyKey,
        });
        if (!debitRes?.ok) {
          throw createHttpError(debitRes?.error || 'Wallet debit failed', 402, 'WALLET_DEBIT_FAILED');
        }
      }

      if (effect.remainingSupply !== null) {
        effect.remainingSupply -= qty;
      }

      const inventoryEntry = this.grantEffectToUser(userId, effect.id, {
        quantity: qty,
        sourceType: 'purchase',
      });

      const stats = this._getOrCreateStats(effect.id);
      stats.purchasesCount += qty;
      if (useDiamonds) stats.totalDiamondsSpent += totalPrice;
      else stats.totalCoinsSpent += totalPrice;
      stats.uniqueUsers.add(userId);
      stats.updatedAt = new Date().toISOString();

      const txId = crypto.randomUUID();
      if (this.eventBus) {
        this.eventBus.publish({ type: 'effects.effect.purchased', sourceModule: 'gifts-store', idempotencyKey: idempotencyKey || txId, correlationId: txId, payload: {
          txId, userId, effectId: effect.id, code: effect.code, quantity: qty, totalPrice, currencyType: effect.currencyType,
        }});
      }
      this._persistState();

      return { txId, userId, effectId: effect.id, quantity: qty, totalPrice, inventoryEntry };
    });
  }

  async sendEffect({
    senderId,
    receiverId,
    effectId,
    quantity = 1,
    roomId = null,
    message = '',
    idempotencyKey = null,
  } = {}) {
    return this._withIdempotency(idempotencyKey, 'send', async () => {
      if (!senderId || !receiverId) throw createHttpError('senderId and receiverId are required', 400, 'INVALID_PARTIES');
      const effect = this._ensureEffect(effectId);
      const qty = Number(quantity);
      if (!Number.isInteger(qty) || qty <= 0) throw createHttpError('quantity must be a positive integer', 400, 'INVALID_QUANTITY');
      if (!effect.isActive || !effect.isGiftable) throw createHttpError('Effect is not giftable', 400, 'NOT_GIFTABLE');

      const senderMap = this.dynamicInventories.get(senderId);
      const senderEntry = senderMap?.get(effect.id);
      let paidFromInventory = false;
      let totalPrice = 0;

      if (senderEntry && senderEntry.quantity >= qty) {
        senderEntry.quantity -= qty;
        senderEntry.updatedAt = new Date().toISOString();
        paidFromInventory = true;
      } else {
        if (!effect.isPurchasable) throw createHttpError('Sender lacks inventory and effect is not purchasable', 400, 'INSUFFICIENT_INVENTORY');
        if (effect.remainingSupply !== null && effect.remainingSupply < qty) {
          throw createHttpError('Insufficient remaining supply', 409, 'INSUFFICIENT_SUPPLY');
        }
        const useDiamonds = effect.currencyType === 'diamonds';
        const unitPrice = useDiamonds ? effect.priceDiamonds : effect.priceCoins;
        totalPrice = effect.currencyType === 'free' ? 0 : unitPrice * qty;

        if (totalPrice > 0 && this.communicationEngine) {
          const debitRes = await this.communicationEngine.invoke({
            callerModule: 'gift',
            targetModule: 'wallet',
            contractName: 'debit',
            payload: {
              userId: senderId,
              amount: totalPrice,
              currency: useDiamonds ? 'DIAMONDS' : 'COINS',
              reason: `effect:send:${effect.code}`,
            },
            idempotencyKey,
          });
          if (!debitRes?.ok) {
            throw createHttpError(debitRes?.error || 'Wallet debit failed', 402, 'WALLET_DEBIT_FAILED');
          }
        }
        if (effect.remainingSupply !== null) effect.remainingSupply -= qty;
      }

      const receiverEntry = this.grantEffectToUser(receiverId, effect.id, {
        quantity: qty,
        sourceType: 'gift',
        metadata: { senderId, roomId, message },
      });

      const stats = this._getOrCreateStats(effect.id);
      stats.giftsSentCount += qty;
      if (!paidFromInventory) {
        if (effect.currencyType === 'diamonds') stats.totalDiamondsSpent += totalPrice;
        else stats.totalCoinsSpent += totalPrice;
      }
      stats.uniqueUsers.add(senderId);
      stats.uniqueUsers.add(receiverId);
      stats.updatedAt = new Date().toISOString();

      const txId = crypto.randomUUID();
      if (this.eventBus) {
        this.eventBus.publish({ type: 'effects.effect.sent', sourceModule: 'gifts-store', idempotencyKey: idempotencyKey || txId, correlationId: txId, payload: {
          txId, senderId, receiverId, roomId, effectId: effect.id, code: effect.code, quantity: qty, totalPrice, paidFromInventory,
        }});
      }
      this._persistState();

      return { txId, senderId, receiverId, roomId, effectId: effect.id, quantity: qty, totalPrice, paidFromInventory, receiverEntry };
    });
  }

  async activateEffect({ userId, effectId, slot = null, roomId = null, active = true } = {}) {
    if (!userId) throw createHttpError('userId is required', 400, 'INVALID_USER');
    const effect = this._ensureEffect(effectId);
    const userMap = this.dynamicInventories.get(userId);
    const entry = userMap?.get(effect.id);
    if (!entry || entry.quantity <= 0 || !entry.isActive) {
      throw createHttpError('User does not own this effect', 404, 'EFFECT_NOT_OWNED');
    }
    if (entry.expiresAt && Date.parse(entry.expiresAt) < Date.now()) {
      throw createHttpError('Effect in inventory has expired', 410, 'EFFECT_EXPIRED');
    }

    const targetSlot = slot || effect.category;
    if (active) {
      for (const other of userMap.values()) {
        if (other.effectId !== effect.id && other.isEquipped && other.equippedSlot === targetSlot) {
          other.isEquipped = false;
          other.equippedSlot = null;
          other.updatedAt = new Date().toISOString();
        }
      }
    }

    entry.isEquipped = Boolean(active);
    entry.equippedSlot = active ? targetSlot : null;
    entry.updatedAt = new Date().toISOString();

    const stats = this._getOrCreateStats(effect.id);
    if (active) stats.equipsCount += 1;
    stats.updatedAt = new Date().toISOString();

    if (this.eventBus) {
      const txId = crypto.randomUUID(); this.eventBus.publish({ type: 'effects.effect.activated', sourceModule: 'gifts-store', idempotencyKey: txId, correlationId: txId, payload: {
        userId, effectId: effect.id, slot: entry.equippedSlot, active: entry.isEquipped, roomId }
      });
    }
    this._persistState();

    return clone(entry);
  }

  // --- Stats, Test-Dispatch, Assets ---
  getEffectStats(idOrCode) {
    const effect = this._ensureEffect(idOrCode);
    const stats = this._getOrCreateStats(effect.id);
    const versions = this.effectVersions.get(effect.id) || [];
    const relations = this.effectRelations.get(effect.id) || [];
    return {
      effectId: effect.id,
      code: effect.code,
      viewsCount: stats.viewsCount,
      purchasesCount: stats.purchasesCount,
      giftsSentCount: stats.giftsSentCount,
      equipsCount: stats.equipsCount,
      triggersCount: stats.triggersCount,
      totalCoinsSpent: stats.totalCoinsSpent,
      totalDiamondsSpent: stats.totalDiamondsSpent,
      uniqueUsersCount: stats.uniqueUsers.size,
      versionsCount: versions.length,
      relationsCount: relations.length,
      updatedAt: stats.updatedAt,
    };
  }

  async testDispatchEffect(idOrCode, payload = {}, actorId = 'system') {
    const effect = this._ensureEffect(idOrCode);
    const dispatchId = crypto.randomUUID();
    const receipt = {
      dispatchId,
      effectId: effect.id,
      code: effect.code,
      roomId: payload.roomId || null,
      targetUserId: payload.targetUserId || null,
      dispatchedBy: actorId,
      animationType: effect.animationType,
      assetUrl: effect.assetUrl,
      kineticConfig: clone(effect.kineticConfig),
      dispatchedAt: new Date().toISOString(),
    };
    if (this.eventBus) {
      this.eventBus.publish({ type: 'effects.effect.test_dispatch', sourceModule: 'gifts-store', payload: receipt, idempotencyKey: dispatchId, correlationId: dispatchId });
    }
    return receipt;
  }

  uploadAsset({ filename, contentType = 'application/octet-stream', dataBase64 = '', sizeBytes = null, uploadedBy = 'system', effectId = null } = {}) {
    if (!filename) throw createHttpError('filename is required', 400, 'INVALID_ASSET');
    const buffer = Buffer.from(String(dataBase64 || ''), 'base64');
    const assetId = crypto.randomUUID();
    let storageKey = null;
    let storageBucket = null;
    let cdnUrl = null;
    if (this.idrive?.isIdriveConfigured?.()) {
      const cfg = this.idrive.getIdriveConfig?.() || {};
      const safeName = String(filename).replace(/[^a-zA-Z0-9._-]/g, '_');
      storageBucket = cfg.bucket || null;
      storageKey = effectId ? `effects/${effectId}/${assetId}-${safeName}` : `effects/assets/${assetId}-${safeName}`;
      cdnUrl = cfg.endpoint && storageBucket ? `${String(cfg.endpoint).replace(/\/+$/, '')}/${storageBucket}/${storageKey}` : null;
      try {
        const uploadPromise = this.idrive.uploadToIdrive({ key: storageKey, body: buffer, contentType: String(contentType) });
        if (uploadPromise && typeof uploadPromise.then === 'function') {
          uploadPromise.catch((err) => {
            console.error('[gifts-store] IDrive upload failed:', err?.message || err);
          });
        }
      } catch (err) {
        console.error('[gifts-store] IDrive upload error:', err?.message || err);
      }
    }
    const asset = {
      assetId,
      filename: String(filename),
      contentType: String(contentType),
      buffer,
      sizeBytes: sizeBytes !== null ? Number(sizeBytes) : buffer.length,
      uploadedBy,
      storageKey,
      storageBucket,
      cdnUrl,
      createdAt: new Date().toISOString(),
    };
    this.assets.set(assetId, asset);
    if (effectId && this.effects.has(effectId)) {
      const eff = this.effects.get(effectId);
      eff.storageKey = storageKey;
      eff.storageBucket = storageBucket;
      eff.cdnUrl = cdnUrl;
      eff.updatedAt = new Date().toISOString();
      if (this.repository?.updateEffectStorage) {
        Promise.resolve(this.repository.updateEffectStorage(effectId, { storageKey, storageBucket, cdnUrl, assetUrl: `/api/v1/effects/assets/${assetId}` }))
          .catch((err) => console.error('[gifts-store] repository.updateEffectStorage failed:', err?.message || err));
      }
    }
    this._persistState();
    return {
      assetId,
      filename: asset.filename,
      contentType: asset.contentType,
      sizeBytes: asset.sizeBytes,
      url: `/api/v1/effects/assets/${assetId}`,
      storageKey,
      storageBucket,
      cdnUrl,
      createdAt: asset.createdAt,
    };
  }

  async uploadAssetToIdrive({ filename, contentType = 'application/octet-stream', dataBase64 = '', sizeBytes = null, uploadedBy = 'system', effectId = null } = {}) {
    if (!filename) throw createHttpError('filename is required', 400, 'INVALID_ASSET');
    const buffer = Buffer.from(String(dataBase64 || ''), 'base64');
    const assetId = crypto.randomUUID();
    let storageKey = null;
    let storageBucket = null;
    let cdnUrl = null;
    if (this.idrive?.isIdriveConfigured?.()) {
      const cfg = this.idrive.getIdriveConfig?.() || {};
      const safeName = String(filename).replace(/[^a-zA-Z0-9._-]/g, '_');
      storageBucket = cfg.bucket || null;
      storageKey = effectId ? `effects/${effectId}/${assetId}-${safeName}` : `effects/assets/${assetId}-${safeName}`;
      cdnUrl = cfg.endpoint && storageBucket ? `${String(cfg.endpoint).replace(/\/+$/, '')}/${storageBucket}/${storageKey}` : null;
      try {
        const uploadRes = await this.idrive.uploadToIdrive({ key: storageKey, body: buffer, contentType: String(contentType) });
        if (uploadRes?.key) storageKey = uploadRes.key;
        if (uploadRes?.bucket) storageBucket = uploadRes.bucket;
        if (uploadRes?.cdnUrl) cdnUrl = uploadRes.cdnUrl;
      } catch (err) {
        console.error('[gifts-store] uploadAssetToIdrive failed:', err?.message || err);
        throw err;
      }
    }
    const asset = {
      assetId,
      filename: String(filename),
      contentType: String(contentType),
      buffer,
      sizeBytes: sizeBytes !== null ? Number(sizeBytes) : buffer.length,
      uploadedBy,
      storageKey,
      storageBucket,
      cdnUrl,
      createdAt: new Date().toISOString(),
    };
    this.assets.set(assetId, asset);
    if (effectId && this.effects.has(effectId)) {
      const eff = this.effects.get(effectId);
      eff.storageKey = storageKey;
      eff.storageBucket = storageBucket;
      eff.cdnUrl = cdnUrl;
      eff.updatedAt = new Date().toISOString();
      if (this.repository?.updateEffectStorage) {
        await this.repository.updateEffectStorage(effectId, { storageKey, storageBucket, cdnUrl, assetUrl: `/api/v1/effects/assets/${assetId}` });
      }
    }
    this._persistState();
    return {
      assetId,
      filename: asset.filename,
      contentType: asset.contentType,
      sizeBytes: asset.sizeBytes,
      url: `/api/v1/effects/assets/${assetId}`,
      storageKey,
      storageBucket,
      cdnUrl,
      createdAt: asset.createdAt,
    };
  }

  getAsset(assetId) {
    return this.assets.get(assetId) || null;
  }

  // --- Rules Engine Delegation ---
  listRules(filters = {}) {
    return this.rulesEngine.listRules(filters);
  }

  getRule(idOrCode) {
    return this.rulesEngine.getRule(idOrCode);
  }

  createRule(payload, actorId = 'system') {
    return this.rulesEngine.createRule(payload, actorId);
  }

  updateRule(idOrCode, updates, actorId = 'system') {
    return this.rulesEngine.updateRule(idOrCode, updates, actorId);
  }

  deleteRule(idOrCode) {
    return this.rulesEngine.deleteRule(idOrCode);
  }

  async evaluateRules(triggerEvent, context = {}, options = {}) {
    return this.rulesEngine.processTrigger(triggerEvent, context, options);
  }
}

