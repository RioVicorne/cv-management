import { describe, expect, it } from 'vitest';
import { MAX_DESCRIPTION_CHARS, stripHtml, truncateDescription } from './types';

describe('stripHtml', () => {
  it('bỏ tag HTML lồng nhau, giữ nội dung', () => {
    expect(stripHtml('<div><p>Viết bài</p><span>chuẩn SEO</span></div>')).toBe('Viết bài chuẩn SEO');
  });

  it('cắt nguyên khối <script> và <style> kèm nội dung', () => {
    expect(stripHtml('<p>Job</p><script>alert("x")</script><style>.a{color:red}</style>')).toBe('Job');
  });

  it('giải mã các HTML entity phổ biến', () => {
    expect(stripHtml('Tom &amp; Jerry &lt;3 &gt;2 &quot;go&quot; &#39;ok&#39;')).toBe(`Tom & Jerry <3 >2 "go" 'ok'`);
  });

  it('đổi &nbsp; thành khoảng trắng thường', () => {
    expect(stripHtml('a&nbsp;&nbsp;b')).toBe('a b');
  });

  it('gom khoảng trắng tab, hạ chuỗi \n liên tục về tối đa 2', () => {
    // tag → khoảng trắng; tab chạy gộp lại; 3 xuống dòng liên tục còn 2 (hành vi của stripHtml hiện có)
    expect(stripHtml('<p>a</p>\t\t<p>b</p>')).toBe('a b');
    expect(stripHtml('<p>a</p>\n\n\n<p>b</p>')).toBe('a \n\n b');
  });
});

describe('truncateDescription', () => {
  it('giữ nguyên chuỗi ngắn hơn giới hạn', () => {
    expect(truncateDescription('ngắn')).toBe('ngắn');
  });

  it('cắt chuỗi dài hơn giới hạn và thêm dấu …', () => {
    const long = 'x'.repeat(MAX_DESCRIPTION_CHARS + 10);
    const out = truncateDescription(long);
    expect(out.length).toBe(MAX_DESCRIPTION_CHARS + 1);
    expect(out.endsWith('…')).toBe(true);
  });
});
