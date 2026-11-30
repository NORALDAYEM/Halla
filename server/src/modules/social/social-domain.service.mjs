import { HALLA_DOMAIN_EVENTS } from '../../platform/event-bus.mjs';

export class HallaSocialDomainService {
  constructor({ eventBus = null } = {}) {
    this.eventBus = eventBus;
    this.blocks = new Map();
    this.follows = new Map();
    this.friends = new Map();
    this.families = new Map();
    this.agencies = new Map();
  }
  _setFor(map, key) { if (!map.has(key)) map.set(key, new Set()); return map.get(key); }
  isBlocked(actorId, targetId) {
    return this._setFor(this.blocks, actorId).has(targetId) || this._setFor(this.blocks, targetId).has(actorId);
  }
  blockUser(actorId, targetId) {
    if (!actorId || !targetId || actorId === targetId) throw new Error('Invalid block target');
    this._setFor(this.blocks, actorId).add(targetId);
    this._setFor(this.follows, actorId).delete(targetId);
    this._setFor(this.follows, targetId).delete(actorId);
    this._setFor(this.friends, actorId).delete(targetId);
    this._setFor(this.friends, targetId).delete(actorId);
    return { blocked: true, actorId, targetId };
  }
  followUser(actorId, targetId) {
    if (this.isBlocked(actorId, targetId)) { const err = new Error('Action blocked by user privacy settings'); err.code = 'USER_BLOCKED'; throw err; }
    this._setFor(this.follows, actorId).add(targetId);
    return { following: true, actorId, targetId };
  }
  addFriend(userA, userB) {
    if (this.isBlocked(userA, userB)) { const err = new Error('Cannot add friend due to active block'); err.code = 'USER_BLOCKED'; throw err; }
    this._setFor(this.friends, userA).add(userB);
    this._setFor(this.friends, userB).add(userA);
    return { friends: true, users: [userA, userB] };
  }
  async registerFamily({ familyId, name, ownerUserId }) {
    if (!familyId || !name || !ownerUserId) throw new Error('familyId, name, and ownerUserId are required');
    const family = { familyId, name, ownerUserId, members: [ownerUserId], createdAt: new Date().toISOString() };
    this.families.set(familyId, family);
    if (this.eventBus) {
      await this.eventBus.publish({ type: HALLA_DOMAIN_EVENTS.USER_UPDATED, sourceModule: 'family', payload: { userId: ownerUserId, familyId, role: 'owner' } });
    }
    return family;
  }
  registerAgency({ agencyId, name, ownerUserId, commissionRate = 0.1 }) {
    if (!agencyId || !name || !ownerUserId) throw new Error('agencyId, name, and ownerUserId are required');
    const agency = { agencyId, name, ownerUserId, commissionRate, hosts: [], createdAt: new Date().toISOString() };
    this.agencies.set(agencyId, agency);
    return agency;
  }
}
