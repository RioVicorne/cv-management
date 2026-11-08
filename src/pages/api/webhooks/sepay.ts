// POST /api/webhooks/sepay — nhận biến động số dư từ SePay (ADR-198).
// Route public token-auth như /api/jobs/sync (ADR-048): KHÔNG session,
// KHÔNG assertSameOrigin (webhook cross-origin không mang cookie/Origin).
// Chứng thực: header `Authorization: Apikey <SEPAY_WEBHOOK_APIKEY>` so timing-safe.
// Luồng: auth → dedup theo payload.id (PK sepay_events, SePay retry 7 lần) →
// lọc rút tiền/sai tài khoản → tìm đơn pending theo mã memo (code) →
// decideReconciliation (pending + đúng số tiền → pay / sai tiền → mismatch /
// không khớp → unmatched event cho admin) → markPaid batch 1 transaction.
// Luôn trả 200 {"success":true} sau khi ghi event (trừ 401/400 đầu vào) —
// không để SePay retry vô ích những giao dịch không xử lý được tự động.

import type { APIRoute } from 'astro';
import { getEnv } from '@/lib/env';
import { apiError, parseJsonBody } from '@/lib/api';
import { timingSafeEqualString } from '@/lib/auth/codec';
import { sepayWebhookSchema } from '@/lib/schemas/sepay';
import {
  decideReconciliation,
  getOrderByCode,
  markMismatch,
  markPaid,
  recordSepayEvent,
  setEventMatchedOrder,
} from '@/lib/billing/orders';

const APIKEY_PREFIX = 'Apikey ';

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

  // ---- Dedup tuyệt đối theo txn id TRƯỚC mọi xử lý (SePay retry Fibonacci) ----
  const isNew = await recordSepayEvent(env.DB, txnId, JSON.stringify(txn), null);
  if (!isNew) return ok();

  // ---- Lọc: chỉ tiền VÀO đúng tài khoản nhận ----
  const expectAccount = env.SEPAY_BANK_ACCOUNT?.trim();
  if (txn.transferType !== 'in') return ok();
  if (expectAccount && txn.accountNumber !== expectAccount) return ok();

  // ---- Tìm đơn pending theo mã memo rồi quyết định đối soát ----
  const code = (txn.code ?? '').trim().toUpperCase();
  const order = code ? await getOrderByCode(env.DB, code) : null;
  const decision = decideReconciliation(
    { txnId, accountNumber: txn.accountNumber, transferType: txn.transferType, code, transferAmount: txn.transferAmount },
    order && order.status === 'pending' ? order : null
  );

  if (decision.kind === 'pay') {
    const paid = await markPaid(env.DB, decision.order, txnId, txn.transferAmount, JSON.stringify(txn));
    if (paid) await setEventMatchedOrder(env.DB, txnId, decision.order.id);
  } else if (decision.kind === 'mismatch') {
    await markMismatch(env.DB, decision.order, txnId, txn.transferAmount, JSON.stringify(txn));
    await setEventMatchedOrder(env.DB, txnId, decision.order.id);
  }
  // 'unmatched': event đã ghi (matched_order_id NULL) — admin xem ở /admin/payments

  return ok();
};
