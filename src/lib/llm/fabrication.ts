// Kiểm chứng cấu trúc chống bịa (ADR-005, AGENTS.md #2). Prompt là lớp phòng thứ nhất;
// lớp này là lớp thứ hai: kết quả LLM vi phạm sẽ bị chatJson coi như dữ liệu hỏng và
// rotate sang provider kế tiếp — thay vì trả kết quả bẩn cho người dùng.
//
// Phạm vi kiểm chứng (mỗi task LLM một hàm, gọi qua `validate` của chatJson):
// - extract: skill trích xuất phải thấy trong text CV gốc;
// - match: matchedSkills phải có trong profile; missingSkills phải thấy trong JD;
// - tailor: coreSkills + thực thể (công ty/chức danh, dự án, chứng chỉ) phải có trong profile;
// - roadmap: mỗi bước học phải nhắm vào một kỹ năng còn thiếu của match.
// Headline/summary/highlights là văn diễn lại tự do — không kiểm chứng được chuỗi,
// chấp nhận là giới hạn known (ADR-005 chặn các TUYÊN BỐ DANH THỰC, không phải văn phong).

import type { CVProfile } from '@/lib/schemas/profile';
import type { MatchResult } from '@/lib/schemas/match';
import type { Roadmap } from '@/lib/schemas/roadmap';
import type { TailoredCV } from '@/lib/schemas/tailored';
import type { InterviewPlan, InterviewCoachPrep } from '@/lib/schemas/application';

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

/** Thực thể danh tính (tên công ty, chức danh, dự án, chứng chỉ) khớp khi trùng
 *  hoặc một bên chứa bên kia (≥3 ký tự) — "FPT" ≈ "FPT Software". */
function nameKnown(claimed: string, knownNames: string[]): boolean {
  const a = normalized(claimed);
  if (a.length === 0) return true; // trường rỗng không tuyên bố gì → không bịa
  for (const candidate of knownNames) {
    const b = normalized(candidate);
    if (b.length === 0) continue;
    if (a === b) return true;
    if (Math.min(a.length, b.length) >= 3 && (a.includes(b) || b.includes(a))) return true;
  }
  return false;
}

/** Skill "thấy trong văn bản" khi chuỗi chuẩn hóa của nó nằm trong văn bản đã
 * chuẩn hóa — dùng cho nguồn sự thật dạng text (CV gốc, JD) thay vì danh sách.
 * Bổ sung khớp theo TỪ hai chiều (≥3 ký tự, cùng chuẩn skillKnown): JD/CV ghi
 * "postgres" mà model chuẩn hóa "PostgreSQL" không bị coi là bịa (bằng chứng
 * job Yuno 05c842c4 — gap oan làm batch rotate sang provider chết, ADR-222). */
function skillSeenInText(skill: string, text: string): boolean {
  const a = normalized(skill);
  if (a.length === 0) return true;
  const t = normalized(text);
  if (t.includes(a)) return true;
  return t
    .split(/[^a-z0-9+#]+/)
    .some((word) => word.length >= 3 && (word.includes(a) || a.includes(word)));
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

/**
 * Skill trích xuất từ CV phải thấy trong CHÍNH text CV mà LLM được đọc — chặn
 * hallucination ở gốc: skill bịa lúc extract sẽ thành "sự thật" cho mọi tầng
 * sau (match/tailor đều đối chiếu với profile đã bịa). Text truyền vào phải là bản
 * đã cắt đúng như prompt (60k) để không vi phạm oan phần ngoài tầm nhìn LLM.
 */
export function extractedProfileViolations(profile: CVProfile, rawText: string): string[] {
  const outside = profile.skills.filter((skill) => !skillSeenInText(skill, rawText));
  if (outside.length === 0) return [];
  return [`skills chứa kỹ năng không thấy trong CV gốc: ${outside.join(', ')}`];
}

/** Ngữ cảnh job cho matchResultViolationsWithJob — đúng tầm text LLM được đọc. */
export interface JobEvidenceInput {
  title: string;
  skills: string[];
  description: string;
}

/**
 * Match đầy đủ (ADR-054 phase-1 hardening): ngoài matchedSkills ⊆ profile,
 * missingSkills phải THẤY trong JD (title + skills + description — cùng bản
 * cắt như prompt). Skill "thiếu" không hề được JD nhắc tới là bịa → sinh lộ
 * trình học vô nghĩa và tốn thêm call LLM.
 */
export function matchResultViolationsWithJob(
  result: MatchResult,
  profile: CVProfile,
  job: JobEvidenceInput
): string[] {
  const violations = matchResultViolations(result, profile);
  const jdText = `${job.title}\n${job.skills.join('\n')}\n${job.description}`;
  const fabricated = result.missingSkills.filter((skill) => !skillSeenInText(skill, jdText));
  if (fabricated.length > 0) {
    violations.push(`missingSkills chứa kỹ năng không thấy trong JD: ${fabricated.join(', ')}`);
  }
  // ADR-148: gap trình độ chỉ được nêu kỹ năng JD thực sự nhắc tới (chặn bịa gap)
  const gapFabricated = (result.skillLevelGaps ?? []).filter((gap) => !skillSeenInText(gap.skill, jdText));
  if (gapFabricated.length > 0) {
    violations.push(`skillLevelGaps chứa kỹ năng không thấy trong JD: ${gapFabricated.map((g) => g.skill).join(', ')}`);
  }
  return violations;
}

/** coreSkills chỉ được gồm kỹ năng profile CÓ; kỹ năng thiếu chỉ được nằm trong gapNote
 *  (schema tailored.ts). Xuất hiện kỹ năng ngoài profile ở coreSkills → bịa.
 *  Thực thể danh tính cũng phải có thật: từng mục experiences (cặp công ty+chức danh),
 *  projects, certifications phải đối chiếu được với profile. */
export function tailoredCvViolations(cv: TailoredCV, profile: CVProfile): string[] {
  const violations: string[] = [];
  const outside = skillsOutsideProfile(cv.coreSkills, profile);
  if (outside.length > 0) {
    violations.push(`coreSkills chứa kỹ năng không thấy trong profile: ${outside.join(', ')}`);
  }

  const profileCompanies = profile.experiences.map((e) => e.company);
  const profileTitles = profile.experiences.map((e) => e.title);
  const fakeExperiences = cv.experiences.filter(
    (e) => !nameKnown(e.company, profileCompanies) || !nameKnown(e.title, profileTitles)
  );
  if (fakeExperiences.length > 0) {
    violations.push(
      `experiences chứa công ty/chức danh không thấy trong profile: ${fakeExperiences
        .map((e) => `${e.company || '?'} — ${e.title || '?'}`)
        .join('; ')}`
    );
  }

  const fakeProjects = cv.projects.filter((p) => !nameKnown(p.name, profile.projects.map((p) => p.name)));
  if (fakeProjects.length > 0) {
    violations.push(`projects chứa dự án không thấy trong profile: ${fakeProjects.map((p) => p.name).join(', ')}`);
  }

  const fakeCerts = cv.certifications.filter((c) =>
    !nameKnown(c.name, profile.certifications.map((c) => c.name))
  );
  if (fakeCerts.length > 0) {
    violations.push(`certifications chứa chứng chỉ không thấy trong profile: ${fakeCerts.map((c) => c.name).join(', ')}`);
  }

  return violations;
}

/**
 * Lộ trình học (FDD 4.2): mỗi bước phải nhắm vào MỘT kỹ năng còn thiếu của match
 * — bước học kỹ năng ngoài missingSkills là bịa (hoặc học lại thứ ứng viên đã có,
 * làm nhiễu UX). Dùng khớp mờ skillKnown để chấp nhận cách gọi khác một chút.
 */
export function roadmapViolations(roadmap: Roadmap, missingSkills: string[]): string[] {
  const outside = roadmap.steps
    .map((step) => step.skill)
    .filter((skill) => !skillKnown(skill, missingSkills));
  if (outside.length === 0) return [];
  return [`steps chứa kỹ năng ngoài danh sách còn thiếu: ${outside.join(', ')}`];
}

/**
 * Kế hoạch phỏng vấn (lộ trình ứng tuyển): "không bịa" chặn ở 3 lớp cứng —
 * (1) cấm URL tự sinh (LLM không biết link họp/tài liệu thật của công ty);
 * (2) cấm ngày/tháng tuyệt đối — LLM KHÔNG biết lịch của công ty, timeline chỉ
 * được dạng tương đối "T+3–7 ngày"; mốc thời gian thật do user tự đặt vào lịch
 * ứng tuyển (application_events) và hiển thị cạnh lộ trình;
 * (3) label vòng không trùng nhau (dữ liệu bẩn → stepper nhảy loạn).
 * focus/prep là văn hướng dẫn neo JD (prompt yêu cầu chỉ dùng kỹ năng trong
 * danh sách cho trước) — văn phong tự do là known-limit như các task khác.
 */
export function interviewPlanViolations(plan: InterviewPlan): string[] {
  const violations: string[] = [];
  const texts = plan.stages.flatMap((s) => [s.label, s.focus, ...s.prep, s.timelineHint]);
  const joined = texts.join('\n');
  if (/https?:\/\/|www\./i.test(joined)) {
    violations.push('chứa URL — không được tự sinh đường dẫn');
  }
  if (/\b\d{1,2}[/-]\d{1,2}([/-]\d{2,4})?\b/.test(joined) || /\b\d{4}-\d{2}-\d{2}\b/.test(joined)) {
    violations.push('chứa ngày tuyệt đối — thời gian chỉ được dạng tương đối (ví dụ "T+3–7 ngày")');
  }
  const labels = plan.stages.map((s) => normalized(s.label));
  const dup = labels.filter((l, i) => labels.indexOf(l) !== i);
  if (dup.length > 0) {
    violations.push(`label vòng bị trùng: ${[...new Set(dup)].join(', ')}`);
  }
  return violations;
}

/**
 * Chiến lược phỏng vấn (ADR-163): "không bịa" chặn ở —
 * (1) cấm URL toàn bộ playbook (LLM không biết link/tài liệu thật của công ty);
 * (2) cấm ngày tuyệt đối ở timelineHint — khung thời gian thật do user tự đặt
 * vào lịch ứng tuyển (như interviewPlanViolations; STAR được phép nhắc năm trải
 * nghiệm nên chỉ chặn ở đúng trường timeline);
 * (3) evidenceSkills mỗi USP phải khớp kỹ năng THẬT của ứng viên (profile ∪
 * matched) — USP là lời user sẽ NÓI THEO khi phỏng vấn, bịa ở đây nguy hiểm hơn
 * bịa trong CV; kỹ năng thiếu chỉ được xuất hiện ở winStrategy/prep;
 * (4) toàn playbook phải có ít nhất 1 câu trap (schema đã bắt buộc tip cho trap);
 * (5) label vòng không trùng — stages dùng seed application_steps.
 * Số liệu minh họa trong STAR là chủ đích (artifact luyện tập có ghi chú thay
 * số thật) — không phải content CV, ngoài phạm vi ADR-005.
 */
export function interviewCoachViolations(prep: InterviewCoachPrep, allowedSkills: string[]): string[] {
  const violations: string[] = [];
  const stageTexts = prep.stages.flatMap((s) => [
    s.label,
    s.goal,
    s.winStrategy,
    ...s.prep,
    ...s.questions.flatMap((q) => [q.question, q.star.situation, q.star.task, q.star.action, q.star.result, q.tip ?? '']),
  ]);
  const allTexts = [
    prep.processOverview,
    prep.blueprint.hiringManagerProfile,
    ...prep.blueprint.valueProps.flatMap((v) => [v.label, v.detail, ...v.evidenceSkills]),
    ...stageTexts,
    ...prep.reverseQuestions.flatMap((r) => [r.question, r.why]),
  ];
  if (/https?:\/\/|www\./i.test(allTexts.join('\n'))) {
    violations.push('chứa URL — không được tự sinh đường dẫn');
  }
  const timelines = prep.stages.map((s) => s.timelineHint).join('\n');
  if (/\b\d{1,2}[/-]\d{1,2}([/-]\d{2,4})?\b/.test(timelines) || /\b\d{4}-\d{2}-\d{2}\b/.test(timelines)) {
    violations.push('timelineHint chứa ngày tuyệt đối — thời gian chỉ được dạng tương đối');
  }
  const outside = [
    ...new Set(
      prep.blueprint.valueProps.flatMap((v) => v.evidenceSkills.filter((skill) => !skillKnown(skill, allowedSkills)))
    ),
  ];
  if (outside.length > 0) {
    violations.push(`evidenceSkills chứa kỹ năng ứng viên không có: ${outside.join(', ')}`);
  }
  if (!prep.stages.some((s) => s.questions.some((q) => q.kind === 'trap'))) {
    violations.push('thiếu câu hỏi bẫy — playbook phải có ít nhất 1 câu trap kèm cách hóa giải');
  }
  const labels = prep.stages.map((s) => normalized(s.label));
  const dup = labels.filter((l, i) => labels.indexOf(l) !== i);
  if (dup.length > 0) {
    violations.push(`label vòng bị trùng: ${[...new Set(dup)].join(', ')}`);
  }
  return violations;
}
