import crypto from 'node:crypto';
import { readFileSync } from 'node:fs';
import { HallaGiftsStoreRepository } from './gifts-store.repository.mjs';

export function commerceError(code, statusCode = 400) {
  return Object.assign(new Error(code), { code, statusCode });
}
const migration = readFileSync(new URL('../../../migrations/sqlite/007_gift_commerce.sql', import.meta.url), 'utf8');
const builtins = [
  ['rose', 'وردة', 10, 5, 20],
  ['crown', 'تاج ملكي', 100, 50, 250],
  ['falcon', 'صقر ذهبي', 500, 250, 1500],
];
const hash = bytes => crypto.createHash('sha256').update(bytes).digest('hex');

export class SqliteGiftRepository extends HallaGiftsStoreRepository {
  constructor(options) {
    super(options);
    this.db.exec('PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 10000; PRAGMA synchronous = NORMAL;');
    this.atomic(() => {
      this.db.exec(migration);
      for (const [code, name, price, diamonds, xpValue] of builtins) {
        const item = { id: 'gift_' + code, code, name, price, diamonds, xpValue, icon: code,
          currency: 'COINS', effect: code, assetVersion: 1, slot: 'gift', enabled: true };
        this.db.prepare('INSERT OR IGNORE INTO gift_catalog_versions VALUES (?,1,?)').run(code, JSON.stringify(item));
      }
    });
  }

  atomic(callback) {
    if (this.writing) return callback();
    this.db.exec('BEGIN IMMEDIATE');
    this.writing = true;
    try {
      const result = callback();
      if (result?.then) throw new Error('SQLite write callback must be synchronous');
      this.db.exec('COMMIT');
      return result;
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    } finally {
      this.writing = false;
    }
  }

  catalog() {
    return this.db.prepare('SELECT definition FROM gift_catalog_versions v WHERE version=(SELECT MAX(version) FROM gift_catalog_versions WHERE code=v.code) ORDER BY v.rowid')
      .all().map(r => JSON.parse(r.definition)).filter(item => item.enabled);
  }

  updateCatalog(input) {
    return this.atomic(() => {
      const { code, name, price, diamonds, xpValue, slot, enabled = true, assetId, minLevel=1, minVipTier=0, requiredPlan=null, requiredBadge=null } = input;
      if (!/^[a-z][a-z0-9_-]{0,48}$/.test(code ?? '') || typeof name !== 'string' || !name.trim() ||
          ![price, diamonds, xpValue].every(n => Number.isSafeInteger(n) && n >= 0 && n <= 1000000) ||
          typeof enabled !== 'boolean' || !['gift','badge','vehicle','entrance','chat','theme','mic','frame'].includes(slot) || !Number.isSafeInteger(minLevel) || minLevel<1 || !Number.isSafeInteger(minVipTier) || minVipTier<0 || [requiredPlan,requiredBadge].some(value=>value!==null && (typeof value!=='string' || !/^[a-zA-Z0-9_.-]{1,80}$/.test(value)))) throw commerceError('INVALID_CATALOG');
      const prev = this.db.prepare('SELECT MAX(version) AS n FROM gift_catalog_versions WHERE code=?').get(code).n ?? 0;
      if (input.previousVersion !== prev) throw commerceError('VERSION_CONFLICT',409);
      if (assetId && !this.db.prepare("SELECT 1 FROM gift_assets WHERE id=? AND state='verified'").get(assetId)) throw commerceError('ASSET_UNVERIFIED',409);
      const item = { code, id: 'gift_' + code, name, price, diamonds, xpValue, slot, enabled, effect: code, icon: code,
        minLevel,minVipTier,requiredPlan,requiredBadge,assetVersion: prev + 1, currency:'COINS', assetId: assetId || null, assetUrl: assetId ? '/api/v1/gifts/assets/' + assetId : null };
      this.db.prepare('INSERT INTO gift_catalog_versions VALUES (?,?,?)').run(code, item.assetVersion, JSON.stringify(item));
      return item;
    });
  }

  roomRankings(roomId,tab,period) {
    const days={day:1,week:7,month:30}[period];
    const since=days?new Date(Date.now()-days*86400000).toISOString():'';
    const global=tab==='global' || tab==='rooms';
    const column=global?'room_id':tab==='receivers'?"json_extract(result,'$.recipientId')":'actor';
    const rows=this.db.prepare(`SELECT ${column} AS id,SUM(json_extract(result,'$.giftRecord.totalCost')) AS points
      FROM gift_operations WHERE room_id IS NOT NULL AND (? OR room_id=?) AND json_extract(result,'$.status')='sent'
      AND json_extract(result,'$.createdAt')>=? GROUP BY 1 ORDER BY points DESC,id LIMIT 20`).all(Number(global),roomId,since);
    return rows.map(r=>({...r,name:r.id,avatarUrl:''}));
  }

  setRule({id, minLevel, rewardCode, enabled = true}) {
    if (typeof id !== 'string' || !/^[\w.-]{1,80}$/.test(id) || !Number.isSafeInteger(minLevel) || minLevel < 1 ||
        typeof enabled !== 'boolean' || !this.catalog().some(g => g.code === rewardCode)) throw commerceError('INVALID_REWARD_RULE');
    this.db.prepare('INSERT INTO gift_rules VALUES (?,?,?,?) ON CONFLICT(id) DO UPDATE SET min_level=excluded.min_level,reward_code=excluded.reward_code,enabled=excluded.enabled')
      .run(id,minLevel,rewardCode,Number(enabled));
    return {id,minLevel,rewardCode,enabled};
  }

  badges(userId) {
    const awarded=this.db.prepare('SELECT code FROM gift_badges WHERE user_id=?').all(userId).map(r=>r.code);
    const owned=this.inventory(userId).items.map(i=>i.giftId);
    const items=this.catalog().filter(g=>g.slot==='badge' && owned.includes(g.code));
    return [...new Set([...awarded,...items.map(g=>g.code)])];
  }

  progress(userId) {
    const xp = this.db.prepare('SELECT xp FROM gift_progress WHERE user_id=?').get(userId)?.xp ?? 0;
    const level = Math.floor(xp / 400) + 1;
    return {userId,xp,level,badges:this.badges(userId),nextLevelXp:level*400,progressPercent:Math.round((xp%400)/4)};
  }

  grant(userId,code,quantity) {
    this.db.prepare('INSERT INTO gift_inventory VALUES (?,?,?) ON CONFLICT(user_id,code) DO UPDATE SET quantity=quantity+excluded.quantity').run(userId,code,quantity);
  }

  inventory(userId) {
    return { items:this.db.prepare('SELECT code AS giftId,quantity FROM gift_inventory WHERE user_id=? ORDER BY code').all(userId),
      equipped:this.db.prepare('SELECT slot,code AS giftId FROM gift_equipped WHERE user_id=? ORDER BY slot').all(userId) };
  }

  applyRewards(userId,tx) {
    const level = this.progress(userId).level;
    const rules = this.db.prepare('SELECT * FROM gift_rules WHERE enabled=1 AND min_level<=?').all(level);
    for (const rule of rules) {
      const inserted = this.db.prepare('INSERT OR IGNORE INTO gift_rule_grants VALUES(?,?,?)').run(userId,rule.id,tx);
      if (inserted.changes) this.grant(userId,rule.reward_code,1);
    }
  }

  async stageAsset({filename, contentType, dataBase64}) {
    if (typeof filename !== 'string' || !['application/json','application/octet-stream','image/webp','image/gif','video/mp4'].includes(contentType) ||
        typeof dataBase64 !== 'string' || dataBase64.length > 35000000) throw commerceError('INVALID_ASSET');
    const bytes = Buffer.from(dataBase64,'base64');
    if (!bytes.length || bytes.toString('base64') !== dataBase64) throw commerceError('INVALID_ASSET');
    const id = crypto.randomUUID(), key = 'gift-assets/' + id, bucket = this.idrive.getIdriveConfig().bucket;
    this.db.prepare("INSERT INTO gift_assets VALUES(?,?,?,?,?,'pending',?,?)").run(id,key,filename.slice(0,128),contentType,hash(bytes),bytes,bucket);
    return this.resumeAsset(id);
  }

  async resumeAsset(id) {
    const row = this.db.prepare('SELECT * FROM gift_assets WHERE id=?').get(id);
    if (!row) throw commerceError('ASSET_NOT_FOUND',404);
    if (row.state === 'verified') return { assetId:id, state:'verified' };
    try {
      await this.putVerifiedObject(row.storage_key,Buffer.from(row.content),row.mime,row.bucket);
      this.db.prepare("UPDATE gift_assets SET state='verified',content=NULL WHERE id=?").run(id);
      return {assetId:id,state:'verified'};
    } catch {
      return {assetId:id,state:'pending',retryable:true};
    }
  }

  async readAsset(id) {
    const row = this.db.prepare("SELECT * FROM gift_assets WHERE id=? AND state='verified'").get(id);
    if (!row || this.idrive.getIdriveConfig().bucket !== row.bucket) throw commerceError('ASSET_NOT_FOUND',404);
    const {body} = await this.idrive.getFromIdrive(row.storage_key);
    if (hash(body) !== row.digest) throw commerceError('ASSET_UNVERIFIED',503);
    return {body,mime:row.mime};
  }
}
