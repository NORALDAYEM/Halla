import crypto from 'node:crypto';

const types = ['GiftSent','EffectPurchased','EffectActivated','WalletTransferred'];

export class CommerceDelivery {
  constructor({repository, eventBus, now = Date.now, maxAttempts = 6, consumers}) {
    this.repo = repository;
    this.db = repository.db;
    this.bus = eventBus;
    this.now = now;
    this.maxAttempts = maxAttempts;
    const handlers = consumers ?? {
      account_inbox: event => {
        const {senderId,recipientId} = event.payload;
        for (const id of new Set([senderId,recipientId].filter(Boolean))) {
          this.db.prepare('INSERT OR IGNORE INTO gift_inbox VALUES(?,?)').run(id,event.eventId);
        }
      },
      usage_stats: event => {
        if (event.payload.giftId) this.db.prepare('INSERT INTO gift_usage VALUES(?,?,?) ON CONFLICT(code,operation) DO UPDATE SET count=count+excluded.count')
          .run(event.payload.giftId,event.payload.status,event.payload.quantity);
      },
    };
    this.unsubscribers = [];
    for (const type of types) for (const [name,handle] of Object.entries(handlers)) {
      this.unsubscribers.push(eventBus.subscribe(type,name,event => {
        const lease = this.leases?.get(event.eventId + ':' + name);
        if (!lease) return;
        this.repo.atomic(() => {
          const updated = this.db.prepare("UPDATE gift_delivery SET state='delivered',lease=NULL,last_error=NULL WHERE event_id=? AND consumer=? AND lease=?")
            .run(event.eventId,name,lease);
          if (!updated.changes) return;
          if (handle(event)?.then) throw new Error('Delivery projections must be synchronous SQLite writes');
          this.audit(event.eventId,'delivered:'+name);
        });
      }));
    }
    this.leases = new Map();
  }

  audit(id,action) {
    this.db.prepare('INSERT INTO gift_audit(target,action) VALUES(?,?)').run(id,action);
  }

  async drain(limit = 100) {
    if (this.running) return;
    this.running = true;
    try {
      for (let i=0;i<limit;i++) {
        if (!this.db.prepare("SELECT 1 FROM gift_delivery WHERE state IN ('pending','retry','working') AND due<=? LIMIT 1").get(this.now())) break;
        const row = this.repo.atomic(() => {
          const job = this.db.prepare("SELECT d.*, e.envelope FROM gift_delivery d JOIN gift_events e ON e.id=d.event_id WHERE state IN ('pending','retry','working') AND due<=? ORDER BY due,d.rowid LIMIT 1").get(this.now());
          if (!job) return;
          job.lease = crypto.randomUUID();
          this.db.prepare("UPDATE gift_delivery SET state='working',lease=?,due=?,attempts=attempts+1 WHERE event_id=? AND consumer=?")
            .run(job.lease,this.now()+30000,job.event_id,job.consumer);
          return job;
        });
        if (!row) break;
        const key = row.event_id + ':' + row.consumer;
        this.leases.set(key,row.lease);
        try {
          const {deliveries} = await this.bus.publish({...JSON.parse(row.envelope),onlySubscriber:row.consumer});
          if (!deliveries.some(d => d.status === 'delivered')) throw new Error('Consumer unavailable');
        } catch {
          const state = row.attempts+1 >= this.maxAttempts ? 'dead' : 'retry';
          this.repo.atomic(() => {
            const updated = this.db.prepare("UPDATE gift_delivery SET state=?,lease=NULL,due=?,last_error='Consumer unavailable' WHERE event_id=? AND consumer=? AND lease=?")
              .run(state,this.now()+Math.min(60000,250*2**row.attempts),row.event_id,row.consumer,row.lease);
            if (updated.changes) this.audit(row.event_id,state+':'+row.consumer);
          });
        } finally {
          this.leases.delete(key);
        }
      }
      this.lastPoll = new Date(this.now()).toISOString();
      this.lastErrorAt = null;
    } catch (err) {
      this.lastErrorAt = new Date(this.now()).toISOString();
      throw err;
    } finally { this.running = false; }
  }

  replay(id,consumer) {
    return this.repo.atomic(() => {
      const result=this.db.prepare("UPDATE gift_delivery SET state='pending',attempts=0,due=0,lease=NULL WHERE state='dead' AND event_id=? AND consumer=?").run(id,consumer);
      if (result.changes) this.audit(id,'requeued:'+consumer);
      return {requeued:result.changes};
    });
  }

  health() {
    const dbFile=this.db.prepare('PRAGMA database_list').all().find(r=>r.name==='main')?.file;
    return {database:dbFile?'sqlite_file':'sqlite_memory',hostVolume:'unverified',source:'sqlite:gift_delivery',observedAt:new Date(this.now()).toISOString(),lastPoll:this.lastPoll ?? null,lastErrorAt:this.lastErrorAt ?? null,
      deliveries:this.db.prepare('SELECT state,count(*) AS count FROM gift_delivery GROUP BY state').all()};
  }
}
