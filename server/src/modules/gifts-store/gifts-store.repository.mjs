import crypto from 'node:crypto';
import * as idriveStorage from '../../../idrive-storage.mjs';

const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
const safeName = (n = 'asset.bin') => String(n).replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 120) || 'asset.bin';

const EFFECT_COLS = [
  ['id', (e) => e.id], ['code', (e) => e.code], ['name', (e) => e.name],
  ['name_ar', (e) => e.nameAr ?? null], ['description', (e) => e.description ?? ''],
  ['description_ar', (e) => e.descriptionAr ?? ''], ['category', (e) => e.category || 'gift'],
  ['rarity', (e) => e.rarity || 'common'], ['is_active', (e) => Boolean(e.isActive ?? true)],
  ['is_featured', (e) => Boolean(e.isFeatured ?? false)], ['sort_order', (e) => Number(e.sortOrder ?? 0)],
  ['tags', (e) => JSON.stringify(e.tags || []), 'jsonb'], ['metadata', (e) => JSON.stringify(e.metadata || {}), 'jsonb'],
  ['animation_type', (e) => e.animationType || 'lottie'], ['asset_url', (e) => e.assetUrl ?? null],
  ['preview_url', (e) => e.previewUrl ?? null], ['thumbnail_url', (e) => e.thumbnailUrl ?? null],
  ['sound_url', (e) => e.soundUrl ?? null], ['duration_ms', (e) => Number(e.durationMs ?? 3000)],
  ['fps', (e) => Number(e.fps ?? 30)], ['loop_count', (e) => Number(e.loopCount ?? 1)],
  ['is_fullscreen', (e) => Boolean(e.isFullscreen ?? false)], ['layer_z_index', (e) => Number(e.layerZIndex ?? 10)],
  ['scale_factor', (e) => Number(e.scaleFactor ?? 1)], ['position_anchor', (e) => e.positionAnchor || 'center'],
  ['kinetic_config', (e) => JSON.stringify(e.kineticConfig || {}), 'jsonb'],
  ['price_coins', (e) => Number(e.priceCoins ?? 0)], ['price_diamonds', (e) => Number(e.priceDiamonds ?? 0)],
  ['original_price_coins', (e) => e.originalPriceCoins ?? null], ['discount_percent', (e) => Number(e.discountPercent ?? 0)],
  ['currency_type', (e) => e.currencyType || 'coins'], ['is_purchasable', (e) => Boolean(e.isPurchasable ?? true)],
  ['is_giftable', (e) => Boolean(e.isGiftable ?? true)], ['is_tradeable', (e) => Boolean(e.isTradeable ?? false)],
  ['is_refundable', (e) => Boolean(e.isRefundable ?? false)], ['cashback_percent', (e) => Number(e.cashbackPercent ?? 0)],
  ['creator_share_percent', (e) => Number(e.creatorSharePercent ?? 0)], ['min_level', (e) => Number(e.minLevel ?? 0)],
  ['max_level', (e) => e.maxLevel ?? null], ['min_vip_tier', (e) => Number(e.minVipTier ?? 0)],
  ['required_badge_id', (e) => e.requiredBadgeId ?? null], ['required_membership', (e) => e.requiredMembership ?? null],
  ['allowed_roles', (e) => JSON.stringify(e.allowedRoles || []), 'jsonb'],
  ['allowed_countries', (e) => JSON.stringify(e.allowedCountries || []), 'jsonb'],
  ['max_per_user', (e) => e.maxPerUser ?? null], ['total_supply', (e) => e.totalSupply ?? null],
  ['remaining_supply', (e) => e.remainingSupply ?? null], ['valid_from', (e) => e.validFrom ?? null],
  ['valid_until', (e) => e.validUntil ?? null], ['eligibility_rules', (e) => JSON.stringify(e.eligibilityRules || {}), 'jsonb'],
  ['current_version', (e) => Number(e.currentVersion ?? 1)], ['created_by', (e) => e.createdBy ?? 'system'],
  ['updated_by', (e) => e.updatedBy ?? 'system'], ['storage_key', (e) => e.storageKey ?? e.storage_key ?? null],
  ['storage_bucket', (e) => e.storageBucket ?? e.storage_bucket ?? null], ['cdn_url', (e) => e.cdnUrl ?? e.cdn_url ?? null],
];

export class HallaGiftsStoreRepository {
  constructor({ db = null, logger = console, idrive = idriveStorage } = {}) {
    this.db = db;
    this.logger = logger;
    this.idrive = idrive;
    this.memory = {
      effects: new Map(), versions: new Map(), relations: new Map(),
      inventory: new Map(), idempotency: new Map(), assets: new Map(),
    };
  }

  isDbConnected() { return Boolean(this.db && typeof this.db.query === 'function'); }
  async query(sql, params = []) { return this.isDbConnected() ? this.db.query(sql, params) : null; }

  async upsertEffect(e) {
    this.memory.effects.set(e.id, clone(e));
    if (!this.isDbConnected()) return clone(e);
    const cols = EFFECT_COLS.map(([c]) => c);
    const vals = EFFECT_COLS.map(([, , t], i) => (t === 'jsonb' ? `$${i + 1}::jsonb` : `$${i + 1}`));
    const updates = cols.filter((c) => c !== 'id' && c !== 'code' && c !== 'created_by').map((c) =>
      c === 'storage_key' || c === 'storage_bucket' || c === 'cdn_url'
        ? `${c}=COALESCE(EXCLUDED.${c}, dynamic_effects.${c})`
        : `${c}=EXCLUDED.${c}`
    );
    const sql = `INSERT INTO dynamic_effects (${cols.join(',')},updated_at) VALUES (${vals.join(',')},NOW()) ON CONFLICT (id) DO UPDATE SET ${updates.join(',')},updated_at=NOW() RETURNING *`;
    const res = await this.query(sql, EFFECT_COLS.map(([, fn]) => fn(e)));
    return res?.rows?.[0] || clone(e);
  }

  async deleteEffect(effectId, { hard = false, updatedBy = 'system' } = {}) {
    if (hard) this.memory.effects.delete(effectId);
    else if (this.memory.effects.has(effectId)) this.memory.effects.get(effectId).isActive = false;
    if (!this.isDbConnected()) return { deleted: true, hard, id: effectId };
    await this.query(hard ? 'DELETE FROM dynamic_effects WHERE id=$1' : 'UPDATE dynamic_effects SET is_active=FALSE, updated_by=$2, updated_at=NOW() WHERE id=$1', hard ? [effectId] : [effectId, updatedBy]);
    return { deleted: true, hard, id: effectId };
  }

  async updateEffectStorage(effectId, { storageKey = null, storageBucket = null, cdnUrl = null, assetUrl = null } = {}) {
    const cur = this.memory.effects.get(effectId);
    if (cur) Object.assign(cur, { storageKey, storageBucket, cdnUrl, ...(assetUrl ? { assetUrl } : {}) });
    if (!this.isDbConnected()) return cur ? clone(cur) : null;
    const res = await this.query('UPDATE dynamic_effects SET storage_key=$2, storage_bucket=$3, cdn_url=$4, asset_url=COALESCE($5, asset_url), updated_at=NOW() WHERE id=$1 RETURNING *', [effectId, storageKey, storageBucket, cdnUrl, assetUrl]);
    return res?.rows?.[0] || null;
  }

  async insertEffectVersion(v) {
    if (!this.memory.versions.has(v.effectId)) this.memory.versions.set(v.effectId, []);
    this.memory.versions.get(v.effectId).push(clone(v));
    if (!this.isDbConnected()) return clone(v);
    const res = await this.query(
      'INSERT INTO dynamic_effect_versions (id, effect_id, version_number, snapshot, change_summary, changed_by, is_rollback, rollback_from_version) VALUES ($1,$2,$3,$4::jsonb,$5,$6,$7,$8) ON CONFLICT (effect_id, version_number) DO NOTHING RETURNING *',
      [v.id || crypto.randomUUID(), v.effectId, Number(v.versionNumber), JSON.stringify(v.snapshot || {}), v.changeSummary ?? null, v.changedBy ?? 'system', Boolean(v.isRollback), v.rollbackFromVersion ?? null]
    );
    return res?.rows?.[0] || clone(v);
  }

  async upsertEffectRelation(r) {
    if (!this.memory.relations.has(r.effectId)) this.memory.relations.set(r.effectId, []);
    this.memory.relations.get(r.effectId).push(clone(r));
    if (!this.isDbConnected()) return clone(r);
    const res = await this.query(
      'INSERT INTO dynamic_effect_relations (id, effect_id, target_type, target_id, relation_cardinality, relation_role, quantity, duration_hours, priority, conditions, metadata, is_active, valid_from, valid_until) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb,$11::jsonb,$12,$13,$14) ON CONFLICT (effect_id, target_type, target_id, relation_role) DO UPDATE SET quantity=EXCLUDED.quantity, duration_hours=EXCLUDED.duration_hours, priority=EXCLUDED.priority, conditions=EXCLUDED.conditions, metadata=EXCLUDED.metadata, is_active=EXCLUDED.is_active, updated_at=NOW() RETURNING *',
      [r.id || crypto.randomUUID(), r.effectId, r.targetType, String(r.targetId), r.relationCardinality || 'many_to_many', r.relationRole || 'reward', Number(r.quantity ?? 1), r.durationHours ?? null, Number(r.priority ?? 100), JSON.stringify(r.conditions || {}), JSON.stringify(r.metadata || {}), Boolean(r.isActive ?? true), r.validFrom ?? null, r.validUntil ?? null]
    );
    return res?.rows?.[0] || clone(r);
  }

  async deleteEffectRelation(relationId) {
    for (const [k, list] of this.memory.relations.entries()) {
      const idx = list.findIndex((r) => r.id === relationId);
      if (idx !== -1) list.splice(idx, 1);
      this.memory.relations.set(k, list);
    }
    if (this.isDbConnected()) await this.query('DELETE FROM dynamic_effect_relations WHERE id=$1', [relationId]);
    return { removed: true, id: relationId };
  }

  async upsertInventoryEntry(entry) {
    if (!this.memory.inventory.has(entry.userId)) this.memory.inventory.set(entry.userId, new Map());
    this.memory.inventory.get(entry.userId).set(entry.effectId, clone(entry));
    if (!this.isDbConnected()) return clone(entry);
    const ex = await this.query('SELECT id FROM user_dynamic_inventory WHERE user_id=$1 AND effect_id=$2 LIMIT 1', [String(entry.userId), entry.effectId]);
    if (ex?.rows?.length > 0) {
      const res = await this.query('UPDATE user_dynamic_inventory SET quantity=$2, is_equipped=$3, equipped_slot=$4, expires_at=$5, is_active=$6, metadata=$7::jsonb, updated_at=NOW() WHERE id=$1 RETURNING *',
        [ex.rows[0].id, Number(entry.quantity ?? 0), Boolean(entry.isEquipped), entry.equippedSlot ?? null, entry.expiresAt ?? null, Boolean(entry.isActive ?? true), JSON.stringify(entry.metadata || {})]);
      return res?.rows?.[0] || clone(entry);
    }
    const res = await this.query(
      'INSERT INTO user_dynamic_inventory (id, user_id, effect_id, source_type, source_rule_id, source_reference_id, quantity, is_equipped, equipped_slot, expires_at, is_active, metadata) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12::jsonb) RETURNING *',
      [entry.id || crypto.randomUUID(), String(entry.userId), entry.effectId, entry.sourceType || 'admin_grant', entry.sourceRuleId ?? null, entry.sourceReferenceId ?? null, Number(entry.quantity ?? 1), Boolean(entry.isEquipped), entry.equippedSlot ?? null, entry.expiresAt ?? null, Boolean(entry.isActive ?? true), JSON.stringify(entry.metadata || {})]
    );
    return res?.rows?.[0] || clone(entry);
  }

  async setEquippedEffect({ userId, effectId, slot, active = true }) {
    if (!this.isDbConnected()) return { userId, effectId, slot: active ? slot : null, isEquipped: Boolean(active) };
    if (active && slot) {
      await this.query('UPDATE user_dynamic_inventory SET is_equipped=FALSE, equipped_slot=NULL, updated_at=NOW() WHERE user_id=$1 AND equipped_slot=$2 AND effect_id<>$3 AND is_equipped=TRUE', [String(userId), slot, effectId]);
    }
    const res = await this.query('UPDATE user_dynamic_inventory SET is_equipped=$3, equipped_slot=$4, updated_at=NOW() WHERE user_id=$1 AND effect_id=$2 RETURNING *', [String(userId), effectId, Boolean(active), active ? slot : null]);
    return res?.rows?.[0] || null;
  }

  async incrementUsageStats(effectId, d = {}) {
    if (!this.isDbConnected()) return null;
    const res = await this.query(
      'INSERT INTO effect_usage_stats (effect_id, stat_date, views_count, purchases_count, gifts_sent_count, equips_count, triggers_count, total_coins_spent, total_diamonds_spent) VALUES ($1,CURRENT_DATE,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT (effect_id, stat_date) DO UPDATE SET views_count=effect_usage_stats.views_count+EXCLUDED.views_count, purchases_count=effect_usage_stats.purchases_count+EXCLUDED.purchases_count, gifts_sent_count=effect_usage_stats.gifts_sent_count+EXCLUDED.gifts_sent_count, equips_count=effect_usage_stats.equips_count+EXCLUDED.equips_count, triggers_count=effect_usage_stats.triggers_count+EXCLUDED.triggers_count, total_coins_spent=effect_usage_stats.total_coins_spent+EXCLUDED.total_coins_spent, total_diamonds_spent=effect_usage_stats.total_diamonds_spent+EXCLUDED.total_diamonds_spent, updated_at=NOW() RETURNING *',
      [effectId, Number(d.viewsCount || 0), Number(d.purchasesCount || 0), Number(d.giftsSentCount || 0), Number(d.equipsCount || 0), Number(d.triggersCount || 0), Number(d.totalCoinsSpent || 0), Number(d.totalDiamondsSpent || 0)]
    );
    return res?.rows?.[0] || null;
  }

  async getIdempotencyKey(key) {
    if (!this.isDbConnected()) return this.memory.idempotency.get(key) || null;
    const res = await this.query('SELECT * FROM effect_idempotency_keys WHERE idempotency_key=$1 LIMIT 1', [key]);
    return res?.rows?.[0] || null;
  }

  async saveIdempotencyKey({ idempotencyKey, operationType, userId = null, effectId = null, ruleId = null, status = 'processing', responsePayload = null, errorMessage = null }) {
    const rec = { idempotencyKey, operationType, userId, effectId, ruleId, status, responsePayload, errorMessage };
    this.memory.idempotency.set(idempotencyKey, clone(rec));
    if (!this.isDbConnected()) return rec;
    const completedAt = status === 'completed' || status === 'failed' ? new Date().toISOString() : null;
    const res = await this.query(
      'INSERT INTO effect_idempotency_keys (idempotency_key, operation_type, user_id, effect_id, rule_id, status, response_payload, error_message, completed_at) VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8,$9) ON CONFLICT (idempotency_key) DO UPDATE SET status=EXCLUDED.status, response_payload=EXCLUDED.response_payload, error_message=EXCLUDED.error_message, completed_at=EXCLUDED.completed_at RETURNING *',
      [idempotencyKey, operationType, userId ? String(userId) : null, effectId, ruleId, status, responsePayload ? JSON.stringify(responsePayload) : null, errorMessage, completedAt]
    );
    return res?.rows?.[0] || rec;
  }

  async uploadEffectAsset({ assetId = crypto.randomUUID(), filename, contentType = 'application/octet-stream', buffer, prefix = 'effects', effectId = null } = {}) {
    const cleanName = safeName(filename);
    const storageKey = `${prefix}/${assetId}-${cleanName}`;
    const cfg = typeof this.idrive?.getIdriveConfig === 'function' ? this.idrive.getIdriveConfig() : {};
    const storageBucket = cfg.bucket || process.env.IDRIVE_BUCKET || 'halla';
    const endpoint = String(cfg.endpoint || process.env.IDRIVE_ENDPOINT || 'https://s3.us-west-4.idrivee2.com').replace(/\/$/, '');
    let cdnUrl = `${endpoint}/${storageBucket}/${storageKey}`;
    let storedInIdrive = false;
    if (typeof this.idrive?.isIdriveConfigured === 'function' && this.idrive.isIdriveConfigured()) {
      try {
        const up = await this.idrive.uploadToIdrive(storageKey, buffer, contentType);
        cdnUrl = up?.url || up?.cdnUrl || cdnUrl;
        storedInIdrive = true;
      } catch (err) {
        this.logger.warn('[HallaGiftsStoreRepository] IDrive upload fallback:', err?.message || err);
      }
    }
    const record = { assetId, filename: cleanName, contentType, storageKey, storageBucket, cdnUrl, storedInIdrive };
    this.memory.assets.set(assetId, record);
    if (effectId) await this.updateEffectStorage(effectId, { storageKey, storageBucket, cdnUrl, assetUrl: cdnUrl });
    return record;
  }
}

export default HallaGiftsStoreRepository;
