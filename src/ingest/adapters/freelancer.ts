// Adapter Freelancer.com — API chính thức, OAuth2 client credentials (ADR-001).
// Docs: https://developers.freelancer.com — cần đăng ký app để có CLIENT_ID/SECRET.

import type { NormalizedJob } from '../types';
import { guessCategoryFromText } from '../category';

const TOKEN_URL = 'https://accounts.freelancer.com/oauth/2/token';
const SEARCH_URL = 'https://www.freelancer.com/api/projects/0.1/projects/search/';

interface CachedToken {
  token: string;
  expiresAt: number;
}
// cache trong phạm vi isolate của Worker
let tokenCache: CachedToken | null = null;

async function getToken(clientId: string, clientSecret: string): Promise<string> {
  if (tokenCache && tokenCache.expiresAt > Date.now() + 60_000) return tokenCache.token;

  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'client_credentials',
      client_id: clientId,
      client_secret: clientSecret,
    }),
  });
  if (!res.ok) {
    throw new Error(`Freelancer OAuth thất bại (HTTP ${res.status}) — kiểm tra FREELANCER_CLIENT_ID/SECRET`);
  }
  const data = (await res.json()) as { access_token?: string; expires_in?: number };
  if (!data.access_token) throw new Error('Freelancer OAuth không trả access_token');
  tokenCache = {
    token: data.access_token,
    expiresAt: Date.now() + (data.expires_in ?? 3600) * 1000,
  };
  return tokenCache.token;
}

interface FreelancerProject {
  id: number;
  title: string;
  description: string;
  budget?: { minimum?: number; maximum?: number; currency?: { code?: string } };
  jobs?: { name: string }[];
  submitdate?: number;
  location?: { name?: string } | null;
  local?: boolean;
}

interface SearchResponse {
  status?: string;
  result?: { projects?: FreelancerProject[] };
}

/** Tách mapping khỏi fetch để unit test được. */
export function mapProject(p: FreelancerProject): NormalizedJob {
  return {
    source: 'freelancer',
    externalId: String(p.id),
    title: p.title,
    // ADR-181: Freelancer.com là sàn gig — mọi project là freelance; category đoán
    // từ mảng jobs[] (category list của API) + title
    employmentType: 'freelance',
    category: guessCategoryFromText(`${(p.jobs ?? []).map((j) => j.name).join(' ')} ${p.title}`),
    url: `https://www.freelancer.com/projects/${p.id}.html`,
    description: p.description ?? '', // raw — normalize chuyển markdown-lite (ADR-052)
    skills: (p.jobs ?? []).map((j) => j.name).filter(Boolean),
    budgetMin: p.budget?.minimum,
    budgetMax: p.budget?.maximum,
    currency: p.budget?.currency?.code,
    location: p.location?.name,
    remote: true, // freelancer.com mặc định là việc remote
    postedAt: p.submitdate ? new Date(p.submitdate * 1000).toISOString() : undefined,
  };
}

export async function fetchFreelancerJobs(env: CloudflareEnv, limit = 50): Promise<NormalizedJob[]> {
  if (!env.FREELANCER_CLIENT_ID || !env.FREELANCER_CLIENT_SECRET) {
    throw new Error('Chưa cấu hình FREELANCER_CLIENT_ID/FREELANCER_CLIENT_SECRET — bỏ qua nguồn này');
  }
  const token = await getToken(env.FREELANCER_CLIENT_ID, env.FREELANCER_CLIENT_SECRET);

  const params = new URLSearchParams({
    query: '',
    limit: String(Math.min(limit, 100)),
    compact: 'false',
  });
  const res = await fetch(`${SEARCH_URL}?${params}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (res.status === 429) throw new Error('Freelancer API rate-limited (429)');
  if (!res.ok) throw new Error(`Freelancer search thất bại (HTTP ${res.status})`);

  const data = (await res.json()) as SearchResponse;
  return (data.result?.projects ?? [])
    .filter((p) => p.title && p.description)
    .map(mapProject);
}
