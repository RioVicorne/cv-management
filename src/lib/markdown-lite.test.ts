import { describe, expect, it } from 'vitest';
import { htmlToMarkdownLite, renderMarkdownLite } from './markdown-lite';

describe('htmlToMarkdownLite', () => {
  it('giữ cấu trúc: heading, bullet, link, strong', () => {
    const md = htmlToMarkdownLite(
      '<h3>Requirements</h3><ul><li>3+ years <strong>Go</strong></li><li>Knows <a href="https://k8s.io">Kubernetes</a></li></ul>'
    );
    expect(md).toContain('### Requirements');
    expect(md).toContain('- 3+ years **Go**');
    expect(md).toContain('- Knows [Kubernetes](https://k8s.io)');
  });

  it('link javascript: chỉ còn text, script bị vứt', () => {
    const md = htmlToMarkdownLite(
      '<script>evil()</script><p><a href="javascript:alert(1)">click</a></p>'
    );
    expect(md).toContain('click');
    expect(md).not.toContain('javascript:');
    expect(md).not.toContain('evil()');
  });

  it('br → xuống dòng, entity được decode, dòng trống gọn', () => {
    const md = htmlToMarkdownLite('<p>A &amp; B<br>C&nbsp;</p><div></div><div>D</div>');
    expect(md).toBe('A & B\nC\n\nD');
  });

  it('escape-kép của RemoteOK (&lt;p&gt;) được decode trước khi convert', () => {
    const md = htmlToMarkdownLite('&lt;h3&gt;Role&lt;/h3&gt;&lt;ul&gt;&lt;li&gt;Go&lt;/li&gt;&lt;/ul&gt;');
    expect(md).toContain('### Role');
    expect(md).toContain('- Go');
  });

  it('bỏ dòng rác nguồn: heading rỗng ### và boilerplate "Please mention the word"', () => {
    const md = htmlToMarkdownLite('<p>Real intro.</p><p>###</p><p>Please mention the word UNRIVALED and tag RMTQu.</p>');
    expect(md).toBe('Real intro.');
  });

  it('round-trip: html → md → html an toàn có heading + list', () => {
    const md = htmlToMarkdownLite('<h2>Role</h2><ul><li>Build <em>fast</em></li></ul>');
    const html = renderMarkdownLite(md);
    expect(html).toContain('<h2>Role</h2>');
    expect(html).toContain('<li>Build <em>fast</em></li>');
  });
});

describe('renderMarkdownLite', () => {
  it('heading + đoạn + bullet thành cấu trúc HTML', () => {
    const html = renderMarkdownLite('## Responsibilities\n\n- Build features\n- Write tests');
    expect(html).toContain('<h2>Responsibilities</h2>');
    expect(html).toContain('<ul>');
    expect(html).toContain('<li>Build features</li>');
    expect(html).toContain('<li>Write tests</li>');
    expect(html).toContain('</ul>');
  });

  it('ordered list', () => {
    const html = renderMarkdownLite('1. First\n2. Second');
    expect(html).toContain('<ol>');
    expect(html).toContain('<li>First</li>');
  });

  it('nested bullet 2 tầng', () => {
    const html = renderMarkdownLite('- A\n  - A1\n  - A2\n- B');
    expect(html).toMatch(/<ul>\s*<li>A<\/li>\s*<ul>\s*<li>A1<\/li>\s*<li>A2<\/li>\s*<\/ul>\s*<li>B<\/li>\s*<\/ul>/);
  });

  it('bold/italic/code inline', () => {
    const html = renderMarkdownLite('**bold** and *italic* and `code`');
    expect(html).toContain('<strong>bold</strong>');
    expect(html).toContain('<em>italic</em>');
    expect(html).toContain('<code>code</code>');
  });

  it('link markdown http(s) giữ, javascript: chỉ còn text', () => {
    const ok = renderMarkdownLite('[Site](https://example.com)');
    expect(ok).toContain('<a href="https://example.com"');
    expect(ok).toContain('rel="noopener noreferrer nofollow"');
    const evil = renderMarkdownLite('[click](javascript:alert(1))');
    expect(evil).toContain('click');
    expect(evil).not.toContain('javascript:');
    expect(evil).not.toContain('<a ');
  });

  it('URL trần được autolink', () => {
    const html = renderMarkdownLite('See https://example.com/x?a=1 for details');
    expect(html).toContain('<a href="https://example.com/x?a=1"');
  });

  it('escape HTML trước mọi thứ — script injection chết', () => {
    const html = renderMarkdownLite('<script>alert(1)</script> **not bold**');
    expect(html).toContain('&lt;script&gt;');
    expect(html).not.toContain('<script>');
    expect(html).toContain('<strong>not bold</strong>');
  });

  it('dòng liền nhau gộp 1 đoạn, dòng trống tách đoạn', () => {
    const html = renderMarkdownLite('line one\nline two\n\npara two');
    expect(html).toContain('<p>line one line two</p>');
    expect(html).toContain('<p>para two</p>');
  });

  it('hr từ ---', () => {
    expect(renderMarkdownLite('above\n\n---\n\nbelow')).toContain('<hr />');
  });

  it('bullet dấu • (RemoteOK hay dùng)', () => {
    expect(renderMarkdownLite('• Vietnamese fluency')).toContain('<li>Vietnamese fluency</li>');
  });
});

// F11 (ADR-213) — đầu vào bệnh học không được làm regex siêu tuyến tính chết request
describe('htmlToMarkdownLite — pathological inputs (F11)', () => {
  it('dãy "<" không có ">" dài 20k hoàn thành tuyến tính (text giữ nguyên, render phía trên escape-first)', async () => {
    const start = Date.now();
    const out = htmlToMarkdownLite('<'.repeat(20_000) + 'x');
    expect(Date.now() - start).toBeLessThan(2_000);
    expect(out.endsWith('x')).toBe(true);
  });

  it('tag mở không đóng (lazy scan) không quét tuyệt đối — hoàn thành', () => {
    const start = Date.now();
    htmlToMarkdownLite('<strong>'.repeat(2_000) + 'nội dung' + '</strong>');
    expect(Date.now() - start).toBeLessThan(2_000);
  });

  it('anchor unclosed với href lặp — hoàn thành, text còn nguyên', () => {
    const start = Date.now();
    const out = htmlToMarkdownLite("<a href='x' ".repeat(2_000) + '>label</a>tail');
    expect(Date.now() - start).toBeLessThan(2_000);
    expect(out).toContain('tail');
  });

  it('<body>/<img> không bị khớp nhầm là <b>/<i> (word-boundary sau tên tag)', () => {
    expect(htmlToMarkdownLite('<body>x</body>')).not.toContain('**');
    expect(htmlToMarkdownLite('<img src="a">y')).not.toContain('*y*');
  });
});
