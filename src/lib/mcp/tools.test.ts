import { afterEach, describe, expect, it, vi } from 'vitest';
import { createAuthDb } from '@/testing/d1';
import { MCP_TOOLS, type McpEnv } from './tools';
import { RUN_MATCH_SCOPE } from './tokens';

// run_match (ADR-064) — agent ngoài chạy ĐÚNG chuỗi /api/match: prefilter → LLM
// bulk tier → validate chống bịa (ADR-005) → upsert; rate limit riêng 5 lần/15 phút.

const USER = 'u-mcp-run';
const PROFILE = 'p-mcp-run';

const PROFILE_JSON = JSON.stringify({
  fullName: 'Trần Test',
  headline: 'Frontend Developer',
  summary: 'Làm web',
  skills: ['React', 'TypeScript'],
  experiences: [{ company: 'Acme', title: 'Frontend', start: '2020', current: true, description: 'Làm React', highlights: [] }],
});

function llmMatchResponse(): Response {
  return new Response(
    JSON.stringify({
      choices: [
        {
          message: {
            content: JSON.stringify({
              score: 80,
              matchedSkills: ['React'], // có trong profile ✓ (ADR-005)
              missingSkills: ['GraphQL'], // thấy trong JD ✓
              reasons: 'Ứng viên có React, thiếu GraphQL.',
            }),
          },
        },
      ],
    }),
    { status: 200 }
  );
}

async function setup(): Promise<McpEnv> {
  const db = createAuthDb();
  await db
    .prepare("INSERT INTO users (id, primary_auth_key, email, name, onboarded) VALUES (?, 'google:x', 'run@example.com', 'R', 1)")
    .bind(USER)
    .run();
  await db
    .prepare('INSERT INTO profiles (id, user_id, raw_text, structured_json) VALUES (?, ?, ?, ?)')
    .bind(PROFILE, USER, 'raw', PROFILE_JSON)
    .run();
  await db.prepare('UPDATE users SET active_profile_id = ? WHERE id = ?').bind(PROFILE, USER).run();
  await db
    .prepare(
      "INSERT INTO jobs (id, source, external_id, title, url, description, skills_json) VALUES ('j-1', 'remoteok', 'j-1', 'Frontend React Developer', 'https://example.com/1', 'Mô tả cần GraphQL và React nâng cao.', '[\"react\",\"graphql\"]')"
    )
    .run();
  return { DB: db, MCP_ENABLED: 'true', BULK_LLM_BASE_URL: 'https://llm.test/v1', BULK_LLM_API_KEY: 'test-key', BULK_LLM_MODEL: 'test-model' };
}

function runMatchTool(env: McpEnv) {
  const tool = MCP_TOOLS.find((t) => t.name === 'run_match')!;
  return tool.run(
    { env, auth: { tokenId: 't1', userId: USER, scopes: new Set([RUN_MATCH_SCOPE]) } },
    {}
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('run_match (ADR-064)', () => {
  it('chạy đủ chuỗi prefilter → LLM → upsert, ghi match vào D1', async () => {
    const env = await setup();
    const fetchMock = vi.fn().mockResolvedValue(llmMatchResponse());
    vi.stubGlobal('fetch', fetchMock);

    const result = (await runMatchTool(env)) as { processed: number; updated: number; failed: number };
    expect(result.processed).toBe(1);
    expect(result.updated).toBe(1);
    expect(result.failed).toBe(0);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    const row = await env.DB
      .prepare('SELECT score, matched_skills_json FROM matches WHERE profile_id = ? AND job_id = ?')
      .bind(PROFILE, 'j-1')
      .first<{ score: number; matched_skills_json: string }>();
    expect(row?.score).toBe(80);
    expect(row?.matched_skills_json).toContain('React');
  });

  it('chạy lại lần 2 tái dùng match tươi (TTL ADR-054) — không gọi LLM thêm', async () => {
    const env = await setup();
    const fetchMock = vi.fn().mockResolvedValue(llmMatchResponse());
    vi.stubGlobal('fetch', fetchMock);

    await runMatchTool(env);
    const second = (await runMatchTool(env)) as { processed: number; updated: number; skipped: number };
    expect(second.updated).toBe(0);
    expect(second.skipped).toBe(1);
    expect(fetchMock).toHaveBeenCalledTimes(1); // đúng 1 call LLM cho cả 2 lần chạy
  });

  it('đúng 3 lần/15 phút (bucket chung llm-match với web) — lần thứ 4 báo rate_limited', async () => {
    const env = await setup();
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(llmMatchResponse()));

    for (let i = 0; i < 3; i++) {
      await runMatchTool(env); // lần 2–3 tái dùng TTL, nhưng vẫn đếm bucket rate limit
    }
    await expect(runMatchTool(env)).rejects.toMatchObject({ code: 'rate_limited' });
  });

  it('thiếu cấu hình LLM → job bị bỏ qua an toàn, báo failed (không sập run)', async () => {
    const env = await setup();
    delete (env as Partial<McpEnv>).BULK_LLM_BASE_URL;
    delete (env as Partial<McpEnv>).BULK_LLM_API_KEY;
    delete (env as Partial<McpEnv>).BULK_LLM_MODEL;

    // matchOneJob nuốt LlmError (batch không sập — FDD 3.2) → run báo failed=1
    const result = (await runMatchTool(env)) as { processed: number; updated: number; failed: number };
    expect(result.failed).toBe(1);
    expect(result.updated).toBe(0);
  });
});
