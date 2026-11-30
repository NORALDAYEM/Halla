export class HallaSchemaSyncVerifier {
  constructor() { this.syncJobs = new Map(); }
  registerJob({ jobId, sourceTable, targetTable }) {
    if (!jobId || !sourceTable || !targetTable) throw new Error('jobId, sourceTable, and targetTable are required');
    const job = { jobId, sourceTable, targetTable, rowsSynced: 0, parityVerified: false, cutoverReady: false, lastRunAt: null, mismatches: [] };
    this.syncJobs.set(jobId, job);
    return job;
  }
  runBatchSync(jobId, sourceRows = [], targetMap = new Map(), keyField = 'id') {
    const job = this.syncJobs.get(jobId);
    if (!job) throw new Error(`Sync job not found: ${jobId}`);
    let synced = 0;
    for (const row of sourceRows) {
      const key = row[keyField];
      if (!key) continue;
      targetMap.set(key, { ...row, syncedAt: new Date().toISOString() });
      synced += 1;
    }
    job.rowsSynced += synced;
    job.lastRunAt = new Date().toISOString();
    return { jobId, synced, totalRowsSynced: job.rowsSynced };
  }
  verifyParity(jobId, sourceRows = [], targetMap = new Map(), { keyField = 'id', compareFields = [] } = {}) {
    const job = this.syncJobs.get(jobId);
    if (!job) throw new Error(`Sync job not found: ${jobId}`);
    const mismatches = [];
    for (const src of sourceRows) {
      const key = src[keyField];
      const dst = targetMap.get(key);
      if (!dst) { mismatches.push({ key, reason: 'MISSING_IN_TARGET' }); continue; }
      for (const field of compareFields) {
        if (src[field] !== dst[field]) mismatches.push({ key, field, sourceValue: src[field], targetValue: dst[field] });
      }
    }
    job.mismatches = mismatches;
    job.parityVerified = mismatches.length === 0 && sourceRows.length === targetMap.size;
    job.cutoverReady = job.parityVerified;
    return { jobId, sourceCount: sourceRows.length, targetCount: targetMap.size, parityVerified: job.parityVerified, cutoverReady: job.cutoverReady, mismatches };
  }
}
