// Chuẩn hóa + upsert job vào D1 (FDD 2.5, US-05).
// Dedupe theo ràng buộc UNIQUE(source, external_id) của bảng jobs (migration 0001),
// dùng INSERT ... ON CONFLICT DO UPDATE để job cũ được làm mới thay vì trùng lặp.

import type { NormalizedJob } from './types';
import { truncateDescription } from './types';
import { enrichJobSkills } from './skill-extract';
import { htmlToMarkdownLite } from '@/lib/markdown-lite';
import { isSafeHttpUrl } from '@/lib/url';

export interface UpsertResult {
  /** Số job đưa vào hàm (trước khi lọc dòng rác). */
  fetched: number;
  /** Số job thực sự MỚI (chưa có trong DB theo (source, external_id)). */
  inserted: number;
}

/**
 * Hash FNV-1a 32-bit → hex 8 ký tự. Dùng sinh externalId thay thế khi nguồn
 * không có id ổn định (CSV thủ công không external_id, vLance thiếu url).
 * Không dùng crypto.subtle vì chỉ cần hash phi mật mã, đồng bộ và rẻ.
 */
export function fnv1aHex(input: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

/** Chuỗi ngày tuỳ ý → ISO 8601; không parse được → undefined (hoặc null cho bind D1). */
export function toIsoDate(value?: string | null): string | undefined {
  if (!value || typeof value !== 'string') return undefined;
  const d = new Date(value.trim());
  return Number.isNaN(d.getTime()) ? undefined : d.toISOString();
}

/** undefined/null → null: D1 .bind() ném lỗi nếu gặp undefined. */
function n(value: string | number | undefined | null): string | number | null {
  return value === undefined || value === null ? null : value;
}

const UPSERT_SQL = `INSERT INTO jobs (
  id, source, external_id, title, company, url, description, skills_json,
  budget_min, budget_max, currency, location, remote, posted_at, employment_type, category, fetched_at
) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
ON CONFLICT(source, external_id) DO UPDATE SET
  title = excluded.title,
  company = excluded.company,
  url = excluded.url,
  description = excluded.description,
  skills_json = excluded.skills_json,
  budget_min = excluded.budget_min,
  budget_max = excluded.budget_max,
  currency = excluded.currency,
  location = excluded.location,
  remote = excluded.remote,
  posted_at = excluded.posted_at,
  -- ADR-181: phân loại KHÔNG ghi đè bằng NULL — sync lại khi adapter không đoán được
  -- (employmentType/category undefined → NULL) phải giữ giá trị đã có (backfill 0020).
  employment_type = COALESCE(excluded.employment_type, jobs.employment_type),
  category = COALESCE(excluded.category, jobs.category),
  fetched_at = datetime('now')`;

/** D1 giới hạn 100 bind params/query — truy vấn existing theo chunk 90 id (còn 1 slot cho source). */
const SELECT_CHUNK = 90;

function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/**
 * Upsert nhiều job trong 1 lần gọi. Guard bắt buộc trước khi ghi (AGENTS.md #5):
 * stripHtml + truncateDescription. Dòng thiếu title/url/description/external_id
 * sau guard bị bỏ qua (console.warn) — không làm sập cả batch.
 * `db.batch()` là atomic nên không có trạng thái nửa chừng.
 */
export async function upsertJobs(db: D1Database, jobs: NormalizedJob[]): Promise<UpsertResult> {
  const fetched = jobs.length;
  if (fetched === 0) return { fetched: 0, inserted: 0 };

  // Guard + dedupe trong batch: cùng (source, externalId) xuất hiện 2 lần → bản sau thắng.
  const byKey = new Map<string, NormalizedJob>();
  for (const job of jobs) {
    // Bóc kỹ năng từ BẢN ĐẦY (chưa cắt 8k ký tự) — JD dài có mục Requirements
    // nằm gần cuối, cắt sớm sẽ mất (ADR-051). HTML nguồn chuyển sang
    // markdown-lite để GIỮ cấu trúc heading/bullet/link (ADR-052) — hiển thị
    // qua renderMarkdownLite, đọc như text thường cho extract/prompt.
    // F11 (ADR-213): cap TRƯỚC transform — regex bên trong siêu tuyến tính trên tag
    // hỏng/lặp; truncat 8k sau này không cứu được CPU đã đốt. 50k dư cho JD thật.
    const rawText = htmlToMarkdownLite((job.description ?? '').slice(0, 50_000));
    const description = truncateDescription(rawText);
    const title = (job.title ?? '').trim();
    const url = (job.url ?? '').trim();
    const externalId = (job.externalId ?? '').trim();
    // title <2 ký tự sau trim = dòng rác (kiểu "z" từ feed RemoteOK) → bỏ
    if (title.length < 2 || !url || !externalId || !description || !isSafeHttpUrl(url)) {
      console.warn(`[ingest] bỏ qua job rác (thiếu trường hoặc url ngoài http(s)): source=${job.source} externalId=${externalId} title="${title}"`);
      continue;
    }
    const skills = enrichJobSkills(job.skills ?? [], `${title}\n\n${rawText}`);
    byKey.set(`${job.source}::${externalId}`, {
      ...job,
      title,
      url,
      externalId,
      description,
      skills,
    });
  }
  const unique = [...byKey.values()];
  if (unique.length === 0) return { fetched, inserted: 0 };

  // Đếm job mới: SELECT các cặp (source, external_id) tồn tại TRƯỚC khi upsert.
  // (ON CONFLICT DO UPDATE không phân biệt insert/update qua meta.changes.)
  const bySource = new Map<string, string[]>();
  for (const job of unique) {
    const ids = bySource.get(job.source) ?? [];
    ids.push(job.externalId);
    bySource.set(job.source, ids);
  }
  const existing = new Set<string>();
  for (const [source, ids] of bySource) {
    for (const part of chunk(ids, SELECT_CHUNK)) {
      const placeholders = part.map(() => '?').join(',');
      const rows = await db
        .prepare(`SELECT external_id FROM jobs WHERE source = ? AND external_id IN (${placeholders})`)
        .bind(source, ...part)
        .all<{ external_id: string }>();
      for (const row of rows.results ?? []) existing.add(`${source}::${row.external_id}`);
    }
  }
  const inserted = unique.filter((j) => !existing.has(`${j.source}::${j.externalId}`)).length;

  const statements = unique.map((job) =>
    db
      .prepare(UPSERT_SQL)
      .bind(
        crypto.randomUUID(),
        job.source,
        job.externalId,
        job.title,
        n(job.company),
        job.url,
        job.description,
        JSON.stringify(job.skills ?? []),
        n(job.budgetMin),
        n(job.budgetMax),
        n(job.currency),
        n(job.location),
        job.remote ? 1 : 0,
        n(job.postedAt),
        n(job.employmentType),
        n(job.category),
      ),
  );
  await db.batch(statements);

  return { fetched, inserted };
}
