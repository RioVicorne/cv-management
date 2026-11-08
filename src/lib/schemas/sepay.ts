// Schema payload webhook SePay (ADR-198) — tài liệu: docs.sepay.vn "Tích hợp
// WebHooks" (payload POST JSON mặc định). Field mở rộng/subAccount có thể null
// hoặc xâu rỗng tùy ngân hàng → nới lỏng, chỉ ép chặt các field đối soát dùng:
// id (dedup), accountNumber (đúng tài khoản nhận), transferType ('in'),
// transferAmount (đúng số tiền), code (mã memo trích từ nội dung chuyển khoản).

import { z } from 'zod';

export const sepayWebhookSchema = z.object({
  id: z.number(),
  gateway: z.string().optional(),
  transactionDate: z.string().optional(),
  accountNumber: z.string(),
  subAccount: z.string().nullable().optional(),
  code: z.string().optional().default(''),
  content: z.string().optional().default(''),
  transferType: z.string(),
  transferAmount: z.number(),
  accumulated: z.number().optional(),
  referenceCode: z.string().nullable().optional(),
  description: z.string().nullable().optional(),
});

export type SepayWebhook = z.infer<typeof sepayWebhookSchema>;
