import crypto from 'node:crypto';

const COUPLED_FINANCIAL_SCOPES = new Set(['wallet', 'transactions', 'users']);

export class HallaBackupRecoveryService {
  constructor({ moduleRegistry = null } = {}) {
    this.moduleRegistry = moduleRegistry;
    this.snapshots = new Map();
    this.restoreAuditLog = [];
  }
  createSnapshot({ scope = 'full_system', createdBy = 'admin', metadata = {} }) {
    const snapshotId = crypto.randomUUID();
    const timestamp = new Date().toISOString();
    const storageKey = `backups/v1/${scope}/${timestamp.replace(/[:.]/g, '-')}_${snapshotId}.dump`;
    const checksumSha256 = crypto.createHash('sha256').update(`${snapshotId}:${scope}:${timestamp}`).digest('hex');
    const record = { snapshotId, scope, storageKey, checksumSha256, dryRunVerified: false, createdBy, metadata, createdAt: timestamp };
    this.snapshots.set(snapshotId, record);
    return record;
  }
  validateRestorePlan({ snapshotId, targetScope = null, coupledScopesIncluded = [] }) {
    const snapshot = this.snapshots.get(snapshotId);
    if (!snapshot) return { allowed: false, code: 'SNAPSHOT_NOT_FOUND', reason: `Snapshot not found: ${snapshotId}` };
    const scope = targetScope || snapshot.scope;
    if (COUPLED_FINANCIAL_SCOPES.has(scope)) {
      const included = new Set([scope, ...coupledScopesIncluded]);
      const missingCoupled = Array.from(COUPLED_FINANCIAL_SCOPES).filter((s) => !included.has(s));
      if (missingCoupled.length > 0) {
        return { allowed: false, code: 'UNSAFE_STANDALONE_FINANCIAL_RESTORE', reason: `Standalone restore of '${scope}' is blocked to protect relational integrity. Required coupled scopes: ${missingCoupled.join(', ')}`, missingCoupled };
      }
    }
    const dependents = this.moduleRegistry ? this.moduleRegistry.getDependents(scope) : [];
    return { allowed: true, snapshotId, scope, dependentsToVerify: dependents, dryRunVerified: snapshot.dryRunVerified };
  }
  runRestoreDryRun({ snapshotId, actor = 'admin', coupledScopesIncluded = [] }) {
    const plan = this.validateRestorePlan({ snapshotId, coupledScopesIncluded });
    if (!plan.allowed) { const err = new Error(plan.reason); err.code = plan.code; throw err; }
    const snapshot = this.snapshots.get(snapshotId);
    snapshot.dryRunVerified = true;
    const entry = { action: 'restore.dry_run_passed', snapshotId, scope: snapshot.scope, actor, timestamp: new Date().toISOString() };
    this.restoreAuditLog.unshift(entry);
    return { ...entry, plan };
  }
  executeProductionRestore({ snapshotId, actor = 'admin', coupledScopesIncluded = [] }) {
    const plan = this.validateRestorePlan({ snapshotId, coupledScopesIncluded });
    if (!plan.allowed) { const err = new Error(plan.reason); err.code = plan.code; throw err; }
    const snapshot = this.snapshots.get(snapshotId);
    if (!snapshot.dryRunVerified) { const err = new Error('Production restore requires passing a dry-run test first'); err.code = 'DRY_RUN_REQUIRED'; throw err; }
    const entry = { action: 'restore.executed', snapshotId, scope: snapshot.scope, actor, timestamp: new Date().toISOString() };
    this.restoreAuditLog.unshift(entry);
    return { ok: true, ...entry };
  }
  listSnapshots() { return Array.from(this.snapshots.values()); }
      }
