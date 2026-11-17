// Module 3 — Evidence Management (ADR-137, Phase 1).
// Evidence link bảo về một wallet_item; document tùy chọn. Tier do USER gán
// chỉ được self_reported | document_extracted — lên cao hơn phải qua
// verification_records của actor system/admin (chưa có ở Phase 1; hàm
// recordVerification dành cho assessment Phase 2 và admin sau này).

export const EVIDENCE_TIERS = [
  'self_reported',
  'document_extracted',
  'supporting',
  'externally_verified',
  'assessed',
  'rejected',
] as const;
export type EvidenceTier = (typeof EVIDENCE_TIERS)[number];

/** Tier mà API người dùng được phép gán trực tiếp (ADR-137/144). */
export const USER_ASSIGNABLE_TIERS: readonly EvidenceTier[] = ['self_reported', 'document_extracted'];

export const TIER_LABELS_VI: Record<EvidenceTier, string> = {
  self_reported: 'Tự khai báo',
  document_extracted: 'Từ tài liệu đã tải lên',
  supporting: 'Bằng chứng hỗ trợ',
  externally_verified: 'Đối tác xác minh',
  assessed: 'Qua đánh giá',
  rejected: 'Đã bị thu hồi',
};

export interface EvidenceLink {
  id: string;
  walletItemId: string;
  documentId: string | null;
  skillId: string | null;
  competencyCode: string | null;
  tier: EvidenceTier;
  status: 'active' | 'expired' | 'withdrawn';
  createdAt: string;
}

interface EvidenceRow {
  id: string;
  wallet_item_id: string;
  document_id: string | null;
  skill_id: string | null;
  competency_code: string | null;
  tier: string;
  status: string;
  created_at: string;
}

function toLink(row: EvidenceRow): EvidenceLink {
  return {
    id: row.id,
    walletItemId: row.wallet_item_id,
    documentId: row.document_id,
    skillId: row.skill_id,
    competencyCode: row.competency_code,
    tier: row.tier as EvidenceTier,
    status: row.status as EvidenceLink['status'],
    createdAt: row.created_at,
  };
}

export async function listEvidenceLinks(
  db: D1Database,
  userId: string,
  walletItemId?: string
): Promise<EvidenceLink[]> {
  const sql = `SELECT id, wallet_item_id, document_id, skill_id, competency_code, tier, status, created_at
    FROM evidence_links WHERE user_id = ?${walletItemId ? ' AND wallet_item_id = ?' : ''} AND status != 'withdrawn'
    ORDER BY created_at DESC LIMIT 500`;  /* PERF-06: cap an toàn */
  const stmt = walletItemId ? db.prepare(sql).bind(userId, walletItemId) : db.prepare(sql).bind(userId);
  const { results } = await stmt.all<EvidenceRow>();
  return (results ?? []).map(toLink);
}

export interface EvidenceLinkInput {
  walletItemId: string;
  documentId?: string;
  skillId?: string;
  tier: EvidenceTier;
}

export type EvidenceResult = { ok: true; id: string } | { ok: false; status: number; code: string; message: string };

/**
 * Tạo link evidence. Ràng buộc (ADR-137):
 * - wallet item + document phải thuộc về user (chống IDOR);
 * - tier chỉ trong USER_ASSIGNABLE_TIERS;
 * - tier document_extracted bắt buộc có document.
 */
export async function createEvidenceLink(
  db: D1Database,
  userId: string,
  input: EvidenceLinkInput
): Promise<EvidenceResult> {
  if (!USER_ASSIGNABLE_TIERS.includes(input.tier)) {
    return {
      ok: false,
      status: 400,
      code: 'tier_not_user_assignable',
      message: 'Cấp độ bằng chứng này chỉ hệ thống/quản trị được gán sau khi kiểm chứng.',
    };
  }

  const item = await db
    .prepare('SELECT id, kind FROM wallet_items WHERE id = ? AND user_id = ?')
    .bind(input.walletItemId, userId)
    .first<{ id: string; kind: string }>();
  if (!item) return { ok: false, status: 404, code: 'item_not_found', message: 'Mục ví không tồn tại.' };

  if (input.documentId) {
    const doc = await db
      .prepare('SELECT id FROM documents WHERE id = ? AND user_id = ? AND deleted_at IS NULL')
      .bind(input.documentId, userId)
      .first<{ id: string }>();
    if (!doc) return { ok: false, status: 404, code: 'document_not_found', message: 'Tài liệu không tồn tại hoặc đã xóa.' };
  } else if (input.tier === 'document_extracted') {
    return { ok: false, status: 400, code: 'document_required', message: 'Cấp "từ tài liệu" cần chọn tài liệu đính kèm.' };
  }

  if (input.skillId) {
    const skill = await db.prepare('SELECT id FROM skills WHERE id = ?').bind(input.skillId).first<{ id: string }>();
    if (!skill) return { ok: false, status: 400, code: 'invalid_skill', message: 'Kỹ năng trong catalog không tồn tại.' };
  }

  // Chống trùng: cùng (wallet_item, document) chỉ 1 link active
  const dup = await db
    .prepare("SELECT id FROM evidence_links WHERE wallet_item_id = ? AND document_id IS ? AND status = 'active'")
    .bind(input.walletItemId, input.documentId ?? null)
    .first<{ id: string }>();
  if (dup) return { ok: false, status: 409, code: 'link_exists', message: 'Liên kết bằng chứng này đã tồn tại.' };

  const id = crypto.randomUUID();
  await db
    .prepare(
      `INSERT INTO evidence_links (id, user_id, wallet_item_id, document_id, skill_id, tier, created_by)
       VALUES (?, ?, ?, ?, ?, ?, 'user')`
    )
    .bind(id, userId, input.walletItemId, input.documentId ?? null, input.skillId ?? null, input.tier)
    .run();
  return { ok: true, id };
}

export async function deleteEvidenceLink(db: D1Database, userId: string, linkId: string): Promise<boolean> {
  const res = await db
    .prepare('DELETE FROM evidence_links WHERE id = ? AND user_id = ?')
    .bind(linkId, userId)
    .run();
  return (res.meta?.changes ?? 0) > 0;
}

/** Ghi một lần kiểm chứng (actor 'system:…' | 'admin') — Phase 2 assessment + admin dùng. */
export async function recordVerification(
  db: D1Database,
  linkId: string,
  input: { method: 'manual_review' | 'api_check' | 'assessment' | 'admin'; outcome: 'passed' | 'failed' | 'inconclusive'; actor: string; note?: string }
): Promise<void> {
  await db
    .prepare('INSERT INTO verification_records (id, evidence_link_id, method, outcome, actor, note) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(crypto.randomUUID(), linkId, input.method, input.outcome, input.actor, input.note ?? null)
    .run();
}
