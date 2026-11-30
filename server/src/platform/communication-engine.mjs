export class HallaCentralCommunicationEngine {
  constructor({ moduleRegistry, faultIsolation, eventBus, permissionVerifier = null }) {
    this.moduleRegistry = moduleRegistry;
    this.faultIsolation = faultIsolation;
    this.eventBus = eventBus;
    this.permissionVerifier = permissionVerifier;
    this.contracts = new Map();
    this.idempotencyCache = new Map();
  }
  registerContract({ moduleId, contractName, version = '1.0.0', requiredPermission = null, isFinancialOrSecurityCritical = false, timeoutMs = 5000, retries = 0, fallback = null, handler }) {
    const key = `${moduleId}.${contractName}`;
    this.contracts.set(key, { moduleId, contractName, version, requiredPermission, isFinancialOrSecurityCritical, timeoutMs, retries, fallback, handler });
    return key;
  }
  async invoke({ callerModule, targetModule, contractName, contractVersion = null, payload = {}, actor = null, idempotencyKey = null }) {
    const key = `${targetModule}.${contractName}`;
    const contract = this.contracts.get(key);
    if (!contract) { const err = new Error(`Contract not registered: ${key}`); err.code = 'CONTRACT_NOT_FOUND'; throw err; }
    const targetRecord = this.moduleRegistry.getModule(targetModule);
    if (!targetRecord || !targetRecord.enabled || targetRecord.maintenanceMode) {
      if (contract.fallback && !contract.isFinancialOrSecurityCritical) {
        return { degraded: true, reason: targetRecord?.maintenanceMode ? 'MODULE_MAINTENANCE' : 'MODULE_DISABLED', data: await contract.fallback(payload) };
      }
      const err = new Error(`Target module '${targetModule}' is unavailable`);
      err.code = targetRecord?.maintenanceMode ? 'MODULE_MAINTENANCE' : 'MODULE_DISABLED';
      throw err;
    }
    if (contractVersion && contractVersion.split('.')[0] !== contract.version.split('.')[0]) {
      const err = new Error(`Incompatible contract version for ${key}: requested ${contractVersion}, active ${contract.version}`);
      err.code = 'CONTRACT_VERSION_MISMATCH';
      throw err;
    }
    if (contract.requiredPermission && this.permissionVerifier) {
      const allowed = await this.permissionVerifier(actor, contract.requiredPermission, { callerModule, targetModule, contractName });
      if (!allowed) { const err = new Error(`Permission denied for ${key}`); err.code = 'PERMISSION_DENIED'; throw err; }
    }
    if (idempotencyKey && this.idempotencyCache.has(idempotencyKey)) {
      return { ...this.idempotencyCache.get(idempotencyKey), deduplicated: true };
    }
    const startedAt = Date.now();
    try {
      const result = await this.faultIsolation.execute({
        moduleId: targetModule,
        operation: () => contract.handler(payload, { callerModule, actor, idempotencyKey }),
        timeoutMs: contract.timeoutMs,
        retries: contract.retries,
        fallback: contract.fallback ? () => contract.fallback(payload) : null,
        isFinancialOrSecurityCritical: contract.isFinancialOrSecurityCritical,
      });
      this.moduleRegistry.recordOperation(targetModule, { latencyMs: Date.now() - startedAt });
      if (idempotencyKey && !result.degraded) this.idempotencyCache.set(idempotencyKey, result);
      return result;
    } catch (err) {
      this.moduleRegistry.recordOperation(targetModule, { latencyMs: Date.now() - startedAt, error: err });
      throw err;
    }
  }
}
