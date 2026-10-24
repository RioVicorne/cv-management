import { describe, expect, it } from 'vitest';
import {
  consumePasskeyChallenge,
  createPasskeyChallenge,
  deletePasskey,
  getPasskeyCredential,
  listPasskeyCredentialIds,
  listPasskeys,
  passkeyRp,
  savePasskeyCredential,
  touchPasskey,
} from '@/lib/auth/passkey';
import { createAuthDb } from '@/testing/d1';

describe('passkey — rp suy từ request URL (ADR-059)', () => {
  it('localhost giữ nguyên port ở origin, rpID chỉ hostname', () => {
    expect(passkeyRp(new URL('http://localhost:4321/api/auth/passkey/auth/options'))).toEqual({
      rpID: 'localhost',
      origin: 'http://localhost:4321',
    });
  });

  it('staging/production https chuẩn', () => {
    expect(passkeyRp(new URL('https://staging.resuforge.vn/'))).toEqual({
      rpID: 'staging.resuforge.vn',
      origin: 'https://staging.resuforge.vn',
    });
  });
});

describe('passkey — challenge một lần, TTL 5 phút', () => {
  it('consume đúng purpose trả user_id; dùng lần 2 → undefined', async () => {
    const db = createAuthDb();
    const challenge = await createPasskeyChallenge(db, 'register', 'user-1');
    expect(await consumePasskeyChallenge(db, challenge, 'register')).toBe('user-1');
    // challenge đã bị xóa — dùng lại không được
    expect(await consumePasskeyChallenge(db, challenge, 'register')).toBeUndefined();
  });

  it('challenge auth usernameless → consume trả null (user_id NULL)', async () => {
    const db = createAuthDb();
    const challenge = await createPasskeyChallenge(db, 'auth', null);
    expect(await consumePasskeyChallenge(db, challenge, 'auth')).toBeNull();
  });

  it('sai purpose → không consume được', async () => {
    const db = createAuthDb();
    const challenge = await createPasskeyChallenge(db, 'auth', null);
    expect(await consumePasskeyChallenge(db, challenge, 'register')).toBeUndefined();
    // vẫn còn nguyên cho đúng purpose
    expect(await consumePasskeyChallenge(db, challenge, 'auth')).toBeNull();
  });

  it('hết hạn 5 phút → không dùng được', async () => {
    const db = createAuthDb();
    const challenge = await createPasskeyChallenge(db, 'register', 'user-1');
    await db
      .prepare("UPDATE passkey_challenges SET expires_at = datetime('now', '-1 minute') WHERE challenge = ?")
      .bind(challenge)
      .run();
    expect(await consumePasskeyChallenge(db, challenge, 'register')).toBeUndefined();
  });
});

describe('passkey — credential CRUD', () => {
  const publicKey = new Uint8Array([1, 2, 3, 4, 5]);

  // passkey_credentials có FK users(id) — seed user thật trước khi gắn credential
  async function seedCredential(db: D1Database, credentialId = 'cred-1', userId = 'user-1') {
    await db
      .prepare('INSERT INTO users (id, primary_auth_key, email) VALUES (?, ?, ?)')
      .bind(userId, `email:${userId}@x.com`, `${userId}@x.com`)
      .run();
    await savePasskeyCredential(db, {
      userId,
      credentialId,
      publicKey,
      counter: 3,
      transports: ['internal'],
      deviceType: 'multiDevice',
      backedUp: true,
      name: 'MacBook',
    });
  }

  it('save → get: trả đúng public key, counter, transports', async () => {
    const db = createAuthDb();
    await seedCredential(db);
    const stored = await getPasskeyCredential(db, 'cred-1');
    expect(stored).toMatchObject({ userId: 'user-1', counter: 3, transports: ['internal'] });
    expect(Array.from(stored!.publicKey)).toEqual([1, 2, 3, 4, 5]);
  });

  it('touchPasskey cập nhật counter + last_used_at; listPasskeys thấy ngày dùng cuối', async () => {
    const db = createAuthDb();
    await seedCredential(db);
    await touchPasskey(db, 'cred-1', 7);
    expect((await getPasskeyCredential(db, 'cred-1'))?.counter).toBe(7);
    const items = await listPasskeys(db, 'user-1');
    expect(items).toHaveLength(1);
    expect(items[0].lastUsedAt).not.toBeNull();
    expect(items[0].name).toBe('MacBook');
  });

  it('deletePasskey chỉ xóa được passkey của chính mình', async () => {
    const db = createAuthDb();
    await seedCredential(db, 'cred-1', 'user-1');
    expect(await deletePasskey(db, 'user-2', 'cred-1')).toBe(false); // người khác → không xóa được
    expect(await deletePasskey(db, 'user-1', 'cred-1')).toBe(true);
    expect(await getPasskeyCredential(db, 'cred-1')).toBeNull();
    expect(await deletePasskey(db, 'user-1', 'cred-1')).toBe(false); // đã xóa rồi
  });

  it('listPasskeyCredentialIds cho excludeCredentials, parse transports JSON', async () => {
    const db = createAuthDb();
    await seedCredential(db, 'cred-1', 'user-1');
    await savePasskeyCredential(db, {
      userId: 'user-1',
      credentialId: 'cred-2',
      publicKey,
      counter: 0,
      deviceType: 'singleDevice',
      backedUp: false,
      name: null,
    }); // không transports
    const ids = await listPasskeyCredentialIds(db, 'user-1');
    expect(ids).toHaveLength(2);
    expect(ids.find((c) => c.id === 'cred-1')?.transports).toEqual(['internal']);
    expect(ids.find((c) => c.id === 'cred-2')?.transports).toBeUndefined();
    expect(await listPasskeyCredentialIds(db, 'user-2')).toHaveLength(0);
  });
});
