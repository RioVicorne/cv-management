// Feature flag env-level (ADR-053 mục 8) — đọc từ wrangler vars qua getEnv(locals).
// Không per-user: bật/tắt theo môi trường deploy. Giá trị: 'true'/'1' bật,
// 'false'/'0' tắt, thiếu hoặc rác → mặc định. Mặc định an toàn hướng production:
// wallet bật (đã ship từ ADR-041), 4 phase sau tắt cho đến khi nhánh của chúng
// được merge và flag được lật ở env tương ứng.

export interface FeatureFlags {
  walletEnabled: boolean;
  roleMatchEnabled: boolean;
  gapRoadmapEnabled: boolean;
  mcpEnabled: boolean;
  multiApplyEnabled: boolean;
}

function boolVar(value: string | undefined, fallback: boolean): boolean {
  if (typeof value !== 'string') return fallback;
  const v = value.trim().toLowerCase();
  if (v === 'true' || v === '1') return true;
  if (v === 'false' || v === '0') return false;
  return fallback;
}

export function getFeatureFlags(env: CloudflareEnv): FeatureFlags {
  return {
    walletEnabled: boolVar(env.WALLET_ENABLED, true),
    roleMatchEnabled: boolVar(env.ROLE_MATCH_ENABLED, false),
    gapRoadmapEnabled: boolVar(env.GAP_ROADMAP_ENABLED, false),
    mcpEnabled: boolVar(env.MCP_ENABLED, false),
    multiApplyEnabled: boolVar(env.MULTI_APPLY_ENABLED, false),
  };
}
