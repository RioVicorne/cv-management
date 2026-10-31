import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { matchProfileToJobs } from './match-jobs';
import { resetProviderCooldowns } from './client';
import type { CVProfile } from '@/lib/schemas/profile';

// Regression (audit nghiệm thu P0a): nhánh THÀNH CÔNG của matchOneJob từng vứt
// attempts → llm_usage không bao giờ có dòng 'ok' dù match cập nhật thật
// (tái hiện: match updated=1 nhưng COUNT status='ok' = 0).

const ENV_GATEWAY = {
  BULK_LLM_BASE_URL: 'https://gateway.test/v1',
  BULK_LLM_API_KEY: 'gw-key',
  BULK_LLM_MODEL: 'alias-model',
} as CloudflareEnv;

const profile: CVProfile = {
  fullName: 'An Nguyen',
  headline: '',
  summary: '',
  skills: ['React', 'Node.js'],
  experiences: [],
  education: [],
  projects: [],
  certifications: [],
  languages: [],
};

function okResponse(model = 'gateway-actual-model') {
  return new Response(
    JSON.stringify({
      choices: [
        { message: { content: JSON.stringify({ score: 75, matchedSkills: [], missingSkills: ['Go'], reasons: 'Khớp một phần.' }) } },
      ],
      usage: { prompt_tokens: 1200, completion_tokens: 80 },
      model,
    }),
    { status: 200 }
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
});

beforeEach(() => {
  resetProviderCooldowns();
});

describe('matchProfileToJobs — usage telemetry (audit LLM)', () => {
  it('job thành công cũng phải trả attempt ok (token/model thật) cho llm_usage', async () => {
    const fetchMock = vi.fn().mockResolvedValue(okResponse());
    vi.stubGlobal('fetch', fetchMock);

    const { matches, failed, usage } = await matchProfileToJobs(ENV_GATEWAY, profile, [
      { id: 'j1', title: 'Dev', skills: ['Go'], description: 'Cần Go và kinh nghiệm hệ thống.' },
    ]);

    expect(matches).toHaveLength(1);
    expect(failed).toBe(0);
    expect(usage).toHaveLength(1);
    expect(usage[0]).toMatchObject({
      task: 'match',
      status: 'ok',
      tokensIn: 1200,
      tokensOut: 80,
      estimated: 0,
      // model THỰC TẾ từ response (Gateway có thể route khác alias yêu cầu)
      model: 'gateway-actual-model',
    });
  });

  it('job fail vẫn trả attempts của mọi provider đã thử', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ choices: [{ message: { content: '{"score":200}' } }] }), { status: 200 })
      )
    );

    const { matches, failed, usage } = await matchProfileToJobs(ENV_GATEWAY, profile, [
      { id: 'j1', title: 'Dev', skills: ['Go'], description: 'Cần Go.' },
    ]);

    expect(matches).toHaveLength(0);
    expect(failed).toBe(1);
    expect(usage.length).toBeGreaterThanOrEqual(1);
    expect(usage.every((a) => a.status !== 'ok')).toBe(true);
  });
});
