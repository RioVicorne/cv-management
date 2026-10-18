import { describe, expect, it } from 'vitest';
import { parseRoadmap, roadmapSchema } from './roadmap';
// Lưu ý: import relative (không alias `@/`) vì vitest.config chưa cấu hình alias —
// cùng lý do generate-roadmap.ts tự dùng import relative cho schemas.
import { buildRoadmapPrompt, type RoadmapInput } from '../llm/generate-roadmap';

const validStep = {
  order: 1,
  skill: 'AWS',
  priority: 'bat_buoc',
  title: 'Học AWS cơ bản',
  why: 'JD yêu cầu kinh nghiệm deploy lên AWS',
  resourceType: 'khoa_hoc',
  resourceHint: 'khóa AWS Cloud Practitioner trên Udemy',
  estimatedHours: 20,
};

describe('roadmapSchema', () => {
  it('steps rỗng vẫn hợp lệ (đủ kỹ năng / chưa sinh lộ trình)', () => {
    const roadmap = roadmapSchema.parse({
      summary: 'Bạn đã đủ kỹ năng yêu cầu',
      totalHours: 0,
      steps: [],
    });
    expect(roadmap.summary).toBe('Bạn đã đủ kỹ năng yêu cầu');
    expect(roadmap.steps).toEqual([]);
    expect(roadmap.totalHours).toBe(0);
  });

  it('nhận các giá trị enum priority và resourceType hợp lệ', () => {
    const roadmap = roadmapSchema.parse({ steps: [validStep] });
    expect(roadmap.steps).toHaveLength(1);
    expect(roadmap.steps[0].priority).toBe('bat_buoc');
    expect(roadmap.steps[0].resourceType).toBe('khoa_hoc');
  });

  it('chấp nhận cả 5 resourceType', () => {
    for (const resourceType of ['khoa_hoc', 'tai_lieu', 'video', 'sach', 'thuc_hanh']) {
      const result = roadmapSchema.safeParse({ steps: [{ ...validStep, resourceType }] });
      expect(result.success).toBe(true);
    }
  });

  it('từ chối priority ngoài enum', () => {
    const result = roadmapSchema.safeParse({
      steps: [{ ...validStep, priority: 'khong_biet' }],
    });
    expect(result.success).toBe(false);
  });

  it('từ chối resourceType ngoài enum', () => {
    const result = roadmapSchema.safeParse({
      steps: [{ ...validStep, resourceType: 'mo_hang' }],
    });
    expect(result.success).toBe(false);
  });

  it('từ chối estimatedHours âm', () => {
    const result = roadmapSchema.safeParse({
      steps: [{ ...validStep, estimatedHours: -5 }],
    });
    expect(result.success).toBe(false);
  });

  it('từ chối resourceHint chứa URL (chống bịa — ADR-005)', () => {
    for (const hint of ['https://udemy.com/course/aws', 'xem www.example.com/hoc-aws', 'http://docs.aws.amazon.com']) {
      const result = roadmapSchema.safeParse({ steps: [{ ...validStep, resourceHint: hint }] });
      expect(result.success).toBe(false);
    }
  });

  it('resourceHint là từ khóa/tên tài nguyên thì hợp lệ', () => {
    for (const hint of ['khóa AWS Cloud Practitioner trên Udemy', 'tài liệu chính thức React docs']) {
      const result = roadmapSchema.safeParse({ steps: [{ ...validStep, resourceHint: hint }] });
      expect(result.success).toBe(true);
    }
  });

  it('coerce số trả dạng chuỗi từ LLM ("12" → 12)', () => {
    const roadmap = roadmapSchema.parse({
      steps: [{ ...validStep, estimatedHours: '12', order: '2' }],
    });
    expect(roadmap.steps[0].estimatedHours).toBe(12);
    expect(roadmap.steps[0].order).toBe(2);
  });
});

describe('parseRoadmap', () => {
  it('parse JSON hợp lệ', () => {
    const roadmap = parseRoadmap(JSON.stringify({ summary: 's', totalHours: 3, steps: [validStep] }));
    expect(roadmap?.steps[0].skill).toBe('AWS');
  });

  it('trả null cho JSON hỏng hoặc sai schema', () => {
    expect(parseRoadmap('not json')).toBeNull();
    expect(parseRoadmap('{"steps":[{"priority":"sai"}]}')).toBeNull();
  });
});

describe('buildRoadmapPrompt (hàm thuần, không gọi mạng)', () => {
  const input: RoadmapInput = {
    jobTitle: 'Full-stack Developer (freelance)',
    jobSkills: ['React', 'Node.js', 'PostgreSQL'],
    missingSkills: ['Docker', 'Kubernetes'],
    requiredSkills: ['React', 'Node.js', 'PostgreSQL'],
    profileSummary: 'Web developer 3 năm kinh nghiệm',
    profileSkills: ['React', 'Node.js'],
  };

  it('chứa tên vị trí (jobTitle)', () => {
    const prompt = buildRoadmapPrompt(input);
    expect(prompt).toContain('Full-stack Developer (freelance)');
  });

  it('chứa từng kỹ năng còn thiếu (missingSkills)', () => {
    const prompt = buildRoadmapPrompt(input);
    for (const skill of input.missingSkills) {
      expect(prompt).toContain(skill);
    }
  });

  it('TUYỆT ĐỐI không chứa URL (nguyên tắc không bịa — ADR-005)', () => {
    const prompt = buildRoadmapPrompt(input);
    expect(prompt).not.toMatch(/https?:\/\//);
    expect(prompt).not.toMatch(/www\./);
  });

  it('chứa ngữ cảnh profile để LLM xếp độ khó phù hợp', () => {
    const prompt = buildRoadmapPrompt(input);
    expect(prompt).toContain('Web developer 3 năm kinh nghiệm');
    expect(prompt).toContain('React');
  });
});
