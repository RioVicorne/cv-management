// ADR-163: link one-click phải đúng CHÍNH XÁC format docs nền tảng — test chốt
// từng ký tự của URL sinh ra để tránh regress format (encode sai = link chết).
import { describe, expect, it } from 'vitest';
import {
  CHATGPT_PLUGINS_URL,
  claudeInstallUrl,
  cursorInstallUrl,
  cursorMcpJson,
  matchClientId,
} from './connect-links';

describe('claudeInstallUrl', () => {
  it('đúng format install link chính thức (connectorUrl percent-encoded)', () => {
    // connectorName có dấu tiếng Việt → URLSearchParams percent-encode, space thành '+'
    const encodedName = encodeURIComponent('Việc Nhanh AI').replaceAll('%20', '+');
    expect(claudeInstallUrl('https://mcp.khoa.engineer')).toBe(
      'https://claude.ai/customize/connectors?modal=add-custom-connector' +
        `&connectorName=${encodedName}` +
        '&connectorUrl=https%3A%2F%2Fmcp.khoa.engineer'
    );
  });

  it('endpoint có path cũng encode an toàn', () => {
    const url = new URL(claudeInstallUrl('https://host.example/mcp'));
    expect(url.searchParams.get('modal')).toBe('add-custom-connector');
    expect(url.searchParams.get('connectorName')).toBe('Việc Nhanh AI');
    expect(url.searchParams.get('connectorUrl')).toBe('https://host.example/mcp');
  });
});

describe('cursorInstallUrl', () => {
  it('đúng format deep link + config base64 của JSON transport (không bọc mcpServers)', () => {
    const link = cursorInstallUrl('https://mcp.khoa.engineer');
    const url = new URL(link);
    expect(url.protocol).toBe('cursor:');
    // Scheme không chuẩn: URL parser tách phần sau // thành host + path
    expect(url.host).toBe('anysphere.cursor-deeplink');
    expect(url.pathname).toBe('/mcp/install');
    expect(url.searchParams.get('name')).toBe('viecnhanhai');
    const config = JSON.parse(atob(url.searchParams.get('config')!)) as { type: string; url: string };
    expect(config).toEqual({ type: 'http', url: 'https://mcp.khoa.engineer' });
  });

  it('base64 có ký tự + / vẫn round-trip qua URLSearchParams', () => {
    // Endpoint dài bất kỳ — nếu base64 chứa '+'/'/' thì phải qua encode an toàn
    const link = cursorInstallUrl('https://mcp.example.com/some/longer/path/abcdefghijk');
    const url = new URL(link);
    const config = JSON.parse(atob(url.searchParams.get('config')!)) as { url: string };
    expect(config.url).toBe('https://mcp.example.com/some/longer/path/abcdefghijk');
  });
});

describe('cursorMcpJson', () => {
  it('JSON mcpServers cho đường tay', () => {
    expect(JSON.parse(cursorMcpJson('https://mcp.khoa.engineer'))).toEqual({
      mcpServers: { viecnhanhai: { type: 'http', url: 'https://mcp.khoa.engineer' } },
    });
  });
});

describe('CHATGPT_PLUGINS_URL', () => {
  it('trỏ entry point chính thức (không có deep link pre-fill)', () => {
    expect(CHATGPT_PLUGINS_URL).toBe('https://chatgpt.com/plugins');
  });
});

// Dời từ connect-panel.test.ts (ADR-102) — matchClientId giờ sống ở lib.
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
