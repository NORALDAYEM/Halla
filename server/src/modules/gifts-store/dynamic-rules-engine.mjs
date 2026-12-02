/**
 * DynamicRulesEngine
 * Executes trigger-based rules with Conditions, Actions, Priority, Validity, and Status.
 * Supports atomic idempotency and automatic rewards (e.g., vehicle, entrance_effect, frame, badge on level up).
 */

export class DynamicRulesEngine {
  constructor({ db = null, logger = console } = {}) {
    this.db = db;
    this.logger = logger;
    this.actionHandlers = new Map();
    this.registerDefaultActionHandlers();
  }

  registerActionHandler(actionType, handler) {
    if (typeof handler !== 'function') {
      throw new TypeError(`Action handler for "${actionType}" must be a function`);
    }
    this.actionHandlers.set(actionType, handler);
  }

  registerDefaultActionHandlers() {
    this.registerActionHandler('grant_effect', async ({ action, context, rule, client }) => {
      const {
        effectId,
        effectCode,
        category = null,
        quantity = 1,
        durationHours = null,
        autoEquip = false,
        slot = null,
      } = action;

      if (!client) {
        return {
          type: 'grant_effect',
          status: 'simulated',
          userId: context.userId,
          effectId: effectId || null,
          effectCode: effectCode || null,
          category,
          quantity,
          autoEquip,
        };
      }

      const resolvedEffect = await this.resolveEffect(client, { effectId, effectCode });
      if (!resolvedEffect) {
        return { type: 'grant_effect', status: 'skipped', reason: 'effect_not_found', effectId, effectCode };
      }

      const expiresAt = durationHours
        ? new Date(Date.now() + durationHours * 3600 * 1000).toISOString()
        : null;

      const equippedSlot = autoEquip ? (slot || resolvedEffect.category) : null;

      if (autoEquip && equippedSlot) {
        await client.query(
          `UPDATE user_dynamic_inventory
           SET is_equipped = FALSE, updated_at = NOW()
           WHERE user_id = $1 AND equipped_slot = $2 AND is_equipped = TRUE`,
          [String(context.userId), equippedSlot]
        );
      }

      const insertRes = await client.query(
        `INSERT INTO user_dynamic_inventory (
           user_id, effect_id, source_type, source_rule_id, source_reference_id,
           quantity, is_equipped, equipped_slot, expires_at, metadata
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
         RETURNING id, effect_id, is_equipped, equipped_slot, expires_at`,
        [
          String(context.userId),
          resolvedEffect.id,
          'rule_reward',
          rule.id,
          context.referenceId || null,
          quantity,
          Boolean(autoEquip),
          equippedSlot,
          expiresAt,
          JSON.stringify({ trigger: rule.trigger_event, ruleCode: rule.code }),
        ]
      );

      await client.query(
        `INSERT INTO effect_usage_stats (effect_id, stat_date, triggers_count, equips_count)
         VALUES ($1, CURRENT_DATE, 1, $2)
         ON CONFLICT (effect_id, stat_date)
         DO UPDATE SET
           triggers_count = effect_usage_stats.triggers_count + 1,
           equips_count = effect_usage_stats.equips_count + EXCLUDED.equips_count,
           updated_at = NOW()`,
        [resolvedEffect.id, autoEquip ? 1 : 0]
      );

      return {
        type: 'grant_effect',
        status: 'granted',
        inventoryItem: insertRes.rows[0],
        effect: { id: resolvedEffect.id, code: resolvedEffect.code, category: resolvedEffect.category },
      };
    });

    this.registerActionHandler('grant_bundle', async ({ action, context, rule, client }) => {
      const items = Array.isArray(action.items) ? action.items : [];
      const grantHandler = this.actionHandlers.get('grant_effect');
      const results = [];
      for (const item of items) {
        const res = await grantHandler({ action: item, context, rule, client });
        results.push(res);
      }
      return { type: 'grant_bundle', status: 'completed', results };
    });
  }

  async resolveEffect(client, { effectId, effectCode }) {
    if (effectId) {
      const res = await client.query(
        `SELECT id, code, category FROM dynamic_effects WHERE id = $1 AND is_active = TRUE LIMIT 1`,
        [effectId]
      );
      return res.rows[0] || null;
    }
    if (effectCode) {
      const res = await client.query(
        `SELECT id, code, category FROM dynamic_effects WHERE code = $1 AND is_active = TRUE LIMIT 1`,
        [effectCode]
      );
      return res.rows[0] || null;
    }
    return null;
  }

  isRuleActiveAndValid(rule, now = new Date()) {
    if (!rule || rule.status !== 'active') return false;
    if (rule.valid_from && new Date(rule.valid_from) > now) return false;
    if (rule.valid_until && new Date(rule.valid_until) < now) return false;
    return true;
  }

  evaluateConditions(conditions, context = {}) {
    if (!conditions) return true;
    if (Array.isArray(conditions)) {
      return conditions.every((cond) => this.evaluateSingleCondition(cond, context));
    }
    if (typeof conditions === 'object') {
      const logic = (conditions.logic || 'AND').toUpperCase();
      const items = Array.isArray(conditions.rules) ? conditions.rules : [];
      if (logic === 'OR') {
        return items.some((cond) => this.evaluateConditions(cond, context));
      }
      return items.every((cond) => this.evaluateConditions(cond, context));
    }
    return false;
  }

  evaluateSingleCondition(condition, context) {
    if (!condition || !condition.field) return false;
    const actual = this.getNestedValue(context, condition.field);
    const expected = condition.value;
    const op = (condition.operator || 'eq').toLowerCase();

    switch (op) {
      case 'eq': return actual === expected;
      case 'neq': return actual !== expected;
      case 'gt': return Number(actual) > Number(expected);
      case 'gte': return Number(actual) >= Number(expected);
      case 'lt': return Number(actual) < Number(expected);
      case 'lte': return Number(actual) <= Number(expected);
      case 'in': return Array.isArray(expected) && expected.includes(actual);
      case 'not_in': return Array.isArray(expected) && !expected.includes(actual);
      case 'contains':
        return Array.isArray(actual)
          ? actual.includes(expected)
          : String(actual ?? '').includes(String(expected ?? ''));
      case 'exists':
        return expected ? actual !== undefined && actual !== null : actual === undefined || actual === null;
      default:
        return false;
    }
  }

  getNestedValue(obj, path) {
    return String(path)
      .split('.')
      .reduce((acc, key) => (acc && acc[key] !== undefined ? acc[key] : undefined), obj);
  }

  async processTrigger(triggerEvent, context = {}, options = {}) {
    const { idempotencyKey = null, rulesOverride = null } = options;
    const now = new Date();

    if (rulesOverride) {
      return this.executeMatchingRules(rulesOverride, triggerEvent, context, null, now);
    }

    if (!this.db) {
      throw new Error('Database client/pool is required when rulesOverride is not provided');
    }

    const client = typeof this.db.connect === 'function' ? await this.db.connect() : this.db;
    const shouldRelease = typeof this.db.connect === 'function' && typeof client.release === 'function';

    try {
      await client.query('BEGIN');

      if (idempotencyKey) {
        const existing = await client.query(
          `SELECT status, response_payload FROM effect_idempotency_keys WHERE idempotency_key = $1 FOR UPDATE`,
          [idempotencyKey]
        );
        if (existing.rows.length > 0 && existing.rows[0].status === 'completed') {
          await client.query('COMMIT');
          return { deduplicated: true, ...existing.rows[0].response_payload };
        }
        if (existing.rows.length === 0) {
          await client.query(
            `INSERT INTO effect_idempotency_keys (idempotency_key, operation_type, user_id, status)
             VALUES ($1, $2, $3, 'processing')`,
            [idempotencyKey, `trigger:${triggerEvent}`, context.userId ? String(context.userId) : null]
          );
        }
      }

      const rulesRes = await client.query(
        `SELECT * FROM dynamic_rules
         WHERE trigger_event = $1 AND status = 'active'
           AND (valid_from IS NULL OR valid_from <= NOW())
           AND (valid_until IS NULL OR valid_until >= NOW())
         ORDER BY priority DESC, created_at ASC`,
        [triggerEvent]
      );

      const summary = await this.executeMatchingRules(rulesRes.rows, triggerEvent, context, client, now);

      if (idempotencyKey) {
        await client.query(
          `UPDATE effect_idempotency_keys
           SET status = 'completed', response_payload = $2, completed_at = NOW()
           WHERE idempotency_key = $1`,
          [idempotencyKey, JSON.stringify(summary)]
        );
      }

      await client.query('COMMIT');
      return summary;
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {});
      this.logger.error('[DynamicRulesEngine] processTrigger failed:', error);
      throw error;
    } finally {
      if (shouldRelease) client.release();
    }
  }

  async executeMatchingRules(rules, triggerEvent, context, client, now = new Date()) {
    const sortedRules = [...rules]
      .filter((r) => r.trigger_event === triggerEvent && this.isRuleActiveAndValid(r, now))
      .sort((a, b) => (b.priority || 0) - (a.priority || 0));

    const executedRules = [];

    for (const rule of sortedRules) {
      if (!this.evaluateConditions(rule.conditions, context)) {
        continue;
      }

      const actions = Array.isArray(rule.actions) ? rule.actions : [];
      const actionResults = [];

      for (const action of actions) {
        const handler = this.actionHandlers.get(action.type);
        if (!handler) {
          actionResults.push({ type: action.type, status: 'unhandled' });
          continue;
        }
        const result = await handler({ action, context, rule, client });
        actionResults.push(result);
      }

      if (client && rule.id) {
        await client.query(
          `UPDATE dynamic_rules SET execution_count = execution_count + 1, updated_at = NOW() WHERE id = $1`,
          [rule.id]
        );
      }

      executedRules.push({
        ruleId: rule.id,
        ruleCode: rule.code,
        priority: rule.priority,
        actionResults,
      });
    }

    return {
      triggerEvent,
      matchedCount: executedRules.length,
      executedRules,
    };
  }
}

export default DynamicRulesEngine;
