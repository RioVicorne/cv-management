// Parse JSON array-of-strings từ các cột *_json của D1 (skills_json, matched_skills_json,
// missing_skills_json...). Dữ liệu hỏng/sai kiểu → mảng rỗng thay vì ném lỗi — các cột
// này do zod schema bảo đảm là string[] lúc ghi, chỉ dữ liệu cũ/lỗi thời mới lệch.
export function parseStringArray(json: string): string[] {
  try {
    const parsed: unknown = JSON.parse(json);
    return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === 'string') : [];
  } catch {
    return [];
  }
}
