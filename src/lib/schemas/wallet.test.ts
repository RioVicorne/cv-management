import { describe, expect, it } from 'vitest';
import { cvProfileSchema } from './profile';
import { emptyWalletBundle, walletBasicSchema, walletBundleToProfile, type WalletBasic } from './wallet';

function bundleWith(basic: Partial<WalletBasic>) {
  const bundle = emptyWalletBundle();
  bundle.basicInfo = { id: 'b-1', data: walletBasicSchema.parse(basic), updatedAt: '2026-11-07 00:00:00' };
  return bundle;
}

describe('walletBasicSchema — trường onboarding nhanh (ADR-188)', () => {
  it('yearsExperience: nhận số nguyên 0–45 và chuỗi số (trim); null/rỗng → undefined', () => {
    expect(walletBasicSchema.parse({ yearsExperience: 0 }).yearsExperience).toBe(0);
    expect(walletBasicSchema.parse({ yearsExperience: 45 }).yearsExperience).toBe(45);
    expect(walletBasicSchema.parse({ yearsExperience: ' 3 ' }).yearsExperience).toBe(3);
    expect(walletBasicSchema.parse({ yearsExperience: null }).yearsExperience).toBeUndefined();
    expect(walletBasicSchema.parse({ yearsExperience: '  ' }).yearsExperience).toBeUndefined();
    expect(walletBasicSchema.parse({}).yearsExperience).toBeUndefined();
  });

  it('yearsExperience: từ chối âm, > 45, số lẻ, chữ', () => {
    for (const bad of [-1, 46, 2.5, 'abc', true]) {
      expect(walletBasicSchema.safeParse({ yearsExperience: bad }).success).toBe(false);
    }
  });

  it('jobInterest: chỉ freelance | full_time | any; rỗng → undefined', () => {
    expect(walletBasicSchema.parse({ jobInterest: 'freelance' }).jobInterest).toBe('freelance');
    expect(walletBasicSchema.parse({ jobInterest: ' full_time ' }).jobInterest).toBe('full_time');
    expect(walletBasicSchema.parse({ jobInterest: 'any' }).jobInterest).toBe('any');
    expect(walletBasicSchema.parse({ jobInterest: '' }).jobInterest).toBeUndefined();
    expect(walletBasicSchema.parse({ jobInterest: null }).jobInterest).toBeUndefined();
    expect(walletBasicSchema.safeParse({ jobInterest: 'part_time' }).success).toBe(false);
  });

  it('dữ liệu cũ không có 2 trường mới vẫn parse như trước', () => {
    const parsed = walletBasicSchema.parse({ fullName: 'An', headline: 'Dev', email: '' });
    expect(parsed).toEqual({ fullName: 'An', headline: 'Dev', summary: '' });
  });
});

describe('walletBundleToProfile — summary kèm tín hiệu onboarding', () => {
  it('ghép số năm kinh nghiệm + loại hình việc vào summary', () => {
    const profile = walletBundleToProfile(bundleWith({ fullName: 'An', yearsExperience: 3, jobInterest: 'freelance' }));
    expect(profile.summary).toBe('· 3 năm kinh nghiệm · Mong muốn việc freelance');
    // bản chiếu vẫn đúng kiểu CVProfile mà matching đọc
    expect(cvProfileSchema.safeParse(profile).success).toBe(true);
  });

  it('nối sau summary có sẵn; full_time có nhãn riêng; 0 năm vẫn được ghi', () => {
    const profile = walletBundleToProfile(
      bundleWith({ summary: 'Lập trình viên web.', yearsExperience: 0, jobInterest: 'full_time' })
    );
    expect(profile.summary).toBe('Lập trình viên web. · 0 năm kinh nghiệm · Mong muốn việc full-time');
  });

  it("jobInterest 'any' không thêm gì; không có tín hiệu → summary giữ nguyên", () => {
    expect(walletBundleToProfile(bundleWith({ summary: 'Tóm tắt', jobInterest: 'any' })).summary).toBe('Tóm tắt');
    expect(walletBundleToProfile(bundleWith({ summary: ' Tóm tắt \n' })).summary).toBe(' Tóm tắt \n');
    expect(walletBundleToProfile(emptyWalletBundle()).summary).toBe('');
  });

  it('không lặp mảnh đã có trong summary (chiếu nhiều lần vẫn ổn định)', () => {
    const once = walletBundleToProfile(bundleWith({ yearsExperience: 5, jobInterest: 'freelance' })).summary;
    const again = walletBundleToProfile(bundleWith({ summary: once, yearsExperience: 5, jobInterest: 'freelance' })).summary;
    expect(again).toBe(once);
  });
});
