// Logo nhà cung cấp MCP (ADR-110/111) — nguồn:
// - Claude / Claude Code / Gemini / Cursor: Simple Icons (CC0, đóng gói qua
//   dependency react-icons, không phụ thuộc CDN runtime).
// - OpenAI/ChatGPT: "OpenAI logo 2025 (symbol).svg" từ Wikimedia Commons
//   (file có trang nguồn riêng, tải về src/assets/providers/openai.svg);
//   dark mode dùng dark:invert = biến thể trắng chính thức của OpenAI.
// Fallback chung cho id lạ: monogram 3 chữ cái, không mang tính thương hiệu.

import type { ReactNode } from 'react';
import { SiClaude, SiClaudecode, SiCursor, SiGooglegemini } from 'react-icons/si';
import openaiLogo from '@/assets/providers/openai.svg?url';

interface ProviderVisual {
  /** Node logo theo size px (Simple Icons). */
  node?: (size: number) => ReactNode;
  /** Ảnh asset đóng gói trong dự án (object-contain). */
  img?: string;
  /** Monogram trung tính khi không có logo đáng tin cậy. */
  mono?: string;
  /** Tên cho screen reader. */
  label: string;
}

const PROVIDER_VISUALS: Record<string, ProviderVisual> = {
  chatgpt: { img: openaiLogo, label: 'OpenAI' },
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
  if (visual?.img) {
    return (
      <span role="img" aria-label={visual.label} style={{ display: 'inline-flex', lineHeight: 0 }}>
        <img src={visual.img} alt="" width={size} height={size} style={{ objectFit: 'contain' }} className="dark:invert" />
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
