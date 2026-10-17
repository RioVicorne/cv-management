import { describe, expect, it } from 'vitest';
import { scoreJob, tokenize } from './prefilter';

// Chỉ test hàm thuần scoreJob/tokenize — selectCandidateJobs đụng D1 nên không test ở đây.

const JOB = (overrides: Partial<{ title: string; skillsJson: string; description: string }> = {}) => ({
  title: 'React developer',
  skillsJson: '[]',
  description: '',
  ...overrides,
});

describe('scoreJob — overlap token', () => {
  it('overlap đầy đủ → 100', () => {
    expect(scoreJob(['React'], [], JOB({ description: 'We need a react developer asap.' }))).toBe(100);
  });

  it('không overlap gì → 0', () => {
    const score = scoreJob(
      ['Blockchain'],
      [],
      JOB({ title: 'Garden helper', description: 'Watering plants and soil care.' })
    );
    expect(score).toBe(0);
  });

  it('overlap một nửa → 50', () => {
    const score = scoreJob(
      ['React', 'Kubernetes'],
      [],
      JOB({ title: 'React developer', description: 'Frontend work with react.' })
    );
    expect(score).toBe(50);
  });

  it('case-insensitive: REACT khớp react', () => {
    expect(scoreJob(['REACT'], [], JOB({ description: 'We use React heavily.' }))).toBe(100);
  });

  it('profileKeywords (headline/summary) cũng được tính', () => {
    const score = scoreJob(
      [],
      ['Figma designer'],
      JOB({ title: 'UI/UX designer', skillsJson: '["Figma"]', description: 'Design screens in figma daily.' })
    );
    expect(score).toBe(100);
  });

  it('tiếng Việt có dấu vẫn tokenize được', () => {
    const score = scoreJob(
      [],
      ['Thiết kế giao diện'],
      JOB({ title: 'Thiết kế web', description: 'Cần người thiết kế giao diện web.' })
    );
    expect(score).toBe(100);
  });

  it('token giữ nguyên node.js / c++ (không vỡ thành token rời)', () => {
    const score = scoreJob(['Node.js'], [], JOB({ title: 'Backend Node.js engineer', description: 'Express APIs.' }));
    expect(score).toBe(100);
  });

  it('profile trống (không skills, không keywords) → 0, không chia cho 0', () => {
    expect(scoreJob([], [], JOB({ title: 'Anything', description: 'Anything at all' }))).toBe(0);
  });

  it('skills_json hỏng không làm nổ hàm', () => {
    expect(scoreJob(['React'], [], JOB({ skillsJson: 'khong-phai-json', description: 'react here' }))).toBe(100);
  });
});

describe('tokenize', () => {
  it('lowercase + tách theo ký tự không phải chữ/số', () => {
    expect(tokenize('Senior React Developer')).toEqual(['senior', 'react', 'developer']);
  });

  it('bỏ token quá ngắn và dấu câu ở rìa token', () => {
    expect(tokenize('C. A good dev.')).toEqual(['good', 'dev']);
  });
});
