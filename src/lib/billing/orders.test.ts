import { describe, expect, it } from 'vitest';
import { createAuthDb } from '@/testing/d1';
import type { CreditPack } from '@/lib/billing/packs';
import {
  cancelPendingOrder,
  createOrder,
  decideReconciliation,
  expectedReceivingAccounts,
  expireStaleOrders,
  generateOrderCode,
  getLedgerStats,
  getOrderByCode,
  listPendingOrdersForUser,
  listTransactionsForAdmin,
  manualConfirm,
  markPaid,
  markTxnMatched,
  recordSepayTransaction,
  refundOrder,
  type OrderRow,
  type SepayTxnRecord,
} from './orders';

// ADR-198 — đơn mua gói việc + đối soát SePay: mã memo 8 ký tự 1-lần-dùng,
// 3 điều kiện (pending + đúng tiền + txn chưa xử lý), markPaid 1 transaction.

const USER = 'u-buy';

const PACK_10: CreditPack = { id: 'pack_10', credits: 10, title: 'Gói 10 việc', tagline: '', amountVnd: 99_000 };
const PACK_25: CreditPack = { id: 'pack_25', credits: 25, title: 'Gói 25 việc', tagline: '', amountVnd: 199_000 };

async function setup(): Promise<D1Database> {
  const db = createAuthDb();
  await db
    .prepare("INSERT INTO users (id, primary_auth_key, email, name, onboarded) VALUES (?, ?, ?, 'U', 1)")
    .bind(USER, `google:${USER}`, `${USER}@example.com`)
    .run();
  return db;
}

async function creditsOf(db: D1Database, userId: string): Promise<number> {
  const row = await db.prepare('SELECT match_credits FROM users WHERE id = ?').bind(userId).first<{ match_credits: number }>();
  return row?.match_credits ?? -1;
}

describe('generateOrderCode — mã memo 8 ký tự', () => {
  it('đúng tiền tố VNH + 5 ký tự, bảng chữ không mơ hồ', () => {
    for (let i = 0; i < 50; i++) {
      const code = generateOrderCode();
      expect(code).toMatch(/^VNH[2-9A-HJKMNP-Z]{5}$/);
      expect(code).not.toMatch(/[0O1IL0]/);
    }
  });

  it('không trùng lặp đáng kể trong 200 lần sinh', () => {
    const seen = new Set(Array.from({ length: 200 }, () => generateOrderCode()));
    expect(seen.size).toBeGreaterThan(190);
  });
});

describe('createOrder — tạo + tái dùng đơn pending', () => {
  it('tạo đơn pending mới với mã + TTL 5 phút', async () => {
    const db = await setup();
    const res = await createOrder(db, USER, PACK_10);
    expect(res.ok && !res.reused).toBe(true);
    if (!res.ok) return;
    expect(res.order.code).toMatch(/^VNH/);
    expect(res.order.status).toBe('pending');
    expect(res.order.amountVnd).toBe(99_000);
  });

  it('cùng gói + cùng giá → tái dùng đơn pending, không đẻ đơn mới', async () => {
    const db = await setup();
    const a = await createOrder(db, USER, PACK_10);
    const b = await createOrder(db, USER, PACK_10);
    expect(a.ok && b.ok).toBe(true);
    if (!a.ok || !b.ok) return;
    expect(b.reused).toBe(true);
    expect(b.order.id).toBe(a.order.id);
  });

  it('quá 3 đơn pending → too_many_pending', async () => {
    const db = await setup();
    for (let i = 0; i < 3; i++) {
      await createOrder(db, USER, { ...PACK_10, id: `pack_x${i}`, amountVnd: 50_000 + i });
    }
    const res = await createOrder(db, USER, PACK_25);
    expect(res).toEqual({ ok: false, reason: 'too_many_pending' });
  });
});

describe('listPendingOrdersForUser — đơn chờ thanh toán trang Nâng cấp /upgrade (ADR-223)', () => {
  it('chỉ lấy đơn pending còn hạn của đúng user, mới nhất trước', async () => {
    const db = await setup();
    await createOrder(db, USER, PACK_10);
    await createOrder(db, USER, PACK_25);
    // đơn đã paid + đơn hết hạn + đơn của user khác → đều không hiện
    const paid = await createOrder(db, USER, { ...PACK_25, id: 'pack_paid', amountVnd: 111_000 });
    if (paid.ok) await markPaid(db, paid.order, 'txn-1', 111_000, '{}');
    await db
      .prepare(
        `INSERT INTO orders (id, code, user_id, pack_id, credits, amount_vnd, status, expires_at)
         VALUES ('o-exp', 'VNHEXP01', ?, 'pack_10', 10, 99_000, 'pending', datetime('now', '-1 hour'))`
      )
      .bind(USER)
      .run();
    await db
      .prepare("INSERT INTO users (id, primary_auth_key, email, name, onboarded) VALUES ('u2', 'google:u2', 'u2@example.com', 'U2', 1)")
      .run();
    await createOrder(db, 'u2', PACK_10);

    const rows = await listPendingOrdersForUser(db, USER);
    expect(rows).toHaveLength(2);
    expect(rows.every((r) => r.userId === USER && r.status === 'pending')).toBe(true);
    expect(rows.map((r) => r.packId)).toEqual(['pack_25', 'pack_10']);
  });
});

describe('cancelPendingOrder — hủy đơn từ trang checkout (ADR-232)', () => {
  it('đơn pending của đúng user → cancelled, trả true', async () => {
    const db = await setup();
    const res = await createOrder(db, USER, PACK_10);
    if (!res.ok) throw new Error('setup');
    const ok = await cancelPendingOrder(db, USER, res.order.code);
    expect(ok).toBe(true);
    const after = await getOrderByCode(db, res.order.code);
    expect(after?.status).toBe('cancelled');
    // hủy lần 2 (đã cancelled) → false, không đụng gì thêm
    expect(await cancelPendingOrder(db, USER, res.order.code)).toBe(false);
  });

  it('đơn của user khác / đã paid → không hủy được', async () => {
    const db = await setup();
    await db
      .prepare("INSERT INTO users (id, primary_auth_key, email, name, onboarded) VALUES ('u2', 'google:u2', 'u2@example.com', 'U2', 1)")
      .run();
    const other = await createOrder(db, 'u2', PACK_10);
    if (!other.ok) throw new Error('setup');
    // sai user
    expect(await cancelPendingOrder(db, USER, other.order.code)).toBe(false);
    // đã paid
    const mine = await createOrder(db, USER, PACK_25);
    if (!mine.ok) throw new Error('setup');
    await markPaid(db, mine.order, 'txn-cancel-1', 199_000, '{}');
    expect(await cancelPendingOrder(db, USER, mine.order.code)).toBe(false);
    const after = await getOrderByCode(db, mine.order.code);
    expect(after?.status).toBe('paid');
  });
});

describe('decideReconciliation — 3 điều kiện đối soát', () => {
  const order = {
    id: 'o1',
    code: 'VNHAB234',
    userId: USER,
    packId: 'pack_10',
    credits: 10,
    amountVnd: 99_000,
    status: 'pending',
    sepayTxnId: null,
    paidAmountVnd: null,
    paidAt: null,
    createdAt: '2026-11-08 00:00:00',
    expiresAt: '2026-11-09 00:00:00',
  } satisfies OrderRow;

  it('đơn pending + đúng số tiền → pay', () => {
    expect(
      decideReconciliation({ txnId: '92704', accountNumber: '8886612856', transferType: 'in', code: 'VNHAB234', transferAmount: 99_000 }, order)
    ).toEqual({ kind: 'pay', order });
  });

  it('khớp mã nhưng sai số tiền → mismatch', () => {
    const res = decideReconciliation(
      { txnId: '92704', accountNumber: '8886612856', transferType: 'in', code: 'VNHAB234', transferAmount: 50_000 },
      order
    );
    expect(res.kind).toBe('mismatch');
  });

  it('không có đơn khớp mã → unmatched', () => {
    expect(
      decideReconciliation({ txnId: '92704', accountNumber: '8886612856', transferType: 'in', code: 'VNHZZZZZ', transferAmount: 99_000 }, null)
    ).toEqual({ kind: 'unmatched' });
  });
});

// ADR-297: prod nhận CẢ giao dịch thật (webhook Live) LẪN giả lập SePay Test
// mode (webhook testmode thứ hai cùng key) — allowlist STK thay check 1-STK.
describe('expectedReceivingAccounts — allowlist STK nhận đối soát (ADR-297)', () => {
  it('SEPAY_WEBHOOK_ACCOUNTS: nhiều STK phẩy/khoảng trắng, dedupe, bỏ ô rỗng', () => {
    expect(expectedReceivingAccounts({ SEPAY_WEBHOOK_ACCOUNTS: '8886612856, 0000000001' })).toEqual(['8886612856', '0000000001']);
    expect(expectedReceivingAccounts({ SEPAY_WEBHOOK_ACCOUNTS: '8886612856  0000000001,, 8886612856 ' })).toEqual(['8886612856', '0000000001']);
    expect(expectedReceivingAccounts({ SEPAY_WEBHOOK_ACCOUNTS: ' , ' })).toEqual([]);
  });

  it('rỗng → fallback ADR-234 (SEPAY_WEBHOOK_ACCOUNT) → SEPAY_BANK_ACCOUNT → []', () => {
    expect(expectedReceivingAccounts({ SEPAY_WEBHOOK_ACCOUNT: '0000000001', SEPAY_BANK_ACCOUNT: '8886612856' })).toEqual(['0000000001']);
    expect(expectedReceivingAccounts({ SEPAY_BANK_ACCOUNT: '8886612856' })).toEqual(['8886612856']);
    // whitespace-only rơi xuống fallback như hành vi `||` cũ của ADR-234
    expect(expectedReceivingAccounts({ SEPAY_WEBHOOK_ACCOUNT: '   ', SEPAY_BANK_ACCOUNT: '8886612856' })).toEqual(['8886612856']);
    expect(expectedReceivingAccounts({})).toEqual([]); // caller fail-closed F21
  });
});

describe('allowlist STK — sandbox testmode thanh toán được, STK lạ thì không (ADR-297)', () => {
  const ENV = { SEPAY_WEBHOOK_ACCOUNTS: '8886612856,0000000001' };
  const rec = (over: Partial<SepayTxnRecord> = {}): SepayTxnRecord => ({
    txnId: 'sb1',
    gateway: 'VPBank',
    accountNumber: '0000000001',
    subAccount: null,
    transferType: 'in',
    amountVnd: 99_000,
    code: null,
    content: null,
    description: null,
    referenceCode: 'SB1A2B3C4D5E',
    transactionDate: '2026-11-21 12:00:00',
    accumulatedVnd: null,
    ...over,
  });

  it('txn từ STK sandbox (webhook testmode) + đúng mã + đúng tiền → pay + cộng credit', async () => {
    const db = await setup();
    const created = await createOrder(db, USER, PACK_10);
    if (!created.ok) throw new Error('seed fail');
    const order = created.order;

    expect(await recordSepayTransaction(db, rec({ code: order.code }), '{}')).toBe(true);
    // filter đầu tiên của webhook (ADR-297): STK sandbox nằm trong allowlist
    expect(expectedReceivingAccounts(ENV)).toContain('0000000001');
    const decision = decideReconciliation(
      { txnId: 'sb1', accountNumber: '0000000001', transferType: 'in', code: order.code, transferAmount: 99_000 },
      await getOrderByCode(db, order.code)
    );
    expect(decision.kind).toBe('pay');
    if (decision.kind !== 'pay') return;
    expect(await markPaid(db, decision.order, 'sb1', 99_000, '{}')).toBe(true);
    await markTxnMatched(db, 'sb1', order.id);
    await expect(creditsOf(db, USER)).resolves.toBe(20 + 10);
  });

  it('txn từ STK NGOÀI allowlist → chỉ ghi sổ, KHÔNG pay dù đúng mã + đúng tiền', async () => {
    const db = await setup();
    const created = await createOrder(db, USER, PACK_10);
    if (!created.ok) throw new Error('seed fail');

    expect(await recordSepayTransaction(db, rec({ txnId: 'stranger', accountNumber: '9999999999', code: created.order.code }), '{}')).toBe(true);
    // filter webhook chặn trước khi tới decideReconciliation — đơn nguyên vẹn
    expect(expectedReceivingAccounts(ENV)).not.toContain('9999999999');
    expect((await getOrderByCode(db, created.order.code))?.status).toBe('pending');
    await expect(creditsOf(db, USER)).resolves.toBe(20);
  });
});

describe('đối soát đầy đủ trên D1 thật', () => {
  const txnRec = (over: Partial<SepayTxnRecord> = {}): SepayTxnRecord => ({
    txnId: '92704',
    gateway: 'BIDV',
    accountNumber: '8886612856',
    subAccount: null,
    transferType: 'in',
    amountVnd: 99_000,
    code: null,
    content: null,
    description: null,
    referenceCode: null,
    transactionDate: '2026-11-08 14:00:00',
    accumulatedVnd: null,
    ...over,
  });

  it('pay: markPaid cộng đúng số việc, webhook trùng không cộng đôi', async () => {
    const db = await setup();
    const created = await createOrder(db, USER, PACK_10);
    if (!created.ok) throw new Error('seed fail');
    const order = created.order;

    // Webhook 1: txn mới → ghi sổ → pay
    expect(await recordSepayTransaction(db, txnRec({ code: order.code }), '{}')).toBe(true);
    const txn = { txnId: '92704', accountNumber: '8886612856', transferType: 'in', code: order.code, transferAmount: 99_000 };
    const decision = decideReconciliation(txn, await getOrderByCode(db, order.code));
    expect(decision.kind).toBe('pay');
    if (decision.kind !== 'pay') return;
    expect(await markPaid(db, decision.order, '92704', 99_000, '{}')).toBe(true);
    await markTxnMatched(db, '92704', order.id);
    await expect(creditsOf(db, USER)).resolves.toBe(20 + 10);

    // Webhook 2 (SePay retry cùng txn id) → dedup sổ giao dịch chặn trước markPaid
    expect(await recordSepayTransaction(db, txnRec({ code: order.code }), '{}')).toBe(false);
    // Kể cả markPaid lặp trực tiếp: guard status='pending' chặn + EXISTS chặn cộng
    const paidOrder = (await getOrderByCode(db, order.code))!;
    expect(await markPaid(db, paidOrder, '92704', 99_000, '{}')).toBe(false);
    await expect(creditsOf(db, USER)).resolves.toBe(20 + 10);
  });

  it('F22: sai số tiền → đơn GIỮ pending (không khóa auto-pay); giao dịch ĐÚNG tiền sau đó vẫn pay 1 lần', async () => {
    const db = await setup();
    const created = await createOrder(db, USER, PACK_25);
    if (!created.ok) throw new Error('seed fail');
    const order = created.order;

    // Giao dịch nháp: đúng memo, sai tiền (trước đây markMismatch khóa đơn vĩnh viễn)
    await recordSepayTransaction(db, txnRec({ txnId: '555', code: order.code, amountVnd: 150_000 }), '{}');
    const wrong = decideReconciliation(
      { txnId: '555', accountNumber: '8886612856', transferType: 'in', code: order.code, transferAmount: 150_000 },
      await getOrderByCode(db, order.code)
    );
    expect(wrong.kind).toBe('mismatch'); // webhook giờ chỉ ghi sổ + markTxnMatched, KHÔNG đổi status
    await markTxnMatched(db, '555', order.id);
    await expect(creditsOf(db, USER)).resolves.toBe(20);
    expect((await getOrderByCode(db, order.code))?.status).toBe('pending');

    // Giao dịch ĐÚNG số tiền đến sau → vẫn auto-pay đúng 1 lần
    await recordSepayTransaction(db, txnRec({ txnId: '556', code: order.code }), '{}');
    const right = decideReconciliation(
      { txnId: '556', accountNumber: '8886612856', transferType: 'in', code: order.code, transferAmount: 199_000 },
      await getOrderByCode(db, order.code)
    );
    expect(right.kind).toBe('pay');
    if (right.kind !== 'pay') return;
    expect(await markPaid(db, right.order, '556', 199_000, '{}')).toBe(true);
    await expect(creditsOf(db, USER)).resolves.toBe(20 + 25);
  });

  it('admin duyệt tay (pending) cộng đúng 1 lần, double-click không cộng đôi', async () => {
    const db = await setup();
    const created = await createOrder(db, USER, PACK_25);
    if (!created.ok) throw new Error('seed fail');
    const order = created.order;

    const first = await manualConfirm(db, order.id, 'admin');
    expect(first?.credited).toBe(true);
    expect(first?.order.status).toBe('paid');
    await expect(creditsOf(db, USER)).resolves.toBe(20 + 25);

    const second = await manualConfirm(db, order.id, 'admin'); // double-click
    expect(second?.credited).toBe(false);
    await expect(creditsOf(db, USER)).resolves.toBe(20 + 25);
  });

  it('F05: admin duyệt được đơn EXPIRED có tiền về muộn — cộng đúng 1 lần', async () => {
    const db = await setup();
    const created = await createOrder(db, USER, PACK_10);
    if (!created.ok) throw new Error('seed fail');
    // Ép đơn hết hạn (qua 24h) rồi có tiền về — trước đây dead-end vĩnh viễn
    await db.prepare("UPDATE orders SET expires_at = datetime('now', '-1 hour') WHERE id = ?").bind(created.order.id).run();
    await expireStaleOrders(db);
    expect((await getOrderByCode(db, created.order.code))?.status).toBe('expired');

    const res = await manualConfirm(db, created.order.id, 'admin');
    expect(res?.credited).toBe(true);
    expect(res?.order.status).toBe('paid');
    await expect(creditsOf(db, USER)).resolves.toBe(20 + 10);
  });
});

describe('sổ giao dịch sepay_transactions (ADR-199)', () => {
  const rec = (over: Partial<SepayTxnRecord> = {}): SepayTxnRecord => ({
    txnId: 't1',
    gateway: 'BIDV',
    accountNumber: '8886612856',
    subAccount: null,
    transferType: 'in',
    amountVnd: 50_000,
    code: null,
    content: 'chuyen tien',
    description: 'NGUYEN VAN A',
    referenceCode: 'FT1',
    transactionDate: '2026-11-08 14:00:00',
    accumulatedVnd: 1_000_000,
    ...over,
  });

  it('lưu tiền VÀO lẫn tiền RA, dedup theo txn_id', async () => {
    const db = await setup();
    expect(await recordSepayTransaction(db, rec({ txnId: 'in-1', transferType: 'in' }), '{}')).toBe(true);
    expect(await recordSepayTransaction(db, rec({ txnId: 'out-1', transferType: 'out', amountVnd: 20_000 }), '{}')).toBe(true);
    expect(await recordSepayTransaction(db, rec({ txnId: 'in-1' }), '{}')).toBe(false); // retry

    const all = await listTransactionsForAdmin(db, {});
    expect(all).toHaveLength(2);
    expect(all.map((t) => t.transferType).sort()).toEqual(['in', 'out']);
  });

  it('lọc: unmatchedOnly (mặc định admin) / theo loại tiền', async () => {
    const db = await setup();
    await recordSepayTransaction(db, rec({ txnId: 'u1' }), '{}');
    await recordSepayTransaction(db, rec({ txnId: 'm1' }), '{}');
    await markTxnMatched(db, 'm1', 'ord-x');
    await recordSepayTransaction(db, rec({ txnId: 'o1', transferType: 'out' }), '{}');

    const unmatched = await listTransactionsForAdmin(db, { unmatchedOnly: true });
    expect(unmatched.map((t) => t.txnId)).toEqual(['o1', 'u1']); // m1 đã khớp

    const moneyIn = await listTransactionsForAdmin(db, { transferType: 'in' });
    expect(moneyIn).toHaveLength(2);
    const moneyOut = await listTransactionsForAdmin(db, { transferType: 'out' });
    expect(moneyOut.map((t) => t.txnId)).toEqual(['o1']);
  });

  it('join mã đơn đã khớp cho admin đối soát nhanh', async () => {
    const db = await setup();
    const created = await createOrder(db, USER, PACK_10);
    if (!created.ok) throw new Error('seed fail');
    await recordSepayTransaction(db, rec({ txnId: 'j1', code: created.order.code }), '{}');
    await markTxnMatched(db, 'j1', created.order.id);

    const rows = await listTransactionsForAdmin(db, {});
    expect(rows[0]?.matchedOrderCode).toBe(created.order.code);
    expect(rows[0]?.matchedOrderUserName).toBe('U');
    expect(rows[0]?.matchedOrderUserEmail).toBe(`${USER}@example.com`);
    expect(rows[0]?.matchedOrderPackId).toBe(PACK_10.id);
    expect(rows[0]?.matchedOrderAmountVnd).toBe(PACK_10.amountVnd);
  });

  it('tìm đơn theo mã chuyển khoản nhưng giữ riêng trạng thái gợi ý, chưa gắn đơn', async () => {
    const db = await setup();
    const created = await createOrder(db, USER, PACK_25);
    if (!created.ok) throw new Error('seed fail');
    await recordSepayTransaction(db, rec({ txnId: 'memo-only', code: created.order.code }), '{}');

    const [row] = await listTransactionsForAdmin(db, {});
    expect(row?.matchedOrderId).toBeNull();
    expect(row?.memoOrderId).toBe(created.order.id);
    expect(row?.memoOrderUserEmail).toBe(`${USER}@example.com`);
    expect(row?.memoOrderPackId).toBe(PACK_25.id);
    expect(row?.memoOrderAmountVnd).toBe(PACK_25.amountVnd);
    expect((await listTransactionsForAdmin(db, { q: `${USER}@example.com` })).map((txn) => txn.txnId)).toEqual(['memo-only']);
  });

  it('nhận diện đơn qua txn id và không xếp giao dịch đó vào chưa khớp', async () => {
    const db = await setup();
    const created = await createOrder(db, USER, PACK_10);
    if (!created.ok) throw new Error('seed fail');
    await db.prepare('UPDATE orders SET sepay_txn_id = ? WHERE id = ?').bind('exact-txn', created.order.id).run();
    await recordSepayTransaction(db, rec({ txnId: 'exact-txn' }), '{}');

    const [row] = await listTransactionsForAdmin(db, {});
    expect(row?.matchedOrderId).toBe(created.order.id);
    expect(row?.matchedOrderStatus).toBe('pending');
    expect(await listTransactionsForAdmin(db, { unmatchedOnly: true })).toHaveLength(0);
    expect((await getLedgerStats(db)).unmatchedCount).toBe(0);
  });

  // ADR-242: admin rà soát cần MỌI trường + nguyên văn payload_json
  it('trả đủ cột cấu trúc + payload_json nguyên văn cho admin', async () => {
    const db = await setup();
    const raw = JSON.stringify({ id: 777, gateway: 'VCB', extraFieldSePayMoi: 'giữ nguyên' });
    await recordSepayTransaction(db, rec({ txnId: '777' }), raw);

    const [row] = await listTransactionsForAdmin(db, {});
    if (!row) throw new Error('missing row');
    expect(row.accountNumber).toBe('8886612856');
    expect(row.subAccount).toBeNull();
    expect(row.referenceCode).toBe('FT1');
    expect(row.transactionDate).toBe('2026-11-08 14:00:00');
    expect(row.accumulatedVnd).toBe(1_000_000);
    expect(row.payloadJson).toBe(raw); // nguyên văn, kể cả field ngoài schema
  });

  // ADR-246: giao dịch trúng đơn ĐÃ HỦY → gắn đơn + hiện "Đã hủy", rời khỏi "Chưa khớp"
  it('trả matchedOrderStatus=cancelled và rời filter chưa khớp khi đơn bị hủy', async () => {
    const db = await setup();
    const created = await createOrder(db, USER, PACK_10);
    if (!created.ok) throw new Error('seed fail');
    await cancelPendingOrder(db, USER, created.order.code);
    await recordSepayTransaction(db, rec({ txnId: 'c1', code: created.order.code }), '{}');
    await markTxnMatched(db, 'c1', created.order.id); // webhook gắn (nhánh ADR-246)

    const [row] = await listTransactionsForAdmin(db, {});
    expect(row?.matchedOrderStatus).toBe('cancelled');
    const unmatched = await listTransactionsForAdmin(db, { unmatchedOnly: true });
    expect(unmatched).toHaveLength(0); // không còn nằm trong "Chưa khớp"
  });

  // ADR-245: tìm kiếm rà soát trên sổ — khớp code / content / txn_id
  it('tìm kiếm q khớp code, nội dung, txn id', async () => {
    const db = await setup();
    await recordSepayTransaction(db, rec({ txnId: 'q1', code: 'VNHAAAAA', content: 'chuyen tien A' }), '{}');
    await recordSepayTransaction(db, rec({ txnId: 'q2', content: 'chuyen tien B' }), '{}');

    const byCode = await listTransactionsForAdmin(db, { q: 'VNHAAAAA' });
    expect(byCode.map((t) => t.txnId)).toEqual(['q1']);
    const byContent = await listTransactionsForAdmin(db, { q: 'tien B' });
    expect(byContent.map((t) => t.txnId)).toEqual(['q2']);
    const byTxn = await listTransactionsForAdmin(db, { q: 'q2' });
    expect(byTxn.map((t) => t.txnId)).toEqual(['q2']);
    const none = await listTransactionsForAdmin(db, { q: 'khong ton tai' });
    expect(none).toHaveLength(0);
  });

  // ADR-245: stat strip — tiền vào hôm nay/tổng chỉ tính transfer_type 'in'
  it('getLedgerStats: tiền vào hôm nay + tổng, chưa khớp, đơn pending', async () => {
    const db = await setup();
    const created = await createOrder(db, USER, PACK_10);
    if (!created.ok) throw new Error('seed fail');
    await recordSepayTransaction(db, rec({ txnId: 's1', transferType: 'in', amountVnd: 50_000 }), '{}');
    await recordSepayTransaction(db, rec({ txnId: 's2', transferType: 'in', amountVnd: 30_000 }), '{}');
    await recordSepayTransaction(db, rec({ txnId: 's3', transferType: 'out', amountVnd: 20_000 }), '{}');
    await markTxnMatched(db, 's2', created.order.id);

    const stats = await getLedgerStats(db);
    expect(stats.inTodayVnd).toBe(80_000); // chỉ tiền vào; tiền ra không tính
    expect(stats.inTodayCount).toBe(2);
    expect(stats.unmatchedCount).toBe(1); // s2 đã khớp; 'out' không vào unmatched
    expect(stats.totalInVnd).toBe(80_000);
    expect(stats.pendingOrders).toBe(1); // đơn vừa tạo còn hạn TTL 5p
  });
});

// Run-3 REG1: 2 request confirm chồng nhau (loser batch thấy status paid của
// winner) KHÔNG được cộng credit lần hai — stmt2 correlate theo meta nonce.
describe('manualConfirm — chống double-credit khi confirm chồng nhau (run-3 REG1)', () => {
  it('stmt cộng credit của "loser" (meta khác) là no-op trên đơn đã paid', async () => {
    const db = await setup();
    const created = await createOrder(db, USER, PACK_25);
    if (!created.ok) throw new Error('seed fail');

    // Winner confirm thành công
    const first = await manualConfirm(db, created.order.id, 'admin');
    expect(first?.credited).toBe(true);
    await expect(creditsOf(db, USER)).resolves.toBe(20 + 25);

    // Giả lập loser: cùng đọc được pending (early-return đã qua), batch chạy SAU
    // khi winner commit — stmt1 changes=0 nhưng stmt2 vẫn chạy. Reproduce bằng
    // đúng 2 statement của manualConfirm với meta mới:
    const loserMeta = JSON.stringify({ confirmedBy: 'admin', confirmedAt: new Date().toISOString(), confirmNonce: crypto.randomUUID(), prevStatus: 'pending' });
    await db.batch([
      db.prepare(
        `UPDATE orders SET status = 'paid', paid_amount_vnd = COALESCE(paid_amount_vnd, amount_vnd),
         paid_at = datetime('now'), meta_json = ?
         WHERE id = ? AND status IN ('pending','mismatch','expired')`
      ).bind(loserMeta, created.order.id),
      db.prepare(
        `UPDATE users SET match_credits = match_credits + ?
         WHERE id = ? AND EXISTS (
           SELECT 1 FROM orders WHERE id = ? AND status = 'paid' AND meta_json = ?
         )`
      ).bind(25, USER, created.order.id, loserMeta),
    ]);
    await expect(creditsOf(db, USER)).resolves.toBe(20 + 25); // KHÔNG cộng đôi
  });
});

// ===== ADR-299: credit ledger + hoàn tiền đơn (refundOrder) =====

async function ledgerOf(db: D1Database, userId: string): Promise<Array<{ delta: number; reason: string; reference_id: string | null; balance_after: number }>> {
  const { results } = await db
    .prepare('SELECT delta, reason, reference_id, balance_after FROM credit_transactions WHERE user_id = ? ORDER BY rowid')
    .bind(userId)
    .all<{ delta: number; reason: string; reference_id: string | null; balance_after: number }>();
  return results;
}

describe('ADR-299 — markPaid/manualConfirm ghi dòng ledger topup', () => {
  it('markPaid: +10 credit kèm 1 dòng topup, balance_after đúng', async () => {
    const db = await setup();
    const created = await createOrder(db, USER, PACK_10);
    if (!created.ok) throw new Error('seed fail');
    const txn: SepayTxnRecord = {
      txnId: '991', gateway: 'BIDV', accountNumber: '8886612856', subAccount: null,
      transferType: 'in', amountVnd: 99_000, code: created.order.code, content: null,
      description: null, referenceCode: null, transactionDate: null, accumulatedVnd: null,
    };
    await recordSepayTransaction(db, txn, '{}');
    await markPaid(db, created.order, txn.txnId, 99_000, '{}');
    await expect(creditsOf(db, USER)).resolves.toBe(30);
    expect(await ledgerOf(db, USER)).toEqual([
      { delta: 10, reason: 'topup', reference_id: created.order.id, balance_after: 30 },
    ]);
  });

  it('markPaid thua cuộc (đơn không còn pending) → KHÔNG ghi ledger', async () => {
    const db = await setup();
    const created = await createOrder(db, USER, PACK_10);
    if (!created.ok) throw new Error('seed fail');
    await cancelPendingOrder(db, USER, created.order.code);
    const paid = await markPaid(db, created.order, '992', 99_000, '{}');
    expect(paid).toBe(false);
    expect(await ledgerOf(db, USER)).toEqual([]);
  });

  it('manualConfirm: +25 credit kèm 1 dòng topup_manual', async () => {
    const db = await setup();
    const created = await createOrder(db, USER, PACK_25);
    if (!created.ok) throw new Error('seed fail');
    const res = await manualConfirm(db, created.order.id, 'admin');
    expect(res?.credited).toBe(true);
    await expect(creditsOf(db, USER)).resolves.toBe(45);
    expect(await ledgerOf(db, USER)).toEqual([
      { delta: 25, reason: 'topup_manual', reference_id: created.order.id, balance_after: 45 },
    ]);
  });
});

describe('ADR-299 — refundOrder hoàn tiền đơn đã paid', () => {
  async function paidOrder(db: D1Database): Promise<OrderRow> {
    const created = await createOrder(db, USER, PACK_10);
    if (!created.ok) throw new Error('seed fail');
    const res = await manualConfirm(db, created.order.id, 'admin');
    if (!res?.credited) throw new Error('confirm fail');
    return res.order;
  }

  it('hoàn đủ: đơn refunded + trừ đúng credit + 1 dòng refund, hoàn 2 lần bị chặn', async () => {
    const db = await setup();
    const order = await paidOrder(db);
    const first = await refundOrder(db, order.id, 'admin', 'người mua yêu cầu hoàn', false);
    expect(first.ok).toBe(true);
    if (first.ok) {
      expect(first.order.status).toBe('refunded');
      expect(first.deducted).toBe(10);
    }
    await expect(creditsOf(db, USER)).resolves.toBe(20);
    expect(await ledgerOf(db, USER)).toEqual([
      { delta: 10, reason: 'topup_manual', reference_id: order.id, balance_after: 30 },
      { delta: -10, reason: 'refund', reference_id: order.id, balance_after: 20 },
    ]);

    // Hoàn lần 2 → not_refundable, không trừ thêm
    const second = await refundOrder(db, order.id, 'admin', 'thử lại', false);
    expect(second.ok).toBe(false);
    if (!second.ok && second.code === 'not_refundable') expect(second.order.status).toBe('refunded');
    await expect(creditsOf(db, USER)).resolves.toBe(20);
    expect((await ledgerOf(db, USER)).length).toBe(2);
  });

  it('hết credit → chặn (không âm số dư); force → trừ tối đa phần còn lại', async () => {
    const db = await setup();
    const order = await paidOrder(db); // balance 30 (20 + 10)
    await db.prepare('UPDATE users SET match_credits = 4 WHERE id = ?').bind(USER).run();

    const blocked = await refundOrder(db, order.id, 'admin', 'thử hoàn khi thiếu credit', false);
    expect(blocked.ok).toBe(false);
    if (!blocked.ok && blocked.code === 'insufficient_credits') expect(blocked.available).toBe(4);
    await expect(creditsOf(db, USER)).resolves.toBe(4);
    expect((await ledgerOf(db, USER)).length).toBe(1); // chưa có dòng refund

    const forced = await refundOrder(db, order.id, 'admin', 'ngoại lệ: trừ phần còn lại', true);
    expect(forced.ok).toBe(true);
    if (forced.ok) {
      expect(forced.order.status).toBe('refunded');
      expect(forced.deducted).toBe(4);
      expect(forced.requested).toBe(10);
    }
    await expect(creditsOf(db, USER)).resolves.toBe(0);
    const rows = await ledgerOf(db, USER);
    expect(rows.at(-1)).toMatchObject({ delta: -4, reason: 'refund', balance_after: 0 });
  });

  it('force khi balance 0 → chỉ flip status, không ghi ledger (CHECK delta <> 0)', async () => {
    const db = await setup();
    const order = await paidOrder(db);
    await db.prepare('UPDATE users SET match_credits = 0 WHERE id = ?').bind(USER).run();
    const res = await refundOrder(db, order.id, 'admin', 'user đã dùng hết credit', true);
    expect(res.ok).toBe(true);
    if (res.ok) expect(res.deducted).toBe(0);
    await expect(creditsOf(db, USER)).resolves.toBe(0);
    expect((await ledgerOf(db, USER)).length).toBe(1); // chỉ dòng topup_manual
  });

  it('đơn không tồn tại / chưa paid → từ chối', async () => {
    const db = await setup();
    const missing = await refundOrder(db, 'nope', 'admin', 'dò', false);
    expect(missing).toEqual({ ok: false, code: 'not_found' });

    const created = await createOrder(db, USER, PACK_10);
    if (!created.ok) throw new Error('seed fail');
    const pending = await refundOrder(db, created.order.id, 'admin', 'hoàn đơn pending', false);
    expect(pending.ok).toBe(false);
    if (!pending.ok && pending.code === 'not_refundable') expect(pending.order.status).toBe('pending');
  });
});
