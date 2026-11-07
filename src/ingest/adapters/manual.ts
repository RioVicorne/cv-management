// Import thủ công JSON/CSV (FDD 2.4, US-04).
//
// JSON: mảng các object — nhận cả snake_case (external_id, budget_min, …)
//   lẫn camelCase (externalId, budgetMin, …); `source` luôn bị ép về 'manual'.
// CSV: dòng đầu là header. Cột bắt buộc: title,url,description. Cột tùy chọn:
//   external_id, company, skills (phân tách ';'), budget_min, budget_max,
//   currency, location, posted_at, employment_type (freelance | full_time |
//   contract | part_time — thiếu → mặc định full_time, ADR-181), category
//   (bucket ADR-181; thiếu → NULL, không đoán).
//   Thiếu/để trống external_id (JSON lẫn CSV) → tự sinh từ hash url để upsert
//   dedupe được.
//
// KHÔNG thêm dependency: parser CSV tối thiểu tự viết (hỗ trợ ngoặc kép,
// dấu phẩy/xuống dòng nằm trong ngoặc kép, CRLF). Mỗi dòng lỗi được báo kèm
// số dòng; dòng hợp lệ vẫn được import, dòng lỗi bỏ qua.

import type { NormalizedJob } from '../types';
import { normalizedJobSchema } from '../types';
import { fnv1aHex, toIsoDate } from '../normalize';

export interface ManualImportError {
  /** Số dòng trong file (CSV: dòng thật tính từ 1 gồm header; JSON: vị trí phần tử tính từ 1). */
  line: number;
  message: string;
}

export interface ManualImportResult {
  jobs: NormalizedJob[];
  errors: ManualImportError[];
}

const REQUIRED_COLUMNS = ['title', 'url', 'description'] as const;

/** Chuyển key snake_case của JSON sang camelCase theo schema (key đã camelCase giữ nguyên). */
function normalizeKeys(item: Record<string, unknown>): Record<string, unknown> {
  const map: Record<string, string> = {
    external_id: 'externalId',
    budget_min: 'budgetMin',
    budget_max: 'budgetMax',
    posted_at: 'postedAt',
    company_name: 'company',
    employment_type: 'employmentType',
  };
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(item)) {
    const target = map[key] ?? key;
    if (!(target in out)) out[target] = value;
  }
  return out;
}

/** Đưa 1 record thô về NormalizedJob; trả mảng message lỗi (rỗng = hợp lệ). */
function buildJob(input: Record<string, unknown>): { job?: NormalizedJob; messages: string[] } {
  // ép nguồn về 'manual' bất kể caller truyền gì
  const cleaned: Record<string, unknown> = { ...input, source: 'manual' };
  delete cleaned.id;

  // thiếu/để trống externalId (JSON lẫn CSV) → tự sinh từ hash url, deterministic
  // để upsert dedupe theo (source, external_id) vẫn đúng
  if (typeof cleaned.externalId !== 'string' || cleaned.externalId.trim() === '') {
    const url = typeof cleaned.url === 'string' ? cleaned.url.trim() : '';
    cleaned.externalId = `auto-${fnv1aHex(url)}`;
  }

  // description giữ nguyên dạng vào (HTML/markdown) — normalize sẽ chuyển
  // markdown-lite + cắt 8k tập trung (ADR-052); guard "rỗng" của normalize đủ
  // ngày đăng: chuẩn hóa về ISO; sai định dạng → bỏ trường (cột tùy chọn) thay vì báo lỗi
  if (typeof cleaned.postedAt === 'string' && cleaned.postedAt.trim() !== '') {
    const iso = toIsoDate(cleaned.postedAt);
    if (iso) cleaned.postedAt = iso;
    else delete cleaned.postedAt;
  } else {
    delete cleaned.postedAt;
  }
  // chuỗi rỗng ở trường tùy chọn → undefined thay vì để '' lỗi schema
  for (const key of ['company', 'currency', 'location', 'category'] as const) {
    if (typeof cleaned[key] === 'string' && (cleaned[key] as string).trim() === '') delete cleaned[key];
  }
  // ADR-181: import thủ công không điền employment_type → mặc định full_time
  // (bảng import chủ yếu là tin tuyển dụng chính thức); category để undefined
  // (COALESCE giữ giá trị cũ, không đoán bừa)
  if (typeof cleaned.employmentType !== 'string' || cleaned.employmentType.trim() === '') {
    cleaned.employmentType = 'full_time';
  }

  const parsed = normalizedJobSchema.safeParse(cleaned);
  if (!parsed.success) {
    return {
      messages: parsed.error.issues.map((issue) => {
        const field = issue.path.join('.') || '(root)';
        return `${field}: ${issue.message}`;
      }),
    };
  }
  return { job: parsed.data, messages: [] };
}

/**
 * Parser CSV tối thiểu: xử lý ngoặc kép ("" = dấu " literal), dấu phẩy và
 * xuống dòng nằm trong ngoặc kép, CRLF. Trả về từng dòng kèm số dòng thật
 * (tính từ 1) để báo lỗi đúng vị trí cả khi ô bị xuống dòng.
 */
export function parseCsvRows(text: string): { cells: string[]; line: number }[] {
  const rows: { cells: string[]; line: number }[] = [];
  let cells: string[] = [];
  let field = '';
  let inQuotes = false;
  let rowLine = 1;
  let currentLine = 1;

  const pushRow = () => {
    cells.push(field);
    // bỏ qua dòng hoàn toàn trống (không có nội dung nào)
    if (!(cells.length === 1 && cells[0].trim() === '')) rows.push({ cells, line: rowLine });
    cells = [];
    field = '';
  };

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        if (ch === '\n') currentLine++;
        field += ch;
      }
      continue;
    }
    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      cells.push(field);
      field = '';
    } else if (ch === '\r') {
      // bỏ qua — xử lý CRLF qua '\n'
    } else if (ch === '\n') {
      pushRow();
      currentLine++;
      rowLine = currentLine;
    } else {
      field += ch;
    }
  }
  // dòng cuối không kết thúc bằng xuống dòng
  if (field !== '' || cells.length > 0) pushRow();

  return rows;
}

function parseCsv(text: string): ManualImportResult {
  const rows = parseCsvRows(text);
  if (rows.length === 0) return { jobs: [], errors: [{ line: 1, message: 'CSV không có dòng dữ liệu' }] };

  const header = rows[0].cells.map((c) => c.trim().toLowerCase());
  const col = (name: string) => header.indexOf(name);

  const missing = REQUIRED_COLUMNS.filter((c) => col(c) === -1);
  if (missing.length > 0) {
    return { jobs: [], errors: [{ line: 1, message: `Thiếu cột bắt buộc: ${missing.join(', ')}` }] };
  }

  const jobs: NormalizedJob[] = [];
  const errors: ManualImportError[] = [];

  for (const row of rows.slice(1)) {
    const cell = (name: string): string => {
      const i = col(name);
      return i >= 0 ? (row.cells[i] ?? '').trim() : '';
    };

    const record: Record<string, unknown> = {
      title: cell('title'),
      url: cell('url'),
      description: cell('description'),
      company: cell('company'),
      currency: cell('currency'),
      location: cell('location'),
      postedAt: cell('posted_at'),
      // external_id để trống/thiếu → buildJob tự sinh từ hash url
      externalId: cell('external_id'),
      employmentType: cell('employment_type'), // trống → buildJob mặc định full_time (ADR-181)
      category: cell('category'), // trống → buildJob bỏ qua (không đoán)
      skills: cell('skills')
        ? cell('skills').split(';').map((s) => s.trim()).filter(Boolean)
        : undefined,
    };

    for (const name of ['budget_min', 'budget_max'] as const) {
      const raw = cell(name);
      if (raw === '') continue;
      const num = Number(raw.replace(/,/g, ''));
      if (!Number.isFinite(num)) {
        errors.push({ line: row.line, message: `${name}: không phải số ("${raw}")` });
      } else {
        record[name === 'budget_min' ? 'budgetMin' : 'budgetMax'] = num;
      }
    }

    if (errors.some((e) => e.line === row.line)) continue; // dòng này đã lỗi budget → bỏ qua

    const { job, messages } = buildJob(record);
    if (job) jobs.push(job);
    else for (const message of messages) errors.push({ line: row.line, message });
  }

  return { jobs, errors };
}

function parseJsonArray(text: string): ManualImportResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (err) {
    return {
      jobs: [],
      errors: [{ line: 1, message: `JSON không hợp lệ: ${err instanceof Error ? err.message : String(err)}` }],
    };
  }
  if (!Array.isArray(parsed)) {
    return { jobs: [], errors: [{ line: 1, message: 'JSON phải là mảng các job (["title", ...])' }] };
  }

  const jobs: NormalizedJob[] = [];
  const errors: ManualImportError[] = [];
  parsed.forEach((item, index) => {
    const line = index + 1; // JSON không có khái niệm dòng → báo theo vị trí phần tử
    if (typeof item !== 'object' || item === null || Array.isArray(item)) {
      errors.push({ line, message: `phần tử ${line}: phải là object` });
      return;
    }
    const { job, messages } = buildJob(normalizeKeys(item as Record<string, unknown>));
    if (job) jobs.push(job);
    else for (const message of messages) errors.push({ line, message: `phần tử ${line}: ${message}` });
  });

  return { jobs, errors };
}

/** Điểm vào chính: nhận chuỗi JSON HOẶC CSV (tự nhận diện theo ký tự đầu). */
export function parseManualImport(text: string): ManualImportResult {
  const trimmed = text.trim();
  if (!trimmed) return { jobs: [], errors: [{ line: 1, message: 'Dữ liệu trống' }] };
  // JSON bắt đầu bằng '[' (mảng) hoặc '{' (object → báo lỗi "phải là mảng"); còn lại xử lý CSV
  if (trimmed.startsWith('[') || trimmed.startsWith('{')) return parseJsonArray(trimmed);
  return parseCsv(trimmed);
}
