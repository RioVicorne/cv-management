// Nhịp dùng Job + ước tính "còn đủ bao nhiêu ngày" — dùng chung cho /credits
// (ADR-353) và /upgrade (ADR-354). Thời gian tính theo GIỜ VIỆT NAM (UTC+7)
// như credits-stats. Hàm thuần, `now` là mili-giây để test deterministically.

import { estimateDaysLeft } from '@/lib/credits-stats';

const VN_MS = 7 * 3_600_000;
const DAY_MS = 86_400_000;

/** YYYY-MM-DD theo giờ Việt Nam của một mốc thời gian. */
function vnIso(t: number): string {
  return new Date(t + VN_MS).toISOString().slice(0, 10);
}

/** dd/mm theo giờ Việt Nam của một mốc thời gian. */
export function dayMonth(t: number): string {
  const iso = vnIso(t);
  return `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
}

/** dd/mm/yyyy theo giờ Việt Nam từ chuỗi UTC của SQLite ('YYYY-MM-DD HH:MM:SS'); không đọc được thì cắt thô. */
export function vnDate(utc: string): string {
  const t = Date.parse(`${utc.slice(0, 19).replace(' ', 'T')}Z`);
  const iso = Number.isNaN(t) ? utc.slice(0, 10) : vnIso(t);
  return `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
}

/** Số theo định dạng Việt Nam (dấu phẩy thập phân), tối đa `digits` chữ số lẻ. */
export function formatCount(n: number, digits = 0): string {
  return n.toLocaleString('vi-VN', { maximumFractionDigits: digits });
}

export interface JobEstimate {
  /** null = chưa có lượt chạy để ước; 0 = đã hết Job. */
  days: number | null;
  /** "~18" · "0" · "dưới 1" · "—". */
  value: string;
  /** "ngày" hoặc "" khi không có số. */
  unit: string;
  /** Câu phía dưới: mốc ngày dự kiến hoặc lý do không có số. */
  foot: string;
  /** Nhãn gọn cho chip cạnh giá gói: "~9 ngày" · "dưới 1 ngày" · null. */
  short: string | null;
}

/**
 * Ước tính số Job (`jobs`) đủ dùng bao lâu theo nhịp trung bình mỗi ngày đã
 * qua của kỳ. Là ước tính thô: lượt chạy gồm cả lượt miễn phí/được hoàn, không
 * phải số Job bị trừ — chưa có dữ liệu thì trả "—", không bịa số.
 */
export function estimateJobs(jobs: number, monthRuns: number, elapsedDays: number, now: number): JobEstimate {
  const days = estimateDaysLeft(jobs, monthRuns, elapsedDays);
  if (days === null) {
    return { days, value: '—', unit: '', foot: 'Chưa đủ dữ liệu để ước tính', short: null };
  }
  if (days === 0) {
    return { days, value: '0', unit: 'ngày', foot: 'Đã dùng hết', short: '0 ngày' };
  }
  if (days < 1) {
    return { days, value: 'dưới 1', unit: 'ngày', foot: 'theo nhịp dùng của tháng này', short: 'dưới 1 ngày' };
  }
  const rounded = Math.round(days);
  const count = formatCount(rounded);
  return { days, value: `~${count}`, unit: 'ngày', foot: `đến khoảng ${dayMonth(now + rounded * DAY_MS)}`, short: `~${count} ngày` };
}
