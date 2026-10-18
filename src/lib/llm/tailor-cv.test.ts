import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildTailorPrompt, TAILOR_SYSTEM_PROMPT, tailorCvForJob } from './tailor-cv';
import type { CVProfile } from '@/lib/schemas/profile';

// Profile nguồn sự thật (đúng CVProfile sau khi qua cvProfileSchema — mọi trường có giá trị)
const PROFILE: CVProfile = {
  fullName: 'Nguyễn Văn A',
  headline: 'Fullstack Developer',
  email: 'a@example.com',
  phone: '0901234567',
  location: 'Hà Nội',
  website: 'https://a.example.com',
  summary: '5 năm phát triển web.',
  skills: ['React', 'Node.js', 'SQL'],
  experiences: [
    {
      company: 'ABC Tech',
      title: 'Web Developer',
      start: '2020-01',
      end: '2023-03',
      current: false,
      description: 'Phát triển nền tảng thương mại điện tử.',
      highlights: ['Giảm 30% thời gian tải trang'],
    },
  ],
  education: [
    { school: 'ĐH Bách Khoa Hà Nội', degree: 'Kỹ sư CNTT', field: 'CNTT', start: '2015', end: '2019' },
  ],
  projects: [
    { name: 'Shop Online', description: 'Ứng dụng bán hàng', url: 'https://shop.example.com', tech: ['React', 'Node.js'] },
  ],
  certifications: [{ name: 'AWS Solutions Architect', issuer: 'Amazon', year: '2023' }],
  languages: [{ name: 'Tiếng Anh', level: 'IELTS 6.5' }],
};

// JD yêu cầu kỹ năng profile KHÔNG có (React Native) — để kiểm tra hành vi chống bịa
const JOB = {
  title: 'React Native Developer',
  skills: ['React Native', 'TypeScript'],
  description: 'Xây dựng ứng dụng di động đa nền tảng bằng React Native cho khách hàng châu Âu.',
};

describe('buildTailorPrompt', () => {
  it('chứa tên job, skills của JD và fullName của profile', () => {
    const prompt = buildTailorPrompt(PROFILE, JOB);
    expect(prompt).toContain('React Native Developer');
    expect(prompt).toContain('React Native, TypeScript');
    expect(prompt).toContain('Nguyễn Văn A');
    // profile được nhúng dưới dạng JSON — nguồn sự thật duy nhất
    expect(prompt).toContain('"fullName"');
    expect(prompt).toContain('"highlights"');
  });

  it('chứa lời cấm bịa rõ ràng ngay trong user prompt', () => {
    const prompt = buildTailorPrompt(PROFILE, JOB);
    expect(prompt).toMatch(/KHÔNG bịa/);
    expect(prompt).toContain('nguồn sự thật');
  });

  it('cắt mô tả job quá dài để kiểm soát chi phí token', () => {
    const longJob = { ...JOB, description: 'x'.repeat(50_000) };
    const prompt = buildTailorPrompt(PROFILE, longJob);
    expect(prompt.length).toBeLessThan(60_000);
  });
});

describe('TAILOR_SYSTEM_PROMPT', () => {
  it('chốt quy tắc chống bịa: chỉ dùng profile, không thêm kỹ năng mới', () => {
    expect(TAILOR_SYSTEM_PROMPT).toMatch(/CHỈ/);
    expect(TAILOR_SYSTEM_PROMPT).toMatch(/KHÔNG bịa/);
    expect(TAILOR_SYSTEM_PROMPT).toContain('CÓ SẴN');
  });

  it('phân định rõ vai trò coreSkills vs gapNote (kỹ năng thiếu không nhét vào coreSkills)', () => {
    expect(TAILOR_SYSTEM_PROMPT).toContain('coreSkills');
    expect(TAILOR_SYSTEM_PROMPT).toContain('gapNote');
    expect(TAILOR_SYSTEM_PROMPT).toMatch(/DUY NHẤT/);
  });

  it('yêu cầu giữ ngôn ngữ CV gốc', () => {
    expect(TAILOR_SYSTEM_PROMPT).toMatch(/NGÔN NGỮ của CV gốc/);
  });
});

describe('tailorCvForJob', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('gọi LLM và trả CV đúng schema + provider phục vụ', async () => {
    const llmPayload = {
      contact: { fullName: 'Nguyễn Văn A', email: 'a@example.com' },
      headline: 'Web Developer định hướng React Native',
      summary: 'Nhấn mạnh kinh nghiệm React từ ABC Tech.',
      // chỉ gồm kỹ năng profile CÓ (TypeScript của JD bịa vào đây sẽ bị validate chặn)
      coreSkills: ['React', 'Node.js'],
      experiences: [
        {
          company: 'ABC Tech',
          title: 'Web Developer',
          period: '2020 – 2023',
          highlights: ['Giảm 30% thời gian tải trang'],
        },
      ],
      education: [],
      projects: [],
      certifications: [],
      languages: [],
      gapNote: 'JD cần React Native và TypeScript — profile chưa có, nên làm quen Expo.',
    };
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({ choices: [{ message: { content: JSON.stringify(llmPayload) } }] }),
        { status: 200 }
      )
    );
    vi.stubGlobal('fetch', fetchMock);

    // Chỉ có GEMINI_API_KEY: chưa cấu hình PREMIUM_LLM_* → tier premium fallback bulk (ADR-007)
    const { cv, provider } = await tailorCvForJob({ GEMINI_API_KEY: 'k' } as CloudflareEnv, {
      profile: PROFILE,
      job: JOB,
    });

    expect(cv.contact.fullName).toBe('Nguyễn Văn A');
    expect(cv.experiences[0].period).toBe('2020 – 2023');
    expect(cv.gapNote).toContain('React Native');
    expect(provider).toContain('gemini');

    // Request lên provider mang system prompt chống bịa + temperature 0.3
    const init = fetchMock.mock.calls[0]?.[1] as RequestInit;
    const body = JSON.parse(String(init.body)) as {
      temperature: number;
      messages: { role: string; content: string }[];
    };
    expect(body.temperature).toBe(0.3);
    expect(body.messages[0].content).toMatch(/KHÔNG bịa/);
    expect(body.messages[1].content).toContain('React Native Developer');
  });
});
