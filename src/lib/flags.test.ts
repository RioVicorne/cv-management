import { describe, expect, it } from 'vitest';
import { getFeatureFlags } from './flags';
import { testEnv } from '@/testing/d1';

describe('getFeatureFlags — env-level (ADR-053 mục 8)', () => {
  it('mặc định: wallet bật (đã ship), 4 phase sau tắt + Career Intelligence tắt (ADR-147)', () => {
    const flags = getFeatureFlags(testEnv());
    expect(flags).toEqual({
      walletEnabled: true,
      roleMatchEnabled: false,
      gapRoadmapEnabled: false,
      mcpEnabled: false,
      multiApplyEnabled: false,
      careerIntelEnabled: false,
      marketEnabled: false,
      compensationEnabled: false,
      marketingPixelsEnabled: false, // ADR-190: mặc định tắt — bật qua MARKETING_PIXELS_ENABLED
    });
  });

  it("'true'/'1' bật, 'false'/'0' tắt, giá trị rác giữ mặc định", () => {
    const flags = getFeatureFlags(
      testEnv({
        WALLET_ENABLED: 'false',
        ROLE_MATCH_ENABLED: 'true',
        GAP_ROADMAP_ENABLED: '1',
        MCP_ENABLED: 'rác',
        MULTI_APPLY_ENABLED: '0',
        CAREER_INTEL_ENABLED: 'true',
        MARKET_ENABLED: 'junk',
        MARKETING_PIXELS_ENABLED: '1',
      })
    );
    expect(flags).toEqual({
      walletEnabled: false,
      roleMatchEnabled: true,
      gapRoadmapEnabled: true,
      mcpEnabled: false, // rác → mặc định false
      multiApplyEnabled: false,
      careerIntelEnabled: true,
      marketEnabled: false, // rác → mặc định false
      compensationEnabled: false,
      marketingPixelsEnabled: true,
    });
  });
});
