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
  careerIntelEnabled: boolean; // ADR-147 — Phase 1 Career Intelligence (contexts + evidence)
  marketEnabled: boolean; // ADR-147 — Phase 3
  compensationEnabled: boolean; // ADR-147 — Phase 4/5
  marketingPixelsEnabled: boolean; // ADR-190 — GA4/Meta/OpenAI Ads pixel, chỉ tải sau consent banner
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
    // ADR-134→148: mặc định OFF mọi env — lật từng env sau khi phase nghiệm thu
    // (rollback = set 'false' + redeploy, không cần revert code).
    careerIntelEnabled: boolVar(env.CAREER_INTEL_ENABLED, false),
    marketEnabled: boolVar(env.MARKET_ENABLED, false),
    compensationEnabled: boolVar(env.COMPENSATION_ENABLED, false),
    // ADR-190: marketing pixels — mặc định OFF; dù bật, ID rỗng/sai định dạng thì
    // MarketingPixels.astro tự no-op (không render banner lẫn script).
    marketingPixelsEnabled: boolVar(env.MARKETING_PIXELS_ENABLED, false),
  };
}
