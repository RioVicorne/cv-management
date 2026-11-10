// R2 helpers — file CV gốc nằm ở prefix cvs/<userId>/ (FDD 1.1).

export function cvFileKey(userId: string, fileName: string): string {
  const safeName = fileName.replace(/[^\w.\-]+/g, '_').slice(-80);
  return `cvs/${userId}/${crypto.randomUUID()}-${safeName}`;
}

export async function putCvFile(storage: R2Bucket, key: string, file: File): Promise<void> {
  await storage.put(key, await file.arrayBuffer(), {
    httpMetadata: { contentType: file.type || 'application/octet-stream' },
  });
}

export async function deleteByKey(storage: R2Bucket, key: string | null): Promise<void> {
  if (key) await storage.delete(key);
}

// Xoá MỌI object user-owned theo 2 prefix: cvs/<userId>/ (CV upload — FDD 1.1)
// và users/<userId>/ (tệp ví giấy tờ — src/lib/documents.ts). Dùng khi user tự
// xoá tài khoản (ADR-206): list từng prefix (phân trang) rồi batch delete.
export async function deleteAllUserFiles(storage: R2Bucket, userId: string): Promise<void> {
  const prefixes = [`cvs/${userId}/`, `users/${userId}/`];
  for (const prefix of prefixes) {
    let cursor: string | undefined;
    do {
      const listed = await storage.list({ prefix, cursor });
      if (listed.objects.length > 0) {
        await storage.delete(listed.objects.map((object) => object.key));
      }
      cursor = listed.truncated ? listed.cursor : undefined;
    } while (cursor);
  }
}
