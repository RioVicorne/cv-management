// Service Ví hồ sơ (ADR-041) — CRUD wallet_items + bản chiếu write-through sang
// active profile: sau mỗi mutation, structured_json + raw_text của active profile
// được sinh lại từ ví (walletBundleToProfile + profileToText) để matching/roadmap/
// tailor (đang đọc structured_json) không phải đổi. Việc validate dữ liệu mục
// nằm trong service để route mỏng và test phủ tận chỗ.

import { getActiveProfileId } from '@/lib/profiles';
import { PERSONAL_FILE_NAME_PREFIX, personalFileName, profileToText } from '@/lib/profile-text';
import { parseCVProfile } from '@/lib/schemas/profile';
import {
  emptyWalletBundle,
  isWalletKind,
  parseWalletItemData,
  walletBundleToProfile,
  walletKindSchemas,
  type WalletBasic,
  type WalletBundle,
  type WalletCertification,
  type WalletKind,
  type WalletLanguage,
  type WalletSkill,
} from '@/lib/schemas/wallet';
import type { CVProfile, Education, Experience, Project } from '@/lib/schemas/profile';

export type WalletMutationResult =
  | { ok: true; id: string }
  | { ok: false; status: number; code: string; message: string; issues?: unknown };

interface WalletItemRow {
  id: string;
  kind: string;
  data_json: string;
  sort_order: number;
  updated_at: string;
}

/** Đọc toàn bộ ví của user, nhóm theo kind; row data_json hỏng bị bỏ qua. */
export async function getWalletBundle(db: D1Database, userId: string): Promise<WalletBundle> {
  const rows = await db
    .prepare(
      'SELECT id, kind, data_json, sort_order, updated_at FROM wallet_items WHERE user_id = ? ORDER BY sort_order, created_at LIMIT 500'  /* PERF-06: cap an toàn */
    )
    .bind(userId)
    .all<WalletItemRow>();

  const bundle = emptyWalletBundle();
  for (const row of rows.results) {
    if (!isWalletKind(row.kind)) continue;
    const data = parseWalletItemData(row.kind, row.data_json);
    if (data === null) continue;
    switch (row.kind) {
      case 'basic_info':
        if (!bundle.basicInfo) {
          bundle.basicInfo = { id: row.id, data: data as WalletBasic, updatedAt: row.updated_at };
        }
        break;
      case 'experience':
        bundle.experiences.push({ id: row.id, data: data as Experience, updatedAt: row.updated_at });
        break;
      case 'education':
        bundle.education.push({ id: row.id, data: data as Education, updatedAt: row.updated_at });
        break;
      case 'certification':
        bundle.certifications.push({ id: row.id, data: data as WalletCertification, updatedAt: row.updated_at });
        break;
      case 'skill':
        bundle.skills.push({ id: row.id, data: data as WalletSkill, updatedAt: row.updated_at });
        break;
      case 'language':
        bundle.languages.push({ id: row.id, data: data as WalletLanguage, updatedAt: row.updated_at });
        break;
      case 'project':
        bundle.projects.push({ id: row.id, data: data as Project, updatedAt: row.updated_at });
        break;
    }
  }
  return bundle;
}

function validateItemData(kind: string, data: unknown): { ok: true; data: unknown } | { ok: false; issues: unknown } {
  if (!isWalletKind(kind)) return { ok: false, issues: 'invalid kind' };
  const parsed = walletKindSchemas[kind].safeParse(data);
  return parsed.success ? { ok: true, data: parsed.data } : { ok: false, issues: parsed.error.issues.slice(0, 5) };
}

const invalidKindResult: WalletMutationResult = {
  ok: false,
  status: 400,
  code: 'invalid_kind',
  message: 'Loại mục ví không hợp lệ.',
};

/**
 * Seed ví MỘT LẦN từ structured_json của active profile từng được tạo bởi upload
 * CV qua API (file hoặc text dán — ADR-028, không có UI) khi ví chưa có mục danh
 * sách nào — mapping giống backfill migration 0006. Không có bước này, mục ví
 * ĐẦU TIÊN user thêm sẽ khiến projection ghi đè mất toàn bộ dữ liệu trích xuất
 * (ADR-054). Chỉ gọi từ đường INSERT (saveWalletItem) nên không "hồi sinh" dữ
 * liệu user đã chủ động xóa.
 *
 * Export thêm cho kênh MCP (ADR-099): add_wallet_item phải gọi seed TRƯỚC khi
 * đọc bundle merge/dedupe — nếu không, seed chạy bên trong saveWalletItem sau
 * đó sẽ đè basic_info vừa merge hoặc tạo bản sao skill trùng profile.
 */
export async function ensureWalletSeededFromProfile(db: D1Database, userId: string): Promise<void> {
  const listCount = await db
    .prepare("SELECT COUNT(*) AS n FROM wallet_items WHERE user_id = ? AND kind != 'basic_info'")
    .bind(userId)
    .first<{ n: number }>();
  if ((listCount?.n ?? 0) > 0) return;

  // Profile "do upload tạo ra" = có file gốc, HOẶC không phải tên file do ví tự sinh
  // (upload bằng text dán không có file_key nhưng file_name là tên user nhập/rỗng).
  const row = await db
    .prepare(
      `SELECT p.structured_json FROM profiles p
       JOIN users u ON u.active_profile_id = p.id
       WHERE u.id = ?
         AND (p.file_key IS NOT NULL OR p.file_name IS NULL OR p.file_name NOT LIKE ?)`
    )
    .bind(userId, `${PERSONAL_FILE_NAME_PREFIX}%`)
    .first<{ structured_json: string }>();
  if (!row) return;

  const profile = parseCVProfile(row.structured_json);
  if (!profile) return;
  const hasList =
    profile.skills.length +
      profile.experiences.length +
      profile.education.length +
      profile.projects.length +
      profile.certifications.length +
      profile.languages.length >
    0;
  if (!hasList) return; // projection đã rỗng — không có gì để bảo vệ

  const statements: D1PreparedStatement[] = [];

  // basic_info chỉ tạo khi chưa có (giữ nguyên dữ liệu user đã điền)
  const basicExists = await db
    .prepare("SELECT id FROM wallet_items WHERE user_id = ? AND kind = 'basic_info'")
    .bind(userId)
    .first<{ id: string }>();
  if (!basicExists) {
    const basic = validateItemData('basic_info', {
      fullName: profile.fullName,
      headline: profile.headline,
      summary: profile.summary,
      email: profile.email,
      phone: profile.phone,
      location: profile.location,
      githubUrl: profile.githubUrl,
      website: profile.website,
      dateOfBirth: profile.dateOfBirth,
    });
    if (basic.ok) {
      statements.push(
        db
          .prepare("INSERT INTO wallet_items (id, user_id, kind, data_json, sort_order) VALUES (?, ?, 'basic_info', ?, 0)")
          .bind(crypto.randomUUID(), userId, JSON.stringify(basic.data))
      );
    }
  }

  const listKinds: Array<{ kind: WalletKind; rows: unknown[] }> = [
    // skill từ LLM seed/import đánh dấu 'extracted' — chờ user xác nhận (ADR-056)
    { kind: 'skill', rows: profile.skills.map((name) => ({ name, source: 'extracted' })) },
    { kind: 'experience', rows: profile.experiences },
    { kind: 'education', rows: profile.education },
    { kind: 'project', rows: profile.projects },
    { kind: 'certification', rows: profile.certifications.filter((c) => c.name.trim()) },
    { kind: 'language', rows: profile.languages.filter((l) => l.name.trim()) },
  ];
  for (const { kind, rows } of listKinds) {
    rows.forEach((data, index) => {
      const validated = validateItemData(kind, data);
      if (!validated.ok) return; // item lệch schema bị bỏ — không chặn phần còn lại
      statements.push(
        db
          .prepare('INSERT INTO wallet_items (id, user_id, kind, data_json, sort_order) VALUES (?, ?, ?, ?, ?)')
          .bind(crypto.randomUUID(), userId, kind, JSON.stringify(validated.data), index)
      );
    });
  }
  if (statements.length > 0) await db.batch(statements);
}

/**
 * Merge basic_info CÓ CHỦ ĐÍCH (ADR-188): chỉ bảo toàn những trường mà payload
 * KHÔNG nhắc tới và thuộc "sở hữu onboarding" (yearsExperience, jobInterest) hoặc
 * đã được seed từ CV upload (summary). KHÔNG merge toàn object: BasicInfoEditor gửi
 * `phone: s('phone') || undefined` — JSON bỏ key — merge toàn phần sẽ khiến user
 * không bao giờ xóa được phone/email/location; trường vắng mặt ngoài danh sách
 * bảo toàn đồng nghĩa "xóa" như cũ. Trường gửi kèm (kể cả rỗng '') vẫn ghi đè.
 */
const BASIC_INFO_PRESERVED_KEYS = ['yearsExperience', 'jobInterest', 'summary'] as const;

function mergeBasicInfo(existingJson: string, incoming: unknown): unknown {
  if (typeof incoming !== 'object' || incoming === null || Array.isArray(incoming)) return incoming;
  try {
    const existing = JSON.parse(existingJson);
    if (typeof existing !== 'object' || existing === null || Array.isArray(existing)) return incoming;
    const merged: Record<string, unknown> = { ...(incoming as Record<string, unknown>) };
    for (const key of BASIC_INFO_PRESERVED_KEYS) {
      if (merged[key] === undefined && existing[key] !== undefined) {
        merged[key] = existing[key];
      }
    }
    return merged;
  } catch {
    return incoming; // data_json hỏng → dùng nguyên payload gửi lên
  }
}

/** Thêm mục mới (basic_info = upsert singleton). Xong tự chiếu sang active profile. */
export async function saveWalletItem(
  db: D1Database,
  userId: string,
  kind: string,
  data: unknown
): Promise<WalletMutationResult> {
  // Trước khi ghi mục đầu tiên: bảo toàn dữ liệu của profile upload (ADR-054)
  await ensureWalletSeededFromProfile(db, userId);
  const validated = validateItemData(kind, data);
  if (!validated.ok) {
    if (!isWalletKind(kind)) return invalidKindResult;
    return { ok: false, status: 400, code: 'item_invalid', message: 'Dữ liệu mục ví không hợp lệ.', issues: validated.issues };
  }
  const json = JSON.stringify(validated.data);

  if (kind === 'basic_info') {
    const existing = await db
      .prepare("SELECT id, data_json FROM wallet_items WHERE user_id = ? AND kind = 'basic_info'")
      .bind(userId)
      .first<{ id: string; data_json: string }>();
    if (existing) {
      // ADR-188: merge để client gửi MỘT NHÁNH trường (vd MCP add_wallet_item)
      // không làm mất các trường onboarding đã lưu sẵn.
      const mergedValidated = validateItemData(kind, mergeBasicInfo(existing.data_json, data));
      const finalJson = mergedValidated.ok ? JSON.stringify(mergedValidated.data) : json;
      await db
        .prepare("UPDATE wallet_items SET data_json = ?, updated_at = datetime('now') WHERE id = ?")
        .bind(finalJson, existing.id)
        .run();
      await rebuildActiveProfile(db, userId);
      return { ok: true, id: existing.id };
    }
    const id = crypto.randomUUID();
    await db
      .prepare("INSERT INTO wallet_items (id, user_id, kind, data_json, sort_order) VALUES (?, ?, 'basic_info', ?, 0)")
      .bind(id, userId, json)
      .run();
    await rebuildActiveProfile(db, userId);
    return { ok: true, id };
  }

  // Mục danh sách: sort_order = cuối kind đó để giữ thứ tự user thêm vào.
  const next = await db
    .prepare('SELECT COALESCE(MAX(sort_order), -1) + 1 AS next FROM wallet_items WHERE user_id = ? AND kind = ?')
    .bind(userId, kind)
    .first<{ next: number }>();
  const id = crypto.randomUUID();
  await db
    .prepare('INSERT INTO wallet_items (id, user_id, kind, data_json, sort_order) VALUES (?, ?, ?, ?, ?)')
    .bind(id, userId, kind, json, next?.next ?? 0)
    .run();
  await rebuildActiveProfile(db, userId);
  return { ok: true, id };
}

/** Sửa mục theo id (ownership qua WHERE user_id). Xong tự chiếu sang active profile. */
export async function updateWalletItem(
  db: D1Database,
  userId: string,
  itemId: string,
  data: unknown
): Promise<WalletMutationResult> {
  const row = await db
    .prepare('SELECT kind, data_json FROM wallet_items WHERE id = ? AND user_id = ?')
    .bind(itemId, userId)
    .first<{ kind: string; data_json: string }>();
  if (!row) return { ok: false, status: 404, code: 'item_not_found', message: 'Không tìm thấy mục ví.' };

  // ADR-188: basic_info merge — editor PATCH danh sách trường cố định không làm
  // mất yearsExperience/jobInterest đã lưu từ onboarding.
  const validated = validateItemData(row.kind, row.kind === 'basic_info' ? mergeBasicInfo(row.data_json, data) : data);
  if (!validated.ok) {
    return {
      ok: false,
      status: 400,
      code: 'item_invalid',
      message: 'Dữ liệu mục ví không hợp lệ.',
      issues: validated.issues,
    };
  }
  await db
    .prepare("UPDATE wallet_items SET data_json = ?, updated_at = datetime('now') WHERE id = ? AND user_id = ?")
    .bind(JSON.stringify(validated.data), itemId, userId)
    .run();
  await rebuildActiveProfile(db, userId);
  return { ok: true, id: itemId };
}

/** Xóa mục danh sách (basic_info không xóa được — chỉ sửa). Xong tự chiếu lại. */
export async function deleteWalletItem(
  db: D1Database,
  userId: string,
  itemId: string
): Promise<WalletMutationResult> {
  const row = await db
    .prepare('SELECT kind FROM wallet_items WHERE id = ? AND user_id = ?')
    .bind(itemId, userId)
    .first<{ kind: string }>();
  if (!row) return { ok: false, status: 404, code: 'item_not_found', message: 'Không tìm thấy mục ví.' };
  if (row.kind === 'basic_info') {
    return {
      ok: false,
      status: 400,
      code: 'basic_info_not_deletable',
      message: 'Thông tin cơ bản không thể xóa — hãy chỉnh sửa nội dung thay vì xóa.',
    };
  }
  await db.prepare('DELETE FROM wallet_items WHERE id = ? AND user_id = ?').bind(itemId, userId).run();
  await rebuildActiveProfile(db, userId);
  return { ok: true, id: itemId };
}

/**
 * Đổi thứ tự mục trong kind (up/down 1 bậc) — thứ tự quyết định mảng trong
 * projection (cvProfile) và cả trình tự trên CV tailor. Sau khi hoán đổi, đánh
 * lại số sort_order 0..n-1 cho cả kind để tự chữa lệch do dữ liệu cũ trùng số.
 * basic_info là mục đơn nên không di chuyển. Đã ở mép → no-op thành công.
 */
export async function moveWalletItem(
  db: D1Database,
  userId: string,
  itemId: string,
  direction: 'up' | 'down'
): Promise<WalletMutationResult> {
  const row = await db
    .prepare('SELECT kind FROM wallet_items WHERE id = ? AND user_id = ?')
    .bind(itemId, userId)
    .first<{ kind: string }>();
  if (!row) return { ok: false, status: 404, code: 'item_not_found', message: 'Không tìm thấy mục ví.' };
  if (row.kind === 'basic_info') {
    return { ok: false, status: 400, code: 'basic_info_not_movable', message: 'Thông tin cơ bản là mục đơn, không cần sắp xếp.' };
  }

  const { results } = await db
    .prepare('SELECT id FROM wallet_items WHERE user_id = ? AND kind = ? ORDER BY sort_order, created_at')
    .bind(userId, row.kind)
    .all<{ id: string }>();
  const ids = results.map((r) => r.id);
  const index = ids.indexOf(itemId);
  if (index === -1) return { ok: false, status: 404, code: 'item_not_found', message: 'Không tìm thấy mục ví.' };
  const target = direction === 'up' ? index - 1 : index + 1;
  if (target < 0 || target >= ids.length) return { ok: true, id: itemId }; // đã ở mép — no-op

  [ids[index], ids[target]] = [ids[target], ids[index]];
  await db.batch(
    ids.map((id, i) =>
      db
        .prepare('UPDATE wallet_items SET sort_order = ?, updated_at = datetime(\'now\') WHERE id = ? AND user_id = ?')
        .bind(i, id, userId)
    )
  );
  await rebuildActiveProfile(db, userId);
  return { ok: true, id: itemId };
}

/**
 * Xác nhận kỹ năng do LLM trích xuất (ADR-056): chuyển source 'extracted' →
 * 'user_confirmed', ghi mốc confirmedAt, audit skill_confirm và chiếu lại
 * profile (bump updated_at → match tính lại ở lần chạy kế tiếp). Chỉ áp dụng
 * cho kind 'skill'; user khác → 404 như mọi mutation ví.
 */
export async function confirmWalletSkill(db: D1Database, userId: string, itemId: string): Promise<WalletMutationResult> {
  const row = await db
    .prepare('SELECT kind, data_json FROM wallet_items WHERE id = ? AND user_id = ?')
    .bind(itemId, userId)
    .first<{ kind: string; data_json: string }>();
  if (!row) return { ok: false, status: 404, code: 'item_not_found', message: 'Không tìm thấy mục ví.' };
  if (row.kind !== 'skill') {
    return { ok: false, status: 400, code: 'not_a_skill', message: 'Chỉ kỹ năng mới cần xác nhận.' };
  }
  let data: Record<string, unknown>;
  try {
    data = JSON.parse(row.data_json) as Record<string, unknown>;
  } catch {
    return { ok: false, status: 400, code: 'item_invalid', message: 'Dữ liệu mục ví không hợp lệ.' };
  }
  data.source = 'user_confirmed';
  data.confirmedAt = new Date().toISOString();
  const validated = validateItemData('skill', data);
  if (!validated.ok) {
    return { ok: false, status: 400, code: 'item_invalid', message: 'Dữ liệu mục ví không hợp lệ.', issues: validated.issues };
  }
  await db.batch([
    db
      .prepare("UPDATE wallet_items SET data_json = ?, updated_at = datetime('now') WHERE id = ? AND user_id = ?")
      .bind(JSON.stringify(validated.data), itemId, userId),
    db
      .prepare('INSERT INTO audit_logs (id, user_id, action, entity_type, entity_id, meta_json) VALUES (?, ?, ?, ?, ?, ?)')
      .bind(crypto.randomUUID(), userId, 'skill_confirm', 'wallet_item', itemId, JSON.stringify({ name: data.name })),
  ]);
  await rebuildActiveProfile(db, userId);
  return { ok: true, id: itemId };
}

function bundleHasAnyItem(bundle: WalletBundle): boolean {  return (
    !!bundle.basicInfo ||
    bundle.experiences.length > 0 ||
    bundle.education.length > 0 ||
    bundle.certifications.length > 0 ||
    bundle.skills.length > 0 ||
    bundle.languages.length > 0 ||
    bundle.projects.length > 0
  );
}

/**
 * Sinh lại structured_json + raw_text cho active profile từ ví. Chưa có active
 * profile mà ví đã có dữ liệu → tạo row mới (file_key NULL, tên "Hồ sơ cá nhân — …"),
 * gắn active_profile_id và đánh dấu onboarded (wallet-first onboarding, ADR-041).
 * Rename file_name theo cùng guard của PATCH /api/cv/[id] để không đụng CV upload.
 */
export async function rebuildActiveProfile(db: D1Database, userId: string): Promise<void> {
  const bundle = await getWalletBundle(db, userId);
  const activeId = await getActiveProfileId(db, userId);
  const user = await db
    .prepare('SELECT name, email FROM users WHERE id = ?')
    .bind(userId)
    .first<{ name: string | null; email: string }>();
  const fallbackName = user?.name || user?.email || 'Người dùng';

  if (!activeId) {
    if (!bundleHasAnyItem(bundle)) return;
  }

  const profile = walletBundleToProfile(bundle);
  const json = JSON.stringify(profile);
  const text = profileToText(profile);

  if (activeId) {
    await db
      .prepare(
        `UPDATE profiles SET
           structured_json = ?,
           raw_text = ?,
           file_name = CASE
             WHEN file_key IS NULL AND (file_name IS NULL OR file_name LIKE ?) THEN ?
             ELSE file_name
           END,
           updated_at = datetime('now')
         WHERE id = ?`
      )
      .bind(json, text, `${PERSONAL_FILE_NAME_PREFIX}%`, personalFileName(profile.fullName, fallbackName), activeId)
      .run();
  } else {
    const id = crypto.randomUUID();
    await db.batch([
      db
        .prepare('INSERT INTO profiles (id, user_id, file_name, raw_text, structured_json) VALUES (?, ?, ?, ?, ?)')
        .bind(id, userId, personalFileName(profile.fullName, fallbackName), text, json),
      db.prepare('UPDATE users SET active_profile_id = ? WHERE id = ?').bind(id, userId),
    ]);
  }

  // Bất kỳ hoạt động ví nào cũng coi như đã onboarding (ADR-041, wallet-first) —
  // tránh kẹt user có active profile nhưng onboarded = 0 ở vòng middleware.
  await db.prepare('UPDATE users SET onboarded = 1 WHERE id = ?').bind(userId).run();
}

export interface WalletTailoredDoc {
  id: string;
  jobTitle: string | null;
  score: number | null;
  createdAt: string;
}

export interface WalletSourceCv {
  fileName: string;
  createdAt: string;
}

export interface WalletImportPlan {
  /** Dữ liệu Hồ sơ cơ bản để tạo MỚI — null khi ví đã có (không đè). */
  basic: Omit<WalletBasic, 'dateOfBirth'> | null;
  items: Array<{ kind: WalletKind; data: unknown }>;
  /** Lý do bỏ qua từng phần (kind đã có dữ liệu, kỹ năng trùng…). */
  skipped: string[];
}

export interface WalletImportBatchResult {
  /** Số mục đã lưu theo kind (basic_info = 0 hoặc 1). */
  saved: Partial<Record<WalletKind, number>>;
  /** Số mục bị bỏ qua do dữ liệu lệch schema, theo kind. */
  invalid: Partial<Record<WalletKind, number>>;
}

/**
 * Lưu cả loạt mục import (ADR-049) trong MỘT `db.batch` (transaction) + đúng
 * MỘT `rebuildActiveProfile` sau cùng (ADR-054). Trước đây route gọi
 * `saveWalletItem` từng mục — mỗi lần chạy nguyên chuỗi rebuild (~5 statement),
 * 20–40 mục là vượt trần 50 subrequest của Workers và fail giữa chừng không
 * transaction. Mục lệch schema bị bỏ qua và đếm trong `invalid` — không chặn
 * phần còn lại (giữ semantics cũ).
 */
export async function saveWalletImportBatch(
  db: D1Database,
  userId: string,
  batch: { basic: Omit<WalletBasic, 'dateOfBirth'> | null; items: WalletImportPlan['items'] }
): Promise<WalletImportBatchResult> {
  await ensureWalletSeededFromProfile(db, userId);

  const statements: D1PreparedStatement[] = [];
  const saved: WalletImportBatchResult['saved'] = {};
  const invalid: WalletImportBatchResult['invalid'] = {};

  if (batch.basic) {
    const existing = await db
      .prepare("SELECT id FROM wallet_items WHERE user_id = ? AND kind = 'basic_info'")
      .bind(userId)
      .first<{ id: string }>();
    if (!existing) {
      const validated = validateItemData('basic_info', batch.basic);
      if (validated.ok) {
        statements.push(
          db
            .prepare("INSERT INTO wallet_items (id, user_id, kind, data_json, sort_order) VALUES (?, ?, 'basic_info', ?, 0)")
            .bind(crypto.randomUUID(), userId, JSON.stringify(validated.data))
        );
        saved.basic_info = 1;
      } else {
        invalid.basic_info = 1;
      }
    }
  }

  // sort_order mỗi kind nối tiếp từ MAX hiện có — một SELECT nhóm duy nhất
  const nextByKind = new Map<string, number>();
  const { results: nextRows } = await db
    .prepare('SELECT kind, COALESCE(MAX(sort_order), -1) + 1 AS next FROM wallet_items WHERE user_id = ? GROUP BY kind')
    .bind(userId)
    .all<{ kind: string; next: number }>();
  for (const row of nextRows) nextByKind.set(row.kind, row.next);

  for (const item of batch.items) {
    const validated = validateItemData(item.kind, item.data);
    if (!validated.ok) {
      invalid[item.kind] = (invalid[item.kind] ?? 0) + 1;
      continue;
    }
    const sort = nextByKind.get(item.kind) ?? 0;
    nextByKind.set(item.kind, sort + 1);
    statements.push(
      db
        .prepare('INSERT INTO wallet_items (id, user_id, kind, data_json, sort_order) VALUES (?, ?, ?, ?, ?)')
        .bind(crypto.randomUUID(), userId, item.kind, JSON.stringify(validated.data), sort)
    );
    saved[item.kind] = (saved[item.kind] ?? 0) + 1;
  }

  if (statements.length > 0) await db.batch(statements);
  // Luôn đánh lại projection sau import (idempotent — ví rỗng thì early-return),
  // giữ bất biến "mọi hoạt động ví coi như đã onboarding" của ADR-041.
  await rebuildActiveProfile(db, userId);
  return { saved, invalid };
}

/**
 * Kế hoạch nhập CV vào ví (ADR-049) — pure, test được:
 * - basic_info: chỉ tạo khi ví CHƯA có (không đè dữ liệu user đã điền);
 * - skills: thêm các tên CHƯA tồn tại (so không phân biệt hoa/thường, khử trùng);
 * - các kind danh sách khác (kinh nghiệm/học vấn/chứng chỉ/ngoại ngữ/dự án):
 *   chỉ import khi kind đang TRỐNG — tránh nhân bản trùng khi import lại.
 */
export function planWalletImport(profile: CVProfile, bundle: WalletBundle): WalletImportPlan {
  const skipped: string[] = [];
  const items: WalletImportPlan['items'] = [];

  const basic: WalletImportPlan['basic'] = bundle.basicInfo
    ? null
    : {
        fullName: profile.fullName,
        headline: profile.headline,
        summary: profile.summary,
        email: profile.email,
        phone: profile.phone,
        location: profile.location,
        githubUrl: profile.githubUrl,
        website: profile.website,
      };

  const existingSkills = new Set(bundle.skills.map((s) => s.data.name.toLowerCase()));
  const seen = new Set<string>();
  for (const raw of profile.skills) {
    const name = raw.trim();
    const key = name.toLowerCase();
    if (!name || seen.has(key) || existingSkills.has(key)) continue;
    seen.add(key);
    // source 'extracted' — chờ user xác nhận ở tab Kỹ năng (ADR-056)
    items.push({ kind: 'skill', data: { name, source: 'extracted' } });
  }

  const listKinds: Array<{ kind: WalletKind; empty: boolean; label: string; rows: unknown[] }> = [
    { kind: 'experience', empty: bundle.experiences.length === 0, label: 'kinh nghiệm', rows: profile.experiences },
    { kind: 'education', empty: bundle.education.length === 0, label: 'học vấn', rows: profile.education },
    { kind: 'certification', empty: bundle.certifications.length === 0, label: 'chứng chỉ', rows: profile.certifications.filter((c) => c.name.trim()) },
    { kind: 'language', empty: bundle.languages.length === 0, label: 'ngoại ngữ', rows: profile.languages.filter((l) => l.name.trim()) },
    { kind: 'project', empty: bundle.projects.length === 0, label: 'dự án', rows: profile.projects },
  ];
  for (const entry of listKinds) {
    if (!entry.empty) {
      skipped.push(`${entry.label}: ví đã có mục — bỏ qua để không trùng lặp`);
      continue;
    }
    for (const row of entry.rows) items.push({ kind: entry.kind, data: row });
  }

  if (bundle.basicInfo) skipped.push('hồ sơ cơ bản: ví đã có — giữ nguyên dữ liệu hiện tại');
  return { basic, items, skipped };
}

/** Khu "Tài liệu" của ví: CV tối ưu đã tạo + CV gốc (file upload) của active profile. */
export async function listWalletDocuments(
  db: D1Database,
  userId: string
): Promise<{ tailored: WalletTailoredDoc[]; sourceCv: WalletSourceCv | null }> {
  const tailoredRows = await db
    .prepare(
      `SELECT t.id, j.title AS job_title, m.score AS score, t.created_at
       FROM tailored_cvs t
       JOIN profiles p ON p.id = t.profile_id AND p.user_id = ?
       LEFT JOIN jobs j ON j.id = t.job_id
       LEFT JOIN matches m ON m.profile_id = t.profile_id AND m.job_id = t.job_id
       ORDER BY t.created_at DESC`
    )
    .bind(userId)
    .all<{ id: string; job_title: string | null; score: number | null; created_at: string }>();

  const sourceRow = await db
    .prepare(
      `SELECT p.file_name, p.created_at
       FROM profiles p JOIN users u ON u.active_profile_id = p.id
       WHERE u.id = ? AND p.file_key IS NOT NULL`
    )
    .bind(userId)
    .first<{ file_name: string; created_at: string }>();

  return {
    tailored: tailoredRows.results.map((r) => ({
      id: r.id,
      jobTitle: r.job_title,
      score: r.score,
      createdAt: r.created_at,
    })),
    sourceCv: sourceRow ? { fileName: sourceRow.file_name, createdAt: sourceRow.created_at } : null,
  };
}

/** Xóa 1 CV tối ưu khỏi ví (ADR-341) — ownership qua profile của user; trả
 *  false khi không tìm thấy (404). Job/lộ trình/ứng tuyển KHÔNG bị đụng tới. */
export async function deleteWalletTailoredCv(db: D1Database, userId: string, id: string): Promise<boolean> {
  const result = await db
    .prepare('DELETE FROM tailored_cvs WHERE id = ? AND profile_id IN (SELECT id FROM profiles WHERE user_id = ?)')
    .bind(id, userId)
    .run();
  return (result.meta.changes ?? 0) > 0;
}
