export class CircuitBreaker {
  constructor({ failureThreshold = 3, resetTimeoutMs = 15_000 } = {}) {
    this.failureThreshold = failureThreshold;
    this.resetTimeoutMs = resetTimeoutMs;
    this.state = 'CLOSED';
    this.failureCount = 0;
    this.lastFailureTime = 0;
  }
  canExecute() {
    if (this.state === 'CLOSED') return true;
    if (this.state === 'OPEN') {
      if (Date.now() - this.lastFailureTime >= this.resetTimeoutMs) {
        this.state = 'HALF_OPEN';
        return true;
      }
      return false;
    }
    return true;
  }
  recordSuccess() { this.failureCount = 0; this.state = 'CLOSED'; }
  recordFailure() {
    this.failureCount += 1;
    this.lastFailureTime = Date.now();
    if (this.failureCount >= this.failureThreshold) this.state = 'OPEN';
  }
  getSnapshot() {
    return { state: this.state, failureCount: this.failureCount, failureThreshold: this.failureThreshold, resetTimeoutMs: this.resetTimeoutMs };
  }
}

export class Bulkhead {
  constructor({ maxConcurrent = 25 } = {}) { this.maxConcurrent = maxConcurrent; this.active = 0; }
  acquire() {
    if (this.active >= this.maxConcurrent) {
      const err = new Error(`Bulkhead capacity exceeded (${this.maxConcurrent})`);
      err.code = 'BULKHEAD_REJECTED';
      throw err;
    }
    this.active += 1;
  }
  release() { this.active = Math.max(0, this.active - 1); }
}

function withTimeout(promise, timeoutMs, moduleId) {
  if (!timeoutMs || timeoutMs <= 0) return promise;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      const err = new Error(`Module '${moduleId}' operation timed out after ${timeoutMs}ms`);
      err.code = 'MODULE_TIMEOUT';
      reject(err);
    }, timeoutMs);
    promise.then((v) => { clearTimeout(timer); resolve(v); }, (e) => { clearTimeout(timer); reject(e); });
  });
}

export class HallaFaultIsolationSystem {
  constructor() { this.breakers = new Map(); this.bulkheads = new Map(); this.healthChecks = new Map(); }
  getBreaker(moduleId, options) {
    if (!this.breakers.has(moduleId)) this.breakers.set(moduleId, new CircuitBreaker(options));
    return this.breakers.get(moduleId);
  }
  getBulkhead(moduleId, options) {
    if (!this.bulkheads.has(moduleId)) this.bulkheads.set(moduleId, new Bulkhead(options));
    return this.bulkheads.get(moduleId);
  }
  registerHealthCheck(moduleId, checkFn) { this.healthChecks.set(moduleId, checkFn); }
  async runHealthChecks() {
    const results = {};
    for (const [moduleId, checkFn] of this.healthChecks.entries()) {
      try {
        const res = await withTimeout(Promise.resolve(checkFn()), 3000, moduleId);
        results[moduleId] = { healthy: Boolean(res?.healthy ?? true), details: res || { healthy: true }, circuit: this.getBreaker(moduleId).getSnapshot() };
      } catch (err) {
        results[moduleId] = { healthy: false, error: err.message, circuit: this.getBreaker(moduleId).getSnapshot() };
      }
    }
    return results;
  }
  async execute({ moduleId, operation, timeoutMs = 5000, retries = 0, fallback = null, isFinancialOrSecurityCritical = false, breakerOptions, bulkheadOptions }) {
    const breaker = this.getBreaker(moduleId, breakerOptions);
    const bulkhead = this.getBulkhead(moduleId, bulkheadOptions);
    if (!breaker.canExecute()) {
      if (fallback && !isFinancialOrSecurityCritical) return { degraded: true, reason: 'CIRCUIT_OPEN', data: await fallback() };
      const err = new Error(`Circuit breaker OPEN for module '${moduleId}'`);
      err.code = 'CIRCUIT_OPEN';
      throw err;
    }
    let lastError = null;
    for (let attempt = 0; attempt <= retries; attempt += 1) {
      bulkhead.acquire();
      try {
        const data = await withTimeout(Promise.resolve(operation()), timeoutMs, moduleId);
        breaker.recordSuccess();
        return { degraded: false, data };
      } catch (err) {
        lastError = err;
        breaker.recordFailure();
        if (isFinancialOrSecurityCritical && err?.code === 'PERMISSION_DENIED') break;
      } finally {
        bulkhead.release();
      }
    }
    if (fallback && !isFinancialOrSecurityCritical) return { degraded: true, reason: lastError?.code || 'MODULE_FAILURE', error: lastError?.message, data: await fallback() };
    throw lastError;
  }
}
