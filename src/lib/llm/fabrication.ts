// Kiểm chứng cấu trúc chống bịa (ADR-005, AGENTS.md #2). Prompt là lớp phòng thứ nhất;
// lớp này là lớp thứ hai: kết quả LLM vi phạm sẽ bị chatJson coi như dữ liệu hỏng và
// rotate sang provider kế tiếp — thay vì trả kết quả bẩn cho người dùng.

import type { CVProfile } from '@/lib/schemas/profile';
import type { MatchResult } from '@/lib/schemas/match';
import type { TailoredCV } from '@/lib/schemas/tailored';

function normalized(skill: string): string {
  return skill.trim().toLowerCase().replace(/\s+/g, ' ');
}

/** Skill được coi là "có thật" nếu trùng (không phân biệt hoa/thường) hoặc một bên chứa
 *  bên kia với phần ngắn ≥3 ký tự — bắt "React" ≈ "React.js"/"ReactJS" mà không mở cửa
 *  cho chuỗi vô nghĩa. Chấp nhận cách gọi khác verbatim của profile để tránh rotate oan. */
function skillKnown(claimed: string, profileSkills: string[]): boolean {
  const a = normalized(claimed);
  if (a.length === 0) return true; // chuỗi rỗng không phải dữ kiện bịa
  for (const candidate of profileSkills) {
    const b = normalized(candidate);
    if (b.length === 0) continue;
    if (a === b) return true;
    if (Math.min(a.length, b.length) >= 3 && (a.includes(b) || b.includes(a))) return true;
  }
  return false;
}

function skillsOutsideProfile(claimed: string[], profile: CVProfile): string[] {
  return claimed.filter((skill) => !skillKnown(skill, profile.skills));
}

/** matchedSkills là những kỹ năng LLM tuyên bố ứng viên CÓ — phải đối chiếu được với
 *  profile (được phép mượn cách gọi của JD). Không đối chiếu được → bịa. */
export function matchResultViolations(result: MatchResult, profile: CVProfile): string[] {
  const outside = skillsOutsideProfile(result.matchedSkills, profile);
  if (outside.length === 0) return [];
  return [`matchedSkills chứa kỹ năng không thấy trong profile: ${outside.join(', ')}`];
}

/** coreSkills chỉ được gồm kỹ năng profile CÓ; kỹ năng thiếu chỉ được nằm trong gapNote
 *  (schema tailored.ts). Xuất hiện kỹ năng ngoài profile ở coreSkills → bịa. */
export function tailoredCvViolations(cv: TailoredCV, profile: CVProfile): string[] {
  const outside = skillsOutsideProfile(cv.coreSkills, profile);
  if (outside.length === 0) return [];
  return [`coreSkills chứa kỹ năng không thấy trong profile: ${outside.join(', ')}`];
}
