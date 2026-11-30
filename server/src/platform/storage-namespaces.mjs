export const STORAGE_NAMESPACES = Object.freeze({
  users: { prefix: 'users/', access: 'private', ownerModule: 'user' },
  rooms: { prefix: 'rooms/', access: 'public-read', ownerModule: 'room' },
  themes: { prefix: 'themes/', access: 'public-read', ownerModule: 'theme_engine' },
  backgrounds: { prefix: 'backgrounds/', access: 'public-read', ownerModule: 'background' },
  gifts: { prefix: 'gifts/', access: 'public-read', ownerModule: 'gift' },
  frames: { prefix: 'frames/', access: 'public-read', ownerModule: 'frame' },
  badges: { prefix: 'badges/', access: 'public-read', ownerModule: 'badge' },
  animations: { prefix: 'animations/', access: 'public-read', ownerModule: 'animation' },
  games: { prefix: 'games/', access: 'public-read', ownerModule: 'game_engine' },
  audio: { prefix: 'audio/', access: 'public-read', ownerModule: 'room_music' },
  notifications: { prefix: 'notifications/', access: 'private', ownerModule: 'notification' },
  backups: { prefix: 'backups/', access: 'private', ownerModule: 'backup' },
  releases: { prefix: 'releases/', access: 'private', ownerModule: 'update' },
});

export class HallaStorageNamespaceManager {
  constructor({ storageDriver = null } = {}) { this.storageDriver = storageDriver; this.assetRegistry = new Map(); }
  buildObjectKey(namespace, relativePath, { version = 'v1' } = {}) {
    const policy = STORAGE_NAMESPACES[namespace];
    if (!policy) throw new Error(`Unsupported storage namespace: ${namespace}`);
    const cleanPath = String(relativePath || '').replace(/^\/+/, '').replace(/\.\./g, '');
    if (!cleanPath) throw new Error('Relative path is required');
    return `${policy.prefix}${version}/${cleanPath}`;
  }
  getNamespacePolicy(namespace) {
    const policy = STORAGE_NAMESPACES[namespace];
    if (!policy) throw new Error(`Unsupported storage namespace: ${namespace}`);
    return { namespace, ...policy };
  }
  registerAsset({ assetId, namespace, key, ownerModule, metadata = {} }) {
    const policy = this.getNamespacePolicy(namespace);
    const record = { assetId, namespace, key, ownerModule: ownerModule || policy.ownerModule, access: policy.access, metadata, referencedBy: new Set([ownerModule || policy.ownerModule]), createdAt: new Date().toISOString() };
    this.assetRegistry.set(assetId, record);
    return record;
  }
  addAssetReference(assetId, moduleId) {
    const record = this.assetRegistry.get(assetId);
    if (!record) throw new Error(`Asset not found: ${assetId}`);
    record.referencedBy.add(moduleId);
    return Array.from(record.referencedBy);
  }
  removeAssetReference(assetId, moduleId) {
    const record = this.assetRegistry.get(assetId);
    if (!record) return [];
    record.referencedBy.delete(moduleId);
    return Array.from(record.referencedBy);
  }
  canDeleteAsset(assetId, requestingModule) {
    const record = this.assetRegistry.get(assetId);
    if (!record) return { allowed: false, reason: 'ASSET_NOT_FOUND' };
    const otherRefs = Array.from(record.referencedBy).filter((m) => m !== requestingModule);
    if (otherRefs.length > 0) return { allowed: false, reason: 'ASSET_IN_USE_BY_OTHER_MODULES', referencedBy: otherRefs };
    return { allowed: true, key: record.key, access: record.access };
  }
  async safeDeleteAsset(assetId, requestingModule) {
    const check = this.canDeleteAsset(assetId, requestingModule);
    if (!check.allowed) { const err = new Error(`Cannot delete asset '${assetId}': ${check.reason}`); err.code = check.reason; err.referencedBy = check.referencedBy || []; throw err; }
    if (this.storageDriver?.deleteFromIdrive) await this.storageDriver.deleteFromIdrive(check.key);
    this.assetRegistry.delete(assetId);
    return { deleted: true, assetId, key: check.key };
  }
}
