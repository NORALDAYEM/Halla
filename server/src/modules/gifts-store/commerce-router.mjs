import { commerceError } from './sqlite-gift-repository.mjs';

export function commerceRouter({service, delivery, identity, guestIdentity, roomCheck, authorize, readBody, json, manifest}) {
  const repo = service.repo, db = repo.db;
  const actions = new Map([
    ['/api/gifts','send'],['/api/v1/gifts/send','send'],['/api/v1/gifts/purchase','purchase'],
    ['/api/v1/gifts/activate','activate'],['/api/v1/wallet/transfer','transfer'],
  ]);
  const reads = new Set(['/api/wallet','/api/v1/wallet/balance','/api/v1/wallet/transactions','/api/v1/gifts/inventory',
    '/api/v1/gifts/events','/api/v1/levels/progress','/api/v1/levels/profile','/api/v1/badges/my','/api/v1/levels/leaderboard']);
  return async (req,res,url) => {
    const path=url.pathname, method=req.method;
    if (path.startsWith('/api/v1/admin/commerce/')) {
      const action = path.slice('/api/v1/admin/commerce/'.length);
      const permission = method === 'GET' ? 'dashboard.read' : action === 'replay' ? 'finance.outbox.manage' : 'config.update';
      const admin = authorize(req,permission);
      let data;
      if (method === 'GET' && action === 'health') data=delivery.health();
      else if (method === 'GET' && action === 'rules') data=db.prepare('SELECT * FROM gift_rules').all();
      else if (method === 'GET' && action === 'versions') data=db.prepare('SELECT definition FROM gift_catalog_versions WHERE code=? ORDER BY version DESC').all(url.searchParams.get('code') || '').map(r=>JSON.parse(r.definition));
      else if (method === 'GET' && action === 'stats') data=db.prepare('SELECT * FROM gift_usage').all();
      else if (method === 'GET' && action === 'dead-letters') data=db.prepare("SELECT * FROM gift_delivery WHERE state='dead' ORDER BY due LIMIT 100").all();
      else if (method === 'GET' && action === 'audit') data=db.prepare('SELECT * FROM gift_audit ORDER BY seq DESC LIMIT 100').all();
      else if (method === 'POST' && action === 'catalog') data=repo.updateCatalog(await readBody(req));
      else if (method === 'POST' && action === 'rules') data=repo.setRule(await readBody(req));
      else if (method === 'POST' && action === 'assets') data=await repo.stageAsset(await readBody(req,35001000));
      else if (method === 'POST' && action === 'assets/resume') data=await repo.resumeAsset((await readBody(req)).assetId);
      else if (method === 'POST' && action === 'replay') {
        const {eventId,consumer}=await readBody(req);
        data=delivery.replay(eventId,consumer);
      } else throw commerceError('NOT_FOUND',404);
      if (method !== 'GET') delivery.audit(admin.id,'admin:'+action);
      json(res,data?.state==='pending'?202:200,{ok:true,data});
    } else if (method==='GET' && path.startsWith('/api/v1/gifts/assets/')) {
      const asset=await repo.readAsset(path.slice('/api/v1/gifts/assets/'.length));
      res.writeHead(200,{'Content-Type':asset.mime,'X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'"});
      res.end(asset.body);
    } else if (method==='GET' && ['/api/v1/gifts/catalog','/api/v1/voice-rooms/gifts/catalog'].includes(path)) {
      if (manifest().features.gifts_store?.enabled===false) throw commerceError('FEATURE_DISABLED',503);
      const gifts=repo.catalog();
      json(res,200,{ok:true,gifts:path.includes('/voice-rooms/')?gifts.map(g=>({...g,id:g.code,category:g.slot,animated:Boolean(g.assetUrl),
        effectType:g.assetUrl?'asset':'float',mediaUrl:g.assetUrl || '',emoji:({rose:'🌹',crown:'👑',falcon:'🦅'})[g.code] || '🎁'})):gifts});
    } else if (method==='POST' && actions.has(path)) {
      const user=await (path==='/api/gifts'?guestIdentity:identity)(req);
      const result=service.execute({operation:actions.get(path),user,body:await readBody(req),keyHeader:req.headers['idempotency-key'],roomRequired:path==='/api/gifts'});
      json(res,200,result);
    } else if (method==='GET' && path==='/api/gifts') {
      const user=await guestIdentity(req), room=url.searchParams.get('room') || url.searchParams.get('roomId');
      roomCheck(user,room);
      json(res,200,{gifts:service.roomHistory(room)});
    } else if (method==='GET' && reads.has(path)) {
      const user=await identity(req);
      if (url.searchParams.has('userId') && url.searchParams.get('userId')!==user.id) throw commerceError('FORBIDDEN',403);
      const features=manifest().features;
      const feature=path.includes('wallet')?'wallet':path.includes('levels')?'levels_vip':path.includes('badges')?'badges':'gifts_store';
      if (features[feature]?.enabled===false) throw commerceError('FEATURE_DISABLED',503);
      let data;
      if (path.endsWith('/transactions')) data={userId:user.id,transactions:service.history(user.id)};
      else if (path.endsWith('/inventory')) data=repo.inventory(user.id);
      else if (path.endsWith('/events')) data={events:db.prepare('SELECT envelope FROM gift_inbox i JOIN gift_events e ON e.id=i.event_id WHERE user_id=? ORDER BY i.rowid DESC LIMIT 100').all(user.id).map(r=>JSON.parse(r.envelope))};
      else if (path.endsWith('/progress')) data={progress:repo.progress(user.id)};
      else if (path.endsWith('/profile')) data=repo.progress(user.id);
      else if (path.endsWith('/leaderboard')) data={leaderboard:db.prepare('SELECT user_id FROM gift_progress ORDER BY xp DESC,user_id LIMIT 100').all().map((r,i)=>({...repo.progress(r.user_id),rank:i+1}))};
      else if (path.endsWith('/my')) data={userId:user.id,badges:repo.badges(user.id).map(id=>({id,name:repo.catalog().find(g=>g.code===id)?.name || (id==='first_gift'?'أول هدية':id)}))};
      else {
        const wallet=service.wallet(user.id);
        data={coins:wallet.balance,diamonds:wallet.diamonds,...(path==='/api/wallet'?{}:{wallet,balance:wallet.balance})};
      }
      json(res,200,{ok:true,...data});
    } else return false;
    return true;
  };
}
