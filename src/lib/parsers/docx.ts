// Parse DOCX → text bằng mammoth (extractRawText, không xử lý ảnh/format).

export async function parseDocx(data: ArrayBuffer): Promise<string> {
  const mammoth = await import('mammoth');
  const { Buffer } = await import('node:buffer');
  const result = await mammoth.default.extractRawText({ buffer: Buffer.from(data) });
  if (!result.value.trim()) {
    throw new Error('DOCX không có text trích xuất được');
  }
  return result.value;
}
