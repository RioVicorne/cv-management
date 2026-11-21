import { describe, expect, it } from 'vitest';
import { createAuthDb } from '@/testing/d1';
import {
  consumeCredit,
  consumeMatchCreditOrFirstRun,
  getMatchCredits,
  refundCredit,
  refundMatchCredit,
} from './credits';
import { signupGrantLedgerStmt } from '@/lib/billing/ledger';

// ADR-285 — MỘT pool credit cho mọi tính năng AI: mỗi lần chạy (quét match
// hoặc sinh mới kết quả) trừ 1 credit; LLM hỏng thì hoàn lại. Supersedes vé
// việc 30 ngày của ADR-197/272.
// ADR-299 — mọi consume/refund ghi 1 dòng credit_transactions; refund liên kết
// debit gốc qua related_tx_id; bất biến SUM(delta) = balance.

const USER = 'u-follow';
const OTHER = 'u-other';

async function seedUser(db: D1Database, userId: string): Promise<void> {
  await db
    .prepare("INSERT INTO users (id, primary_auth_key, email, name, onboarded) VALUES (?, ?, ?, 'U', 1)")
    .bind(userId, `google:${userId}`, `${userId}@example.com`)
    .run();
}

async function setup(): Promise<D1Database> {
  const db = createAuthDb();
  await seedUser(db, USER);
  await seedUser(db, OTHER);
  return db;
}

interface LedgerRow {
  delta: number;
  reason: string;
  task: string | null;
  related_tx_id: string | null;
  balance_after: number;
}

async function ledgerRows(db: D1Database, userId: string): Promise<LedgerRow[]> {
  const { results } = await db
    .prepare('SELECT delta, reason, task, related_tx_id, balance_after FROM credit_transactions WHERE user_id = ? ORDER BY rowid')
    .bind(userId)
    .all<LedgerRow>();
  return results;
}

async function ledgerSum(db: D1Database, userId: string): Promise<number> {
  const row = await db
    .prepare('SELECT COALESCE(SUM(delta), 0) AS s FROM credit_transactions WHERE user_id = ?')
    .bind(userId)
    .first<{ s: number }>();
  return row?.s ?? 0;
}

/** Mô phỏng dòng grant_signup (+20) để bất biến SUM(delta) = balance khớp. */
async function seedGrant(db: D1Database, userId: string): Promise<void> {
  await db
    .prepare("INSERT INTO credit_transactions (id, user_id, delta, reason, balance_after) VALUES ('grant-1', ?, 20, 'grant_signup', 20)")
    .bind(userId)
    .run();
}

describe('consumeCredit / refundCredit — mỗi lần sinh mới = 1 credit (ADR-285) + ledger (ADR-299)', () => {
  it('trừ đúng 1 credit mỗi lần gọi, ghi dòng usage + balance_after', async () => {
    const db = await setup();
    await seedGrant(db, USER);
    const spend1 = await consumeCredit(db, USER, 'tailor');
    expect(spend1.ok).toBe(true);
    expect(typeof spend1.txId).toBe('string');
    const spend2 = await consumeCredit(db, USER, 'coach');
    expect(spend2.ok).toBe(true);
    await expect(getMatchCredits(db, USER)).resolves.toBe(18);
    const rows = await ledgerRows(db, USER);
    expect(rows).toEqual([
      { delta: 20, reason: 'grant_signup', task: null, related_tx_id: null, balance_after: 20 },
      { delta: -1, reason: 'usage', task: 'tailor', related_tx_id: null, balance_after: 19 },
      { delta: -1, reason: 'usage', task: 'coach', related_tx_id: null, balance_after: 18 },
    ]);
    // Bất biến sổ cái: SUM(delta) = balance hiện tại
    expect(await ledgerSum(db, USER)).toBe(18);
  });

  it('hết credit → { ok: false, txId: null }, số dư không âm, KHÔNG ghi ledger', async () => {
    const db = await setup();
    await db.prepare('UPDATE users SET match_credits = 0 WHERE id = ?').bind(USER).run();
    await expect(consumeCredit(db, USER, 'tailor')).resolves.toEqual({ ok: false, txId: null });
    await expect(getMatchCredits(db, USER)).resolves.toBe(0);
    expect(await ledgerRows(db, USER)).toEqual([]);
    // User khác không bị ảnh hưởng
    const other = await consumeCredit(db, OTHER);
    expect(other.ok).toBe(true);
  });

  it('refundCredit hoàn đúng 1 + dòng usage_refund liên kết debit gốc (related_tx_id)', async () => {
    const db = await setup();
    await seedGrant(db, USER);
    const spend = await consumeCredit(db, USER, 'tailor');
    await refundCredit(db, USER, { task: 'tailor', relatedTxId: spend.txId });
    await expect(getMatchCredits(db, USER)).resolves.toBe(20);
    const rows = await ledgerRows(db, USER);
    expect(rows[rows.length - 1]).toEqual({
      delta: 1,
      reason: 'usage_refund',
      task: 'tailor',
      related_tx_id: spend.txId,
      balance_after: 20,
    });
    expect(await ledgerSum(db, USER)).toBe(20);
  });
});

describe('consumeMatchCreditOrFirstRun — tiêu trước, hoàn khi rỗng (F19)', () => {
  it('lượt đầu miễn phí: không trừ credit, KHÔNG ghi dòng usage ledger', async () => {
    const db = await setup();
    const ent = await consumeMatchCreditOrFirstRun(db, USER);
    expect(ent).toEqual({ ok: true, usedCredit: false, txId: null });
    await expect(getMatchCredits(db, USER)).resolves.toBe(20);
    expect(await ledgerRows(db, USER)).toEqual([]);
  });

  it('đã từng chạy ok → trừ 1 credit + ledger usage task match; hết → { ok: false }', async () => {
    const db = await setup();
    await seedGrant(db, USER);
    await db.prepare("INSERT INTO llm_usage (id, user_id, task, provider, model, status, cache_hit, created_at) VALUES ('u1', ?, 'match', 'x', 'y', 'ok', 0, datetime('now'))").bind(USER).run();
    const ent = await consumeMatchCreditOrFirstRun(db, USER);
    expect(ent.ok).toBe(true);
    expect(ent.usedCredit).toBe(true);
    expect(typeof ent.txId).toBe('string');
    await expect(getMatchCredits(db, USER)).resolves.toBe(19);
    expect((await ledgerRows(db, USER)).at(-1)).toMatchObject({ delta: -1, reason: 'usage', task: 'match' });

    await db.prepare('UPDATE users SET match_credits = 0 WHERE id = ?').bind(USER).run();
    await expect(consumeMatchCreditOrFirstRun(db, USER)).resolves.toEqual({ ok: false, usedCredit: false, txId: null });
  });

  it('refundMatchCredit hoàn đúng 1 + ledger usage_refund task match', async () => {
    const db = await setup();
    await seedGrant(db, USER);
    await db.prepare('UPDATE users SET match_credits = 5 WHERE id = ?').bind(USER).run();
    await refundMatchCredit(db, USER, { relatedTxId: 'tx-debit-1' });
    await expect(getMatchCredits(db, USER)).resolves.toBe(6);
    expect((await ledgerRows(db, USER)).at(-1)).toEqual({
      delta: 1,
      reason: 'usage_refund',
      task: 'match',
      related_tx_id: 'tx-debit-1',
      balance_after: 6,
    });
  });
});

describe('signupGrantLedgerStmt — grant miễn phí ghi sổ cùng transaction tạo user (ADR-299)', () => {
  it('ghi dòng +20 grant_signup đúng balance', async () => {
    const db = createAuthDb();
    const id = 'u-new';
    await db.batch([
      db.prepare("INSERT INTO users (id, primary_auth_key, email, name, onboarded) VALUES (?, 'email:x', 'x@example.com', NULL, 0)").bind(id),
      signupGrantLedgerStmt(db, id),
    ]);
    const rows = await ledgerRows(db, id);
    expect(rows).toEqual([{ delta: 20, reason: 'grant_signup', task: null, related_tx_id: null, balance_after: 20 }]);
  });
});
