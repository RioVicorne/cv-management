// Schema payload webhook SePay (ADR-198) — tài liệu: docs.sepay.vn "Tích hợp
// WebHooks" (payload POST JSON mặc định). Field mở rộng/subAccount có thể null
// hoặc xâu rỗng tùy ngân hàng → nới lỏng, chỉ ép chặt các field đối soát dùng:
// id (dedup), accountNumber (đúng tài khoản nhận), transferType ('in'),
// transferAmount (đúng số tiền), code (mã memo trích từ nội dung chuyển khoản).

import { z } from 'zod';

export const sepayWebhookSchema = z.object({
  // F06 (ADR-212): cap độ dài mọi chuỗi — key holder không nhồi D1 qua payload_json;
  // số tiền/id ép nguyên dương (đối soát exact-match tự loại giá trị dị dạng).
  id: z.number().int().nonnegative(),
  gateway: z.string().max(50).optional(),
  transactionDate: z.string().max(64).optional(),
  accountNumber: z.string().min(1).max(32),
  subAccount: z.string().max(64).nullable().optional(),
  code: z.string().max(64).optional().default(''),
  content: z.string().max(1000).optional().default(''),
  transferType: z.string().max(8),
  transferAmount: z.number().int().nonnegative(),
  // ADR-299: SePay chỉ coi status = 1 (completed) là thành công — field này
  // thường vắng trong payload webhook mặc định, nhưng nếu có thì webhook sẽ
  // từ chối xử lý mọi giá trị khác (pending/rejected không được cộng credit).
  status: z.union([z.number(), z.string().max(24)]).optional(),
  accumulated: z.number().int().nonnegative().optional(),
  referenceCode: z.string().max(200).nullable().optional(),
  description: z.string().max(200).nullable().optional(),
});

export type SepayWebhook = z.infer<typeof sepayWebhookSchema>;
