import type { APIRoute } from 'astro';
import { getEnv } from '@/lib/env';
import { apiError } from '@/lib/api';
import { getOccupationDetail } from '@/lib/careers';

// ADR-134/135: chi tiết node occupation — skills + framework tóm tắt công khai
// (tên dimension + mô tả; KHÔNG weights/rubric — ADR-144).
export const GET: APIRoute = async ({ locals, params }) => {
  const env = getEnv(locals);
  const detail = await getOccupationDetail(env.DB, params.id!);
  if (!detail) return apiError(404, 'not_found', 'Không tìm thấy nghề nghiệp.');
  return Response.json({
    node: { id: detail.node.id, kind: detail.node.kind, code: detail.node.code, name: detail.node.name, nameVi: detail.node.nameVi },
    parent: detail.parent ? { id: detail.parent.id, code: detail.parent.code, name: detail.parent.name } : null,
    specializations: detail.specializations.map((s) => ({ id: s.id, code: s.code, name: s.name, nameVi: s.nameVi })),
    skills: detail.skills,
    framework: detail.framework,
  });
};
