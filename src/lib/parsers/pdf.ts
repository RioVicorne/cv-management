// Parse PDF → text bằng unpdf (edge-compatible, chạy trên Workers).

export async function parsePdf(data: ArrayBuffer): Promise<string> {
  const { extractText, getDocumentProxy } = await import('unpdf');
  const pdf = await getDocumentProxy(new Uint8Array(data));
  const { text } = await extractText(pdf, { mergePages: true });
  if (!text.trim()) {
    throw new Error('PDF không có text trích xuất được (có thể là scan ảnh — MVP chưa hỗ trợ OCR)');
  }
  return text;
}
