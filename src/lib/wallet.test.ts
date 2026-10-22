import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { createAuthDb, wrapD1 } from '@/testing/d1';
import { parseCVProfile } from '@/lib/schemas/profile';
import { walletBundleToProfile, emptyWalletBundle, isWalletKind } from '@/lib/schemas/wallet';
import {
  moveWalletItem,
  planWalletImport,
  deleteWalletItem,
  confirmWalletSkill,
  getWalletBundle,
  listWalletDocuments,
  rebuildActiveProfile,
  saveWalletImportBatch,
  saveWalletItem,
  updateWalletItem,
} from './wallet';

const USER = 'u-1';
const OTHER = 'u-2';

async function seedUser(db: D1Database, id: string): Promise<void> {
  await db
    .prepare("INSERT INTO users (id, primary_auth_key, email, name, onboarded) VALUES (?, ?, ?, 'An', 1)")
    .bind(id, `google:${id}`, `${id}@example.com`)
    .run();
}

async function seedProfile(
  db: D1Database,
  profileId: string,
  userId: string,
  structured: unknown,
  extra: { file_key?: string | null; file_name?: string | null } = {}
): Promise<void> {
  await db
    .prepare(
      'INSERT INTO profiles (id, user_id, file_key, file_name, raw_text, structured_json) VALUES (?, ?, ?, ?, ?, ?)'
    )
    .bind(profileId, userId, extra.file_key ?? null, extra.file_name ?? null, 'raw', JSON.stringify(structured))
    .run();
}

const RICH_PROFILE = {
  fullName: 'Nguyễn Văn A',
  headline: 'Full-stack Developer',
  summary: '5 năm kinh nghiệm',
  email: 'a@example.com',
  phone: '',
  dateOfBirth: '1995-05-01',
  location: 'Hà Nội',
  githubUrl: 'https://github.com/a',
  website: '',
  skills: ['React', 'Node.js'],
  experiences: [
    { company: 'FPT', title: 'Senior Dev', start: '2020', current: true, description: 'd', highlights: ['x'] },
    { company: 'Viettel', title: 'Dev', start: '2018', end: '2020', current: false, description: '', highlights: [] },
  ],
  education: [{ school: 'ĐH Bách Khoa', degree: 'Cử nhân', field: 'CNTT', start: '2014', end: '2018' }],
  certifications: [{ name: 'AWS SAA', issuer: 'Amazon', year: '2023' }],
  languages: [{ name: 'English', level: 'IELTS 7.0' }],
  projects: [{ name: 'App', description: 'mô tả', url: 'https://x.test', tech: ['Astro'] }],
};

/** Chạy chain migration tới (không gồm) file stopBefore — dùng test backfill 0006. */
function migrateUpTo(sqlite: DatabaseSync, stopBefore: string): void {
  const dir = new URL('../../migrations/', import.meta.url);
  for (const file of readdirSync(dir).filter((f) => f.endsWith('.sql')).sort()) {
    if (file >= stopBefore) break;
    sqlite.exec(readFileSync(new URL(file, dir), 'utf8'));
  }
}

describe('migration 0006 backfill', () => {
  it('tách structured_json của active profile thành các mục ví đúng kind/thứ tự', async () => {
    const sqlite = new DatabaseSync(':memory:');
    migrateUpTo(sqlite, '0006_wallet.sql');

    // USER: active profile p-1 (đầy đủ) + profile p-2 KHÔNG active (không được backfill)
    sqlite.prepare(
      "INSERT INTO users (id, primary_auth_key, email, name, onboarded) VALUES ('u-1', 'google:u1', 'a@x.test', 'An', 1)"
    ).run();
    sqlite.prepare(
      "INSERT INTO users (id, primary_auth_key, email, name, onboarded) VALUES ('u-2', 'google:u2', 'b@x.test', 'Binh', 1)"
    ).run();
    const insertProfile = sqlite.prepare(
      'INSERT INTO profiles (id, user_id, raw_text, structured_json) VALUES (?, ?, ?, ?)'
    );
    insertProfile.run('p-1', 'u-1', 'raw', JSON.stringify(RICH_PROFILE));
    insertProfile.run('p-2', 'u-1', 'raw', JSON.stringify({ ...RICH_PROFILE, fullName: 'Bản nháp', skills: ['Golang'] }));
    sqlite.prepare("UPDATE users SET active_profile_id = 'p-1' WHERE id = 'u-1'").run();
    // u-2: không có active profile (đã "Bỏ qua" onboarding)

    sqlite.exec(readFileSync(new URL('../../migrations/0006_wallet.sql', import.meta.url), 'utf8'));

    const db = wrapD1(sqlite);
    const bundle = await getWalletBundle(db, 'u-1');

    // basic_info: scalar chuẩn hoá — chuỗi rỗng thành undefined, dateOfBirth giữ lại
    expect(bundle.basicInfo).not.toBeNull();
    expect(bundle.basicInfo!.data).toMatchObject({
      fullName: 'Nguyễn Văn A',
      headline: 'Full-stack Developer',
      summary: '5 năm kinh nghiệm',
      email: 'a@example.com',
      phone: undefined,
      location: 'Hà Nội',
      githubUrl: 'https://github.com/a',
      website: undefined,
      dateOfBirth: '1995-05-01',
    });

    // danh sách: đủ số lượng + thứ tự gốc (sort_order theo index mảng)
    expect(bundle.skills.map((s) => s.data.name)).toEqual(['React', 'Node.js']);
    expect(bundle.experiences.map((e) => e.data.company)).toEqual(['FPT', 'Viettel']);
    expect(bundle.experiences[0].data.current).toBe(true);
    expect(bundle.education).toHaveLength(1);
    expect(bundle.certifications[0].data).toEqual({ name: 'AWS SAA', issuer: 'Amazon', year: '2023' });
    expect(bundle.languages[0].data).toEqual({ name: 'English', level: 'IELTS 7.0' });
    expect(bundle.projects[0].data).toMatchObject({ name: 'App', tech: ['Astro'] });

    // profile không active không nằm trong ví; user bỏ onboarding có ví rỗng
    expect(bundle.skills.some((s) => s.data.name === 'Golang')).toBe(false);
    const skipped = await getWalletBundle(db, 'u-2');
    expect(skipped.basicInfo).toBeNull();
    expect(skipped.skills).toHaveLength(0);

    // basic_info là singleton thật ở tầng DB
    const count = sqlite.prepare("SELECT COUNT(*) AS n FROM wallet_items WHERE user_id='u-1' AND kind='basic_info'").get() as { n: number };
    expect(count.n).toBe(1);
  });
});

describe('wallet service', () => {
  it('getWalletBundle: ví rỗng cho user mới, bỏ qua row data_json hỏng', async () => {
    const db = createAuthDb();
    await seedUser(db, USER);
    const bundle = await getWalletBundle(db, USER);
    expect(bundle.basicInfo).toBeNull();
    expect(bundle.experiences).toHaveLength(0);

    await db
      .prepare("INSERT INTO wallet_items (id, user_id, kind, data_json) VALUES ('w-bad', ?, 'skill', '{hỏng}')")
      .bind(USER)
      .run();
    const still = await getWalletBundle(db, USER);
    expect(still.skills).toHaveLength(0);
  });

  it('saveWalletItem basic_info: upsert singleton (giữ nguyên id) + invalid kind/data', async () => {
    const db = createAuthDb();
    await seedUser(db, USER);

    const first = await saveWalletItem(db, USER, 'basic_info', { fullName: 'An', headline: 'Dev' });
    expect(first).toMatchObject({ ok: true });
    const second = await saveWalletItem(db, USER, 'basic_info', { fullName: 'An B', headline: 'Dev 2' });
    expect(second).toMatchObject({ ok: true, id: (first as { id: string }).id });
    const bundle = await getWalletBundle(db, USER);
    expect(bundle.basicInfo!.data.fullName).toBe('An B');

    expect(await saveWalletItem(db, USER, 'hack', {})).toMatchObject({ ok: false, status: 400, code: 'invalid_kind' });
    expect(await saveWalletItem(db, USER, 'skill', { name: '  ' })).toMatchObject({ ok: false, status: 400, code: 'item_invalid' });
    expect(isWalletKind('skill')).toBe(true);
  });

  it('saveWalletItem danh sách: sort tăng dần + chiếu walletBundleToProfile khớp cvProfileSchema', async () => {
    const db = createAuthDb();
    await seedUser(db, USER);
    // onboarded=0 → bất kỳ mutation ví nào cũng hoàn tất onboarding (ADR-041)
    await db.prepare('UPDATE users SET onboarded = 0 WHERE id = ?').bind(USER).run();
    await saveWalletItem(db, USER, 'basic_info', { fullName: 'An', email: 'an@x.test' });
    const mid = await db.prepare('SELECT onboarded FROM users WHERE id = ?').bind(USER).first<{ onboarded: number }>();
    expect(mid!.onboarded).toBe(1);
    await saveWalletItem(db, USER, 'skill', { name: 'React' });
    await saveWalletItem(db, USER, 'skill', { name: 'Node.js' });
    await saveWalletItem(db, USER, 'experience', { company: 'FPT', title: 'Dev' });

    const bundle = await getWalletBundle(db, USER);
    expect(bundle.skills.map((s) => s.data.name)).toEqual(['React', 'Node.js']);

    // bản chiếu phải parse được qua cvProfileSchema (matching đọc đúng kiểu này)
    const profile = walletBundleToProfile(bundle);
    expect(profile.fullName).toBe('An');
    expect(profile.skills).toEqual(['React', 'Node.js']);
    expect(parseCVProfile(JSON.stringify(profile))).not.toBeNull();
  });

  it('rebuildActiveProfile: chưa có active profile → tạo row + active + onboarded=1', async () => {
    const db = createAuthDb();
    await seedUser(db, USER);
    await db.prepare('UPDATE users SET onboarded = 0 WHERE id = ?').bind(USER).run();

    await saveWalletItem(db, USER, 'basic_info', { fullName: 'An', headline: 'Dev' });
    const user = await db
      .prepare('SELECT active_profile_id, onboarded FROM users WHERE id = ?')
      .bind(USER)
      .first<{ active_profile_id: string; onboarded: number }>();
    expect(user!.active_profile_id).not.toBeNull();
    expect(user!.onboarded).toBe(1);

    const profileRow = await db
      .prepare('SELECT file_name, structured_json, raw_text FROM profiles WHERE id = ?')
      .bind(user!.active_profile_id)
      .first<{ file_name: string; structured_json: string; raw_text: string }>();
    expect(profileRow!.file_name).toBe('Hồ sơ cá nhân — An');
    expect(parseCVProfile(profileRow!.structured_json)!.fullName).toBe('An');
    expect(profileRow!.raw_text).toContain('An');
  });

  it('rebuildActiveProfile: có active profile → cập nhật structured_json/raw_text, rename theo guard file_name', async () => {
    const db = createAuthDb();
    await seedUser(db, USER);
    await seedUser(db, OTHER);

    // profile upload (file_key set, tên riêng) — KHÔNG bị rename
    await seedProfile(db, 'p-up', USER, { fullName: 'Old' }, { file_key: 'cvs/u/x.pdf', file_name: 'cv.pdf' });
    await db.prepare('UPDATE users SET active_profile_id = ? WHERE id = ?').bind('p-up', USER).run();
    await saveWalletItem(db, USER, 'basic_info', { fullName: 'New' });
    let row = await db
      .prepare('SELECT file_name, structured_json, raw_text FROM profiles WHERE id = ?')
      .bind('p-up')
      .first<{ file_name: string; structured_json: string; raw_text: string }>();
    expect(row!.file_name).toBe('cv.pdf');
    expect(parseCVProfile(row!.structured_json)!.fullName).toBe('New');

    // profile onboarding (file_key NULL, tên theo mẫu) — ĐỔI tên theo tên mới
    await seedProfile(db, 'p-man', OTHER, { fullName: 'Old' }, { file_name: 'Hồ sơ cá nhân — Old' });
    await db.prepare('UPDATE users SET active_profile_id = ? WHERE id = ?').bind('p-man', OTHER).run();
    await saveWalletItem(db, OTHER, 'basic_info', { fullName: 'New Name' });
    row = await db
      .prepare('SELECT file_name, structured_json, raw_text FROM profiles WHERE id = ?')
      .bind('p-man')
      .first<{ file_name: string; structured_json: string; raw_text: string }>();
    expect(row!.file_name).toBe('Hồ sơ cá nhân — New Name');
    expect(row!.raw_text).toContain('New Name');
  });

  it('updateWalletItem: sửa theo id, chặn user khác; deleteWalletItem: xóa + chặn basic_info', async () => {
    const db = createAuthDb();
    await seedUser(db, USER);
    await seedUser(db, OTHER);
    const saved = await saveWalletItem(db, USER, 'experience', { company: 'FPT', title: 'Dev' });
    const expId = (saved as { id: string }).id;
    const basic = await saveWalletItem(db, USER, 'basic_info', { fullName: 'An' });
    const basicId = (basic as { id: string }).id;

    // sửa của user khác → 404 (không lộ tồn tại)
    expect(await updateWalletItem(db, OTHER, expId, { company: 'X' })).toMatchObject({ ok: false, status: 404 });
    expect(await deleteWalletItem(db, OTHER, expId)).toMatchObject({ ok: false, status: 404 });
    expect(await deleteWalletItem(db, USER, 'khong-ton-tai')).toMatchObject({ ok: false, status: 404 });
    expect(await deleteWalletItem(db, USER, basicId)).toMatchObject({ ok: false, status: 400, code: 'basic_info_not_deletable' });

    // sửa + xóa của chủ sở hữu → active profile được chiếu lại
    await db.prepare("UPDATE users SET active_profile_id = (SELECT id FROM profiles WHERE user_id = ? LIMIT 1)").bind(USER).run();
    await updateWalletItem(db, USER, expId, { company: 'FPT Software', title: 'Senior' });
    let bundle = await getWalletBundle(db, USER);
    expect(bundle.experiences[0].data.company).toBe('FPT Software');

    await deleteWalletItem(db, USER, expId);
    bundle = await getWalletBundle(db, USER);
    expect(bundle.experiences).toHaveLength(0);
    expect(bundle.basicInfo).not.toBeNull();
  });

  it('listWalletDocuments: CV tối ưu kèm tên job + điểm; CV gốc chỉ khi có file R2', async () => {
    const db = createAuthDb();
    await seedUser(db, USER);

    // active profile upload → có CV gốc
    await seedProfile(
      db,
      'p-1',
      USER,
      { fullName: 'An' },
      { file_key: 'cvs/u/a.pdf', file_name: 'cv-a.pdf' }
    );
    await db.prepare('UPDATE users SET active_profile_id = ? WHERE id = ?').bind('p-1', USER).run();

    await db
      .prepare("INSERT INTO jobs (id, source, external_id, title, url, description) VALUES ('j-1', 'remoteok', 'e1', 'React dev', 'https://x', 'd')")
      .run();
    await db
      .prepare("INSERT INTO matches (id, profile_id, job_id, score, reasons) VALUES ('m-1', 'p-1', 'j-1', 85, 'khớp')")
      .run();
    await db
      .prepare(
        "INSERT INTO tailored_cvs (id, profile_id, job_id, content_json) VALUES ('t-1', 'p-1', 'j-1', '{}')"
      )
      .run();

    const docs = await listWalletDocuments(db, USER);
    expect(docs.tailored).toHaveLength(1);
    expect(docs.tailored[0]).toMatchObject({ id: 't-1', jobTitle: 'React dev', score: 85 });
    expect(docs.sourceCv).toMatchObject({ fileName: 'cv-a.pdf' });

    // user khác / không dữ liệu → rỗng, không CV gốc
    const empty = await listWalletDocuments(db, OTHER);
    expect(empty.tailored).toHaveLength(0);
    expect(empty.sourceCv).toBeNull();
  });

  it('rebuildActiveProfile: ví rỗng + chưa có active profile → không tạo row rỗng', async () => {
    const db = createAuthDb();
    await seedUser(db, USER);
    await rebuildActiveProfile(db, USER);
    const row = await db.prepare('SELECT active_profile_id FROM users WHERE id = ?').bind(USER).first();
    expect(row!.active_profile_id).toBeNull();
  });
});

describe('moveWalletItem', () => {
  it('đổi thứ tự trong kind và projection theo đúng thứ tự mới', async () => {
    const db = createAuthDb();
    await seedUser(db, USER);
    const a = await saveWalletItem(db, USER, 'skill', { name: 'React' });
    const b = await saveWalletItem(db, USER, 'skill', { name: 'Docker' });
    const c = await saveWalletItem(db, USER, 'skill', { name: 'SQL' });
    if (!a.ok || !b.ok || !c.ok) throw new Error('seed fail');

    // Docker (vị trí 2) lên đầu
    const moved = await moveWalletItem(db, USER, b.id, 'up');
    expect(moved.ok).toBe(true);
    let bundle = await getWalletBundle(db, USER);
    expect(bundle.skills.map((s) => s.data.name)).toEqual(['Docker', 'React', 'SQL']);
    const profile = parseCVProfile(
      (await db.prepare('SELECT structured_json FROM profiles WHERE id = ?').bind((await db.prepare('SELECT active_profile_id FROM users WHERE id = ?').bind(USER).first())!.active_profile_id).first())!.structured_json as string
    );
    expect(profile!.skills).toEqual(['Docker', 'React', 'SQL']);

    // xuống lại → về thứ tự cũ
    await moveWalletItem(db, USER, b.id, 'down');
    bundle = await getWalletBundle(db, USER);
    expect(bundle.skills.map((s) => s.data.name)).toEqual(['React', 'Docker', 'SQL']);
  });

  it('ở mép trên/dưới → no-op thành công, thứ tự giữ nguyên', async () => {
    const db = createAuthDb();
    await seedUser(db, USER);
    const a = await saveWalletItem(db, USER, 'skill', { name: 'React' });
    const b = await saveWalletItem(db, USER, 'skill', { name: 'Docker' });
    if (!a.ok || !b.ok) throw new Error('seed fail');

    const up = await moveWalletItem(db, USER, a.id, 'up');
    const down = await moveWalletItem(db, USER, b.id, 'down');
    expect(up.ok && down.ok).toBe(true);
    const bundle = await getWalletBundle(db, USER);
    expect(bundle.skills.map((s) => s.data.name)).toEqual(['React', 'Docker']);
  });

  it('basic_info không di chuyển; item người khác → 404', async () => {
    const db = createAuthDb();
    await seedUser(db, USER);
    await seedUser(db, OTHER);
    const basic = await saveWalletItem(db, USER, 'basic_info', { fullName: 'An' });
    if (!basic.ok) throw new Error('seed fail');
    const refused = await moveWalletItem(db, USER, basic.id, 'up');
    expect(refused).toMatchObject({ ok: false, code: 'basic_info_not_movable' });

    const skill = await saveWalletItem(db, OTHER, 'skill', { name: 'React' });
    if (!skill.ok) throw new Error('seed fail');
    const notFound = await moveWalletItem(db, USER, skill.id, 'up');
    expect(notFound).toMatchObject({ ok: false, status: 404 });
  });
});

describe('planWalletImport', () => {
  it('ví trống → tạo basic + đầy đủ các loại giấy tờ, kỹ năng khử trùng', async () => {
    const profile = parseCVProfile(JSON.stringify({ ...RICH_PROFILE, skills: ['React', 'react ', 'Node.js', ''] }))!;
    const plan = planWalletImport(profile, emptyWalletBundle());
    expect(plan.basic).toMatchObject({ fullName: 'Nguyễn Văn A', email: 'a@example.com' });
    const byKind = (kind: string) => plan.items.filter((i) => i.kind === kind);
    expect(byKind('skill').map((i) => (i.data as { name: string }).name)).toEqual(['React', 'Node.js']);
    expect(byKind('experience')).toHaveLength(2);
    expect(byKind('education')).toHaveLength(1);
    expect(byKind('certification')).toHaveLength(1);
    expect(byKind('language')).toHaveLength(1);
    expect(byKind('project')).toHaveLength(1);
    expect(plan.skipped).toHaveLength(0);
  });

  it('ví đã có dữ liệu → giữ basic, kinds có sẵn bỏ qua, skills chỉ thêm tên mới', async () => {
    const db = createAuthDb();
    await seedUser(db, USER);
    await saveWalletItem(db, USER, 'basic_info', { fullName: 'Tôi Hiện Tại' });
    await saveWalletItem(db, USER, 'skill', { name: 'React' });
    await saveWalletItem(db, USER, 'experience', { company: 'X', title: 'Dev', start: '2024', current: true, description: '', highlights: [] });
    const bundle = await getWalletBundle(db, USER);

    const profile = parseCVProfile(JSON.stringify(RICH_PROFILE))!;
    const plan = planWalletImport(profile, bundle);

    expect(plan.basic).toBeNull();
    const byKind = (kind: string) => plan.items.filter((i) => i.kind === kind);
    expect(byKind('skill').map((i) => (i.data as { name: string }).name)).toEqual(['Node.js']); // React trùng → bỏ
    expect(byKind('experience')).toHaveLength(0); // kind đã có → bỏ cả loạt
    expect(byKind('education')).toHaveLength(1); // kind trống → vẫn nhập
    expect(plan.skipped.some((s) => s.includes('kinh nghiệm'))).toBe(true);
    expect(plan.skipped.some((s) => s.includes('hồ sơ cơ bản'))).toBe(true);
  });
});

describe('ensureWalletSeededFromProfile — bảo toàn dữ liệu profile upload (ADR-054)', () => {
  it('mục ví đầu tiên của user có profile upload → seed toàn bộ ví từ structured_json, không mất extraction', async () => {
    const db = createAuthDb();
    await seedUser(db, USER);
    await seedProfile(db, 'p-up', USER, RICH_PROFILE, { file_key: 'cvs/u-1/cv.pdf', file_name: 'cv.pdf' });
    await db.prepare('UPDATE users SET active_profile_id = ? WHERE id = ?').bind('p-up', USER).run();

    await saveWalletItem(db, USER, 'skill', { name: 'TypeScript' });

    const bundle = await getWalletBundle(db, USER);
    expect(bundle.skills.map((s) => s.data.name)).toEqual(['React', 'Node.js', 'TypeScript']);
    expect(bundle.experiences).toHaveLength(2);
    expect(bundle.education).toHaveLength(1);
    expect(bundle.certifications).toHaveLength(1);
    expect(bundle.basicInfo!.data.fullName).toBe('Nguyễn Văn A'); // basic cũng được seed

    // projection sau rebuild vẫn giữ dữ liệu gốc + mục mới — không bị ghi đè rỗng
    const row = await db
      .prepare('SELECT structured_json FROM profiles WHERE id = ?')
      .bind('p-up')
      .first<{ structured_json: string }>();
    const profile = parseCVProfile(row!.structured_json)!;
    expect(profile.fullName).toBe('Nguyễn Văn A');
    expect(profile.skills).toContain('TypeScript');
    expect(profile.experiences).toHaveLength(2);
  });

  it('upload bằng text dán (file_key NULL, file_name NULL) cũng được seed', async () => {
    const db = createAuthDb();
    await seedUser(db, USER);
    await seedProfile(db, 'p-text', USER, RICH_PROFILE, {});
    await db.prepare('UPDATE users SET active_profile_id = ? WHERE id = ?').bind('p-text', USER).run();

    await saveWalletItem(db, USER, 'skill', { name: 'Go' });

    const bundle = await getWalletBundle(db, USER);
    expect(bundle.skills.map((s) => s.data.name)).toEqual(['React', 'Node.js', 'Go']);
  });

  it('ví đã có mục danh sách → không seed lại, không nhân bản', async () => {
    const db = createAuthDb();
    await seedUser(db, USER);
    await seedProfile(db, 'p-up', USER, RICH_PROFILE, { file_key: 'cvs/u-1/cv.pdf', file_name: 'cv.pdf' });
    await db.prepare('UPDATE users SET active_profile_id = ? WHERE id = ?').bind('p-up', USER).run();

    await saveWalletItem(db, USER, 'skill', { name: 'Golang' }); // lần 1 → seed
    await saveWalletItem(db, USER, 'skill', { name: 'Rust' }); // lần 2 → không seed lại

    const bundle = await getWalletBundle(db, USER);
    expect(bundle.skills.map((s) => s.data.name)).toEqual(['React', 'Node.js', 'Golang', 'Rust']);
    expect(bundle.experiences).toHaveLength(2); // không nhân bản
  });

  it('xóa sạch mục danh sách rồi thêm mới → không hồi sinh dữ liệu đã xóa', async () => {
    const db = createAuthDb();
    await seedUser(db, USER);
    await seedProfile(db, 'p-up', USER, RICH_PROFILE, { file_key: 'cvs/u-1/cv.pdf', file_name: 'cv.pdf' });
    await db.prepare('UPDATE users SET active_profile_id = ? WHERE id = ?').bind('p-up', USER).run();

    await saveWalletItem(db, USER, 'skill', { name: 'Golang' }); // seed mọi thứ
    const bundle = await getWalletBundle(db, USER);
    for (const item of [...bundle.skills, ...bundle.experiences, ...bundle.education, ...bundle.certifications, ...bundle.languages, ...bundle.projects]) {
      if ('name' in item.data && item.data.name === 'Golang') continue;
      await deleteWalletItem(db, USER, item.id);
    }
    // sau khi xóa sạch, projection rỗng → structured_json không còn list → seed từ chối
    await saveWalletItem(db, USER, 'skill', { name: 'NewOne' });

    const after = await getWalletBundle(db, USER);
    // Golang là mục user tự thêm (được giữ lại khi dọn); dữ liệu đã xóa không quay lại
    expect(after.skills.map((s) => s.data.name)).toEqual(['Golang', 'NewOne']);
    expect(after.experiences).toHaveLength(0); // dữ liệu đã xóa không hồi sinh
  });
});

describe('saveWalletImportBatch — import một transaction (ADR-054)', () => {
  it('ghi cả loạt basic + items trong một batch, đếm đúng theo kind, projection đánh lại một lần', async () => {
    const db = createAuthDb();
    await seedUser(db, USER);

    const result = await saveWalletImportBatch(db, USER, {
      basic: { fullName: 'An', headline: 'Dev', summary: '', email: 'an@x.test' },
      items: [
        { kind: 'skill', data: { name: 'React' } },
        { kind: 'skill', data: { name: 'Node.js' } },
        { kind: 'experience', data: { company: 'FPT', title: 'Dev', start: '2024', current: true, description: '', highlights: [] } },
      ],
    });

    expect(result.invalid).toEqual({});
    expect(result.saved).toEqual({ basic_info: 1, skill: 2, experience: 1 });

    const bundle = await getWalletBundle(db, USER);
    expect(bundle.basicInfo!.data.fullName).toBe('An');
    expect(bundle.skills.map((s) => s.data.name)).toEqual(['React', 'Node.js']);
    expect(bundle.experiences).toHaveLength(1);

    // projection đã được đánh lại: active profile tồn tại và khớp ví
    const user = await db.prepare('SELECT active_profile_id FROM users WHERE id = ?').bind(USER).first<{ active_profile_id: string }>();
    expect(user!.active_profile_id).not.toBeNull();
    const row = await db.prepare('SELECT structured_json FROM profiles WHERE id = ?').bind(user!.active_profile_id).first<{ structured_json: string }>();
    expect(parseCVProfile(row!.structured_json)!.skills).toEqual(['React', 'Node.js']);
  });

  it('mục lệch schema bị bỏ qua và đếm trong invalid — phần hợp lệ vẫn được ghi', async () => {
    const db = createAuthDb();
    await seedUser(db, USER);

    const result = await saveWalletImportBatch(db, USER, {
      basic: null,
      items: [
        { kind: 'skill', data: { name: 'React' } },
        { kind: 'skill', data: { name: '   ' } }, // tên rỗng → lệch schema
        { kind: 'education', data: { school: 'ĐH BK' } }, // thiếu trường bắt buộc khác nếu có
      ],
    });

    expect(result.saved.skill).toBe(1);
    expect(result.invalid.skill).toBe(1);
    const bundle = await getWalletBundle(db, USER);
    expect(bundle.skills.map((s) => s.data.name)).toEqual(['React']);
  });

  it('ví đã có basic → basic của batch bị bỏ qua (không đè), items vẫn ghi', async () => {
    const db = createAuthDb();
    await seedUser(db, USER);
    await saveWalletItem(db, USER, 'basic_info', { fullName: 'Hiện Tại' });

    const result = await saveWalletImportBatch(db, USER, {
      basic: { fullName: 'Mới Từ CV', headline: '', summary: '' },
      items: [{ kind: 'skill', data: { name: 'Go' } }],
    });

    expect(result.saved.basic_info).toBeUndefined();
    expect(result.saved.skill).toBe(1);
    const bundle = await getWalletBundle(db, USER);
    expect(bundle.basicInfo!.data.fullName).toBe('Hiện Tại');
  });
});

describe('kỹ năng mở rộng — source extracted/user_confirmed (ADR-056)', () => {
  it('item cũ {name} parse thành user_confirmed (grandfathering); import đánh dấu extracted', async () => {
    const db = createAuthDb();
    await seedUser(db, USER);
    await saveWalletItem(db, USER, 'skill', { name: 'React' }); // thêm tay → confirmed
    const before = await getWalletBundle(db, USER);
    expect(before.skills[0].data.source).toBe('user_confirmed');

    const profile = parseCVProfile(JSON.stringify(RICH_PROFILE))!;
    const plan = planWalletImport(profile, emptyWalletBundle());
    const importedSkill = plan.items.find((i) => i.kind === 'skill');
    expect(importedSkill?.data).toMatchObject({ name: 'React', source: 'extracted' });
  });

  it('confirmWalletSkill: extracted → user_confirmed + confirmedAt + audit; không phải skill → 400; user khác → 404', async () => {
    const db = createAuthDb();
    await seedUser(db, USER);
    await seedUser(db, OTHER);
    const batch = await saveWalletImportBatch(db, USER, {
      basic: null,
      items: [{ kind: 'skill', data: { name: 'Kubernetes', source: 'extracted' } }],
    });
    expect(batch.saved.skill).toBe(1);
    const item = (await getWalletBundle(db, USER)).skills[0];
    expect(item.data.source).toBe('extracted');

    expect(await confirmWalletSkill(db, OTHER, item.id)).toMatchObject({ ok: false, status: 404 });
    const confirmed = await confirmWalletSkill(db, USER, item.id);
    expect(confirmed).toMatchObject({ ok: true });
    const after = (await getWalletBundle(db, USER)).skills[0];
    expect(after.data.source).toBe('user_confirmed');
    expect(after.data.confirmedAt).toBeTruthy();

    const audit = await db
      .prepare("SELECT COUNT(*) AS n FROM audit_logs WHERE action = 'skill_confirm' AND entity_id = ?")
      .bind(item.id)
      .first<{ n: number }>();
    expect(audit?.n).toBe(1);

    // item không phải skill → 400
    const exp = await saveWalletItem(db, USER, 'experience', { company: 'FPT', title: 'Dev', start: '2024', current: true, description: '', highlights: [] });
    expect(await confirmWalletSkill(db, USER, (exp as { id: string }).id)).toMatchObject({ ok: false, status: 400, code: 'not_a_skill' });
  });

  it('schema chấp nhận level/years/evidenceRefs; level sai → 400', async () => {
    const db = createAuthDb();
    await seedUser(db, USER);
    const ok = await saveWalletItem(db, USER, 'skill', {
      name: 'AWS',
      level: 'advanced',
      years: 3,
      evidenceRefs: [{ documentId: 'doc-1' }],
      source: 'user_confirmed',
    });
    expect(ok).toMatchObject({ ok: true });
    const skill = (await getWalletBundle(db, USER)).skills[0];
    expect(skill.data).toMatchObject({ name: 'AWS', level: 'advanced', years: 3 });

    const bad = await saveWalletItem(db, USER, 'skill', { name: 'Go', level: 'expert' });
    expect(bad).toMatchObject({ ok: false, status: 400, code: 'item_invalid' });
  });
});
