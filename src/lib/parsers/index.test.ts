import { describe, expect, it } from 'vitest';
import { detectType, normalizeText, parseCvFile, MAX_FILE_BYTES } from './index';

describe('detectType', () => {
  it('nhận diện theo extension', () => {
    expect(detectType('cv.pdf', '')).toBe('pdf');
    expect(detectType('cv.DOCX', '')).toBe('docx');
    expect(detectType('cv.txt', '')).toBe('text');
    expect(detectType('cv.md', '')).toBe('text');
  });

  it('nhận diện theo mime khi extension lạ', () => {
    expect(detectType('cv.dat', 'application/pdf')).toBe('pdf');
    expect(detectType('cv.bin', 'text/plain')).toBe('text');
  });

  it('từ chối loại lạ', () => {
    expect(detectType('photo.jpg', 'image/jpeg')).toBeNull();
    expect(detectType('cv.doc', 'application/msword')).toBeNull();
  });
});

describe('normalizeText', () => {
  it('gộp whitespace, chuẩn hóa xuống dòng', () => {
    expect(normalizeText('a  b\t c\r\n\r\n\r\nd')).toBe('a b c\n\nd');
  });
});

describe('parseCvFile', () => {
  it('từ chối file quá lớn', async () => {
    const big = new File([new ArrayBuffer(8)], 'cv.pdf');
    Object.defineProperty(big, 'size', { value: MAX_FILE_BYTES + 1 });
    await expect(parseCvFile(big)).rejects.toThrow(/quá lớn/);
  });

  it('từ chối định dạng không hỗ trợ', async () => {
    const f = new File([new ArrayBuffer(8)], 'photo.jpg');
    Object.defineProperty(f, 'type', { value: 'image/jpeg' });
    await expect(parseCvFile(f)).rejects.toThrow(/không hỗ trợ/);
  });

  it('text passthrough', async () => {
    const f = new File(['Kinh nghiệm: 5 năm React'], 'cv.txt', { type: 'text/plain' });
    expect(await parseCvFile(f)).toContain('React');
  });
});
