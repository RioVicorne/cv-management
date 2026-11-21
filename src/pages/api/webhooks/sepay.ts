// POST /api/webhooks/sepay — nhận biến động số dư từ SePay (ADR-198 + ADR-199).
// Route public token-auth như /api/jobs/sync (ADR-048): KHÔNG session,
// KHÔNG assertSameOrigin (webhook cross-origin không mang cookie/Origin).
// Chứng thực: header `Authorization: Apikey <SEPAY_WEBHOOK_APIKEY>` so timing-safe.
// Luồng: auth → ghi SỔ sepay_transactions MỌI giao dịch (tiền vào LẪN tiền ra,
// kể cả sai tài khoản — ADR-199; PK txn_id = dedup SePay retry 7 lần) →
// chỉ XỬ LÝ tiền vào đúng tài khoản: tìm đơn pending theo mã memo (code) →
// decideReconciliation (pending + đúng số tiền → pay / sai tiền → mismatch /
// không khớp → để admin) → markPaid batch 1 transaction.
// Luôn trả 200 {"success":true} sau khi ghi sổ (trừ 401/400 đầu vào).

import type { APIRoute } from 'astro';
import { getEnv } from '@/lib/env';
import { apiError, parseJsonBody } from '@/lib/api';
import { timingSafeEqualString } from '@/lib/auth/codec';
import { sepayWebhookSchema } from '@/lib/schemas/sepay';
import {
  decideReconciliation,
  expectedReceivingAccounts,
  expireStaleOrders,
  getOrderByCode,
  markPaid,
  markTxnMatched,
  recordSepayTransaction,
} from '@/lib/billing/orders';
import { sendPaymentAlert, shouldAlertPayment } from '@/lib/billing/alerts';

const APIKEY_PREFIX = 'Apikey ';
// F06 (ADR-212): chặn thân tin lớn — key holder không nhồi D1 bằng payload_json khổng lồ
const MAX_BODY_BYTES = 64 * 1024;
const MAX_RAW_LEDGER_CHARS = 4_000;

function ok(): Response {
  return Response.json({ success: true });
}

export const POST: APIRoute = async ({ request, locals }) => {
  const env = getEnv(locals);

  // ---- Chứng thực Apikey (timing-safe, fail closed khi chưa cấu hình) ----
  const secret = env.SEPAY_WEBHOOK_APIKEY;
  const authHeader = request.headers.get('authorization') ?? '';
  if (!secret || !authHeader.startsWith(APIKEY_PREFIX)) {
    return apiError(401, 'invalid_sepay_key', 'Webhook SePay chưa được cấu hình hoặc key sai.');
  }
  if (!timingSafeEqualString(authHeader.slice(APIKEY_PREFIX.length).trim(), secret)) {
    return apiError(401, 'invalid_sepay_key', 'Webhook SePay chưa được cấu hình hoặc key sai.');
  }
  // F06: content-length khai báo quá lớn → từ chối sớm (không đọc/parse body)
  const declaredLength = Number(request.headers.get('content-length') ?? '0');
  if (Number.isFinite(declaredLength) && declaredLength > MAX_BODY_BYTES) {
    return apiError(413, 'payload_too_large', 'Payload webhook vượt kích thước cho phép.');
  }

  const parsed = await parseJsonBody<unknown>(request);
  if (!parsed.ok) return parsed.response;
  const payload = sepayWebhookSchema.safeParse(parsed.body);
  if (!payload.success) {
    return apiError(400, 'invalid_payload', 'Payload webhook SePay không hợp lệ.', {
      issues: payload.error.issues.slice(0, 3),
    });
  }
  const txn = payload.data;
  const txnId = String(txn.id);
  // ADR-242: lưu NGUYÊN VĂN body SePay gửi (parsed.body trước zod) — zod strip
  // field lạ nên stringify(txn) mất mọi field ngoài schema; rà soát admin cần
  // đúng cái SePay trả. F06 giữ nguyên: cap 4.000 ký tự (payload thật ~500B).
  const raw = JSON.stringify(parsed.body).slice(0, MAX_RAW_LEDGER_CHARS);

  // ---- Ghi sổ + dedup tuyệt đối theo txn id TRƯỚC mọi xử lý (ADR-199) ----
  const isNew = await recordSepayTransaction(
    env.DB,
    {
      txnId,
      gateway: txn.gateway ?? null,
      accountNumber: txn.accountNumber,
      subAccount: txn.subAccount ?? null,
      transferType: txn.transferType,
      amountVnd: txn.transferAmount,
      code: txn.code?.trim() ? txn.code.trim().toUpperCase() : null,
      content: txn.content ?? null,
      description: txn.description ?? null,
      referenceCode: txn.referenceCode ?? null,
      transactionDate: txn.transactionDate ?? null,
      accumulatedVnd: typeof txn.accumulated === 'number' ? txn.accumulated : null,
    },
    raw
  );
  if (!isNew) return ok();

  // ADR-299: SePay chỉ coi status = 1 (completed) là thành công — payload có
  // trường status mà != 1 (pending/rejected) thì chỉ ghi sổ, KHÔNG đối soát,
  // KHÔNG cộng credit (owner rule: mọi trạng thái khác completed không cộng).
  if (txn.status !== undefined && Number(txn.status) !== 1) {
    console.warn(`[sepay] txn ${txnId} status=${String(txn.status)} (không phải completed) — ghi sổ, không xử lý.`);
    return ok();
  }

  // ---- Xử lý: chỉ tiền VÀO đúng tài khoản nhận (tiền ra chỉ ghi sổ) ----
  // ADR-297: allowlist SEPAY_WEBHOOK_ACCOUNTS cho phép prod đối soát CẢ STK
  // thật (BIDV, webhook Live) LẪN STK sandbox của SePay Test mode (webhook
  // testmode thứ hai cùng key) — thay check 1-STK của ADR-234. Bỏ trống →
  // fallback chuỗi cũ (ADR-234/198).
  const expectAccounts = expectedReceivingAccounts(env);
  if (txn.transferType !== 'in') return ok();
  // F21 (ADR-212): fail-closed — thiếu cấu hình tài khoản nhận thì KHÔNG đối soát gì,
  // đối xứng với check Apikey ở trên (trước đây thiếu var = chấp nhận mọi tài khoản)
  if (!expectAccounts.length || !expectAccounts.includes(txn.accountNumber)) return ok();

  // F05 (ADR-212): đơn quá TTL (5p — ADR-230) phải hết hạn TRƯỚC khi khớp memo — hết hạn lazy
  // trước đây khiến việc muộn tự động pay tùy việc user có mở trang checkout hay không
  await expireStaleOrders(env.DB);

  // ---- Tìm đơn pending theo mã memo rồi quyết định đối soát ----
  const code = (txn.code ?? '').trim().toUpperCase();
  const order = code ? await getOrderByCode(env.DB, code) : null;
  const decision = decideReconciliation(
    { txnId, accountNumber: txn.accountNumber, transferType: txn.transferType, code, transferAmount: txn.transferAmount },
    order && order.status === 'pending' ? order : null
  );

  if (decision.kind === 'pay') {
    const paid = await markPaid(env.DB, decision.order, txnId, txn.transferAmount, raw);
    if (paid) await markTxnMatched(env.DB, txnId, decision.order.id);
  } else if (decision.kind === 'mismatch') {
    // F22 (ADR-212): sai số tiền KHÔNG khóa đơn — chỉ ghi sổ + liên kết để admin xem;
    // đơn giữ nguyên 'pending' nên giao dịch ĐÚNG số tiền sau đó vẫn auto-pay
    // (trước đây 1 giao dịch nháp bôi memo nạn nhân tắt luôn đường tự động)
    await markTxnMatched(env.DB, txnId, decision.order.id);
  } else if (order && order.status === 'cancelled') {
    // ADR-246: đơn USER TỰ HỦY mà tiền vẫn về → GẮN vào đơn, sổ hiện "Đã hủy"
    // thay vì "Chưa khớp" (chưa khớp = tiền không xác định được chủ; tiền này
    // biết rõ đơn nào). Không cộng việc — admin quyết định hoàn tiền hay duyệt.
    // Riêng đơn 'expired' GIỮ chưa khớp vì duyệt tay được (F05) và cần admin thấy.
    await markTxnMatched(env.DB, txnId, order.id);
  }
  // 'unmatched': đã ghi sổ, matched_order_id NULL — admin xem ở /admin/payments

  // ADR-299: tiền vào STK thật mà KHÔNG auto-pay → alert admin (hệ thống
  // không được im lặng khi tiền đã vào — admin duyệt tay/hoàn tiền). Giao dịch
  // trên STK sandbox test mode bỏ qua (tránh nhiễu). Best-effort, không throw.
  if (decision.kind !== 'pay' && shouldAlertPayment(env, txn.accountNumber)) {
    await sendPaymentAlert(env, {
      txnId,
      accountNumber: txn.accountNumber,
      amountVnd: txn.transferAmount,
      code: code || null,
      content: txn.content || null,
      reason: decision.kind === 'mismatch' ? 'mismatch' : 'unmatched',
      orderCode: order?.code ?? null,
      orderStatus: order?.status ?? null,
    });
  }

  return ok();
};
