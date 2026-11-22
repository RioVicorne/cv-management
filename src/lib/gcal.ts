import type { CoachStage } from '@/lib/schemas/application';

// Link template "Mở trong Google Calendar" + draft sự kiện lịch từ một vòng
// phỏng vấn do AI dự đoán (ADR-163). Pure helpers — không React, không DOM,
// không network; vitest cover trực tiếp. ADR-005: timelineHint là text tự do
// ("Tuần 1"…) — chỉ hiển thị, KHÔNG BAO GIỜ parse thành mốc giờ; mốc giờ thật
// luôn do user chọn trong form đặt lịch.

const GCAL_TEMPLATE_URL = 'https://calendar.google.com/calendar/render?action=TEMPLATE';

/** Múi giờ cố định cho link — sự kiện của app lưu naive local theo giờ VN. */
const GCAL_CTZ = 'Asia%2FHo_Chi_Minh';

/** Giới hạn theo createEventSchema (src/lib/schemas/application.ts). */
const TITLE_MAX = 120;
const NOTES_MAX = 500;

// Naive local "YYYY-MM-DDTHH:mm" (:ss tùy chọn — datetime-local có thể gửi kèm).
const NAIVE_LOCAL_DATETIME = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/;

interface NaiveParts {
  y: number;
  m: number;
  d: number;
  hh: number;
  mm: number;
  ss: number;
}

function daysInMonth(y: number, m: number): number {
  // Date.UTC(y, m, 0) = ngày cuối của tháng m — deterministic, không phụ thuộc múi giờ.
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

/** Parse + range-check naive local datetime; sai shape/ngoài phạm vi → null. */
function parseNaiveLocal(value: string): NaiveParts | null {
  const match = NAIVE_LOCAL_DATETIME.exec(value);
  if (!match) return null;
  const y = Number(match[1]);
  const m = Number(match[2]);
  const d = Number(match[3]);
  const hh = Number(match[4]);
  const mm = Number(match[5]);
  const ss = match[6] ? Number(match[6]) : 0;
  if (m < 1 || m > 12 || d < 1 || d > daysInMonth(y, m) || hh > 23 || mm > 59 || ss > 59) return null;
  return { y, m, d, hh, mm, ss };
}

/** Cộng phút, xử lý lăn ngày/tháng/năm — dựng Date UTC TỪ THÀNH PHẦN đã parse
 *  (không new Date(chuỗi) — parse kiểu đó lệch múi giờ máy). */
function addMinutes(parts: NaiveParts, minutes: number): NaiveParts {
  const t = new Date(Date.UTC(parts.y, parts.m - 1, parts.d, parts.hh, parts.mm + minutes, parts.ss));
  return {
    y: t.getUTCFullYear(),
    m: t.getUTCMonth() + 1,
    d: t.getUTCDate(),
    hh: t.getUTCHours(),
    mm: t.getUTCMinutes(),
    ss: t.getUTCSeconds(),
  };
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function fmtDate(p: NaiveParts): string {
  return `${p.y}${pad2(p.m)}${pad2(p.d)}`;
}

function fmtDateTime(p: NaiveParts): string {
  return `${fmtDate(p)}T${pad2(p.hh)}${pad2(p.mm)}${pad2(p.ss)}`;
}

/**
 * Dựng link template Google Calendar cho một sự kiện lịch của app:
 * - kind "deadline" → all-day, end = ngày hôm sau (quy ước exclusive-end của Google).
 * - kind khác → slot 30 phút kể từ mốc bắt đầu.
 * - startsAt sai định dạng naive local → null (UI ẩn link).
 * Deterministic — không đọc đồng hồ máy, chỉ dựng chuỗi.
 */
export function googleCalendarEventUrl(input: {
  title: string;
  startsAt: string;
  kind: string;
  notes?: string | null;
}): string | null {
  const start = parseNaiveLocal(input.startsAt);
  if (!start) return null;
  const allDay = input.kind === 'deadline';
  const end = addMinutes(start, allDay ? 24 * 60 : 30);
  const dates = allDay ? `${fmtDate(start)}/${fmtDate(end)}` : `${fmtDateTime(start)}/${fmtDateTime(end)}`;
  let url = `${GCAL_TEMPLATE_URL}&text=${encodeURIComponent(input.title)}&dates=${dates}&ctz=${GCAL_CTZ}`;
  const notes = typeof input.notes === 'string' ? input.notes.trim() : '';
  if (notes) url += `&details=${encodeURIComponent(notes)}`;
  return url;
}

/**
 * Draft sự kiện lịch từ một vòng phỏng vấn AI dự đoán — prefill cho dialog
 * "Đặt lịch". Facts chép NGUYÊN VĂN từ stage (ADR-005 — không thêm bớt gì);
 * title/notes hard-truncate theo giới hạn createEventSchema.
 */
export function buildStageEventDraft(
  stage: Pick<CoachStage, 'label' | 'timelineHint' | 'goal' | 'winStrategy' | 'prep'>,
  jobTitle: string
): { kind: 'interview'; title: string; notes: string } {
  const title = `${stage.label} · ${jobTitle}`.slice(0, TITLE_MAX);
  const full = [
    `Mục tiêu: ${stage.goal}`,
    `Chiến thuật: ${stage.winStrategy}`,
    'Chuẩn bị:',
    ...stage.prep.map((item) => `• ${item}`),
  ].join('\n');
  const notes = full.length > NOTES_MAX ? `${full.slice(0, NOTES_MAX - 1)}…` : full;
  return { kind: 'interview', title, notes };
}
