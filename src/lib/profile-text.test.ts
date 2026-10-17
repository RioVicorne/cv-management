import { describe, expect, it } from 'vitest';
import { cvProfileSchema } from '@/lib/schemas/profile';
import { profileToText } from './profile-text';

const fullProfile = cvProfileSchema.parse({
  fullName: 'Nguyễn Văn A',
  headline: 'Fullstack Developer',
  email: 'a@example.com',
  phone: '0912 345 678',
  dateOfBirth: '15/01/1999',
  location: 'Hà Nội',
  githubUrl: 'https://github.com/a',
  summary: '5 năm làm web.',
  skills: ['React', 'Node.js'],
  experiences: [
    {
      company: 'ABC',
      title: 'Dev',
      start: '03/2021',
      current: true,
      description: 'Làm web.',
      highlights: ['Giảm 30% latency'],
    },
  ],
  education: [{ school: 'ĐH Bách Khoa', degree: 'Kỹ sư', field: 'CNTT', start: '2017', end: '2021' }],
  projects: [{ name: 'Portfolio', description: 'Site cá nhân.', url: 'https://a.dev', tech: ['Astro'] }],
  certifications: [{ name: 'AWS SAA', issuer: 'AWS', year: '2023' }],
  languages: [{ name: 'Tiếng Anh', level: 'IELTS 7.0' }],
});

describe('profileToText', () => {
  it('ghép đủ các mục của profile thành văn bản', () => {
    const text = profileToText(fullProfile);
    expect(text).toContain('Nguyễn Văn A');
    expect(text).toContain('Fullstack Developer');
    expect(text).toContain('a@example.com');
    expect(text).toContain('15/01/1999');
    expect(text).toContain('TÓM TẮT');
    expect(text).toContain('- React');
    expect(text).toContain('- Dev @ ABC (03/2021 – nay)');
    expect(text).toContain('Giảm 30% latency');
    expect(text).toContain('HỌC VẤN');
    expect(text).toContain('DỰ ÁN');
    expect(text).toContain('CHỨNG CHỈ');
    expect(text).toContain('NGOẠI NGỮ');
  });

  it('không bao giờ trả chuỗi rỗng (raw_text là NOT NULL)', () => {
    const empty = cvProfileSchema.parse({});
    const text = profileToText(empty);
    expect(text.length).toBeGreaterThan(0);
    expect(text).toContain('(Chưa có tên)');
  });

  it('hiển thị khoảng thời gian đã kết thúc thay vì "nay"', () => {
    const ended = cvProfileSchema.parse({
      experiences: [{ company: 'XYZ', title: 'Intern', start: '2020', end: '2021', current: false }],
    });
    expect(profileToText(ended)).toContain('Intern @ XYZ (2020 – 2021)');
  });
});
