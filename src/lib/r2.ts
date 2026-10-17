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
