import { genId, nowIso, runInTransaction, safeJsonParse, toNum } from './core-shared.mjs';
import { ensureHalaaIdentity, writeAuditLog } from './halaa-core-db.mjs';

export function getWalletBalance(db, userId) {
  const user = ensureHalaaIdentity(db, { user_id: userId });
  return db.prepare('SELECT * FROM wallets WHERE user_id = ?').get(user.id);
}

export function getWalletTransactions(db, userId, limit = 50, offset = 0) {
  const safeLimit = Math.max(1, Math.min(500, toNum(limit, 50)));
  const safeOffset = Math.max(0, toNum(offset, 0));
  return db
    .prepare(`
      SELECT * FROM wallet_transactions
      WHERE from_user_id = ? OR to_user_id = ?
      ORDER BY created_at DESC
      LIMIT ? OFFSET ?
    `)
    .all(userId, userId, safeLimit, safeOffset);
}

export function transferGold(db, input) {
  const {
    from_user_id,
    to_user_id,
    amount,
    reason = 'transfer',
    room_id = null,
    idempotency_key = null,
    metadata = {}
  } = input || {};

  const numAmount = toNum(amount, 0);
  if (!from_user_id || !to_user_id) {
    throw new Error('from_user_id and to_user_id are required');
  }
  if (from_user_id === to_user_id) {
    throw new Error('Cannot transfer gold to the same user');
  }
  if (numAmount <= 0) {
    throw new Error('Transfer amount must be greater than 0');
  }

  return runInTransaction(db, () => {
    if (idempotency_key) {
      const existingTx = db
        .prepare('SELECT * FROM wallet_transactions WHERE idempotency_key = ?')
        .get(idempotency_key);
      if (existingTx) {
        return { transaction: existingTx, idempotent: true };
      }
    }

    const sender = ensureHalaaIdentity(db, { user_id: from_user_id });
    const receiver = ensureHalaaIdentity(db, { user_id: to_user_id });

    const senderWallet = db.prepare('SELECT * FROM wallets WHERE user_id = ?').get(sender.id);
    const receiverWallet = db.prepare('SELECT * FROM wallets WHERE user_id = ?').get(receiver.id);

    if (senderWallet.gold_balance < numAmount) {
      throw new Error('Insufficient gold balance');
    }

    const now = nowIso();
    const senderBefore = senderWallet.gold_balance;
    const senderAfter = senderBefore - numAmount;
    const receiverAfter = receiverWallet.gold_balance + numAmount;

    db.prepare('UPDATE wallets SET gold_balance = ?, updated_at = ? WHERE user_id = ?')
      .run(senderAfter, now, sender.id);
    db.prepare('UPDATE wallets SET gold_balance = ?, updated_at = ? WHERE user_id = ?')
      .run(receiverAfter, now, receiver.id);

    const txId = genId('tx');
    db.prepare(`
      INSERT INTO wallet_transactions (
        tx_id, idempotency_key, tx_type, from_user_id, to_user_id, amount,
        balance_before, balance_after, status, reason, admin_actor_id, room_id, metadata_json, created_at
      ) VALUES (?, ?, 'transfer', ?, ?, ?, ?, ?, 'completed', ?, NULL, ?, ?, ?)
    `).run(
      txId,
      idempotency_key || genId('idem'),
      sender.id,
      receiver.id,
      numAmount,
      senderBefore,
      senderAfter,
      reason,
      room_id,
      JSON.stringify(metadata || {}),
      now
    );

    const insertLedger = db.prepare(`
      INSERT INTO ledger_entries (entry_id, tx_id, account_code, direction, amount, balance_after, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `);
    insertLedger.run(genId('led'), txId, `WALLET:${sender.id}`, 'DEBIT', numAmount, senderAfter, now);
    insertLedger.run(genId('led'), txId, `WALLET:${receiver.id}`, 'CREDIT', numAmount, receiverAfter, now);

    return {
      transaction: db.prepare('SELECT * FROM wallet_transactions WHERE tx_id = ?').get(txId),
      idempotent: false
    };
  });
}

export function adminAdjustGold(db, input) {
  const {
    user_id,
    amount_delta,
    reason = 'admin_adjustment',
    admin_actor_id = 'admin',
    idempotency_key = null,
    ip_address = null
  } = input || {};

  const delta = toNum(amount_delta, 0);
  if (!user_id || delta === 0) {
    throw new Error('user_id and non-zero amount_delta are required');
  }

  return runInTransaction(db, () => {
    if (idempotency_key) {
      const existingTx = db
        .prepare('SELECT * FROM wallet_transactions WHERE idempotency_key = ?')
        .get(idempotency_key);
      if (existingTx) {
        return { transaction: existingTx, idempotent: true };
      }
    }

    const user = ensureHalaaIdentity(db, { user_id });
    const wallet = db.prepare('SELECT * FROM wallets WHERE user_id = ?').get(user.id);
    const before = wallet.gold_balance;
    const after = before + delta;
    if (after < 0) {
      throw new Error('Resulting gold balance cannot be negative');
    }

    const now = nowIso();
    const absAmount = Math.abs(delta);
    db.prepare('UPDATE wallets SET gold_balance = ?, updated_at = ? WHERE user_id = ?')
      .run(after, now, user.id);

    const txId = genId('tx');
    const isCredit = delta > 0;
    db.prepare(`
      INSERT INTO wallet_transactions (
        tx_id, idempotency_key, tx_type, from_user_id, to_user_id, amount,
        balance_before, balance_after, status, reason, admin_actor_id, room_id, metadata_json, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'completed', ?, ?, NULL, '{}', ?)
    `).run(
      txId,
      idempotency_key || genId('idem'),
      isCredit ? 'admin_credit' : 'admin_debit',
      isCredit ? null : user.id,
      isCredit ? user.id : null,
      absAmount,
      before,
      after,
      reason,
      admin_actor_id,
      now
    );

    const insertLedger = db.prepare(`
      INSERT INTO ledger_entries (entry_id, tx_id, account_code, direction, amount, balance_after, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `);
    if (isCredit) {
      insertLedger.run(genId('led'), txId, 'SYSTEM:TREASURY', 'DEBIT', absAmount, 0, now);
      insertLedger.run(genId('led'), txId, `WALLET:${user.id}`, 'CREDIT', absAmount, after, now);
    } else {
      insertLedger.run(genId('led'), txId, `WALLET:${user.id}`, 'DEBIT', absAmount, after, now);
      insertLedger.run(genId('led'), txId, 'SYSTEM:TREASURY', 'CREDIT', absAmount, 0, now);
    }

    writeAuditLog(db, {
      actor_id: admin_actor_id,
      actor_role: 'admin',
      action: isCredit ? 'wallet.admin_credit' : 'wallet.admin_debit',
      target_type: 'wallet',
      target_id: user.id,
      before_json: { gold_balance: before },
      after_json: { gold_balance: after },
      reason,
      ip_address
    });

    return {
      transaction: db.prepare('SELECT * FROM wallet_transactions WHERE tx_id = ?').get(txId),
      idempotent: false
    };
  });
}

export function getLevelProgress(db, userId) {
  const user = ensureHalaaIdentity(db, { user_id: userId });
  const exp = db.prepare('SELECT * FROM user_experience WHERE user_id = ?').get(user.id);
  const levels = db.prepare('SELECT * FROM user_levels ORDER BY level_number ASC').all();
  const currentRule = levels.find((l) => l.level_number === exp.level) || levels[0] || null;
  const nextRule = levels.find((l) => l.level_number === exp.level + 1) || null;

  return {
    user_id: user.id,
    halaa_id: user.halaa_id,
    xp: exp.xp,
    level: exp.level,
    last_upgraded_at: exp.last_upgraded_at,
    current_rule: currentRule,
    next_rule: nextRule,
    xp_to_next: nextRule ? Math.max(0, nextRule.min_xp - exp.xp) : 0,
    history: safeJsonParse(exp.history_json, [])
  };
}

export function addUserXp(db, userId, xpDelta, reason = 'activity') {
  const delta = Math.max(0, toNum(xpDelta, 0));
  return runInTransaction(db, () => {
    const user = ensureHalaaIdentity(db, { user_id: userId });
    const exp = db.prepare('SELECT * FROM user_experience WHERE user_id = ?').get(user.id);
    const levels = db.prepare('SELECT * FROM user_levels ORDER BY level_number ASC').all();

    const newXp = exp.xp + delta;
    let newLevel = exp.level;
    for (const rule of levels) {
      if (newXp >= rule.min_xp && rule.level_number > newLevel) {
        newLevel = rule.level_number;
      }
    }

    const now = nowIso();
    const upgraded = newLevel > exp.level;
    const history = safeJsonParse(exp.history_json, []);
    history.push({ xp_delta: delta, reason, at: now, level_after: newLevel });
    const trimmedHistory = history.slice(-50);

    db.prepare(`
      UPDATE user_experience
      SET xp = ?, level = ?, last_upgraded_at = ?, history_json = ?
      WHERE user_id = ?
    `).run(newXp, newLevel, upgraded ? now : exp.last_upgraded_at, JSON.stringify(trimmedHistory), user.id);

    db.prepare('UPDATE users SET xp = ?, level = ?, updated_at = ? WHERE id = ?')
      .run(newXp, newLevel, now, user.id);

    if (upgraded) {
      for (const rule of levels) {
        if (rule.level_number > exp.level && rule.level_number <= newLevel) {
          if (toNum(rule.reward_gold, 0) > 0) {
            adminAdjustGold(db, {
              user_id: user.id,
              amount_delta: rule.reward_gold,
              reason: `level_up_reward:${rule.level_number}`,
              admin_actor_id: 'system'
            });
          }
          if (rule.reward_badge_code) {
            try {
              adminGrantBadge(db, {
                user_id: user.id,
                badge_code: rule.reward_badge_code,
                granted_by: 'system',
                source: 'level_reward'
              });
            } catch {
              // ignore if badge missing
            }
          }
        }
      }
    }

    return getLevelProgress(db, user.id);
  });
}

export function upsertLevelRule(db, rule) {
  if (!rule || !rule.level_number || !rule.title_ar) {
    throw new Error('level_number and title_ar are required');
  }
  db.prepare(`
    INSERT INTO user_levels (
      level_number, title_ar, min_xp, max_rooms, max_mics, badge_color, reward_gold, reward_badge_code
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(level_number) DO UPDATE SET
      title_ar = excluded.title_ar,
      min_xp = excluded.min_xp,
      max_rooms = excluded.max_rooms,
      max_mics = excluded.max_mics,
      badge_color = excluded.badge_color,
      reward_gold = excluded.reward_gold,
      reward_badge_code = excluded.reward_badge_code
  `).run(
    toNum(rule.level_number, 1),
    rule.title_ar,
    toNum(rule.min_xp, 0),
    toNum(rule.max_rooms, 1),
    toNum(rule.max_mics, 4),
    rule.badge_color || '#94a3b8',
    toNum(rule.reward_gold, 0),
    rule.reward_badge_code || null
  );
  return db.prepare('SELECT * FROM user_levels WHERE level_number = ?').get(toNum(rule.level_number, 1));
}

export function listBadges(db) {
  return db.prepare('SELECT * FROM badges ORDER BY price_gold ASC, created_at ASC').all();
}

export function getUserBadges(db, userId) {
  return db
    .prepare(`
      SELECT ub.*, b.name_ar, b.icon, b.price_gold, b.is_permanent, b.duration_days
      FROM user_badges ub
      JOIN badges b ON b.badge_code = ub.badge_code
      WHERE ub.user_id = ? AND ub.revoked = 0
      ORDER BY ub.acquired_at DESC
    `)
    .all(userId);
}

export function purchaseBadge(db, input) {
  const { user_id, badge_code, idempotency_key = null } = input || {};
  if (!user_id || !badge_code) {
    throw new Error('user_id and badge_code are required');
  }

  return runInTransaction(db, () => {
    const user = ensureHalaaIdentity(db, { user_id });
    const badge = db.prepare('SELECT * FROM badges WHERE badge_code = ? AND active = 1').get(badge_code);
    if (!badge) {
      throw new Error('Badge not found or inactive');
    }

    if (badge.price_gold > 0) {
      const wallet = db.prepare('SELECT * FROM wallets WHERE user_id = ?').get(user.id);
      if (wallet.gold_balance < badge.price_gold) {
        throw new Error('Insufficient gold balance to purchase badge');
      }
      const now = nowIso();
      const before = wallet.gold_balance;
      const after = before - badge.price_gold;
      db.prepare('UPDATE wallets SET gold_balance = ?, updated_at = ? WHERE user_id = ?')
        .run(after, now, user.id);

      const txId = genId('tx');
      db.prepare(`
        INSERT INTO wallet_transactions (
          tx_id, idempotency_key, tx_type, from_user_id, to_user_id, amount,
          balance_before, balance_after, status, reason, admin_actor_id, room_id, metadata_json, created_at
        ) VALUES (?, ?, 'badge_purchase', ?, NULL, ?, ?, ?, 'completed', ?, NULL, NULL, ?, ?)
      `).run(
        txId,
        idempotency_key || genId('idem'),
        user.id,
        badge.price_gold,
        before,
        after,
        `purchase_badge:${badge.badge_code}`,
        JSON.stringify({ badge_code: badge.badge_code }),
        now
      );

      const insertLedger = db.prepare(`
        INSERT INTO ledger_entries (entry_id, tx_id, account_code, direction, amount, balance_after, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `);
      insertLedger.run(genId('led'), txId, `WALLET:${user.id}`, 'DEBIT', badge.price_gold, after, now);
      insertLedger.run(genId('led'), txId, 'SYSTEM:STORE_REVENUE', 'CREDIT', badge.price_gold, 0, now);
    }

    return adminGrantBadge(db, {
      user_id: user.id,
      badge_code: badge.badge_code,
      granted_by: user.id,
      source: 'purchase'
    });
  });
}

export function adminGrantBadge(db, input) {
  const { user_id, badge_code, granted_by = 'admin', source = 'admin_grant', duration_days = null } = input || {};
  if (!user_id || !badge_code) {
    throw new Error('user_id and badge_code are required');
  }
  const user = ensureHalaaIdentity(db, { user_id });
  const badge = db.prepare('SELECT * FROM badges WHERE badge_code = ?').get(badge_code);
  if (!badge) {
    throw new Error('Badge not found');
  }

  const now = new Date();
  const days = duration_days ?? badge.duration_days;
  const expiresAt =
    !badge.is_permanent && toNum(days, 0) > 0
      ? new Date(now.getTime() + toNum(days, 0) * 86400000).toISOString()
      : null;

  const id = genId('ubdg');
  db.prepare(`
    INSERT INTO user_badges (
      id, user_id, halaa_id, badge_code, source, granted_by, expires_at, revoked, revoked_by, acquired_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, 0, NULL, ?)
  `).run(id, user.id, user.halaa_id, badge.badge_code, source, granted_by, expiresAt, now.toISOString());

  return db.prepare('SELECT * FROM user_badges WHERE id = ?').get(id);
}

export function adminRevokeBadge(db, input) {
  const { user_id, badge_code, revoked_by = 'admin', reason = 'revoked_by_admin' } = input || {};
  if (!user_id || !badge_code) {
    throw new Error('user_id and badge_code are required');
  }
  const res = db
    .prepare('UPDATE user_badges SET revoked = 1, revoked_by = ? WHERE user_id = ? AND badge_code = ? AND revoked = 0')
    .run(revoked_by, user_id, badge_code);

  writeAuditLog(db, {
    actor_id: revoked_by,
    actor_role: 'admin',
    action: 'badge.revoke',
    target_type: 'user_badge',
    target_id: `${user_id}:${badge_code}`,
    reason
  });

  return { revoked: res.changes > 0, changes: res.changes };
}

export function upsertBadge(db, badge) {
  if (!badge || !badge.badge_code || !badge.name_ar) {
    throw new Error('badge_code and name_ar are required');
  }
  const now = nowIso();
  db.prepare(`
    INSERT INTO badges (badge_code, name_ar, icon, price_gold, is_permanent, duration_days, active, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(badge_code) DO UPDATE SET
      name_ar = excluded.name_ar,
      icon = excluded.icon,
      price_gold = excluded.price_gold,
      is_permanent = excluded.is_permanent,
      duration_days = excluded.duration_days,
      active = excluded.active
  `).run(
    badge.badge_code,
    badge.name_ar,
    badge.icon || '🏅',
    toNum(badge.price_gold, 0),
    badge.is_permanent ? 1 : 0,
    badge.duration_days ?? null,
    badge.active === 0 ? 0 : 1,
    now
  );
  return db.prepare('SELECT * FROM badges WHERE badge_code = ?').get(badge.badge_code);
}

