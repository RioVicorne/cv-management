// Trích xuất structured CVProfile từ raw text bằng LLM tier bulk (ADR-007).
// Prompt yêu cầu CHỈ dùng thông tin có trong CV — nền tảng cho nguyên tắc
// "không bịa" xuyên suốt (ADR-005).

import { z } from 'zod';
import { chatJson } from './client';
import { cvProfileSchema, type CVProfile } from '@/lib/schemas/profile';

const SYSTEM_PROMPT = `Bạn là bộ trích xuất dữ liệu CV. Nhiệm vụ: đọc nội dung CV (tiếng Việt hoặc tiếng Anh) và trả về JSON đúng schema.

QUY TẮC BẮT BUỘC:
1. CHỈ dùng thông tin thực có trong CV. Tuyệt đối KHÔNG bịa, suy đoán hay bổ sung dữ liệu không có.
2. Trường không có thông tin → dùng giá trị mặc định (chuỗi rỗng / mảng rỗng), không bịa placeholder.
3. Chuẩn hóa skills về danh sách ngắn gọn (ví dụ "React", "Node.js", "SQL") — gộp các biến thể cùng một kỹ năng.
4. highlights: các thành tích định lượng trong mô tả công việc (số %, số liệu, kết quả).
5. Trả về DUY NHẤT một object JSON, không giải thích.`;

// cvProfileSchema có .default() nên LLM có thể bỏ qua trường — coerce lại ở đây
const llmOutputSchema = cvProfileSchema;

export async function extractProfile(rawText: string, env: CloudflareEnv): Promise<{ profile: CVProfile; provider: string }> {
  if (rawText.length < 50) {
    throw new Error('Nội dung CV quá ngắn để trích xuất');
  }
  // giới hạn đầu vào để giữ chi phí + context ở mức an toàn
  const text = rawText.slice(0, 60_000);

  const { data, provider } = await chatJson(env, {
    tier: 'bulk',
    system: SYSTEM_PROMPT,
    user: `Nội dung CV:\n\n<cv>\n${text}\n</cv>\n\nTrả về JSON theo schema profile.`,
    schema: llmOutputSchema as z.ZodType<CVProfile>,
    maxTokens: 4096,
    temperature: 0,
  });
  return { profile: data, provider };
}
