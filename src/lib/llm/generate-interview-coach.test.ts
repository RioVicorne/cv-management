import { describe, expect, it } from 'vitest';
import { buildCoachPrompt, type InterviewCoachInput } from './generate-interview-coach';

// buildCoachPrompt thuần (không mạng) — kiểm input LLM nhận đủ ngữ cảnh quyết
// định nội dung playbook (ADR-163): JD + kỹ năng cho phép + các vòng đã ghi nhận.

const baseInput: InterviewCoachInput = {
  jobTitle: 'Software Engineer, AI Coding Tasks',
  company: 'Askable',
  jobSkills: ['LLM', 'Code Review'],
  jdExcerpt: 'Evaluate AI coding tasks… Process: 1) intro call 2) technical interview.',
  matchedSkills: ['TypeScript'],
  missingSkills: ['LLM fine-tuning'],
  score: 64,
  profileHeadline: 'Full-stack developer',
  profileSkills: ['React', 'Node.js', 'TypeScript'],
  existingStepLabels: [],
};

describe('buildCoachPrompt', () => {
  it('chứa đủ dữ liệu quyết định: vị trí, JD, điểm, kỹ năng có/thiếu', () => {
    const prompt = buildCoachPrompt(baseInput);
    expect(prompt).toContain('Software Engineer, AI Coding Tasks');
    expect(prompt).toContain('Askable');
    expect(prompt).toContain('Evaluate AI coding tasks');
    expect(prompt).toContain('64/100');
    expect(prompt).toContain('LLM fine-tuning');
    expect(prompt).toContain('Full-stack developer');
  });

  it('danh sách kỹ năng ĐÃ CÓ = matched ∪ profile (dedupe) — nguồn duy nhất cho evidenceSkills', () => {
    const prompt = buildCoachPrompt(baseInput);
    expect(prompt).toContain('TypeScript, React, Node.js');
    expect(prompt).toContain('nguồn DUY NHẤT cho evidenceSkills');
  });

  it('có vòng lộ trình sẵn → prompt ép stages dùng đúng label + thứ tự', () => {
    const prompt = buildCoachPrompt({ ...baseInput, existingStepLabels: ['Intro call', 'Technical interview', 'Offer'] });
    expect(prompt).toContain('Các vòng lộ trình đã ghi nhận');
    expect(prompt).toContain('Intro call → Technical interview → Offer');
  });

  it('chưa đối chiếu → ghi rõ "chưa đối chiếu" thay vì số điểm', () => {
    const prompt = buildCoachPrompt({ ...baseInput, score: null });
    expect(prompt).toContain('chưa đối chiếu');
    expect(prompt).not.toContain('/100');
  });

  it('công ty null → hiển thị "(không rõ)"', () => {
    const prompt = buildCoachPrompt({ ...baseInput, company: null });
    expect(prompt).toContain('(không rõ)');
  });
});
