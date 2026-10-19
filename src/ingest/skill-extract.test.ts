import { describe, expect, it } from 'vitest';
import { createAuthDb } from '@/testing/d1';
import { enrichJobSkills, extractSkillsFromText, MAX_JOB_SKILLS } from './skill-extract';
import { upsertJobs } from './normalize';
import type { NormalizedJob } from './types';

describe('extractSkillsFromText', () => {
  it('bóc nhiều kỹ năng từ JD prose và chuẩn hoá tên', () => {
    const jd = `We need a Senior Frontend Engineer. You will build features with React and TypeScript,
plus Node.js services backed by PostgreSQL. Experience with AWS and Docker is a plus.`;
    expect(extractSkillsFromText(jd)).toEqual(
      expect.arrayContaining(['TypeScript', 'React', 'Node.js', 'PostgreSQL', 'AWS', 'Docker'])
    );
  });

  it('không khớp con nằm trong từ khác (ranh giới từ)', () => {
    // "good" không ra Go, "javascript" không ra Java riêng, "html" không ra ml
    const out = extractSkillsFromText('A good company writing javascript and html templates.');
    expect(out).toContain('JavaScript');
    expect(out).toContain('HTML');
    expect(out).not.toContain('Go');
    expect(out).not.toContain('Java');
    expect(out).not.toContain('Machine Learning');
  });

  it('match C++ / C# / .NET kề dấu câu', () => {
    const out = extractSkillsFromText('Skills: C++, C#, .NET Core, ASP.NET MVC.');
    expect(out).toContain('C++');
    expect(out).toContain('C#');
    expect(out).toContain('.NET');
  });

  it('nhận alias dài và tiếng Việt', () => {
    expect(extractSkillsFromText('Yêu cầu: quản lý dự án, tiếng anh thành thạo.')).toEqual(
      expect.arrayContaining(['Project Management', 'English'])
    );
    expect(extractSkillsFromText('Experience with Kubernetes and k8s clusters.')).toContain('Kubernetes');
    expect(extractSkillsFromText('Build CI/CD pipelines with GitHub Actions.')).toEqual(
      expect.arrayContaining(['CI/CD', 'GitHub Actions'])
    );
  });

  it('text rỗng → mảng rỗng', () => {
    expect(extractSkillsFromText('')).toEqual([]);
  });
});

describe('enrichJobSkills', () => {
  it('giữ tag nguồn lên trước, append kỹ năng bóc từ JD', () => {
    const out = enrichJobSkills(
      ['exec', 'saas', 'golang'],
      'Go backend with GraphQL, Redis and Terraform. golang experience required.'
    );
    expect(out.slice(0, 3)).toEqual(['exec', 'saas', 'golang']);
    expect(out).toEqual(expect.arrayContaining(['GraphQL', 'Redis', 'Terraform']));
  });

  it('tag nguồn trùng alias từ điển thì không lặp tên chuẩn ("golang" ≠ thêm "Go")', () => {
    const out = enrichJobSkills(['golang'], 'golang golang');
    expect(out).toEqual(['golang']);
  });

  it('dedupe tag nguồn trùng nhau khác phông chữ', () => {
    const out = enrichJobSkills(['React', 'react', ' REACT '], 'nothing else here');
    expect(out).toEqual(['React']);
  });

  it('chặn wall-of-chips: tổng không vượt MAX_JOB_SKILLS', () => {
    const many = Array.from({ length: 40 }, (_, i) => `tag-${i}`);
    const jd = Array.from({ length: 60 }, (_, i) => `skillword${i}`).join(' ');
    const out = enrichJobSkills(many, jd);
    expect(out.length).toBeLessThanOrEqual(MAX_JOB_SKILLS);
  });
});

describe('upsertJobs — enrichment trong pipeline ingest', () => {
  it('lưu skills_json đã gộp tag nguồn + kỹ năng bóc từ description', async () => {
    const db = createAuthDb();
    const job: NormalizedJob = {
      source: 'remoteok',
      externalId: 'ro-1',
      title: 'Senior Full-stack Engineer',
      company: 'Acme',
      url: 'https://remoteok.com/remote-jobs/ro-1',
      description:
        '<p>Build with React and TypeScript on Next.js. Backend: Node.js + PostgreSQL on AWS. Docker, CI/CD required.</p>',
      skills: ['exec', 'saas', 'technical'],
      remote: true,
    };
    await upsertJobs(db, [job]);

    const row = await db
      .prepare('SELECT skills_json FROM jobs WHERE source = ? AND external_id = ?')
      .bind('remoteok', 'ro-1')
      .first<{ skills_json: string }>();
    const skills = JSON.parse(row!.skills_json) as string[];
    expect(skills).toEqual(
      expect.arrayContaining(['exec', 'saas', 'technical', 'React', 'TypeScript', 'Next.js', 'Node.js', 'PostgreSQL', 'AWS', 'Docker', 'CI/CD'])
    );
  });

  it('sync lại (upsert trùng) làm mới skills_json theo từ điển mới', async () => {
    const db = createAuthDb();
    const base: NormalizedJob = {
      source: 'remoteok',
      externalId: 'ro-2',
      title: 'Data Analyst',
      url: 'https://remoteok.com/remote-jobs/ro-2',
      description: 'Excel and SQL dashboards.',
      skills: [],
      remote: false,
    };
    await upsertJobs(db, [base]);
    await upsertJobs(db, [{ ...base, description: 'Excel, SQL and Python with Power BI.' }]);

    const row = await db
      .prepare('SELECT skills_json FROM jobs WHERE external_id = ?')
      .bind('ro-2')
      .first<{ skills_json: string }>();
    expect(JSON.parse(row!.skills_json)).toEqual(expect.arrayContaining(['Excel', 'SQL', 'Python', 'Power BI']));
  });
});
