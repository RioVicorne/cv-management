import { describe, expect, it } from 'vitest';
import { allowAuthAttempt, allowUserAction, clearAuthBucket, isAuthBlocked, recordAuthFailure } from '@/lib/auth/rate-limit';
import { createAuthDb, testRequest } from '@/testing/d1';

describe('rate limit (bảng auth_rate_limits, cửa sổ 15 phút)', () => {
  it('cho tới limit rồi chặn, đếm theo action:ip', async () => {
    const db = createAuthDb();
    const request = testRequest('https://app.example.com/api/auth/email/login', '1.1.1.1');
    for (let i = 0; i < 3; i++) expect(await allowAuthAttempt(db, 'login', request, 3)).toBe(true);
    expect(await allowAuthAttempt(db, 'login', request, 3)).toBe(false);
    // ip khác → bucket riêng, không bị ảnh hưởng
    expect(await allowAuthAttempt(db, 'login', testRequest('https://app.example.com', '2.2.2.2'), 3)).toBe(true);
    // action khác → bucket riêng
    expect(await allowAuthAttempt(db, 'reset', request, 3)).toBe(true);
  });

  it('hết cửa sổ (reset_at quá khứ) → đếm về 1 và cho phép lại', async () => {
    const db = createAuthDb();
    const request = testRequest('https://app.example.com', '3.3.3.3');
    expect(await allowAuthAttempt(db, 'login', request, 1)).toBe(true);
    expect(await allowAuthAttempt(db, 'login', request, 1)).toBe(false);
    await db.prepare("UPDATE auth_rate_limits SET reset_at = datetime('now', '-20 minutes') WHERE bucket = 'login:3.3.3.3'").run();
    expect(await allowAuthAttempt(db, 'login', request, 1)).toBe(true);
    const row = await db.prepare('SELECT attempts FROM auth_rate_limits WHERE bucket = ?').bind('login:3.3.3.3').first<{ attempts: number }>();
    expect(row?.attempts).toBe(1);
  });

  it('bucket tồn đọng cũ không chặn — đếm lại từ 1; việc xóa là của cron purge (cleanup.ts)', async () => {
    const db = createAuthDb();
    await db
      .prepare("INSERT INTO auth_rate_limits (bucket, attempts, reset_at) VALUES ('login:9.9.9.9', 5, datetime('now', '-2 days'))")
      .run();
    // ip KHÁC vẫn bình thường
    expect(await allowAuthAttempt(db, 'login', testRequest('https://app.example.com', '8.8.8.8'), 3)).toBe(true);
    // bucket cũ bị chạm lại → reset_at đã quá khứ → đếm về 1, không kế thừa attempts=5
    expect(await allowAuthAttempt(db, 'login', testRequest('https://app.example.com', '9.9.9.9'), 3)).toBe(true);
    const row = await db.prepare('SELECT attempts FROM auth_rate_limits WHERE bucket = ?').bind('login:9.9.9.9').first<{ attempts: number }>();
    expect(row?.attempts).toBe(1);
  });
});

describe('allowUserAction — rate limit endpoint LLM theo user (ADR-054)', () => {
  it('cho tới limit rồi chặn; user khác và action khác có bucket riêng', async () => {
    const db = createAuthDb();
    for (let i = 0; i < 5; i++) expect(await allowUserAction(db, 'llm-extract', 'u-1', 5)).toBe(true);
    expect(await allowUserAction(db, 'llm-extract', 'u-1', 5)).toBe(false); // user 1 chạm trần
    expect(await allowUserAction(db, 'llm-extract', 'u-2', 5)).toBe(true); // user khác không bị ảnh hưởng
    expect(await allowUserAction(db, 'llm-tailor', 'u-1', 5)).toBe(true); // action khác bucket riêng
  });

  it('không đụng bucket IP của allowAuthAttempt cùng tên action', async () => {
    const db = createAuthDb();
    for (let i = 0; i < 5; i++) await allowUserAction(db, 'llm-extract', 'u-1', 5);
    expect(await allowUserAction(db, 'llm-extract', 'u-1', 5)).toBe(false);
    // auth attempt theo IP vẫn hoạt động — tiền tố bucket khác nhau
    const request = testRequest('https://app.example.com/api/auth/email/login', '1.1.1.1');
    expect(await allowAuthAttempt(db, 'llm-extract', request, 3)).toBe(true);
  });

  it('hết cửa sổ 15 phút → đếm lại từ 1', async () => {
    const db = createAuthDb();
    expect(await allowUserAction(db, 'llm-tailor', 'u-9', 1)).toBe(true);
    expect(await allowUserAction(db, 'llm-tailor', 'u-9', 1)).toBe(false);
    await db
      .prepare("UPDATE auth_rate_limits SET reset_at = datetime('now', '-20 minutes') WHERE bucket = ?")
      .bind('llm-tailor:u:u-9')
      .run();
    expect(await allowUserAction(db, 'llm-tailor', 'u-9', 1)).toBe(true);
  });
});

describe('khóa theo email sau N lần sai (ADR-058) — isAuthBlocked/recordAuthFailure/clearAuthBucket', () => {
  it('chưa chạm limit → không khóa; đạt limit → khóa; bucket khác không dính lây', async () => {
    const db = createAuthDb();
    expect(await isAuthBlocked(db, 'login-fail:a@x.com', 5)).toBe(false); // chưa có bucket
    for (let i = 0; i < 4; i++) await recordAuthFailure(db, 'login-fail:a@x.com');
    expect(await isAuthBlocked(db, 'login-fail:a@x.com', 5)).toBe(false); // 4 < 5
    await recordAuthFailure(db, 'login-fail:a@x.com'); // lần 5
    expect(await isAuthBlocked(db, 'login-fail:a@x.com', 5)).toBe(true);
    expect(await isAuthBlocked(db, 'login-fail:b@x.com', 5)).toBe(false); // email khác bucket riêng
  });

  it('hết cửa sổ 15 phút → hết khóa và đếm lại từ 1', async () => {
    const db = createAuthDb();
    for (let i = 0; i < 5; i++) await recordAuthFailure(db, 'login-fail:a@x.com');
    expect(await isAuthBlocked(db, 'login-fail:a@x.com', 5)).toBe(true);
    await db
      .prepare("UPDATE auth_rate_limits SET reset_at = datetime('now', '-1 minute') WHERE bucket = 'login-fail:a@x.com'")
      .run();
    expect(await isAuthBlocked(db, 'login-fail:a@x.com', 5)).toBe(false);
    await recordAuthFailure(db, 'login-fail:a@x.com'); // reset_at quá khứ → đếm về 1
    const row = await db.prepare('SELECT attempts FROM auth_rate_limits WHERE bucket = ?').bind('login-fail:a@x.com').first<{ attempts: number }>();
    expect(row?.attempts).toBe(1);
  });

  it('clearAuthBucket xóa hẳn — đăng nhập đúng mở khóa ngay lập tức', async () => {
    const db = createAuthDb();
    for (let i = 0; i < 5; i++) await recordAuthFailure(db, 'login-fail:a@x.com');
    await clearAuthBucket(db, 'login-fail:a@x.com');
    expect(await isAuthBlocked(db, 'login-fail:a@x.com', 5)).toBe(false);
    const row = await db.prepare('SELECT attempts FROM auth_rate_limits WHERE bucket = ?').bind('login-fail:a@x.com').first();
    expect(row).toBeNull();
  });

  it('recordAuthFailure không đụng bucket IP cùng action', async () => {
    const db = createAuthDb();
    await recordAuthFailure(db, 'login-fail:a@x.com');
    const request = testRequest('https://app.example.com', '1.1.1.1');
    expect(await allowAuthAttempt(db, 'login', request, 10)).toBe(true); // IP bucket vẫn 1/10
  });
});
