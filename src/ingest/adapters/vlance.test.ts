import { describe, expect, it } from 'vitest';
import { extractJsonLd, mapVlancePosting } from './vlance';

// Fixture JSON-LD dạng block <script type="application/ld+json"> như trang
// https://www.vlance.vn/viec-lam-freelance nhúng trong HTML.
const HTML_FIXTURE = `
<html><head>
<script type="application/ld+json">{"@context":"https://schema.org","@type":"WebSite","name":"vLance"}</script>
<script type="application/ld+json">
{"@context":"https://schema.org","@type":"JobPosting",
 "title":"Freelance WordPress Developer",
 "hiringOrganization":{"@type":"Organization","name":"Công ty ABC","sameAs":"https://www.vlance.vn/company/abc"},
 "url":"https://www.vlance.vn/viec-lam-freelance/freelance-wordpress-developer-12345",
 "datePosted":"2026-10-10",
 "description":"<p>Xây dựng <b>website</b> WordPress &amp; tối ưu tốc độ.</p>",
 "jobLocation":{"@type":"Place","address":{"@type":"PostalAddress","addressLocality":"Hà Nội","addressCountry":"VN"}},
 "baseSalary":{"@type":"MonetaryAmount","currency":"VND","value":{"@type":"QuantitativeValue","minValue":10000000,"maxValue":20000000}}}
</script>
<script type="application/ld+json">{"title": }</script>
</head></html>`;

const POSTING_FIXTURE = {
  '@type': 'JobPosting',
  title: 'Freelance WordPress Developer',
  hiringOrganization: { name: 'Công ty ABC', sameAs: 'https://www.vlance.vn/company/abc' },
  url: 'https://www.vlance.vn/viec-lam-freelance/freelance-wordpress-developer-12345',
  datePosted: '2026-10-10',
  description: '<p>Xây dựng <b>website</b> WordPress &amp; tối ưu tốc độ.</p>',
  jobLocation: { address: { addressLocality: 'Hà Nội', addressCountry: 'VN' } },
  baseSalary: { currency: 'VND', value: { minValue: 10000000, maxValue: 20000000 } },
};

describe('extractJsonLd', () => {
  it('trích các block JSON-LD, bỏ qua block hỏng', () => {
    const blocks = extractJsonLd(HTML_FIXTURE);
    expect(blocks).toHaveLength(2); // WebSite + JobPosting (block JSON hỏng bị bỏ qua)
    expect(blocks.some((b) => (b as Record<string, unknown>)['@type'] === 'JobPosting')).toBe(true);
  });
});

describe('mapVlancePosting', () => {
  it('map đủ trường theo chuẩn schema.org/JobPosting', () => {
    const job = mapVlancePosting(POSTING_FIXTURE);
    expect(job.source).toBe('vlance');
    // externalId lấy từ slug cuối của url
    expect(job.externalId).toBe('freelance-wordpress-developer-12345');
    expect(job.title).toBe('Freelance WordPress Developer');
    expect(job.company).toBe('Công ty ABC');
    expect(job.url).toBe('https://www.vlance.vn/viec-lam-freelance/freelance-wordpress-developer-12345');
    expect(job.description).toBe('<p>Xây dựng <b>website</b> WordPress &amp; tối ưu tốc độ.</p>'); // raw — normalize lo convert (ADR-052)
    expect(job.postedAt).toBe('2026-10-10T00:00:00.000Z');
    expect(job.location).toBe('Hà Nội, VN');
    expect(job.budgetMin).toBe(10000000);
    expect(job.budgetMax).toBe(20000000);
    expect(job.currency).toBe('VND');
    expect(job.remote).toBe(false);
  });

  it('hiringOrganization dạng chuỗi → dùng làm company', () => {
    const job = mapVlancePosting({ ...POSTING_FIXTURE, hiringOrganization: 'Startup XYZ' });
    expect(job.company).toBe('Startup XYZ');
  });

  it('thiếu url → externalId sinh từ hash title+company', () => {
    const job = mapVlancePosting({ ...POSTING_FIXTURE, url: undefined });
    expect(job.externalId).toMatch(/^auto-[0-9a-f]{8}$/);
  });

  it('tiêu đề có chữ remote → remote=true', () => {
    const job = mapVlancePosting({ ...POSTING_FIXTURE, title: 'Remote Node.js Developer' });
    expect(job.remote).toBe(true);
  });
});
