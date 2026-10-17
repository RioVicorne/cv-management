import { describe, expect, it } from 'vitest';
import { tailoredCvSchema } from './tailored';

// Mẫu CV tailored hợp lệ — đúng cấu trúc schema (FDD 5.1)
const VALID_CV = {
  contact: {
    fullName: 'Nguyễn Văn A',
    email: 'a@example.com',
    phone: '0901234567',
    location: 'Hà Nội',
    website: 'https://a.example.com',
  },
  headline: 'Frontend Developer định hướng dự án React Native',
  summary: '5 năm phát triển web bằng React, nhấn mạnh kinh nghiệm app đa nền tảng.',
  coreSkills: ['React', 'TypeScript', 'Node.js'],
  experiences: [
    {
      company: 'ABC Tech',
      title: 'Web Developer',
      period: '2020 – 2023',
      highlights: ['Giảm 30% thời gian tải trang'],
    },
  ],
  education: [{ school: 'ĐH Bách Khoa Hà Nội', degree: 'Kỹ sư CNTT', period: '2015 – 2019' }],
  projects: [{ name: 'Shop Online', description: 'Ứng dụng bán hàng', tech: ['React', 'Node.js'] }],
  certifications: [{ name: 'AWS Solutions Architect', issuer: 'Amazon', year: '2023' }],
  languages: [{ name: 'Tiếng Anh', level: 'IELTS 6.5' }],
  gapNote: 'JD cần React Native mà profile chưa có — nên làm quen Expo trước khi ứng tuyển.',
};

describe('tailoredCvSchema', () => {
  it('chấp nhận CV tailored đầy đủ', () => {
    const cv = tailoredCvSchema.parse(VALID_CV);
    expect(cv.contact.fullName).toBe('Nguyễn Văn A');
    expect(cv.contact.email).toBe('a@example.com');
    expect(cv.experiences[0].period).toBe('2020 – 2023');
    expect(cv.experiences[0].highlights).toEqual(['Giảm 30% thời gian tải trang']);
    expect(cv.projects[0].tech).toContain('React');
    expect(cv.gapNote).toContain('React Native');
  });

  it('gapNote là tùy chọn — không có vẫn parse được', () => {
    const withoutGap: Record<string, unknown> = { ...VALID_CV };
    delete withoutGap.gapNote;
    const cv = tailoredCvSchema.parse(withoutGap);
    expect(cv.gapNote).toBeUndefined();
  });

  it('liên hệ chỉ cần fullName — các trường khác tùy chọn', () => {
    const cv = tailoredCvSchema.parse({
      ...VALID_CV,
      contact: { fullName: 'Trần Thị B' },
    });
    expect(cv.contact.fullName).toBe('Trần Thị B');
    expect(cv.contact.email).toBeUndefined();
    expect(cv.contact.phone).toBeUndefined();
  });

  it('mục danh sách LLM bỏ qua được điền rỗng thay vì hỏng', () => {
    const cv = tailoredCvSchema.parse({
      contact: { fullName: 'Nguyễn Văn A' },
      headline: 'h',
      summary: 's',
      coreSkills: [],
    });
    expect(cv.experiences).toEqual([]);
    expect(cv.education).toEqual([]);
    expect(cv.projects).toEqual([]);
    expect(cv.certifications).toEqual([]);
    expect(cv.languages).toEqual([]);
  });

  it('từ chối cấu trúc sai: coreSkills không phải mảng', () => {
    const result = tailoredCvSchema.safeParse({ ...VALID_CV, coreSkills: 'React' });
    expect(result.success).toBe(false);
  });

  it('từ chối khi thiếu contact (không có fullName)', () => {
    const result = tailoredCvSchema.safeParse({ ...VALID_CV, contact: { email: 'a@b.c' } });
    expect(result.success).toBe(false);
  });

  it('từ chối khi experience sai kiểu (highlights không phải mảng)', () => {
    const result = tailoredCvSchema.safeParse({
      ...VALID_CV,
      experiences: [{ company: 'ABC', title: 'Dev', period: '2020', highlights: 'Giảm 30%' }],
    });
    expect(result.success).toBe(false);
  });
});
