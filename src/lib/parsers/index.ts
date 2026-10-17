// Dispatcher parse file CV theo loại (FDD 1.2) + giới hạn an toàn.

export const MAX_FILE_BYTES = 10 * 1024 * 1024; // 10MB

export type SupportedType = 'pdf' | 'docx' | 'text';

export function detectType(fileName: string, mimeType: string): SupportedType | null {
  const ext = fileName.toLowerCase().split('.').pop() ?? '';
  if (ext === 'pdf' || mimeType === 'application/pdf') return 'pdf';
  if (ext === 'docx' || mimeType === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document')
    return 'docx';
  if (ext === 'txt' || ext === 'md' || mimeType.startsWith('text/')) return 'text';
  return null;
}

export async function parseCvFile(file: File): Promise<string> {
  if (file.size > MAX_FILE_BYTES) {
    throw new Error(`File quá lớn (${(file.size / 1024 / 1024).toFixed(1)}MB) — giới hạn 10MB`);
  }
  const type = detectType(file.name, file.type);
  if (!type) {
    throw new Error('Định dạng không hỗ trợ — dùng PDF, DOCX hoặc TXT (hoặc dán văn bản)');
  }
  const data = await file.arrayBuffer();
  switch (type) {
    case 'pdf': {
      const { parsePdf } = await import('./pdf');
      return parsePdf(data);
    }
    case 'docx': {
      const { parseDocx } = await import('./docx');
      return parseDocx(data);
    }
    case 'text':
      return new TextDecoder().decode(data);
  }
}

/** Chuẩn hóa raw text trước khi gửi LLM / lưu DB: gộp whitespace dư thừa. */
export function normalizeText(text: string): string {
  return text
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
