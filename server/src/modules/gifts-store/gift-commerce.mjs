import crypto from 'node:crypto';
import { assertNotClientBalanceMutation, validateIdempotencyKey } from '../../platform/financial-outbox.mjs';
import { commerceError } from './sqlite-gift-repository.mjs';

function alias(values, code = 'CONFLICTING_ALIASES') {
  const present = values.filter(value => value !== undefined);
  if (present.some(value => typeof value !== 'string' || !value.trim() || value !== value.trim())) throw commerceError(code);
  if (new Set(present).size > 1) throw commerceError(code);
  return present[0] ?? null;
}

export const publicGift = ({transactionId, transactionGroup, eventId, senderId, recipientId, roomId, giftId, effect, assetVersion, assetUrl, quantity, createdAt, status}) =>
  ({transactionId,transactionGroup,eventId,senderId,recipientId,roomId,giftId,effect,assetVersion,assetUrl,quantity,createdAt,status});

export class GiftCommerce {
  constructor({repository, ledger, read, policy}) {
    this.repo = repository;
    this.db = repository.db;
    this.ledger = ledger;
    this.read = read;
    this.policy = policy;
  }

  wallet(userId) {
    this.ledger.reload();
    return {userId,currency:'COINS',balance:this.ledger.getBalance(userId),diamonds:this.ledger.getBalance(userId,'DIAMONDS')};
  }

  history(userId) {
    this.ledger.reload();
    const archived = this.db.prepare('SELECT record FROM gift_store_archive WHERE owner=? OR target=? ORDER BY rowid').all(userId,userId).map(r=>JSON.parse(r.record));
    return [...archived,...this.ledger.entries.filter(e => e.accountId === userId).map(e => ({
      ...e, type:e.reason, userId, amount:e.entryType === 'DEBIT' ? -e.amount : e.amount
    }))].reverse();
  }

  roomHistory(roomId) {
    this.ledger.reload();
    const old = [...this.ledger.idempotencyCache.entries()].filter(([key,r]) => key.startsWith('gift:') && r.roomId === roomId).map(([,r]) => r);
    const previews = (this.read('guest-gifts:'+roomId) || []).map(r => ({...r,transactionGroup:r.id,effect:r.giftId,status:'guest_preview'}));
    const recent = this.db.prepare('SELECT result FROM gift_operations WHERE room_id=? ORDER BY rowid DESC LIMIT 50').all(roomId).map(r => JSON.parse(r.result)).reverse();
    return [...old,...previews,...recent].map(publicGift).sort((a,b) => new Date(a.createdAt)-new Date(b.createdAt)).slice(-50);
  }

  execute({operation, user, body, keyHeader, roomRequired = false}) {
    if (!body || Array.isArray(body) || typeof body !== 'object') throw commerceError('INVALID_REQUEST');
    assertNotClientBalanceMutation({payload:body,source:'USER_APP'});
    for (const value of [body.senderId,body.fromUserId,body.userId]) {
      if (value !== undefined && value !== user.id) throw commerceError('SENDER_MISMATCH',403);
    }
    const roomId = alias([body.roomId,body.room]);
    let recipientId = alias([body.recipientId,body.receiverId,body.toUserId]);
    // Seat occupants are identified by their ZEGO provider id, where a
    // member UUID loses its dashes. Credit the real member account, not
    // the dashless provider id, when that member is known.
    if (recipientId && /^[0-9a-f]{32}$/i.test(recipientId) && !this.read?.('member:' + recipientId)) {
      const uuid = recipientId.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5');
      if (this.read?.('member:' + uuid)) recipientId = uuid;
    }
    const transfer = operation === 'transfer', send = operation === 'send', activate = operation === 'activate';
    if ((send || transfer) && !recipientId) throw commerceError('INVALID_RECIPIENT');
    if (recipientId === user.id || (!(send || transfer) && recipientId)) throw commerceError('INVALID_RECIPIENT');
    if ((roomRequired && !roomId) || (!send && roomId)) throw commerceError('INVALID_ROOM');
    if (user.isGuest && !roomId) throw commerceError('UNAUTHORIZED',401);
    const quantity = transfer ? body.amount : body.quantity === undefined ? 1 : body.quantity;
    if (!Number.isSafeInteger(quantity) || quantity < 1 || quantity > (transfer ? 100000000 : 99) || (activate && quantity !== 1)) throw commerceError('INVALID_QUANTITY');
    if (body.currency !== undefined && !['COINS','HALLA_COIN'].includes(body.currency)) throw commerceError('INVALID_CURRENCY');
    const code = transfer ? null : typeof body.giftId === 'string' ? body.giftId.replace(/^gift_/,'') : '';
    if (!transfer && !code) throw commerceError('INVALID_GIFT');
    if (activate && typeof body.active !== 'boolean') throw commerceError('INVALID_ACTIVATION');
    const key = validateIdempotencyKey(alias([keyHeader,body.idempotencyKey],'INVALID_IDEMPOTENCY_KEY'));
    const fingerprint = JSON.stringify([operation,recipientId,roomId,code,quantity,'COINS',activate ? body.active : null]);
    return this.repo.atomic(() => {
      this.ledger.reload();
      const prior = this.db.prepare('SELECT * FROM gift_operations WHERE actor=? AND request_key=?').get(user.id,key);
      if (prior) {
        if (prior.fingerprint !== fingerprint) throw commerceError('IDEMPOTENCY_CONFLICT',409);
        return {...JSON.parse(prior.result), idempotentReplay:true};
      }
      const old = this.ledger.idempotencyCache.get('gift:'+user.id+':'+key) ||
        (roomId && (this.read('guest-gifts:'+roomId)||[]).find(g => g.senderId === user.id && g.idempotencyKey === key));
      if (old) {
        if (!send || quantity !== 1 || old.recipientId !== recipientId || old.roomId !== roomId || old.giftId !== code) throw commerceError('IDEMPOTENCY_CONFLICT',409);
        return {...old,ok:true,transactionId:old.transactionGroup || old.id,transactionGroup:old.transactionGroup || old.id,
          status:old.isGuest?'guest_preview':'sent',effect:old.effect || old.giftId,eventId:null,assetVersion:1,idempotentReplay:true};
      }
      const guestPreview = this.policy({user,roomId,recipientId,operation});
      const item = transfer ? null : this.repo.catalog().find(g => g.code === code);
      if (!transfer && !item) throw commerceError('GIFT_NOT_FOUND',404);
      if (item && !(activate && body.active===false)) {
        const progress=this.repo.progress(user.id), claims=user.app_metadata || {};
        const tier=Number(claims.halla_vip_tier ?? 0), expiry=Date.parse(claims.halla_plan_expires_at);
        if (progress.level<(item.minLevel ?? 1) || (item.requiredBadge && !progress.badges.includes(item.requiredBadge)) ||
            (item.minVipTier>0 && (!Number.isFinite(tier) || tier<item.minVipTier || !(expiry>Date.now()))) ||
            (item.requiredPlan && (claims.halla_plan!==item.requiredPlan || !(expiry>Date.now())))) throw commerceError('ITEM_INELIGIBLE',403);
      }
      const cost = guestPreview || activate ? 0 : transfer ? quantity : item.price * quantity;
      if (this.ledger.getBalance(user.id) < cost) throw commerceError('INSUFFICIENT_BALANCE',409);
      const tx = crypto.randomUUID(), eventId = guestPreview ? null : crypto.randomUUID(), createdAt = new Date().toISOString();
      const entries = [];
      const postPair = (from,to,currency,amount) => {
        if (!amount) return;
        for (const [accountId,entryType] of [[from,'DEBIT'],[to,'CREDIT']]) entries.push({
          id:crypto.randomUUID(),accountId,currency,entryType,amount,transactionGroup:tx,createdAt,reason:operation+':'+(code||'COINS'),idempotencyKey:'commerce:'+tx
        });
      };
      postPair(user.id,transfer ? recipientId : 'SYSTEM_TREASURY','COINS',cost);
      const xpEarned = send && !guestPreview ? item.xpValue*quantity : 0;
      if (send && !guestPreview) {
        postPair('SYSTEM_TREASURY',recipientId,'DIAMONDS',item.diamonds*quantity);
        this.db.prepare('INSERT INTO gift_progress VALUES(?,?) ON CONFLICT(user_id) DO UPDATE SET xp=xp+excluded.xp').run(user.id,xpEarned);
        this.db.prepare('INSERT OR IGNORE INTO gift_badges VALUES(?,?)').run(user.id,'first_gift');
        this.repo.applyRewards(user.id,tx);
      }
      if (!guestPreview && !activate && !transfer) this.repo.grant(send ? recipientId : user.id,code,quantity);
      if (activate) {
        if (!this.db.prepare('SELECT 1 FROM gift_inventory WHERE user_id=? AND code=?').get(user.id,code)) throw commerceError('ITEM_NOT_OWNED',409);
        if (body.active) this.db.prepare('INSERT INTO gift_equipped VALUES(?,?,?) ON CONFLICT(user_id,slot) DO UPDATE SET code=excluded.code').run(user.id,item.slot,code);
        else this.db.prepare('DELETE FROM gift_equipped WHERE user_id=? AND slot=? AND code=?').run(user.id,item.slot,code);
      }
      const status = guestPreview ? 'guest_preview' : ({send:'sent',purchase:'purchased',activate:body.active?'activated':'deactivated',transfer:'transferred'})[operation];
      const result = {ok:true,status,transactionGroup:tx,transactionId:tx,eventId,senderId:user.id,recipientId,roomId,giftId:code,
        quantity,currency:'COINS',effect:item?.effect ?? null,assetVersion:item?.assetVersion ?? null,assetUrl:item?.assetUrl ?? null,createdAt,idempotentReplay:false};
      if (entries.length) this.ledger.commit(entries,'commerce:'+tx,{transactionGroup:tx});
      result.wallet = this.wallet(user.id);
      result.levelProgress = this.repo.progress(user.id);
      if (send) {
        result.event = 'gift_sent';
        result.giftRecord = {id:tx,senderId:user.id,recipientId,giftId:item.id,giftName:item.name,quantity,totalCost:cost,xpEarned,createdAt};
        if (guestPreview) result.gift = {...publicGift(result),id:tx,isGuest:true};
      }
      if (transfer) Object.assign(result,{transaction:{id:tx,type:'transfer',userId:user.id,targetUserId:recipientId,amount:-cost,createdAt},fromWallet:result.wallet});
      this.db.prepare('INSERT INTO gift_operations VALUES (?,?,?,?,?,?)').run(user.id,key,fingerprint,tx,roomId,JSON.stringify(result));
      this.db.prepare('INSERT INTO gift_audit(target,action) VALUES(?,?)').run(tx,status);
      if (eventId) {
        const type = {send:'GiftSent',purchase:'EffectPurchased',activate:'EffectActivated',transfer:'WalletTransferred'}[operation];
        const event = {type,version:'1.0.0',sourceModule:'gifts_store',eventId,correlationId:tx,idempotencyKey:eventId,timestamp:createdAt,payload:publicGift(result)};
        this.db.prepare('INSERT INTO gift_events VALUES(?,?,?)').run(eventId,tx,JSON.stringify(event));
        for (const consumer of ['account_inbox','usage_stats']) this.db.prepare('INSERT INTO gift_delivery(event_id,consumer) VALUES(?,?)').run(eventId,consumer);
      }
      return result;
    });
  }
}
