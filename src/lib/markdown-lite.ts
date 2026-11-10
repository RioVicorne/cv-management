// Markdown-lite: render mô tả job (markdown thô từ RemoteOK/Remotive) thành
// HTML an toàn (ADR-052). JD là NỘI DUNG NGOÀI (ADR-048) nên nguyên tắc số 1
// là escape-first — mọi ký tự HTML bị escape trước, sau đó mới áp transform
// markdown của chính ta; link chỉ được phép http(s) để chặn javascript: URL.
// Chủ đích nghèo (heading/bold/italic/code/list/link/hr) — không thay thế
// marked/remark: JD không có bảng, footnote, html nhúng (đã stripHtml từ ingest).

/** Escape mọi ký tự có ý nghĩa trong HTML — bước BẮT BUỘC đầu tiên. */
function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** Chỉ http(s) được làm href — chặn javascript:, data:, voldermort scheme. */
function safeHref(url: string): string | null {
  return /^https?:\/\//i.test(url) ? url : null;
}

/** Transform inline: bold, italic, code, link, autolink URL trần. Input ĐÃ escape. */
function inline(text: string): string {
  let out = text;
  // link [text](url) — url đã escape nên &amp; trong href là HTML hợp lệ
  out = out.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_m, label: string, url: string) => {
    const href = safeHref(url);
    return href
      ? `<a href="${href}" target="_blank" rel="noopener noreferrer nofollow">${label}</a>`
      : label;
  });
  // URL trần → autolink (sau link markdown để không ăn vào href)
  out = out.replace(/(^|[\s(])(https?:\/\/[^\s<)]+)/g, (_m, lead: string, url: string) => {
    return `${lead}<a href="${url}" target="_blank" rel="noopener noreferrer nofollow">${url}</a>`;
  });
  out = out.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  out = out.replace(/__([^_]+)__/g, '<strong>$1</strong>');
  out = out.replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<em>$2</em>');
  out = out.replace(/(^|[^_\w])_([^_\n]+)_/g, '$1<em>$2</em>');
  out = out.replace(/`([^`\n]+)`/g, '<code>$1</code>');
  return out;
}

/**
 * HTML nguồn (RemoteOK/Remotive) → markdown-lite. Giữ cấu trúc thay vì bóc
 * sạch tag như stripHtml: h1–h6 → `#`, li → `- `, a → `[text](url)` (chỉ
 * http(s)), strong/em/code → `**`/`*`/`` ` ``, br/p/div → xuống dòng.
 * Regex-based — không cần DOM parser (Workers). Kết quả feeding ngược vào
 * renderMarkdownLite và đọc được như text thường cho skills-extract/prompt.
 */
export function htmlToMarkdownLite(html: string): string {
  let out = html;
  // RemoteOK escape-kép HTML (&lt;p&gt; thay vì <p>) — decode entity MỘT lượt
  // trước để tag hiện nguyên hình rồi mới convert. &amp; để cuối: "&amp;lt;"
  // phải còn lại "&lt;" dưới dạng text (đúng ngữ nghĩa double-escape).
  out = out
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&');
  // vứt khối script/style cùng nội dung
  out = out.replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ');
  // ngắt dòng cứng
  out = out.replace(/<br\s*\/?>/gi, '\n');
  // link trước strong/em để text bên trong còn nguyên khi bọc
  out = out.replace(/<a\s[^<>]*href=["']([^"']+)["'][^<>]*>([\s\S]*?)<\/a>/gi, (_m, href: string, label: string) => {
    const clean = label.replace(/<[^<>]+>/g, '').trim();
    return /^https?:\/\//i.test(href) && clean ? `[${clean}](${href})` : clean;
  });
  out = out
    .replace(/<(strong|b)\b[^<>]*>([\s\S]*?)<\/\1>/gi, (_m, _t, body: string) => `**${body.trim()}**`)
    .replace(/<(em|i)\b[^<>]*>([\s\S]*?)<\/\1>/gi, (_m, _t, body: string) => `*${body.trim()}*`)
    .replace(/<code\b[^<>]*>([\s\S]*?)<\/code>/gi, (_m, body: string) => `\`${body.trim()}\``)
    .replace(/<h([1-6])\b[^<>]*>([\s\S]*?)<\/h\1>/gi, (_m, level: string, body: string) => {
      return `\n${'#'.repeat(Number(level))} ${body.replace(/<[^<>]+>/g, '').trim()}\n`;
    })
    .replace(/<li\b[^<>]*>([\s\S]*?)<\/li>/gi, (_m, body: string) => `\n- ${body.replace(/<[^<>]+>/g, '').trim()}`)
    .replace(/<hr\s*\/?>/gi, '\n---\n')
    .replace(/<\/(p|div|section|article|ul|ol|blockquote|table|tr)>/gi, '\n');
  // tag còn sót → khoảng trắng
  out = out.replace(/<[^<>]+>/g, ' ');
  // decode entity như stripHtml
  out = out
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
  // chải: khoảng trắng cuối dòng, tối đa 1 dòng trống liên tiếp; dòng rác nguồn
  // (heading rỗng ###, boilerplate apply-tracking của RemoteOK) thay bằng dòng
  // trống — không xóa hẳn để không dính 2 đoạn văn liền kề
  out = out
    .split('\n')
    .map((l) => l.replace(/[ \t]+/g, ' ').trim())
    .map((l) => (/^#{1,6}$/.test(l) || /^please mention the word /i.test(l) ? '' : l))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return out;
}

interface ListState {
  tag: 'ul' | 'ol';
  depth: number;
}

/**
 * Render markdown-lite thành HTML. Xuống dòng liền nhau gộp thành 1 đoạn <p>
 * (giống markdown thật — JD hay bị hard-wrap), dòng trống tách đoạn.
 */
export function renderMarkdownLite(source: string): string {
  const lines = escapeHtml(source).split('\n');
  const out: string[] = [];
  const stack: ListState[] = [];
  let paragraph: string[] = [];

  const flushParagraph = () => {
    if (paragraph.length > 0) {
      out.push(`<p>${inline(paragraph.join(' '))}</p>`);
      paragraph = [];
    }
  };
  const closeLists = (toDepth = 0) => {
    while (stack.length > toDepth) {
      out.push(`</${stack.pop()!.tag}>`);
    }
  };

  for (const rawLine of lines) {
    const line = rawLine.replace(/\s+$/, '');
    if (!line.trim()) {
      flushParagraph();
      closeLists();
      continue;
    }

    const heading = /^(#{1,6})\s+(.*)$/.exec(line);
    if (heading) {
      flushParagraph();
      closeLists();
      const level = heading[1].length;
      out.push(`<h${level}>${inline(heading[2])}</h${level}>`);
      continue;
    }

    if (/^(-{3,}|\*{3,}|_{3,})$/.test(line.trim())) {
      flushParagraph();
      closeLists();
      out.push('<hr />');
      continue;
    }

    const bullet = /^(\s*)(?:[-*•])\s+(.*)$/.exec(line);
    const ordered = /^(\s*)(\d+)[.)]\s+(.*)$/.exec(line);
    if (bullet || ordered) {
      flushParagraph();
      const indent = (bullet?.[1] ?? ordered![1]).replace(/\t/g, '  ').length;
      const depth = Math.min(Math.floor(indent / 2), 2); // tối đa 2 tầng lồng
      const tag: 'ul' | 'ol' = bullet ? 'ul' : 'ol';
      // stack[i] = list đang mở ở depth i; bullet depth d cần list mở ở depth d
      // (stack dài d+1). Đóng list sâu hơn; list ngang cấp khác loại (ul↔ol) thì
      // đóng để mở lại đúng loại.
      while (
        stack.length > depth + 1 ||
        (stack.length === depth + 1 && stack[stack.length - 1]!.tag !== tag)
      ) {
        out.push(`</${stack.pop()!.tag}>`);
      }
      while (stack.length <= depth) {
        stack.push({ tag, depth: stack.length });
        out.push(`<${tag}>`);
      }
      out.push(`<li>${inline(bullet ? bullet[2] : ordered![3])}</li>`);
      continue;
    }

    closeLists();
    paragraph.push(line.trim());
  }
  flushParagraph();
  closeLists();

  return out.join('\n');
}
