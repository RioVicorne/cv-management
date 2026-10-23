import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

// Trạng thái ngữ nghĩa dùng chung (ADR-056): xanh = đạt/xác nhận, vàng = một
// phần/sắp hết hạn, đỏ = chưa có/hết hạn. Tái dùng lớp badge sẵn có của hệ
// (badge-success/warning/danger) — màu nhấn duy nhất trên nền zinc.

export type StatusKind = 'ok' | 'warn' | 'bad';

const KIND_CLASS: Record<StatusKind, string> = {
  ok: 'badge-success',
  warn: 'badge-warning',
  bad: 'badge-danger',
};

export default function StatusBadge({
  status,
  children,
  className,
}: {
  status: StatusKind;
  children: ReactNode;
  className?: string;
}) {
  return (
    <span className={cn('inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold', KIND_CLASS[status], className)}>
      {children}
    </span>
  );
}
