import type { APIRoute } from 'astro';
import { getEnv } from '@/lib/env';
import { apiError } from '@/lib/api';
import { searchOccupations } from '@/lib/careers';

// ADR-134/135 (Phase 1): catalog taxonomy public-chung — chỉ node active,
// KHÔNG trả rubric/weights (ADR-144). Không cần session.
export const GET: APIRoute = async ({ locals, url }) => {
  const env = getEnv(locals);
  const kind = url.searchParams.get('kind') ?? undefined;
  if (kind && !['industry', 'family', 'occupation', 'specialization'].includes(kind)) {
    return apiError(400, 'invalid_kind', 'kind phải là industry | family | occupation | specialization.');
  }
  const nodes = await searchOccupations(env.DB, {
    q: url.searchParams.get('q') ?? undefined,
    kind,
    parentId: url.searchParams.get('parentId') ?? undefined,
    limit: Number(url.searchParams.get('limit') ?? 20),
    offset: Number(url.searchParams.get('offset') ?? 0),
  });
  return Response.json({
    items: nodes.map((n) => ({
      id: n.id,
      kind: n.kind,
      code: n.code,
      name: n.name,
      nameVi: n.nameVi,
      parentId: n.parentId,
      defaultTrackId: n.defaultTrackId,
    })),
  });
};
