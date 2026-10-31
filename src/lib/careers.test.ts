import { describe, expect, it } from 'vitest';
import { createAuthDb } from '@/testing/d1';
import {
  createUserContext,
  deleteUserContext,
  getOccupationDetail,
  getPrimaryContext,
  listCareerTracks,
  listUserContexts,
  searchOccupations,
  searchSkills,
  updateUserContext,
} from './careers';
import { USER_ASSIGNABLE_TIERS, createEvidenceLink, deleteEvidenceLink, listEvidenceLinks } from './evidence';

// createAuthDb chạy TOÀN BỘ chain migrations → seed 0013/0014 (SWE + 151 skills)
// có sẵn — test luôn cả tính đúng của seed.

const USER = 'u-career-1';
const OTHER = 'u-career-2';

async function seedUser(db: D1Database, id: string): Promise<void> {
  await db
    .prepare("INSERT INTO users (id, primary_auth_key, email, name, onboarded) VALUES (?, ?, ?, 'An', 1)")
    .bind(id, `google:${id}`, `${id}@example.com`)
    .run();
}

async function seedWalletSkill(db: D1Database, userId: string, name = 'TypeScript'): Promise<string> {
  const id = crypto.randomUUID();
  await db
    .prepare("INSERT INTO wallet_items (id, user_id, kind, data_json) VALUES (?, ?, 'skill', ?)")
    .bind(id, userId, JSON.stringify({ name, source: 'user_confirmed' }))
    .run();
  return id;
}

describe('seed taxonomy 0014 (ADR-135)', () => {
  it('có cây SWE: industry → family → occupation → 4 specializations', async () => {
    const db = createAuthDb();
    const swe = await getOccupationDetail(db, 'occ-swe');
    expect(swe).not.toBeNull();
    expect(swe!.node.code).toBe('software-engineer');
    expect(swe!.parent!.code).toBe('software-development');
    expect(swe!.specializations.length).toBeGreaterThanOrEqual(4);
    expect(swe!.skills.length).toBeGreaterThanOrEqual(20);
    expect(swe!.framework!.dimensions.length).toBe(8);
  });

  it('searchOccupations theo alias tiếng Việt "lập trình viên"', async () => {
    const db = createAuthDb();
    const hits = await searchOccupations(db, { q: 'lập trình' });
    expect(hits.some((o) => o.code === 'software-engineer')).toBe(true);
  });

  it('searchSkills tìm catalog (ADR-136) — khớp alias kubernetes', async () => {
    const db = createAuthDb();
    expect((await searchSkills(db, 'k8s')).some((s) => s.slug === 'kubernetes')).toBe(true);
    expect((await searchSkills(db, 'typescript')).some((s) => s.slug === 'typescript')).toBe(true);
  });

  it('listCareerTracks đủ 4 track (ADR-138)', async () => {
    const db = createAuthDb();
    expect((await listCareerTracks(db)).length).toBe(4);
  });
});

describe('user occupation contexts (ADR-134)', () => {
  it('CRUD + primary switch + chống trùng (user, occupation, track)', async () => {
    const db = createAuthDb();
    await seedUser(db, USER);

    const created = await createUserContext(db, USER, {
      occupationId: 'occ-swe',
      trackId: 'track-ic',
      intent: 'active_job_hunt',
      isPrimary: true,
    });
    expect(created.ok).toBe(true);

    const dup = await createUserContext(db, USER, { occupationId: 'occ-swe', trackId: 'track-ic', intent: 'passive' });
    expect(dup.ok).toBe(false);
    if (!dup.ok) expect(dup.code).toBe('context_exists');

    // cùng occupation khác track thì được (một người 2 hướng)
    const second = await createUserContext(db, USER, { occupationId: 'occ-swe', trackId: 'track-freelance', intent: 'freelance_active' });
    expect(second.ok).toBe(true);

    let contexts = await listUserContexts(db, USER);
    expect(contexts.length).toBe(2);
    expect(contexts[0]!.isPrimary).toBe(true);

    // chuyển primary sang bản thứ 2 → chỉ còn 1 primary
    const patched = await updateUserContext(db, USER, contexts[1]!.id, { isPrimary: true });
    expect(patched.ok).toBe(true);
    contexts = await listUserContexts(db, USER);
    expect(contexts.filter((c) => c.isPrimary).length).toBe(1);
    expect((await getPrimaryContext(db, USER))!.trackId).toBe('track-freelance');

    expect(await deleteUserContext(db, USER, contexts[1]!.id)).toBe(true);
    expect((await listUserContexts(db, USER)).length).toBe(1);
  });

  it('chặn specialization không thuộc occupation + occupation sai kind', async () => {
    const db = createAuthDb();
    await seedUser(db, USER);
    const bad1 = await createUserContext(db, USER, {
      occupationId: 'occ-swe',
      specializationId: 'occ-tech', // node industry — không phải specialization của SWE
      trackId: 'track-ic',
      intent: 'exploring',
    });
    expect(bad1.ok).toBe(false);
    const bad2 = await createUserContext(db, USER, { occupationId: 'occ-tech', trackId: 'track-ic', intent: 'exploring' });
    expect(bad2.ok).toBe(false);
    if (!bad2.ok) expect(bad2.code).toBe('invalid_occupation');
  });

  it('isolation: user khác không thấy/sửa được (query luôn kèm user_id)', async () => {
    const db = createAuthDb();
    await seedUser(db, USER);
    await seedUser(db, OTHER);
    const created = await createUserContext(db, USER, { occupationId: 'occ-swe', trackId: 'track-ic', intent: 'passive' });
    expect(created.ok).toBe(true);
    expect((await listUserContexts(db, OTHER)).length).toBe(0);
    if (created.ok) {
      expect(await deleteUserContext(db, OTHER, created.id)).toBe(false);
      expect((await listUserContexts(db, USER)).length).toBe(1);
    }
  });
});

describe('evidence links (ADR-137)', () => {
  it('user chỉ gán được tier thấp — chặn supporting/assessed (tier_not_user_assignable)', async () => {
    const db = createAuthDb();
    await seedUser(db, USER);
    const itemId = await seedWalletSkill(db, USER);

    for (const tier of ['supporting', 'externally_verified', 'assessed'] as const) {
      const res = await createEvidenceLink(db, USER, { walletItemId: itemId, tier });
      expect(res.ok).toBe(false);
      if (!res.ok) expect(res.code).toBe('tier_not_user_assignable');
    }
    const ok = await createEvidenceLink(db, USER, { walletItemId: itemId, tier: 'self_reported' });
    expect(ok.ok).toBe(true);
  });

  it('document_extracted bắt buộc document thuộc user (chống IDOR)', async () => {
    const db = createAuthDb();
    await seedUser(db, USER);
    await seedUser(db, OTHER);
    const itemId = await seedWalletSkill(db, USER);

    const noDoc = await createEvidenceLink(db, USER, { walletItemId: itemId, tier: 'document_extracted' });
    expect(noDoc.ok).toBe(false);
    if (!noDoc.ok) expect(noDoc.code).toBe('document_required');

    // document của user khác không được chấp nhận
    const otherDocId = crypto.randomUUID();
    await db
      .prepare("INSERT INTO documents (id, user_id, type, title) VALUES (?, ?, 'cv', 'CV lạ')")
      .bind(otherDocId, OTHER)
      .run();
    const steal = await createEvidenceLink(db, USER, { walletItemId: itemId, documentId: otherDocId, tier: 'document_extracted' });
    expect(steal.ok).toBe(false);

    // document của mình thì ổn
    const myDocId = crypto.randomUUID();
    await db
      .prepare("INSERT INTO documents (id, user_id, type, title) VALUES (?, ?, 'certificate', 'AWS SAA')")
      .bind(myDocId, USER)
      .run();
    const good = await createEvidenceLink(db, USER, { walletItemId: itemId, documentId: myDocId, tier: 'document_extracted' });
    expect(good.ok).toBe(true);

    // wallet item của người khác cũng bị chặn
    const otherItem = await seedWalletSkill(db, OTHER, 'React');
    const cross = await createEvidenceLink(db, USER, { walletItemId: otherItem, tier: 'self_reported' });
    expect(cross.ok).toBe(false);

    expect((await listEvidenceLinks(db, USER)).length).toBe(1);
    if (good.ok) {
      expect(await deleteEvidenceLink(db, OTHER, good.id)).toBe(false);
      expect(await deleteEvidenceLink(db, USER, good.id)).toBe(true);
    }
  });

  it('USER_ASSIGNABLE_TIERS chỉ gồm 2 tier thấp', () => {
    expect([...USER_ASSIGNABLE_TIERS].sort()).toEqual(['document_extracted', 'self_reported']);
  });
});
