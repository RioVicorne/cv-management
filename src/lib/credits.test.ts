import { describe, expect, it } from 'vitest';
import { createAuthDb } from '@/testing/d1';
import {
  consumeCredit,
  consumeMatchCreditOrFirstRun,
  getMatchCredits,
  refundCredit,
  refundMatchCredit,
} from './credits';

// ADR-285 — MỘT pool credit cho mọi tính năng AI: mỗi lần chạy (quét match
// hoặc sinh mới kết quả) trừ 1 credit; LLM hỏng thì hoàn lại. Supersedes vé
// việc 30 ngày của ADR-197/272.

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

describe('consumeCredit / refundCredit — mỗi lần sinh mới = 1 credit (ADR-285)', () => {
  it('trừ đúng 1 credit mỗi lần gọi (tạo lại tốn thêm)', async () => {
    const db = await setup();
    await expect(consumeCredit(db, USER)).resolves.toBe(true);
    await expect(getMatchCredits(db, USER)).resolves.toBe(19);
    // Tạo lại = tốn thêm — không còn vé 30 ngày tái dùng
    await expect(consumeCredit(db, USER)).resolves.toBe(true);
    await expect(getMatchCredits(db, USER)).resolves.toBe(18);
  });

  it('hết credit → false, số dư không âm (atomic WHERE > 0)', async () => {
    const db = await setup();
    await db.prepare('UPDATE users SET match_credits = 0 WHERE id = ?').bind(USER).run();
    await expect(consumeCredit(db, USER)).resolves.toBe(false);
    await expect(getMatchCredits(db, USER)).resolves.toBe(0);
    // User khác không bị ảnh hưởng
    await expect(consumeCredit(db, OTHER)).resolves.toBe(true);
  });

  it('refundCredit hoàn đúng 1 (LLM hỏng sau khi đã trừ)', async () => {
    const db = await setup();
    await db.prepare('UPDATE users SET match_credits = 5 WHERE id = ?').bind(USER).run();
    await expect(consumeCredit(db, USER)).resolves.toBe(true);
    await refundCredit(db, USER);
    await expect(getMatchCredits(db, USER)).resolves.toBe(5);
  });
});

describe('consumeMatchCreditOrFirstRun — tiêu trước, hoàn khi rỗng (F19)', () => {
  it('lượt đầu miễn phí: không trừ credit', async () => {
    const db = await setup();
    const ent = await consumeMatchCreditOrFirstRun(db, USER);
    expect(ent).toEqual({ ok: true, usedCredit: false });
    await expect(getMatchCredits(db, USER)).resolves.toBe(20);
  });

  it('đã từng chạy ok → trừ 1 credit; hết credit → { ok: false }', async () => {
    const db = await setup();
    await db.prepare("INSERT INTO llm_usage (id, user_id, task, provider, model, status, cache_hit, created_at) VALUES ('u1', ?, 'match', 'x', 'y', 'ok', 0, datetime('now'))").bind(USER).run();
    const ent = await consumeMatchCreditOrFirstRun(db, USER);
    expect(ent).toEqual({ ok: true, usedCredit: true });
    await expect(getMatchCredits(db, USER)).resolves.toBe(19);

    await db.prepare('UPDATE users SET match_credits = 0 WHERE id = ?').bind(USER).run();
    await expect(consumeMatchCreditOrFirstRun(db, USER)).resolves.toEqual({ ok: false, usedCredit: false });
  });

  it('refundMatchCredit hoàn đúng 1', async () => {
    const db = await setup();
    await db.prepare('UPDATE users SET match_credits = 5 WHERE id = ?').bind(USER).run();
    await refundMatchCredit(db, USER);
    await expect(getMatchCredits(db, USER)).resolves.toBe(6);
  });
});
