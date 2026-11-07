// Sửa text hỏng của feed RemoteOK (xác minh bằng dữ liệu D1 thật, 2026-11).
// https://remoteok.com/api ship text lỗi theo 3 cách:
//  1. "\n" LITERAL (2 ký tự backslash + 'n') — payload nhúng description đã bị
//     JSON-stringify sẵn, nên sau res.json() chuỗi vẫn chứa backslash+n thay vì
//     newline thật.
//  2. Mojibake — byte UTF-8 bị decode nhầm Latin-1 ở đâu đó phía nguồn:
//     "â\x80\x93" thay vì "–", "fÃ¼r" thay vì "für", "Sothebyâ\x80\x99s"…
//  3. HTML entity (&amp;…) trong title/company/location — các trường này
//     KHÔNG đi qua htmlToMarkdownLite (chỉ description đi qua, ở ingest/normalize).
//
// An toàn của repairMojibake nhờ guard > 0xFF: chuỗi chứa BẤT KỲ ký tự nào trên
// U+00FF (tiếng Việt thật như "Ngã Tư", "–"/"’" đã đúng…) được trả về nguyên vẹn.
// Chuỗi chỉ toàn Latin-1 (≤ 0xFF) mới được re-encode byte-per-char rồi decode
// strict UTF-8; byte không hợp lệ (vd "José\nNgã": 0xE9 theo sau 0x0A đứt
// sequence) → giữ nguyên. ASCII thuần là UTF-8 hợp lệ và decode ra chính nó,
// nên text sạch đi ngang không xước.
//
// Pure functions, không side effect, Workers-safe (chỉ TextDecoder — không Node API).

/**
 * Đổi các chuỗi literal `\r\n` / `\n` / `\r` (backslash + ký tự, KHÔNG phải
 * newline thật) thành newline thật. Newline thật có sẵn được giữ nguyên.
 */
export function unescapeLiteralNewlines(s: string): string {
  return s.replace(/\\r\\n|\\n|\\r/g, '\n');
}

/**
 * Sửa mojibake UTF-8→Latin-1: mỗi ký tự mã hóa thành 1 byte rồi decode lại
 * strict UTF-8. Điều kiện áp dụng (guard an toàn):
 *  - có ANY ký tự code > 0xFF → trả nguyên (đã là text đúng, không phải Latin-1);
 *  - byte không hợp lệ UTF-8 (fatal decode fail) → trả nguyên.
 * ASCII thuần đi ngang không đổi.
 */
export function repairMojibake(s: string): string {
  for (let i = 0; i < s.length; i++) {
    if (s.charCodeAt(i) > 0xff) return s;
  }
  const bytes = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) bytes[i] = s.charCodeAt(i);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return s;
  }
}

const NAMED_ENTITIES: Record<string, string> = {
  '&amp;': '&',
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&#39;': "'",
  '&nbsp;': ' ',
};

// Một lượt replace /g quét trên chuỗi GỐC → không decode đệ quy:
// "&amp;lt;p&amp;gt;" chỉ ra "&lt;p&gt;", không tiến thêm thành "<p>".
const ENTITY_RE = /&(?:amp|lt|gt|quot|nbsp|#39|#x([0-9a-fA-F]+)|#(\d+));/g;

/** Numeric entity an toàn: code point ngoài phạm vi cho phép → giữ nguyên match. */
function numericEntityChar(cp: number, fallback: string): string {
  if (cp <= 0 || cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff)) return fallback;
  try {
    return String.fromCodePoint(cp);
  } catch {
    return fallback;
  }
}

/**
 * Decode MỘT lượt các entity phổ biến: &amp; &lt; &gt; &quot; &#39; &nbsp;
 * + numeric &#NNN; / &#xHH;. Entity lạ / số không hợp lệ giữ nguyên.
 */
export function decodeHtmlEntitiesLite(s: string): string {
  if (!s.includes('&')) return s;
  return s.replace(ENTITY_RE, (match, hex: string | undefined, dec: string | undefined) => {
    if (hex !== undefined) return numericEntityChar(parseInt(hex, 16), match);
    if (dec !== undefined) return numericEntityChar(Number(dec), match);
    return NAMED_ENTITIES[match] ?? match;
  });
}

/**
 * Pipeline cho RemoteOK description: repairMojibake → unescapeLiteralNewlines.
 * KHÔNG decode entity ở đây — description đi qua htmlToMarkdownLite phía
 * downstream (ingest/normalize) vốn đã decode entity một lượt; decode ở đây
 * sẽ double-decode.
 */
export function repairRemoteOkText(s: string): string {
  return unescapeLiteralNewlines(repairMojibake(s));
}

/**
 * Pipeline cho RemoteOK title/company/location: repairMojibake →
 * decodeHtmlEntitiesLite (các trường này không qua htmlToMarkdownLite nên
 * entity phải tự decode). Không đổi newline — title không có (và không nên
 * có) khái niệm xuống dòng.
 */
export function repairRemoteOkMeta(s: string): string {
  return decodeHtmlEntitiesLite(repairMojibake(s));
}
