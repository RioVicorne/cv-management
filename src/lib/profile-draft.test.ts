import { describe, expect, it } from 'vitest';
import { cvProfileSchema, type CVProfile } from '@/lib/schemas/profile';
import { buildProfile, profileToDraft } from './profile-draft';

const fullProfile: CVProfile = cvProfileSchema.parse({
  fullName: 'Nguyễn Văn A',
  headline: 'Frontend Developer',
  email: 'a@example.com',
  phone: '0912 345 678',
  dateOfBirth: '15/01/1999',
  location: 'Hà Nội',
  githubUrl: 'https://github.com/a',
  website: 'https://a.dev',
  summary: 'Dev 5 năm kinh nghiệm.',
  skills: ['React', 'TypeScript', 'Node.js'],
  experiences: [
    {
      company: 'FPT Software',
      title: 'Frontend Developer',
      start: '03/2021',
      current: true,
      description: 'Phát triển web app.',
      highlights: ['Giảm 30% thời gian tải trang', 'Lead team 4 người'],
    },
  ],
  education: [{ school: 'ĐH Bách Khoa', degree: 'Kỹ sư', field: 'CNTT', start: '2017', end: '2021' }],
  projects: [{ name: 'E-commerce', description: 'Shop online.', url: 'https://github.com/a/shop', tech: ['React', 'Node.js'] }],
  certifications: [{ name: 'AWS SAA', issuer: 'Amazon', year: '2024' }],
  languages: [{ name: 'Tiếng Anh', level: 'IELTS 7.0' }],
});

describe('profileToDraft', () => {
  it('map ngược CVProfile thành chuỗi form (join ", " và "\\n")', () => {
    const draft = profileToDraft(fullProfile);
    expect(draft.skills).toBe('React, TypeScript, Node.js');
    expect(draft.experiences[0].highlights).toBe('Giảm 30% thời gian tải trang\nLead team 4 người');
    expect(draft.experiences[0].current).toBe(true);
    expect(draft.experiences[0].end).toBe('');
    expect(draft.projects[0].tech).toBe('React, Node.js');
    expect(draft.email).toBe('a@example.com');
  });

  it('không lỗi với profile rỗng (mọi trường optional undefined)', () => {
    const draft = profileToDraft(cvProfileSchema.parse({ fullName: 'B' }));
    expect(draft.fullName).toBe('B');
    expect(draft.skills).toBe('');
    expect(draft.experiences).toEqual([]);
    expect(draft.dateOfBirth).toBe('');
  });
});

describe('buildProfile(profileToDraft(x)) — round-trip', () => {
  it('giữ nguyên profile đã normalize', () => {
    expect(buildProfile(profileToDraft(fullProfile))).toEqual(fullProfile);
  });

  it('lọc mục trống và chuỗi rỗng → undefined như trước khi tách module', () => {
    const draft = profileToDraft(cvProfileSchema.parse({ fullName: '  C  ' }));
    draft.email = '  ';
    draft.experiences = [{ company: '', title: '', start: '', end: '', current: false, description: '', highlights: '' }];
    const profile = buildProfile(draft);
    expect(profile.fullName).toBe('C');
    expect(profile.email).toBeUndefined();
    expect(profile.experiences).toEqual([]);
  });

  it('current=true bỏ end, highlights tách theo dòng', () => {
    const draft = profileToDraft(fullProfile);
    draft.experiences[0].end = '08/2024'; // bị bỏ qua vì current=true
    const profile = buildProfile(draft);
    expect(profile.experiences[0].end).toBeUndefined();
    expect(profile.experiences[0].highlights).toEqual(['Giảm 30% thời gian tải trang', 'Lead team 4 người']);
  });
});
