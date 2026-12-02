import {DatabaseSync} from 'node:sqlite';
import {openSync,closeSync,readFileSync,rmSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import crypto from 'node:crypto';
import {SqliteGiftRepository} from '../src/modules/gifts-store/sqlite-gift-repository.mjs';

function importArchive(repo, file) {
  const db=repo.db, bytes=readFileSync(file), data=JSON.parse(bytes);
  const {archiveId, accounts, transactions, gifts}=data;
  if (!archiveId || typeof archiveId!=='string' || ![accounts,transactions,gifts].every(Array.isArray)) throw new Error('Invalid reviewed store export');
  const digest=crypto.createHash('sha256').update(bytes).digest('hex');
  const previous=db.prepare('SELECT digest FROM gift_store_imports WHERE archive_id=?').get(archiveId);
  if (previous) {
    if (previous.digest!==digest) throw new Error('Archive ID conflict');
    return;
  }
  if (db.prepare('SELECT 1 FROM gift_store_imports LIMIT 1').get()) throw new Error('Only one opening store snapshot is allowed');
  const row=db.prepare("SELECT value FROM settings WHERE key='finance:ledger'").get();
  const state=row?JSON.parse(row.value):{entries:[],replays:[]};
  const seen=new Set();
  for (const a of accounts) {
    if (typeof a.userId!=='string' || !a.userId || a.userId.startsWith('guest_') || a.userId==='SYSTEM_TREASURY' || seen.has(a.userId) || a.reviewed!==true ||
        !Number.isSafeInteger(a.balance) || a.balance<0 || !Number.isSafeInteger(a.xp) || a.xp<0 || a.currency!=='HALLA_COIN') throw new Error('Unreconciled store account');
    seen.add(a.userId);
    if (a.badges!==undefined && (!Array.isArray(a.badges) || a.badges.some(b=>typeof b!=='string'||!b))) throw new Error('Invalid archived badges');
    for (const badge of a.badges || []) db.prepare('INSERT OR IGNORE INTO gift_badges VALUES(?,?)').run(a.userId,badge);
    if (a.balance) {
      const tx=crypto.randomUUID();
      for(const [accountId,entryType] of [[a.userId,'CREDIT'],['SYSTEM_TREASURY','DEBIT']]) {
        state.entries.push({id:crypto.randomUUID(),accountId,entryType,currency:'COINS',amount:a.balance,
          reason:'opening:legacy_store',createdAt:new Date().toISOString(),transactionGroup:tx,idempotencyKey:'commerce:'+tx});
      }
    }
    db.prepare('INSERT INTO gift_progress VALUES(?,?) ON CONFLICT(user_id) DO UPDATE SET xp=xp+excluded.xp').run(a.userId,a.xp);
  }
  for (const [source,records] of [['store_tx',transactions],['store_gift',gifts]]) {
    for (const record of records) {
      const actor=record.userId || record.senderId, target=record.targetUserId || record.recipientId || null;
      if (!record.id || !seen.has(actor) || (target && !seen.has(target))) throw new Error('Unreconciled history');
      db.prepare('INSERT INTO gift_store_archive VALUES(?,?,?,?,?)').run(source,record.id,actor,target,JSON.stringify(record));
    }
  }
  db.prepare('INSERT OR REPLACE INTO settings VALUES(?,?)').run('finance:ledger',JSON.stringify(state));
  db.prepare('INSERT INTO gift_store_imports(archive_id,digest) VALUES(?,?)').run(archiveId,digest);
}

export function rehearse(sourcePath,targetPath,archivePath) {
  const target=resolve(targetPath);
  // Exclusive reservation also refuses aliases of the existing source file.
  closeSync(openSync(target,'wx'));
  let source,db;
  try {
    source=new DatabaseSync(resolve(sourcePath),{readOnly:true});
    if (!source.prepare("SELECT 1 FROM sqlite_master WHERE name='settings'").get()) throw new Error('Missing Halla settings');
    source.prepare('VACUUM INTO ?').run(target);
    source.close();source=null;
    db=new DatabaseSync(target);
    const repo=new SqliteGiftRepository({db});
    if (archivePath) repo.atomic(()=>importArchive(repo,archivePath));
    const check=db.prepare('PRAGMA integrity_check').get().integrity_check;
    if (check!=='ok' || db.prepare('PRAGMA foreign_key_check').all().length) throw new Error('SQLite validation failed');
    return {integrity:check,archiveImported:Boolean(archivePath),catalog:repo.catalog().length};
  } catch (err) {
    db?.close();db=null;rmSync(target,{force:true});throw err;
  } finally { source?.close();db?.close(); }
}
if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  const [source,target,archive]=process.argv.slice(2);
  if (!source || !target) throw new Error('Usage: node scripts/rehearse-gift-migration.mjs SOURCE.sqlite NEW.sqlite [reviewed-store.json]');
  console.log(JSON.stringify(rehearse(source,target,archive)));
}
