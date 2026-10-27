// ADR-102: chấm xanh "đã kết nối" trên tile AI phụ thuộc khớp client_name
// (DCR/OAuth, tự do tên) với tile — đây là bản test cho matching đó.
import { describe, expect, it } from 'vitest';
import { matchClientId } from './ConnectPanel';

describe('matchClientId', () => {
  it('khớp các client đã gặp thật (DCR client_name)', () => {
    expect(matchClientId('Claude')).toBe('claude');
    expect(matchClientId('Claude Code')).toBe('claude-code');
    expect(matchClientId('ChatGPT')).toBe('chatgpt');
    expect(matchClientId('Gemini CLI')).toBe('gemini');
    expect(matchClientId('Cursor')).toBe('cursor');
  });

  it('không nhầm Claude Code vào tile Claude (thứ tự check)', () => {
    expect(matchClientId('claude code')).toBe('claude-code');
    expect(matchClientId('Claude Desktop')).toBe('claude');
  });

  it('nhận biến thể tên thường gặp', () => {
    expect(matchClientId('OpenAI ChatGPT Connectors')).toBe('chatgpt');
    expect(matchClientId('ZCode')).toBe('cursor');
    expect(matchClientId('Cline')).toBe('cursor');
  });

  it('tên lạ trả null — không tile nào sáng nhầm', () => {
    expect(matchClientId('Random Agent')).toBeNull();
    expect(matchClientId('')).toBeNull();
  });
});
