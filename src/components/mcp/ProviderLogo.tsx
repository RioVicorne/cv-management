// Logo nhà cung cấp MCP (ADR-110) — nguồn Simple Icons (giấy phép CC0, đóng
// gói qua dependency react-icons sẵn có, không phụ thuộc CDN runtime).
// OpenAI KHÔNG còn trên Simple Icons (bị gỡ theo yêu cầu pháp lý của OpenAI)
// và openai.com chặn tải asset tự động (403) → provider ChatGPT dùng monogram
// trung tính "GPT" — fallback trung thực, KHÔNG giả vờ là logo chính thức.
// Fallback chung cho id lạ: 3 chữ cái đầu, không mang tính thương hiệu.

import type { ReactNode } from 'react';
import { SiClaude, SiClaudecode, SiCursor, SiGooglegemini } from 'react-icons/si';

interface ProviderVisual {
  /** Node logo theo size px (Simple Icons). */
  node?: (size: number) => ReactNode;
  /** Monogram trung tính khi không có logo đáng tin cậy. */
  mono?: string;
  /** Tên cho screen reader (chỉ set khi là logo thật). */
  label: string;
}

const PROVIDER_VISUALS: Record<string, ProviderVisual> = {
  chatgpt: { mono: 'GPT', label: 'ChatGPT' },
  claude: { node: (s) => <SiClaude size={s} />, label: 'Claude' },
  'claude-code': { node: (s) => <SiClaudecode size={s} />, label: 'Claude Code' },
  gemini: { node: (s) => <SiGooglegemini size={s} />, label: 'Gemini' },
  cursor: { node: (s) => <SiCursor size={s} />, label: 'Cursor' },
};

export default function ProviderLogo({ provider, size = 20 }: { provider: string; size?: number }) {
  const visual = PROVIDER_VISUALS[provider];
  if (visual?.node) {
    return (
      <span role="img" aria-label={visual.label} style={{ display: 'inline-flex', lineHeight: 0 }}>
        {visual.node(size)}
      </span>
    );
  }
  const mono =
    visual?.mono ??
    provider
      .replace(/[^a-z0-9]+/gi, ' ')
      .trim()
      .split(/\s+/)
      .map((w) => w[0])
      .join('')
      .slice(0, 3)
      .toUpperCase();
  return (
    <span aria-hidden="true" style={{ fontSize: Math.round(size * 0.42), fontWeight: 700, letterSpacing: '0.02em' }}>
      {mono || '?'}
    </span>
  );
}
