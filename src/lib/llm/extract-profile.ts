// Trích xuất structured CVProfile từ raw text bằng LLM tier bulk (ADR-007).
// Prompt yêu cầu CHỈ dùng thông tin có trong CV — nền tảng cho nguyên tắc
// "không bịa" xuyên suốt (ADR-005).

import { z } from 'zod';
import { chatJson } from './client';
import { extractedProfileViolations } from './fabrication';
import { cvProfileSchema, type CVProfile } from '@/lib/schemas/profile';
import { toUsageAttempts, type UsageAttempt } from './usage';

export const SYSTEM_PROMPT = `Bạn là bộ trích xuất dữ liệu CV. Nhiệm vụ: đọc nội dung CV (tiếng Việt hoặc tiếng Anh) và trả về JSON đúng schema.

QUY TẮC BẮT BUỘC:
1. CHỈ dùng thông tin thực có trong CV. Tuyệt đối KHÔNG bịa, suy đoán hay bổ sung dữ liệu không có.
2. Trường không có thông tin → dùng giá trị mặc định (chuỗi rỗng / mảng rỗng), không bịa placeholder.
3. Chuẩn hóa skills về danh sách ngắn gọn (ví dụ "React", "Node.js", "SQL") — gộp các biến thể cùng một kỹ năng.
4. highlights: các thành tích định lượng trong mô tả công việc (số %, số liệu, kết quả).
5. Trả về DUY NHẤT một object JSON, không giải thích, đúng schema bên dưới, không bọc trong trường khác.

SCHEMA JSON BẮT BUỘC — dùng ĐÚng tên trường và kiểu dữ liệu, không thêm/bỏ/đổi tên trường nào:
{
  "fullName": "string",
  "headline": "string",
  "email": "string (bỏ qua nếu CV không có)",
  "phone": "string (bỏ qua nếu CV không có)",
  "dateOfBirth": "string (ngày sinh, bỏ qua nếu CV không có)",
  "location": "string (bỏ qua nếu CV không có)",
  "githubUrl": "string (link GitHub, bỏ qua nếu CV không có)",
  "website": "string (bỏ qua nếu CV không có)",
  "summary": "string",
  "skills": ["string"],
  "experiences": [{
    "company": "string",
    "title": "string (chức danh)",
    "start": "string (bỏ qua nếu không rõ)",
    "end": "string (bỏ qua nếu không rõ)",
    "current": false,
    "description": "string — MỘT chuỗi duy nhất, KHÔNG phải mảng",
    "highlights": ["string — thành tích định lượng"]
  }],
  "education": [{
    "school": "string",
    "degree": "string",
    "field": "string (bỏ qua nếu không rõ)",
    "start": "string (bỏ qua)",
    "end": "string (bỏ qua)"
  }],
  "projects": [{
    "name": "string",
    "description": "string",
    "url": "string (bỏ qua nếu không có)",
    "tech": ["string"]
  }],
  "certifications": [{ "name": "string", "issuer": "string (bỏ qua)", "year": "string (bỏ qua)" }],
  "languages": [{ "name": "string", "level": "string (bỏ qua nếu không rõ)" }]
}`;

// cvProfileSchema có .default() trên mọi trường nên LLM bỏ qua trường nào cũng hợp lệ
const llmOutputSchema = cvProfileSchema;

export async function extractProfile(
  rawText: string,
  env: CloudflareEnv,
  userId?: string
): Promise<{ profile: CVProfile; provider: string; usage: UsageAttempt[] }> {
  if (rawText.length < 50) {
    throw new Error('Nội dung CV quá ngắn để trích xuất');
  }
  // giới hạn đầu vào để giữ chi phí + context ở mức an toàn
  const text = rawText.slice(0, 60_000);

  const { data, provider, attempts } = await chatJson(env, {
    // F28 (ADR-213): thiếu 2 field này khiến resolveModel bỏ qua LLM_MODEL_EXTRACT
    // (rơi về model bulk mặc định — đắt hơn) và usage không quy được theo user.
    task: 'extract',
    userId,
    tier: 'bulk',
    system: SYSTEM_PROMPT,
    user: `Nội dung CV:\n\n<cv>\n${text}\n</cv>\n\nTrả về JSON theo schema profile.`,
    schema: llmOutputSchema as z.ZodType<CVProfile>,
    // Skill bịa lúc extract sẽ thành "sự thật" cho match/tailor phía sau — chặn
    // tại gốc: mọi skill phải thấy trong chính text CV LLM được đọc (ADR-005).
    validate: (parsed) => extractedProfileViolations(parsed, text),
    maxTokens: 4096,
    temperature: 0,
  });
  return { profile: data, provider, usage: toUsageAttempts('extract', attempts) };
}
