import { describe, expect, it } from 'vitest';
import { cvProfileSchema, parseCVProfile } from './profile';

describe('cvProfileSchema', () => {
  it('điền mặc định cho các trường thiếu', () => {
    const profile = cvProfileSchema.parse({});
    expect(profile.fullName).toBe('');
    expect(profile.skills).toEqual([]);
    expect(profile.experiences).toEqual([]);
  });

  it('chấp nhận profile đầy đủ', () => {
    const profile = cvProfileSchema.parse({
      fullName: 'Nguyễn Văn A',
      skills: ['React', 'Node.js'],
      experiences: [{ company: 'ABC', title: 'Dev', highlights: ['Giảm 30% latency'] }],
    });
    expect(profile.experiences[0].current).toBe(false);
    expect(profile.experiences[0].highlights).toHaveLength(1);
  });

  it('chấp nhận trường mới từ onboarding (ADR-015), dữ liệu cũ thiếu vẫn parse ok', () => {
    const profile = cvProfileSchema.parse({
      fullName: 'A',
      dateOfBirth: '15/01/1999',
      githubUrl: 'https://github.com/a',
    });
    expect(profile.dateOfBirth).toBe('15/01/1999');
    expect(profile.githubUrl).toBe('https://github.com/a');

    expect(cvProfileSchema.parse({ fullName: 'B' }).dateOfBirth).toBeUndefined();
    expect(cvProfileSchema.parse({ fullName: 'B' }).githubUrl).toBeUndefined();
  });
});

describe('parseCVProfile', () => {
  it('parse JSON hợp lệ', () => {
    const p = parseCVProfile('{"fullName":"A","skills":["SQL"]}');
    expect(p?.skills).toEqual(['SQL']);
  });

  it('trả null cho JSON hỏng hoặc sai kiểu', () => {
    expect(parseCVProfile('not json')).toBeNull();
    expect(parseCVProfile('{"skills":"khong-phai-mang"}')).toBeNull();
  });
});
