import { describe, expect, it } from 'vitest';
import {
  decodeHtmlEntitiesLite,
  repairMojibake,
  repairRemoteOkMeta,
  repairRemoteOkText,
  unescapeLiteralNewlines,
} from './text-repair';
import { mapRemoteOkJob } from '@/ingest/adapters/remoteok';

// Fixtures chép NGUYÊN VĂN từ evidence D1 thật (feed RemoteOK, 2026-11).
// Ký tự C1 vô hình (\u0080 \u0093 \u0099 \u0082) bị terminal nuốt khi soi dữ liệu
// nên trong evidence hiển thị thành "â" / "ã" trơn — viết dạng \uXXXX cho tường minh.

describe('unescapeLiteralNewlines', () => {
  it('"steps.</p>\\n<p></p><p><br></p>" (backslash-n literal) → newline thật, hết sạch literal', () => {
    const out = unescapeLiteralNewlines('steps.</p>\\n<p></p><p><br></p>');
    expect(out).not.toContain('\\n'); // không còn chuỗi backslash+n
    expect(out).toContain('\n'); // có newline thật
    expect(out).toBe('steps.</p>\n<p></p><p><br></p>');
  });

  it('trộn newline thật + literal: literal biến mất, newline thật giữ nguyên', () => {
    expect(unescapeLiteralNewlines('Apply to book it.\n\\n\n\n\\n')).toBe('Apply to book it.\n\n\n\n\n');
  });

  it('\\r\\n và \\r literal cũng đổi thành newline thật', () => {
    expect(unescapeLiteralNewlines('a\\r\\nb\\rc\\nd')).toBe('a\nb\nc\nd');
  });

  it('chuỗi sạch (không backslash) đi ngang không đổi', () => {
    expect(unescapeLiteralNewlines('plain text\nline 2')).toBe('plain text\nline 2');
  });
});

describe('repairMojibake (fixtures từ D1 thật)', () => {
  it('"Field-Based â\\x80\\x93 Patient Home Visits" → en-dash', () => {
    expect(repairMojibake('Field-Based \u00e2\u0080\u0093 Patient Home Visits')).toBe(
      'Field-Based \u2013 Patient Home Visits'
    );
  });

  it('"Telefondienst fÃ¼r Tierarztpraxis" → ü (Ã¼ = C3 BC)', () => {
    expect(repairMojibake('Telefondienst f\u00c3\u00bcr Tierarztpraxis')).toBe(
      'Telefondienst f\u00fcr Tierarztpraxis'
    );
  });

  it('"What Youâll Do" → curly quote (â = E2 80 99, 2 byte sau là C1 vô hình)', () => {
    expect(repairMojibake('What You\u00e2\u0080\u0099ll Do')).toBe('What You\u2019ll Do');
  });

  it('"ãDesign the architecture" → full-width句号 (ã = E3 80 82)', () => {
    expect(repairMojibake('\u00e3\u0080\u0082Design the architecture')).toBe(
      '\u3002Design the architecture'
    );
  });

  it('"QuÃ© es Deazy" → é', () => {
    expect(repairMojibake('Qu\u00c3\u00a9 es Deazy')).toBe('Qu\u00e9 es Deazy');
  });

  it('"Sothebyâs" → curly quote', () => {
    expect(repairMojibake('Sotheby\u00e2\u0080\u0099s')).toBe('Sotheby\u2019s');
  });

  it('ASCII thuần là UTF-8 hợp lệ → không đổi', () => {
    expect(repairMojibake('Senior Frontend Engineer (Remote)')).toBe('Senior Frontend Engineer (Remote)');
  });

  it('REGRESSION: "Ngã Tư Ngã Sáu" có ư (U+01B0 > 0xFF) → guard trả nguyên', () => {
    const vn = 'Ng\u00e3 T\u01b0 Ng\u00e3 S\u00e1u';
    expect(repairMojibake(vn)).toBe(vn);
  });

  it('REGRESSION: "José\\nNgã" toàn Latin-1 nhưng byte KHÔNG hợp lệ UTF-8 (0xE9 + 0x0A đứt sequence) → trả nguyên', () => {
    const s = 'Jos\u00e9\nNg\u00e3';
    expect(repairMojibake(s)).toBe(s);
  });
});

describe('decodeHtmlEntitiesLite', () => {
  it('"Client Support &amp; Travel Booking Online" (evidence thật)', () => {
    expect(decodeHtmlEntitiesLite('Client Support &amp; Travel Booking Online')).toBe(
      'Client Support & Travel Booking Online'
    );
  });

  it('"Aisles &amp; Abroad" (evidence thật)', () => {
    expect(decodeHtmlEntitiesLite('Aisles &amp; Abroad')).toBe('Aisles & Abroad');
  });

  it('double-escaped "&amp;lt;p&amp;gt;" decode MỘT lượt → "&lt;p&gt;", không đệ quy thành "<p>"', () => {
    expect(decodeHtmlEntitiesLite('&amp;lt;p&amp;gt;')).toBe('&lt;p&gt;');
  });

  it('entity phổ biến khác: &lt; &gt; &quot; &#39; &nbsp;', () => {
    expect(decodeHtmlEntitiesLite('a&lt;b&gt;c&quot;d&#39;e&nbsp;f')).toBe(`a<b>c"d'e f`);
  });

  it('numeric decimal &#38; và hex &#x2013;', () => {
    expect(decodeHtmlEntitiesLite('Benefits &#38; Pay')).toBe('Benefits & Pay');
    expect(decodeHtmlEntitiesLite('x&#8211;y&#x2013;z')).toBe('x\u2013y\u2013z');
  });

  it('numeric không hợp lệ (surrogate / vượt plane) và entity lạ giữ nguyên', () => {
    expect(decodeHtmlEntitiesLite('a&#xD800;b&#x110000;c&unknown;d')).toBe('a&#xD800;b&#x110000;c&unknown;d');
  });

  it('chuỗi không có & đi ngang không đổi', () => {
    expect(decodeHtmlEntitiesLite('R&D > A*2 < B')).toBe('R&D > A*2 < B');
  });
});

describe('repairRemoteOkText (pipeline description)', () => {
  it('literal \\n → newline thật (fixture evidence)', () => {
    const out = repairRemoteOkText('steps.</p>\\n<p></p><p><br></p>');
    expect(out).not.toContain('\\n');
    expect(out).toBe('steps.</p>\n<p></p><p><br></p>');
  });

  it('mixed real + literal (fixture evidence)', () => {
    expect(repairRemoteOkText('Apply to book it.\n\\n\n\n\\n')).toBe('Apply to book it.\n\n\n\n\n');
  });

  it('mojibake + literal \\n cùng lúc', () => {
    expect(repairRemoteOkText('What You\u00e2\u0080\u0099ll Do\\n- ship')).toBe(
      'What You\u2019ll Do\n- ship'
    );
  });

  it('idempotent: chạy lần 2 không đổi thêm (admin repair endpoint dựa vào này)', () => {
    const once = repairRemoteOkText('What You\u00e2\u0080\u0099ll Do\\n Apply\\n f\u00c3\u00fcr');
    expect(repairRemoteOkText(once)).toBe(once);
  });
});

describe('repairRemoteOkMeta (pipeline title/company/location)', () => {
  it('entity + mojibake cùng lúc', () => {
    expect(repairRemoteOkMeta('Sotheby\u00e2\u0080\u0099s &amp; Co')).toBe('Sotheby\u2019s & Co');
  });

  it('REGRESSION: Windows path "C:\\node\\newfolder" — backslash+n KHÔNG thành newline ở meta path', () => {
    expect(repairRemoteOkMeta('C:\\node\\newfolder')).toBe('C:\\node\\newfolder');
    // Tradeoff chấp nhận (không assert): repairRemoteOkText WOULD đổi \n thành
    // newline ở path — description RemoteOK chứa đủ rác literal \n nên giá trị
    // đổi được nhiều hơn mất; meta path là nơi path có thể xuất hiện (location).
  });

  it('REGRESSION: tiếng Việt có dấu (guard > 0xFF) đi ngang', () => {
    const vn = 'Ng\u00e3 T\u01b0 Ng\u00e3 S\u00e1u';
    expect(repairRemoteOkMeta(vn)).toBe(vn);
  });

  it('newline thật giữ nguyên (meta không đụng newline)', () => {
    expect(repairRemoteOkMeta('a\nb &amp; c')).toBe('a\nb & c');
  });
});

describe('mapRemoteOkJob (integration với adapter)', () => {
  it('sửa text hỏng của cả 4 trường text ngay khi map', () => {
    const job = mapRemoteOkJob({
      slug: 'client-support-123',
      position: 'Client Support &amp; Travel Booking Online',
      company: 'Sotheby\u00e2\u0080\u0099s',
      location: 'Field-Based \u00e2\u0080\u0093 Patient Home Visits',
      description: 'steps.</p>\\n<p>What You\u00e2\u0080\u0099ll Do</p>',
      url: 'https://remoteok.com/remote-jobs/123',
      tags: ['support'],
    });
    expect(job.title).toBe('Client Support & Travel Booking Online');
    expect(job.company).toBe('Sotheby\u2019s');
    expect(job.location).toBe('Field-Based \u2013 Patient Home Visits');
    // description: mojibake sửa + literal \n thành newline THẬT; entity (&amp;
    // nếu có) để htmlToMarkdownLite downstream lo — không double-decode
    expect(job.description).toBe('steps.</p>\n<p>What You\u2019ll Do</p>');
  });

  it('job sạch đi ngang không đổi (không vỡ fixture cũ)', () => {
    const job = mapRemoteOkJob({
      slug: 'senior-frontend-engineer-168700',
      position: 'Senior Frontend Engineer',
      company: 'Acme Inc',
      location: 'Worldwide',
      tags: [],
      description: '<p>Build fast interfaces.</p>',
      url: 'https://remoteok.com/remote-jobs/168700',
    });
    expect(job.title).toBe('Senior Frontend Engineer');
    expect(job.company).toBe('Acme Inc');
    expect(job.location).toBe('Worldwide');
    expect(job.description).toBe('<p>Build fast interfaces.</p>');
  });
});
