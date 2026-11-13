import { describe, expect, it } from 'vitest';
import {
  extractedProfileViolations,
  interviewCoachViolations,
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
import { interviewCoachSchema, type InterviewCoachPrep, type InterviewPlanStage } from '@/lib/schemas/application';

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

describe('interviewCoachViolations (ADR-163)', () => {
  const star = { situation: 'Dự án cũ chậm release', task: 'Phải cải thiện pipeline', action: 'Đưa CI/CD, chia nhỏ PR', result: 'Giảm thời gian merge ~40%' };
  const question = (kind: 'technical' | 'behavioral' | 'trap', tip: string | null = null) => ({
    question: 'Kể một lần bạn xử lý xung đột trong team',
    kind,
    star: { ...star }, // spread — tránh mutation test trước bẩn object chung
    tip,
  });

  const basePrep = (overrides: {
    stages?: Array<Partial<InterviewCoachPrep['stages'][number]> & { label: string }>;
    valueProps?: Array<Partial<InterviewCoachPrep['blueprint']['valueProps'][number]> & { label: string }>;
  } = {}) => ({
    processOverview: 'JD ghi rõ quy trình 2 vòng: phỏng vấn kỹ thuật và phỏng vấn văn hóa.',
    stages: overrides.stages?.length
      ? (overrides.stages as InterviewCoachPrep['stages'])
      : ([
          {
            label: 'Phỏng vấn kỹ thuật',
            timelineHint: 'Sau khi nộp hồ sơ ~3–7 ngày',
            goal: 'Kiểm tra nền tảng lập trình và kinh nghiệm thật',
            winStrategy: 'Chứng minh được quyết định kỹ thuật có số liệu đi kèm',
            prep: ['Ôn lại dự án gần nhất', 'Chuẩn bị 2 câu hỏi về hệ thống của họ'],
            questions: [question('trap', 'Đừng đổ lỗi — trả về quy trình và trách nhiệm chung')],
          },
        ] as InterviewCoachPrep['stages']),
    blueprint: {
      hiringManagerProfile: 'Cần người tự làm được và communicate tốt với client',
      valueProps: overrides.valueProps?.length
        ? (overrides.valueProps as InterviewCoachPrep['blueprint']['valueProps'])
        : ([
            { label: 'Full-stack sẵn có', detail: 'Làm được cả FE/BE', evidenceSkills: ['React', 'Node.js'] },
            { label: 'Chú ý chất lượng', detail: 'Có mindset test', evidenceSkills: [] },
            { label: 'Học nhanh', detail: 'Chuyển ngành nhanh', evidenceSkills: [] },
          ] as InterviewCoachPrep['blueprint']['valueProps']),
    },
    reverseQuestions: [
      { question: 'Team đang metric hóa chất lượng thế nào?', why: 'Cho thấy bạn nghĩ theo dữ liệu' },
      { question: 'Vị trí này mở vì lý do gì?', why: 'Hiểu kỳ vọng thật' },
      { question: '6 tháng tới thành công trông thế nào?', why: 'Thể hiện tư duy dài hạn' },
    ],
  }) as InterviewCoachPrep;

  const allowed = ['React', 'Node.js', 'TypeScript', 'Quản lý dự án'];

  it('playbook sạch → không vi phạm', () => {
    expect(interviewCoachViolations(basePrep(), allowed)).toEqual([]);
  });

  it('JD 2 vòng → giữ đúng 2 stage, không ép khung 4–6', () => {
    const prep = basePrep({
      stages: [
        { label: 'Intro call', timelineHint: 'T+1–3 ngày', goal: 'Screen nền tảng', winStrategy: 'Nói rõ động lực', prep: ['Chuẩn bị giới thiệu 1 phút'], questions: [question('behavioral')] },
        { label: 'Team interview', timelineHint: 'T+5–10 ngày', goal: 'Đo độ hợp tác', winStrategy: 'Kể story có context', prep: ['Ôn STAR', 'Chuẩn bị câu hỏi lại'], questions: [question('trap', 'Trung tính, có số liệu')] },
      ],
    });
    expect(prep.stages).toHaveLength(2);
    expect(interviewCoachViolations(prep, allowed)).toEqual([]);
  });

  it('STAR chứa số liệu minh họa (%, năm) → KHÔNG vi phạm (artifact luyện tập)', () => {
    expect(basePrep().stages[0].questions[0].star.result).toContain('40%');
    expect(interviewCoachViolations(basePrep(), allowed)).toEqual([]);
  });

  it('chứa URL (kể cả trong STAR) → vi phạm', () => {
    const prep = basePrep();
    prep.stages[0].questions[0].star.action = 'Xem tại https://meet.example';
    expect(interviewCoachViolations(prep, allowed)[0]).toContain('URL');
  });

  it('timelineHint chứa ngày tuyệt đối → vi phạm (như plan)', () => {
    const prep = basePrep({ stages: [{ label: 'Vòng test', timelineHint: 'Ngày 15/10', goal: 'Test', winStrategy: 'Làm cẩn thận', prep: ['Ôn', 'Ngủ đủ'], questions: [question('trap', 'Bình tĩnh')] }] });
    expect(interviewCoachViolations(prep, allowed).some((v) => v.includes('tuyệt đối'))).toBe(true);
  });

  it('evidenceSkills kỹ năng ứng viên không có → vi phạm', () => {
    const prep = basePrep({
      valueProps: [{ label: 'DevOps', detail: 'Có sẵn chứng chỉ', evidenceSkills: ['Kubernetes'] }],
    });
    expect(interviewCoachViolations(prep, allowed)[0]).toContain('Kubernetes');
  });

  it('thiếu câu trap → vi phạm', () => {
    const prep = basePrep({ stages: [{ label: 'Vòng duy nhất', timelineHint: 'T+3 ngày', goal: 'Đo tổng quan', winStrategy: 'Tự tin, có số liệu', prep: ['Ôn dự án', 'Chuẩn bị câu hỏi'], questions: [question('technical')] }] });
    expect(interviewCoachViolations(prep, allowed).some((v) => v.includes('trap'))).toBe(true);
  });

  it('label vòng trùng → vi phạm (stages dùng seed application_steps)', () => {
    const prep = basePrep({ stages: [
      { label: 'Phỏng vấn', timelineHint: 'T+2 ngày', goal: 'A', winStrategy: 'B', prep: ['X', 'Y'], questions: [question('trap', 'ok')] },
      { label: 'phỏng vấn', timelineHint: 'T+4 ngày', goal: 'C', winStrategy: 'D', prep: ['Z', 'W'], questions: [question('technical')] },
    ] });
    expect(interviewCoachViolations(prep, allowed).some((v) => v.includes('trùng'))).toBe(true);
  });

  it('schema: câu trap thiếu tip → parse fail (chặn ở schema, không tới hook)', () => {
    const prep: any = basePrep();
    prep.stages[0].questions = [{ ...question('trap'), tip: null }];
    expect(interviewCoachSchema.safeParse(prep).success).toBe(false);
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

  it('JD ghi "postgres", model chuẩn hóa "PostgreSQL" → KHÔNG vi phạm (khớp từ 2 chiều, ADR-222)', () => {
    const yunoJob = {
      title: 'Technical Account Manager',
      skills: ['postgres', 'python', 'node'],
      description: 'Remote Brazil full time. Giới thiệu công ty và vai trò dài.',
    };
    const result: MatchResult = {
      ...baseMatch,
      skillLevelGaps: [{ skill: 'PostgreSQL', requiredLevel: 'advanced', currentLevel: 'intermediate' }],
    };
    expect(matchResultViolationsWithJob(result, profile, yunoJob)).toEqual([]);
  });

  it('missingSkills mượn cách gọi khác JD ("node" JD ≈ "Node.js" model) → KHÔNG vi phạm', () => {
    const jdJob = { title: 'Backend', skills: ['node', 'sql'], description: 'Cần Node và SQL.' };
    const result: MatchResult = { ...baseMatch, missingSkills: ['Node.js'] };
    expect(matchResultViolationsWithJob(result, profile, jdJob)).toEqual([]);
  });
});
