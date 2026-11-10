import { describe, expect, it } from 'vitest';
import { createAuthDb } from '@/testing/d1';
import {
  bumpTicketGen,
  consumeMatchCreditOrFirstRun,
  ensureTicket,
  FOLLOWUP_CREDITS_DEFAULT,
  getActiveTicket,
  getFollowupCredits,
  getMatchCredits,
  refundMatchCredit,
  ticketAllowsGen,
  TICKET_FEATURE_GEN_LIMIT,
} from './credits';

// ADR-197 — vé "việc": xé 1 credit khi lần đầu tạo CV tối ưu cho 1 việc,
// vé 30 ngày cho (user, job), mỗi hạng mục tối đa 3 lần sinh mới (1 gốc + 2 lại).

const USER = 'u-follow';
const OTHER = 'u-other';

async function seedUser(db: D1Database, userId: string): Promise<void> {
  await db
    .prepare("INSERT INTO users (id, primary_auth_key, email, name, onboarded) VALUES (?, ?, ?, 'U', 1)")
    .bind(userId, `google:${userId}`, `${userId}@example.com`)
    .run();
}

async function credits(db: D1Database, userId: string): Promise<number> {
  return getFollowupCredits(db, userId);
}

async function setup(): Promise<D1Database> {
  const db = createAuthDb();
  await seedUser(db, USER);
  await seedUser(db, OTHER);
  return db;
}

describe('ensureTicket — xé vé theo việc (ADR-197)', () => {
  it('lần đầu: sinh vé + trừ đúng 1 credit (default 3 → 2)', async () => {
    const db = await setup();
    const res = await ensureTicket(db, USER, 'job-a');
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.created).toBe(true);
    expect(res.ticket.jobId).toBe('job-a');
    expect(res.ticket.gens.tailor).toBe(0);
    await expect(credits(db, USER)).resolves.toBe(FOLLOWUP_CREDITS_DEFAULT - 1);
  });

  it('cùng việc: tái dùng vé, KHÔNG trừ thêm credit', async () => {
    const db = await setup();
    const first = await ensureTicket(db, USER, 'job-a');
    const second = await ensureTicket(db, USER, 'job-a');
    expect(first.ok && second.ok).toBe(true);
    if (!first.ok || !second.ok) return;
    expect(second.created).toBe(false);
    expect(second.ticket.id).toBe(first.ticket.id);
    await expect(credits(db, USER)).resolves.toBe(FOLLOWUP_CREDITS_DEFAULT - 1);
  });

  it('việc khác: vé mới, trừ thêm 1 credit', async () => {
    const db = await setup();
    await ensureTicket(db, USER, 'job-a');
    const res = await ensureTicket(db, USER, 'job-b');
    expect(res.ok && res.created).toBe(true);
    await expect(credits(db, USER)).resolves.toBe(FOLLOWUP_CREDITS_DEFAULT - 2);
  });

  it('hết credit → no_credits, không sinh vé', async () => {
    const db = await setup();
    await db.prepare('UPDATE users SET followup_credits = 0 WHERE id = ?').bind(USER).run();
    const res = await ensureTicket(db, USER, 'job-x');
    expect(res).toEqual({ ok: false, reason: 'no_credits' });
    await expect(getActiveTicket(db, USER, 'job-x')).resolves.toBeNull();
  });

  it('vé quá 30 ngày → getActiveTicket null, xé vé MỚI thay thế (trừ thêm 1 credit)', async () => {
    const db = await setup();
    const first = await ensureTicket(db, USER, 'job-a');
    expect(first.ok).toBe(true);
    // Giả lập hết hạn
    await db.prepare("UPDATE followup_tickets SET expires_at = datetime('now', '-1 day') WHERE user_id = ?").bind(USER).run();
    await expect(getActiveTicket(db, USER, 'job-a')).resolves.toBeNull();
    const second = await ensureTicket(db, USER, 'job-a');
    expect(second.ok && second.created).toBe(true);
    if (!second.ok) return;
    // Vé mới là row khác (thay thế row hết hạn trong cùng transaction)
    expect(second.ticket.id).not.toBe(first.ok ? first.ticket.id : '');
    // 2 lần xé = 2 credit
    await expect(credits(db, USER)).resolves.toBe(FOLLOWUP_CREDITS_DEFAULT - 2);
  });
});

describe('ticketAllowsGen / bumpTicketGen — giới hạn sinh mới', () => {
  it('cho phép đến hết 3 lần (1 gốc + 2 tạo lại), chặn lần 4', async () => {
    const db = await setup();
    const res = await ensureTicket(db, USER, 'job-a');
    if (!res.ok) throw new Error('seed fail');
    const { id } = res.ticket;

    for (let i = 0; i < TICKET_FEATURE_GEN_LIMIT; i++) {
      await expect(ticketAllowsGen(db, id, 'tailor')).resolves.toBe(true);
      await bumpTicketGen(db, id, 'tailor');
    }
    await expect(ticketAllowsGen(db, id, 'tailor')).resolves.toBe(false);
    // Hạng mục khác không bị ảnh hưởng
    await expect(ticketAllowsGen(db, id, 'coach')).resolves.toBe(true);
  });

  it('vé hết hạn → ticketAllowsGen false với mọi hạng mục', async () => {
    const db = await setup();
    const res = await ensureTicket(db, USER, 'job-a');
    if (!res.ok) throw new Error('seed fail');
    await db.prepare("UPDATE followup_tickets SET expires_at = datetime('now', '-1 day')").bind().run();
    await expect(ticketAllowsGen(db, res.ticket.id, 'plan')).resolves.toBe(false);
  });
});

// F17/F19 (ADR-212) — cap bump trong SQL + credit match tiêu-trước/hoàn
describe('bumpTicketGen — cap trong SQL (F17)', () => {
  it('bump trực tiếp khi counter đã = 3 → KHÔNG tăng (chặn TOCTOU song song)', async () => {
    const db = await setup();
    const res = await ensureTicket(db, USER, 'job-cap');
    if (!res.ok) throw new Error('seed fail');
    await db.prepare("UPDATE followup_tickets SET gen_tailor = 3 WHERE id = ?").bind(res.ticket.id).run();
    await bumpTicketGen(db, res.ticket.id, 'tailor');
    const row = await db.prepare('SELECT gen_tailor AS v FROM followup_tickets WHERE id = ?').bind(res.ticket.id).first<{ v: number }>();
    expect(row?.v).toBe(3);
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
