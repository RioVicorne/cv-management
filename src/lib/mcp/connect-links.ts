// Link kết nối one-click từng nền tảng (ADR-163) — CHỈ dùng cơ chế chính thức
// được tài liệu của nền tảng đó ghi nhận, không tự bịa URL:
//   • Claude  — install link pre-fill "Add custom connector"
//     (claude.com/docs/connectors/building/directory-vs-custom:
//      ?modal=add-custom-connector&connectorName=&connectorUrl=<percent-encoded>)
//   • Cursor  — MCP install deep link
//     (cursor.com/docs/mcp/install-links:
//      cursor://anysphere.cursor-deeplink/mcp/install?name=&config=<base64 JSON>)
//   • ChatGPT — KHÔNG có deep link pre-fill (docs 11/2026 chỉ trỏ
//     https://chatgpt.com/plugins) → mở trang + copy endpoint, tối đa có thể.
// Percent-encode config của Cursor bằng encodeURIComponent: parser kiểu
// URLSearchParams (Electron/Node) decode chuẩn; bằng chứng forum.cursor.com
// cho thấy Cursor đọc giá trị query qua URL-decode.

/** Tên hiển thị connector bên nền tảng đích. */
export const CONNECTOR_NAME = 'Việc Nhanh AI';

/** Khớp client_name (đăng ký qua OAuth DCR) với tile AI — Claude Code phải
 *  check trước "claude" kẻo bị nuốt vào tile Claude. */
export function matchClientId(clientName: string): string | null {
  const n = clientName.toLowerCase();
  if (n.includes('chatgpt') || n.includes('openai')) return 'chatgpt';
  if (n.includes('claude code') || n.includes('claude-code')) return 'claude-code';
  if (n.includes('claude')) return 'claude';
  if (n.includes('gemini')) return 'gemini';
  if (['cursor', 'cline', 'windsurf', 'zcode', 'vscode'].some((k) => n.includes(k))) return 'cursor';
  return null;
}

/** Claude — install link chính thức: mở dialog Add custom connector với tên +
 *  URL đã điền sẵn; user xem lại rồi Connect, OAuth (DCR + PKCE) tự chạy. */
export function claudeInstallUrl(endpoint: string): string {
  const params = new URLSearchParams({
    modal: 'add-custom-connector',
    connectorName: CONNECTOR_NAME,
    connectorUrl: endpoint,
  });
  return `https://claude.ai/customize/connectors?${params.toString()}`;
}

/** ChatGPT — entry point chính thức duy nhất (docs 11/2026); không pre-fill được. */
export const CHATGPT_PLUGINS_URL = 'https://chatgpt.com/plugins';

/** Cursor — base64(config JSON transport). btoa thuần ASCII an toàn vì JSON
 *  chỉ chứa type + URL; encoder Unicode phòng khi config có ký tự khác. */
function base64Ascii(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary);
}

/** Cursor — MCP install deep link chính thức; config = JSON transport KHÔNG bọc
 *  mcpServers (tên server nằm ở param name riêng). */
export function cursorInstallUrl(endpoint: string, name = 'viecnhanhai'): string {
  const config = base64Ascii(JSON.stringify({ type: 'http', url: endpoint }));
  const params = new URLSearchParams({ name, config });
  return `cursor://anysphere.cursor-deeplink/mcp/install?${params.toString()}`;
}

/** Cursor — JSON mcpServers cho đường tay (~/.cursor/mcp.json hoặc các client
 *  cùng schema: Cline, Windsurf, ZCode…). */
export function cursorMcpJson(endpoint: string): string {
  return JSON.stringify({ mcpServers: { viecnhanhai: { type: 'http', url: endpoint } } }, null, 2);
}
