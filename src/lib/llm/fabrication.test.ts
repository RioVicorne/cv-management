import { describe, expect, it } from 'vitest';
import {
  extractedProfileViolations,
  interviewPlanViolations,
  matchResultViolations,
  matchResultViolationsWithJob,
  roadmapViolations,
  tailoredCvViolations,
} from './fabrication';
import type { CVProfile } from '@/lib/schemas/profile';
import type { MatchResult } from '@/lib/schemas/match';
import type { Roadmap } from '@/lib/schemas/roadmap';
import type { TailoredCV } from '@/lib/schemas/tailored';
import type { InterviewPlanStage } from '@/lib/schemas/application';

const profile: CVProfile = {
  fullName: 'An Nguyen',
  headline: '',
  summary: '',
  skills: ['React', 'Node.js', 'TypeScript', 'Quản lý dự án'],
  experiences: [],
  education: [],
  projects: [],
  certifications: [],
  languages: [],
};

const baseMatch: MatchResult = { score: 70, matchedSkills: [], missingSkills: [], reasons: 'ok' };
const baseCv = {
  contact: { fullName: 'An Nguyen' },
  headline: 'h',
  summary: 's',
  coreSkills: [],
  experiences: [],
  education: [],
  projects: [],
  certifications: [],
  languages: [],
} as TailoredCV;

describe('matchResultViolations', () => {
  it('matchedSkills rỗng → không vi phạm', () => {
    expect(matchResultViolations(baseMatch, profile)).toEqual([]);
  });

  it('nhận kỹ năng profile verbatim và không phân biệt hoa/thường', () => {
    expect(matchResultViolations({ ...baseMatch, matchedSkills: ['react', 'NODE.JS'] }, profile)).toEqual([]);
  });

  it('nhận cách gọi của JD khớp mờ với profile (React.js ≈ React)', () => {
    expect(matchResultViolations({ ...baseMatch, matchedSkills: ['React.js', 'TypeScript '] }, profile)).toEqual([]);
  });

  it('kỹ năng profile không có → vi phạm', () => {
    const violations = matchResultViolations({ ...baseMatch, matchedSkills: ['Kubernetes'] }, profile);
    expect(violations).toHaveLength(1);
    expect(violations[0]).toContain('Kubernetes');
  });

  it('profile không có kỹ năng nào → mọi kỹ năng tuyên bố đều vi phạm', () => {
    const empty = { ...profile, skills: [] };
    const violations = matchResultViolations({ ...baseMatch, matchedSkills: ['React'] }, empty);
    expect(violations).toHaveLength(1);
  });
});

describe('tailoredCvViolations', () => {
  it('coreSkills ⊆ profile.skills → không vi phạm', () => {
    expect(tailoredCvViolations({ ...baseCv, coreSkills: ['React', 'TypeScript'] }, profile)).toEqual([]);
  });

  it('coreSkills nhét kỹ năng profile không có → vi phạm (kỹ năng thiếu chỉ được ở gapNote)', () => {
    const violations = tailoredCvViolations({ ...baseCv, coreSkills: ['React', 'Docker'] }, profile);
    expect(violations).toHaveLength(1);
    expect(violations[0]).toContain('Docker');
  });

  it('gapNote chứa gì cũng không thuộc phạm vi check này', () => {
    const cv = { ...baseCv, gapNote: 'Bạn chưa có Docker và Kubernetes' };
    expect(tailoredCvViolations(cv, profile)).toEqual([]);
  });

  it('experiences: cặp công ty+chức danh có trong profile → không vi phạm (khớp mờ FPT ≈ FPT Software)', () => {
    const rich: CVProfile = {
      ...profile,
      experiences: [{ company: 'FPT Software', title: 'Senior Dev', start: '2020', current: true, description: '', highlights: [] }],
    };
    const cv = {
      ...baseCv,
      experiences: [{ company: 'FPT', title: 'senior dev', period: '2020 → nay', highlights: [] }],
    } as TailoredCV;
    expect(tailoredCvViolations(cv, rich)).toEqual([]);
  });

  it('experiences bịa công ty hoặc chức danh → vi phạm', () => {
    const rich: CVProfile = {
      ...profile,
      experiences: [{ company: 'FPT', title: 'Dev', start: '2020', current: true, description: '', highlights: [] }],
    };
    const cv = {
      ...baseCv,
      experiences: [{ company: 'Google', title: 'Dev', period: '', highlights: [] }],
    } as TailoredCV;
    const violations = tailoredCvViolations(cv, rich);
    expect(violations).toHaveLength(1);
    expect(violations[0]).toContain('Google');
  });

  it('projects/certifications bịa tên → vi phạm; tên thật → không', () => {
    const rich: CVProfile = {
      ...profile,
      projects: [{ name: 'App bán hàng', description: '', tech: [] }],
      certifications: [{ name: 'AWS SAA', issuer: 'Amazon', year: '2023' }],
    };
    const ok = {
      ...baseCv,
      projects: [{ name: 'app bán hàng', description: '', tech: [] }],
      certifications: [{ name: 'AWS SAA' }],
    } as TailoredCV;
    expect(tailoredCvViolations(ok, rich)).toEqual([]);

    const fabricated = {
      ...baseCv,
      projects: [{ name: 'Hệ thống ngân hàng', description: '', tech: [] }],
      certifications: [{ name: 'CKA' }],
    } as TailoredCV;
    const violations = tailoredCvViolations(fabricated, rich);
    expect(violations).toHaveLength(2);
    expect(violations[0]).toContain('Hệ thống ngân hàng');
    expect(violations[1]).toContain('CKA');
  });
});

describe('extractedProfileViolations — skill phải thấy trong CV gốc', () => {
  it('skill nằm trong text (kể cả khớp biến thể ReactJS ⊇ React) → không vi phạm', () => {
    const cv = { ...profile, skills: ['React', 'Node.js'] };
    expect(extractedProfileViolations(cv, 'Kinh nghiệm ReactJS và Node.js tại FPT')).toEqual([]);
  });

  it('skill không hề xuất hiện trong text → vi phạm', () => {
    const cv = { ...profile, skills: ['Kubernetes'] };
    const violations = extractedProfileViolations(cv, 'CV chỉ nói về React và bán hàng');
    expect(violations).toHaveLength(1);
    expect(violations[0]).toContain('Kubernetes');
  });

  it('không phân biệt hoa/thường và khoảng trắng', () => {
    const cv = { ...profile, skills: ['quản lý dự án'] };
    expect(extractedProfileViolations(cv, 'Vị trí QUẢN  LÝ   DỰ ÁN tại công ty X')).toEqual([]);
  });
});

describe('matchResultViolationsWithJob — missingSkills phải thấy trong JD', () => {
  const job = {
    title: 'Senior React Developer',
    skills: ['React', 'TypeScript'],
    description: 'Yêu cầu kinh nghiệm React, TypeScript và testing với Vitest.',
  };

  it('missingSkill nhắc trong JD (title/skills/description) → không vi phạm', () => {
    const result: MatchResult = { ...baseMatch, missingSkills: ['Vitest', 'typescript'] };
    expect(matchResultViolationsWithJob(result, profile, job)).toEqual([]);
  });

  it('missingSkill JD không hề nhắc tới → vi phạm', () => {
    const result: MatchResult = { ...baseMatch, missingSkills: ['Kubernetes'] };
    const violations = matchResultViolationsWithJob(result, profile, job);
    expect(violations).toHaveLength(1);
    expect(violations[0]).toContain('Kubernetes');
  });

  it('vẫn giữ check matchedSkills ⊆ profile như bản cũ', () => {
    const result: MatchResult = { ...baseMatch, matchedSkills: ['Kubernetes'] };
    const violations = matchResultViolationsWithJob(result, profile, job);
    expect(violations).toHaveLength(1);
    expect(violations[0]).toContain('matchedSkills');
  });
});

describe('roadmapViolations — bước học phải nhắm kỹ năng còn thiếu', () => {
  const roadmap: Roadmap = {
    summary: 'lộ trình',
    totalHours: 10,
    steps: [
      { order: 1, skill: 'Docker', priority: 'bat_buoc', title: 'Học Docker', why: '', resourceType: 'khoa_hoc', resourceHint: 'khóa Docker cơ bản', estimatedHours: 10 },
    ],
  };

  it('skill của bước nằm trong missingSkills (khớp mờ) → không vi phạm', () => {
    expect(roadmapViolations(roadmap, ['Docker', 'Kubernetes'])).toEqual([]);
    expect(roadmapViolations(roadmap, ['docker compose'])).toEqual([]);
  });

  it('bước học kỹ năng ngoài missingSkills → vi phạm (học lại thứ đã có)', () => {
    const violations = roadmapViolations(roadmap, ['Kubernetes']);
    expect(violations).toHaveLength(1);
    expect(violations[0]).toContain('Docker');
  });
});

describe('interviewPlanViolations', () => {
  const basePlan = (overrides: Partial<InterviewPlanStage>[] = []) => ({
    stages: [
      { label: 'Sàng lọc CV', focus: 'Xem hồ sơ khớp JD', prep: ['Rà soát JD'], timelineHint: 'Sau khi nộp ~3–7 ngày' },
      { label: 'Phỏng vấn kỹ thuật', focus: 'Hỏi sâu GraphQL, Node.js', prep: ['Ôn GraphQL schema'], timelineHint: 'Sau vòng sàng lọc ~5–10 ngày' },
      ...overrides,
    ] as InterviewPlanStage[],
  });

  it('plan sạch → không vi phạm', () => {
    expect(interviewPlanViolations(basePlan())).toEqual([]);
  });

  it('chứa URL → vi phạm', () => {
    const plan = basePlan([{ label: 'Vòng test', focus: 'Làm bài tại https://meet.example', prep: ['Chuẩn bị'], timelineHint: 'T+2 ngày' }]);
    expect(interviewPlanViolations(plan)[0]).toContain('URL');
  });

  it('chứa ngày tuyệt đối → vi phạm (LLM không biết lịch thật của công ty)', () => {
    const plan = basePlan([{ label: 'Vòng test', focus: 'Làm bài ngày 15/10', prep: ['Chuẩn bị'], timelineHint: 'T+2 ngày' }]);
    expect(interviewPlanViolations(plan).some((v) => v.includes('ngày tuyệt đối'))).toBe(true);
  });

  it('timelineHint dạng tương đối T+ được chấp nhận', () => {
    const plan = basePlan([{ label: 'Vòng test', focus: 'Làm bài test', prep: ['Ôn tập'], timelineHint: 'T+3–7 ngày sau nộp hồ sơ' }]);
    expect(interviewPlanViolations(plan)).toEqual([]);
  });

  it('label vòng trùng nhau → vi phạm', () => {
    const plan = basePlan([{ label: 'Phỏng vấn kỹ thuật', focus: 'Hỏi tiếp', prep: ['Ôn lại'], timelineHint: 'T+1 tuần' }]);
    expect(interviewPlanViolations(plan).some((v) => v.includes('trùng'))).toBe(true);
  });
});

describe('skillLevelGaps (ADR-148) — skill trong gap phải thấy trong JD', () => {
  const gapProfile: CVProfile = { ...profile, skills: ['TypeScript'] };
  const job = { title: 'Senior Frontend', skills: ['typescript', 'react'], description: 'Cần React nâng cao và TypeScript thành thạo.' };

  it('gap hợp lệ (JD nhắc tới skill) → không vi phạm', () => {
    const result: MatchResult = {
      ...baseMatch,
      levelCompat: 55,
      skillLevelGaps: [{ skill: 'React', requiredLevel: 'advanced', currentLevel: 'intermediate' }],
    };
    expect(matchResultViolationsWithJob(result, gapProfile, job)).toEqual([]);
  });

  it('gap bịa kỹ năng JD không nhắc → vi phạm', () => {
    const result: MatchResult = {
      ...baseMatch,
      skillLevelGaps: [{ skill: 'Kubernetes', requiredLevel: 'advanced', currentLevel: 'beginner' }],
    };
    const violations = matchResultViolationsWithJob(result, gapProfile, job);
    expect(violations.some((v) => v.includes('skillLevelGaps') && v.includes('Kubernetes'))).toBe(true);
  });
});
