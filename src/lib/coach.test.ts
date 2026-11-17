import { describe, expect, it } from 'vitest';
import { createAuthDb } from '@/testing/d1';
import {
  coachInputHash,
  getCoachByApplication,
  getFreshCoachPrep,
  parseCoachPrep,
  saveCoachPrep,
} from './coach';
import type { InterviewCoachPrep } from '@/lib/schemas/application';

// CODE-003 (audit run-4): service interview_coach — cache TTL 7 ngày theo
// input_hash, latest-wins cho GET, zod parse khi đọc lại (dữ liệu rác → null).

const USER = 'u-coach-1';

const PREP: InterviewCoachPrep = {
  processOverview: 'Quy trình 3 vòng: screen → kỹ thuật → VP',
  stages: [
    {
      label: 'Vòng kỹ thuật',
      timelineHint: 'tuần 2',
      goal: 'Chứng minh nền tảng React',
      winStrategy: 'Đi sâu hook + state',
      prep: ['Ôn hook', 'Làm 1 demo'],
      questions: [
        {
          question: 'useEffect chạy khi nào?',
          kind: 'technical',
          star: { situation: 'Dự án A', task: 'Tối ưu re-render', action: 'Memo hoá', result: 'Giảm 40%' },
          tip: null,
        },
      ],
    },
  ],
  blueprint: {
    hiringManagerProfile: 'Team lead thích practical',
    valueProps: [
      { label: 'React sâu', detail: '5 năm sản phẩm thật', evidenceSkills: ['React'] },
      { label: 'Teamwork', detail: 'Cross-team shipping', evidenceSkills: ['Communication'] },
      { label: 'Ownership', detail: 'Tự chủ end-to-end', evidenceSkills: ['Product'] },
    ],
  },
  reverseQuestions: [
    { question: 'Team code review thế nào?', why: 'Đo văn hoá chất lượng' },
    { question: '6 tháng tới team ưu tiên gì?', why: 'Khớp mục tiêu cá nhân' },
    { question: 'Ai thành công ở đây?', why: 'Hiểu kỳ vọng ngầm' },
  ],
};

async function seed(db: D1Database): Promise<string> {
  await db
    .prepare("INSERT INTO users (id, primary_auth_key, email, name, onboarded) VALUES (?, 'google:c1', ?, 'An', 1)")
    .bind(USER, `${USER}@example.com`)
    .run();
  await db.prepare("INSERT INTO board_columns (id, user_id, label, position) VALUES ('col-1', ?, 'Quan tâm', 0)").bind(USER).run();
  await db
    .prepare("INSERT INTO jobs (id, source, external_id, title, url, description) VALUES ('j-c1', 'remoteok', 'ext-c1', 'React dev', 'https://example.com/j', 'React')")
    .run();
  await db
    .prepare("INSERT INTO job_applications (id, user_id, job_id, column_id, position) VALUES ('app-1', ?, 'j-c1', 'col-1', 0)")
    .bind(USER)
    .run();
  return 'app-1';
}

describe('coach service', () => {
  it('coachInputHash: deterministic, thứ tự mảng skill không đổi hash', async () => {
    const base = {
      jobId: 'j-1',
      jdExcerpt: 'React node',
      score: 80,
      matchedSkills: ['React', 'CSS'],
      missingSkills: ['Go'],
      profileSkills: ['React', 'SQL'],
      profileHeadline: 'FE dev',
      stepLabels: ['Vòng 1'],
    };
    const a = await coachInputHash(base);
    const b = await coachInputHash({ ...base, matchedSkills: ['CSS', 'React'], profileSkills: ['SQL', 'React'] });
    expect(a).toBe(b);
    expect(a).not.toBe(await coachInputHash({ ...base, score: 81 }));
    expect(a).not.toBe(await coachInputHash({ ...base, stepLabels: ['Vòng 2'] }));
  });

  it('saveCoachPrep → getFreshCoachPrep khớp hash + TTL; sai hash / hết hạn → null', async () => {
    const db = createAuthDb();
    const appId = await seed(db);
    await saveCoachPrep(db, appId, USER, 'hash-1', PREP, 'gemini');

    const fresh = await getFreshCoachPrep(db, appId, 'hash-1');
    expect(fresh).not.toBeNull();
    expect(fresh!.prep.processOverview).toContain('3 vòng');
    expect(fresh!.provider).toBe('gemini');

    expect(await getFreshCoachPrep(db, appId, 'hash-khac')).toBeNull();

    await db.prepare("UPDATE interview_coach SET created_at = datetime('now', '-8 days')").run();
    expect(await getFreshCoachPrep(db, appId, 'hash-1')).toBeNull();
    expect(await getFreshCoachPrep(db, appId, 'hash-1', 30)).not.toBeNull();
  });

  it('getCoachByApplication: latest-wins bất kể hash/TTL; content rác → null', async () => {
    const db = createAuthDb();
    const appId = await seed(db);
    await saveCoachPrep(db, appId, USER, 'hash-1', PREP, 'gemini');
    await saveCoachPrep(db, appId, USER, 'hash-2', { ...PREP, processOverview: 'Bản mới' }, 'groq');
    // created_at chỉ đến giây — backdate bản cũ để latest-wins xác định
    await db.prepare("UPDATE interview_coach SET created_at = datetime('now', '-1 minute') WHERE llm_provider = 'gemini'").run();

    const latest = await getCoachByApplication(db, appId);
    expect(latest!.prep.processOverview).toBe('Bản mới');
    expect(latest!.provider).toBe('groq');

    await db.prepare("UPDATE interview_coach SET content_json = 'rác' WHERE llm_provider = 'groq'").run();
    // bản mới nhất hỏng schema → null (không tự rơi về bản cũ — caller quyết định regenerate)
    expect(await getCoachByApplication(db, appId)).toBeNull();
  });

  it('parseCoachPrep: JSON rác / sai schema → null', () => {
    expect(parseCoachPrep('not-json')).toBeNull();
    expect(parseCoachPrep(JSON.stringify({ processOverview: 'thiếu field' }))).toBeNull();
    expect(parseCoachPrep(JSON.stringify(PREP))).not.toBeNull();
  });
});
