import { describe, expect, it } from 'vitest';
import { buildStageEventDraft, googleCalendarEventUrl } from './gcal';

// Template link Google Calendar + draft sự kiện từ stage coach — pure helpers,
// không cần DOM/db: kiểm exact chuỗi URL (kèm ctz + encoding) và biên truncate.

const BASE = 'https://calendar.google.com/calendar/render?action=TEMPLATE';
const CTZ = 'ctz=Asia%2FHo_Chi_Minh';

describe('googleCalendarEventUrl — slot thường', () => {
  it('end = start + 30 phút, đủ text/dates/ctz/details với encoding', () => {
    expect(
      googleCalendarEventUrl({ title: 'Interview Round 1', startsAt: '2026-11-21T09:05', kind: 'interview', notes: 'Bring CV' })
    ).toBe(`${BASE}&text=Interview%20Round%201&dates=20261121T090500/20261121T093500&${CTZ}&details=Bring%20CV`);
  });

  it('chấp nhận :ss tùy chọn', () => {
    expect(googleCalendarEventUrl({ title: 'X', startsAt: '2026-11-21T09:00:30', kind: 'reminder' })).toBe(
      `${BASE}&text=X&dates=20261121T090030/20261121T093030&${CTZ}`
    );
  });

  it('title tiếng Việt + "·" được encodeURIComponent đúng', () => {
    expect(googleCalendarEventUrl({ title: 'Phỏng vấn kỹ thuật · Backend Go', startsAt: '2026-11-21T09:00', kind: 'interview' })).toBe(
      `${BASE}&text=${encodeURIComponent('Phỏng vấn kỹ thuật · Backend Go')}&dates=20261121T090000/20261121T093000&${CTZ}`
    );
  });
});

describe('googleCalendarEventUrl — deadline all-day', () => {
  it('end = ngày hôm sau (exclusive-end của Google)', () => {
    expect(googleCalendarEventUrl({ title: 'Hạn nộp hồ sơ', startsAt: '2026-11-21T23:00', kind: 'deadline' })).toBe(
      `${BASE}&text=${encodeURIComponent('Hạn nộp hồ sơ')}&dates=20261121/20261122&${CTZ}`
    );
  });

  it('deadline cuối tháng lăn sang tháng sau', () => {
    expect(googleCalendarEventUrl({ title: 'X', startsAt: '2026-11-30T23:50', kind: 'deadline' })).toBe(
      `${BASE}&text=X&dates=20261130/20261201&${CTZ}`
    );
  });
});

describe('googleCalendarEventUrl — lăn ngày/tháng/năm của slot 30 phút', () => {
  it('2026-11-30T23:50 → end 2026-12-01T00:20', () => {
    expect(googleCalendarEventUrl({ title: 'X', startsAt: '2026-11-30T23:50', kind: 'interview' })).toBe(
      `${BASE}&text=X&dates=20261130T235000/20261201T002000&${CTZ}`
    );
  });

  it('2026-12-31T23:50 → end 2027-01-01T00:20 (lăn năm)', () => {
    expect(googleCalendarEventUrl({ title: 'X', startsAt: '2026-12-31T23:50', kind: 'followup' })).toBe(
      `${BASE}&text=X&dates=20261231T235000/20270101T002000&${CTZ}`
    );
  });
});

describe('googleCalendarEventUrl — startsAt không hợp lệ → null', () => {
  it('thiếu chữ T / tháng 13 / ngày 30 tháng 2 / giờ 25 / chuỗi rỗng', () => {
    expect(googleCalendarEventUrl({ title: 'X', startsAt: '2026-11-21 09:00', kind: 'interview' })).toBeNull();
    expect(googleCalendarEventUrl({ title: 'X', startsAt: '2026-13-01T09:00', kind: 'interview' })).toBeNull();
    expect(googleCalendarEventUrl({ title: 'X', startsAt: '2026-02-30T09:00', kind: 'interview' })).toBeNull();
    expect(googleCalendarEventUrl({ title: 'X', startsAt: '2026-11-21T25:00', kind: 'interview' })).toBeNull();
    expect(googleCalendarEventUrl({ title: 'X', startsAt: '', kind: 'interview' })).toBeNull();
  });
});

describe('googleCalendarEventUrl — notes rỗng → không có param details', () => {
  it('notes null / rỗng / toàn khoảng trắng / không truyền đều như nhau', () => {
    const expected = `${BASE}&text=X&dates=20261121T090000/20261121T093000&${CTZ}`;
    expect(googleCalendarEventUrl({ title: 'X', startsAt: '2026-11-21T09:00', kind: 'interview', notes: null })).toBe(expected);
    expect(googleCalendarEventUrl({ title: 'X', startsAt: '2026-11-21T09:00', kind: 'interview', notes: '' })).toBe(expected);
    expect(googleCalendarEventUrl({ title: 'X', startsAt: '2026-11-21T09:00', kind: 'interview', notes: '   ' })).toBe(expected);
    expect(googleCalendarEventUrl({ title: 'X', startsAt: '2026-11-21T09:00', kind: 'interview' })).toBe(expected);
  });
});

describe('buildStageEventDraft', () => {
  const stage = {
    label: 'Phỏng vấn kỹ thuật',
    timelineHint: 'Tuần 1',
    goal: 'Kiểm tra nền tảng thuật toán',
    winStrategy: 'Nhắc lại 2 dự án cá nhân có số liệu',
    prep: ['Ôn thuật toán', 'Chuẩn bị câu STAR'],
  };

  it('kind interview + title "label · jobTitle" + notes khối tiếng Việt đúng thứ tự', () => {
    const draft = buildStageEventDraft(stage, 'Backend Go');
    expect(draft.kind).toBe('interview');
    expect(draft.title).toBe('Phỏng vấn kỹ thuật · Backend Go');
    expect(draft.notes).toBe(
      'Mục tiêu: Kiểm tra nền tảng thuật toán\nChiến thuật: Nhắc lại 2 dự án cá nhân có số liệu\nChuẩn bị:\n• Ôn thuật toán\n• Chuẩn bị câu STAR'
    );
  });

  it('title hard-truncate đúng 120 ký tự (giới hạn schema)', () => {
    const draft = buildStageEventDraft({ ...stage, label: 'L'.repeat(60) }, 'J'.repeat(80));
    expect(draft.title.length).toBe(120);
    expect(draft.title).toBe(`${'L'.repeat(60)} · ${'J'.repeat(80)}`.slice(0, 120));
  });

  it('notes hard-truncate đúng 500 ký tự, "…" nằm trong giới hạn', () => {
    const draft = buildStageEventDraft(
      {
        label: 'L'.repeat(60),
        timelineHint: 'Tuần 2',
        goal: 'G'.repeat(220),
        winStrategy: 'W'.repeat(260),
        prep: ['A'.repeat(140), 'B'.repeat(140), 'C'.repeat(140)],
      },
      'Backend Go'
    );
    expect(draft.notes.length).toBe(500);
    expect(draft.notes.endsWith('…')).toBe(true);
  });
});
