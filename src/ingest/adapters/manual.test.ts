import { describe, expect, it } from 'vitest';
import { parseManualImport } from './manual';
import { fnv1aHex } from '../normalize';

describe('parseManualImport — JSON', () => {
  it('nhận mảng JSON snake_case, ép source về manual', () => {
    const text = JSON.stringify([
      {
        title: 'Viết content SEO',
        url: 'https://example.com/job-1',
        description: '<p>Viết 10 bài/tháng</p>',
        external_id: 'j1',
        company: 'ABC Corp',
        skills: ['writing'],
        budget_min: 100,
        budget_max: 200,
        currency: 'USD',
        location: 'Hà Nội',
        posted_at: '2026-10-01',
      },
      { title: 'Thiết kế logo', url: 'https://example.com/job-2', description: 'Thiết kế logo startup' },
    ]);

    const { jobs, errors } = parseManualImport(text);
    expect(errors).toEqual([]);
    expect(jobs).toHaveLength(2);
    expect(jobs[0].source).toBe('manual');
    expect(jobs[0].externalId).toBe('j1');
    expect(jobs[0].skills).toEqual(['writing']);
    expect(jobs[0].postedAt).toBe('2026-10-01T00:00:00.000Z'); // chuẩn hóa ISO
    // phần tử thứ 2 không có external_id → tự sinh từ hash url (đồng nhất CSV)
    expect(jobs[1].externalId).toBe(`auto-${fnv1aHex('https://example.com/job-2')}`);
    // schema điền default cho trường tùy chọn thiếu
    expect(jobs[1].skills).toEqual([]);
    expect(jobs[1].remote).toBe(false);
    // ADR-181: import thủ công không điền employment_type → mặc định full_time;
    // category không đoán → undefined
    expect(jobs[0].employmentType).toBe('full_time');
    expect(jobs[0].category).toBeUndefined();
    expect(jobs[1].employmentType).toBe('full_time');
  });

  it('employment_type/category khai báo tường minh được giữ nguyên (ADR-181)', () => {
    const text = JSON.stringify([
      {
        title: 'Freelance Designer',
        url: 'https://example.com/fd',
        description: 'Thiết kế',
        employment_type: 'freelance',
        category: 'design',
      },
    ]);
    const { jobs, errors } = parseManualImport(text);
    expect(errors).toEqual([]);
    expect(jobs[0].employmentType).toBe('freelance');
    expect(jobs[0].category).toBe('design');
  });

  it('nhận cả key camelCase', () => {
    const text = JSON.stringify([
      { title: 'Job', url: 'https://example.com/j', description: 'desc', externalId: 'x1', budgetMin: 5 },
    ]);
    const { jobs, errors } = parseManualImport(text);
    expect(errors).toEqual([]);
    expect(jobs[0].externalId).toBe('x1');
    expect(jobs[0].budgetMin).toBe(5);
  });

  it('phần tử sai url báo vị trí trong mảng, phần tử hợp lệ vẫn import', () => {
    const text = JSON.stringify([
      { title: 'Ok', url: 'https://example.com/ok', description: 'd', external_id: 'e1' },
      { title: 'Bad', url: 'khong-phai-url', description: 'd', external_id: 'e2' },
    ]);
    const { jobs, errors } = parseManualImport(text);
    expect(jobs).toHaveLength(1);
    expect(jobs[0].externalId).toBe('e1');
    expect(errors).toHaveLength(1);
    expect(errors[0].line).toBe(2);
    expect(errors[0].message).toContain('url');
  });

  it('phần tử thiếu nhiều trường → tất cả lỗi gắn về đúng vị trí phần tử', () => {
    const text = JSON.stringify([{ title: 'A' }]);
    const { jobs, errors } = parseManualImport(text);
    expect(jobs).toHaveLength(0);
    expect(errors.length).toBeGreaterThan(0);
    expect(errors.every((e) => e.line === 1)).toBe(true);
    expect(errors.some((e) => e.message.includes('url'))).toBe(true);
  });

  it('JSON không phải mảng → 1 lỗi rõ ràng', () => {
    const { jobs, errors } = parseManualImport('{"title": "A"}');
    expect(jobs).toHaveLength(0);
    expect(errors).toHaveLength(1);
    expect(errors[0].line).toBe(1);
    expect(errors[0].message).toContain('mảng');
  });
});

describe('parseManualImport — CSV', () => {
  const CSV_OK = [
    'title,url,description,company,skills,budget_min,budget_max,currency,location,posted_at',
    '"Viết bài SEO","https://example.com/viet-bai","<p>Viết 10 bài, chuẩn SEO</p>",ABC Corp,writing;seo,100,200,USD,"Hà Nội",2026-10-01',
    'Thiết kế logo,https://example.com/logo,"Thiết kế logo cho ""startup"""',
  ].join('\n');

  it('CSV hợp lệ: map cột, tách skills bằng ";", external_id tự sinh từ hash url', () => {
    const { jobs, errors } = parseManualImport(CSV_OK);
    expect(errors).toEqual([]);
    expect(jobs).toHaveLength(2);

    expect(jobs[0].source).toBe('manual');
    expect(jobs[0].title).toBe('Viết bài SEO');
    expect(jobs[0].description).toBe('<p>Viết 10 bài, chuẩn SEO</p>'); // raw — normalize lo convert (ADR-052)
    expect(jobs[0].company).toBe('ABC Corp');
    expect(jobs[0].skills).toEqual(['writing', 'seo']);
    expect(jobs[0].budgetMin).toBe(100);
    expect(jobs[0].budgetMax).toBe(200);
    expect(jobs[0].currency).toBe('USD');
    expect(jobs[0].location).toBe('Hà Nội');
    expect(jobs[0].postedAt).toBe('2026-10-01T00:00:00.000Z');

    // dòng 2 thiếu external_id → hash từ url, deterministic
    expect(jobs[1].externalId).toBe(`auto-${fnv1aHex('https://example.com/logo')}`);
    expect(jobs[1].description).toBe('Thiết kế logo cho "startup"'); // "" → dấu "
    expect(jobs[1].budgetMin).toBeUndefined();
    expect(jobs[1].company).toBeUndefined();
  });

  it('dòng lỗi báo đúng số dòng thật (gồm header)', () => {
    const csv = ['title,url,description', 'Ok Job,https://example.com/ok,Mô tả', 'Bad Job,not-a-url,Mô tả'].join('\n');
    const { jobs, errors } = parseManualImport(csv);
    expect(jobs).toHaveLength(1); // dòng hợp lệ vẫn được import
    expect(errors).toHaveLength(1);
    expect(errors[0].line).toBe(3); // dòng 3 trong file
    expect(errors[0].message).toContain('url');
  });

  it('thiếu cột bắt buộc → 1 lỗi ở dòng 1', () => {
    const { jobs, errors } = parseManualImport('title,url\nA,https://x.com/a');
    expect(jobs).toHaveLength(0);
    expect(errors).toHaveLength(1);
    expect(errors[0].line).toBe(1);
    expect(errors[0].message).toContain('description');
  });

  it('budget không phải số → lỗi dòng đó, không import dòng đó', () => {
    const csv = ['title,url,description,budget_min', 'A,https://x.com/a,desc,abc'].join('\n');
    const { jobs, errors } = parseManualImport(csv);
    expect(jobs).toHaveLength(0);
    expect(errors).toEqual([{ line: 2, message: 'budget_min: không phải số ("abc")' }]);
  });

  it('ô chứa xuống dòng trong ngoặc kép không làm vỡ số dòng', () => {
    const csv = 'title,url,description\n"A\nB",https://x.com/a,"mô tả"';
    const { jobs, errors } = parseManualImport(csv);
    expect(errors).toEqual([]);
    expect(jobs).toHaveLength(1);
    expect(jobs[0].title).toBe('A\nB');
  });
});

describe('parseManualImport — biên', () => {
  it('dữ liệu trống', () => {
    const { jobs, errors } = parseManualImport('   ');
    expect(jobs).toHaveLength(0);
    expect(errors[0].message).toContain('trống');
  });

  it('JSON hỏng bắt đầu bằng [ → báo lỗi JSON thay vì đọc CSV', () => {
    const { errors } = parseManualImport('[{title:}]');
    expect(errors).toHaveLength(1);
    expect(errors[0].message).toContain('JSON không hợp lệ');
  });
});
