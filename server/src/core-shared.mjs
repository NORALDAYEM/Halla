import crypto from 'node:crypto';

export const nowIso = () => new Date().toISOString();
export const genId = (prefix) => `${prefix}_${crypto.randomUUID().replace(/-/g, '')}`;
export const toNum = (val, fallback = 0) => {
  const n = Number(val);
  return Number.isFinite(n) ? n : fallback;
};
export const safeJsonParse = (str, fallback) => {
  if (!str) return fallback;
  try {
    return JSON.parse(str);
  } catch {
    return fallback;
  }
};

const txDepthMap = new WeakMap();
export function runInTransaction(db, fn) {
const depth = txDepthMap.get(db) || 0;
const isNested = depth > 0 || db.isTransaction === true;
const sp = `sp_halaa_${depth}`;
db.exec(isNested ? `SAVEPOINT ${sp};` : 'BEGIN IMMEDIATE;');
txDepthMap.set(db, depth + 1);
try {
const result = fn();
db.exec(isNested ? `RELEASE SAVEPOINT ${sp};` : 'COMMIT;');
return result;
} catch (err) {
try {
db.exec(isNested ? `ROLLBACK TO SAVEPOINT ${sp}; RELEASE SAVEPOINT ${sp};` : 'ROLLBACK;');
} catch {}
throw err;
} finally {
txDepthMap.set(db, depth);
}
}

