import { describe, expect, it } from 'vitest';
import { createAuthDb } from '@/testing/d1';
import {
  createBoardColumn,
  createEvent,
  decideMatch,
  deleteApplication,
  deleteBoardColumn,
  getBoardColumns,
  listApplications,
  listEvents,
  moveApplication,
  reorderBoardColumns,
} from './applications';

// ADR-080: service Hành trình ứng tuyển — seed cột chuẩn, quyết định todo,
// kéo card kanban, cột custom kiểu Trello, ownership user.

const USER = 'u-app';
const OTHER = 'u-other';
const PROFILE = 'p-app';

async function seed(db: D1Database, userId: string): Promise<void> {
  await db
    .prepare("INSERT INTO users (id, primary_auth_key, email, name, onboarded) VALUES (?, ?, ?, 'U', 1)")
    .bind(userId, `google:${userId}`, `${userId}@example.com`)
    .run();
}

async function seedJob(db: D1Database, jobId: string, title: string): Promise<void> {
  await db
    .prepare(
      "INSERT INTO jobs (id, source, external_id, title, url, description) VALUES (?, 'remoteok', ?, ?, 'https://example.com', 'JD')"
    )
    .bind(jobId, jobId, title)
    .run();
}

async function setup(): Promise<D1Database> {
  const db = createAuthDb();
  await seed(db, USER);
  await seed(db, OTHER);
  await db
    .prepare("INSERT INTO profiles (id, user_id, raw_text, structured_json) VALUES (?, ?, 'raw', '{}')")
    .bind(PROFILE, USER)
    .run();
  await db.prepare('UPDATE users SET active_profile_id = ? WHERE id = ?').bind(PROFILE, USER).run();
  await seedJob(db, 'job-a', 'Backend Go');
  await seedJob(db, 'job-b', 'Frontend React');
  await seedJob(db, 'job-c', 'DevOps');
  return db;
}

describe('getBoardColumns — lazy seed 6 cột chuẩn (ADR-080)', () => {
  it('lần đầu seed đúng 6 cột Quan tâm → Đã đóng', async () => {
    const db = await setup();
    const columns = await getBoardColumns(db, USER);
    expect(columns.map((c) => c.label)).toEqual(['Quan tâm', 'Đã lên lịch', 'Đã nộp', 'Phỏng vấn', 'Thư mời', 'Đã đóng']);
  });

  it('gọi lại không nhân đôi cột (idempotent)', async () => {
    const db = await setup();
    await getBoardColumns(db, USER);
    const columns = await getBoardColumns(db, USER);
    expect(columns).toHaveLength(6);
  });

  it('mỗi user một board riêng', async () => {
    const db = await setup();
    await getBoardColumns(db, USER);
    const otherColumns = await getBoardColumns(db, OTHER);
    expect(otherColumns).toHaveLength(6);
    expect(otherColumns[0].id).not.toBe((await getBoardColumns(db, USER))[0].id);
  });
});

describe('decideMatch — khối Quyết định', () => {
  it('shortlist tạo application ở cột đầu, nối cuối theo thứ tự', async () => {
    const db = await setup();
    await decideMatch(db, USER, 'job-a', 'shortlist');
    await decideMatch(db, USER, 'job-b', 'shortlist');

    const apps = await listApplications(db, USER, PROFILE);
    expect(apps).toHaveLength(2);
    const columns = await getBoardColumns(db, USER);
    expect(apps.every((a) => a.columnId === columns[0].id)).toBe(true);
    expect(apps.map((a) => a.jobId).sort()).toEqual(['job-a', 'job-b']);
    expect(apps.map((a) => a.position).sort()).toEqual([0, 1]);
    expect(apps.every((a) => a.dismissedAt === null)).toBe(true);
  });

  it('job không tồn tại → 404 job_not_found', async () => {
    const db = await setup();
    const result = await decideMatch(db, USER, 'job-khong-co', 'shortlist');
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe('job_not_found');
  });

  it('dismiss rồi shortlist lại → revive về cột đầu, hết dismissed', async () => {
    const db = await setup();
    await decideMatch(db, USER, 'job-a', 'dismiss');
    let apps = await listApplications(db, USER, PROFILE);
    expect(apps).toHaveLength(1);
    expect(apps[0].dismissedAt).not.toBeNull();

    await decideMatch(db, USER, 'job-a', 'shortlist');
    apps = await listApplications(db, USER, PROFILE);
    expect(apps).toHaveLength(1);
    expect(apps[0].dismissedAt).toBeNull();
  });

  it('listApplications JOIN jobs hiển thị tiêu đề việc làm', async () => {
    const db = await setup();
    await decideMatch(db, USER, 'job-a', 'shortlist');
    const apps = await listApplications(db, USER, PROFILE);
    expect(apps[0].jobTitle).toBe('Backend Go');
  });
});

describe('moveApplication — kéo card kanban', () => {
  async function boardWithTwoApps(db: D1Database): Promise<{ firstId: string; secondId: string; targetColumnId: string }> {
    await decideMatch(db, USER, 'job-a', 'shortlist');
    await decideMatch(db, USER, 'job-b', 'shortlist');
    const apps = await listApplications(db, USER, PROFILE);
    const columns = await getBoardColumns(db, USER);
    return { firstId: apps.find((a) => a.jobId === 'job-a')!.id, secondId: apps.find((a) => a.jobId === 'job-b')!.id, targetColumnId: columns[1].id };
  }

  it('kéo sang cột khác: card nằm cột mới, renumber 0..n-1', async () => {
    const db = await setup();
    const { firstId, targetColumnId } = await boardWithTwoApps(db);

    const result = await moveApplication(db, USER, firstId, { columnId: targetColumnId, position: 0 });
    expect(result.ok).toBe(true);

    const apps = await listApplications(db, USER, PROFILE);
    const moved = apps.find((a) => a.id === firstId)!;
    expect(moved.columnId).toBe(targetColumnId);
    expect(moved.position).toBe(0);
  });

  it('sắp xếp lại trong cột: đổi thứ tự position', async () => {
    const db = await setup();
    const { firstId, secondId } = await boardWithTwoApps(db);

    // job-b lên đầu (position 0), job-a dồn xuống 1
    await moveApplication(db, USER, secondId, { position: 0 });
    const apps = await listApplications(db, USER, PROFILE);
    expect(apps.find((a) => a.id === secondId)!.position).toBe(0);
    expect(apps.find((a) => a.id === firstId)!.position).toBe(1);
  });

  it('user khác không thấy application của mình (404 chung)', async () => {
    const db = await setup();
    const { firstId } = await boardWithTwoApps(db);
    const result = await moveApplication(db, OTHER, firstId, { position: 2 });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.status).toBe(404);
  });

  it('chỉ sửa ghi chú — không đụng cột/position', async () => {
    const db = await setup();
    const { firstId } = await boardWithTwoApps(db);
    await moveApplication(db, USER, firstId, { note: 'Nhớ chỉnh sửa CV nhấn mạnh Kafka' });
    const apps = await listApplications(db, USER, PROFILE);
    expect(apps.find((a) => a.id === firstId)!.note).toBe('Nhớ chỉnh sửa CV nhấn mạnh Kafka');
  });
});

describe('cột custom kiểu Trello', () => {
  it('thêm / đổi tên / sắp xếp lại cột', async () => {
    const db = await setup();
    await getBoardColumns(db, USER);
    const created = await createBoardColumn(db, USER, 'Offer chờ duyệt');
    expect(created.ok).toBe(true);
    if (created.ok) expect(created.id).toBeTruthy();

    const columns = await getBoardColumns(db, USER);
    expect(columns).toHaveLength(7);
    expect(columns[6].label).toBe('Offer chờ duyệt');
    expect(columns[6].position).toBe(6);

    // đảo cột cuối lên đầu
    const order = [columns[6].id, ...columns.slice(0, 6).map((c) => c.id)];
    const reordered = await reorderBoardColumns(db, USER, order);
    expect(reordered.ok).toBe(true);
    const after = await getBoardColumns(db, USER);
    expect(after[0].label).toBe('Offer chờ duyệt');
  });

  it('xóa cột còn card → 400 column_not_empty', async () => {
    const db = await setup();
    await decideMatch(db, USER, 'job-a', 'shortlist');
    const columns = await getBoardColumns(db, USER);
    const result = await deleteBoardColumn(db, USER, columns[0].id);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe('column_not_empty');
  });

  it('xóa hết về 1 cột cuối → 400 last_column', async () => {
    const db = await setup();
    const columns = await getBoardColumns(db, USER);
    for (const column of columns.slice(1)) {
      const result = await deleteBoardColumn(db, USER, column.id);
      expect(result.ok).toBe(true);
    }
    const result = await deleteBoardColumn(db, USER, columns[0].id);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe('last_column');
  });

  it('reorder thiếu/một cột lạ → 400 order_mismatch', async () => {
    const db = await setup();
    const columns = await getBoardColumns(db, USER);
    const partial = await reorderBoardColumns(db, USER, columns.slice(0, 3).map((c) => c.id));
    expect(partial.ok).toBe(false);
    const withForeign = await reorderBoardColumns(db, USER, [...columns.slice(1).map((c) => c.id), 'id-lạ']);
    expect(withForeign.ok).toBe(false);
  });
});

describe('application_events — khối Lịch', () => {
  it('tạo sự kiện gắn application + sự kiện tự do, list theo thời gian', async () => {
    const db = await setup();
    await decideMatch(db, USER, 'job-a', 'shortlist');
    const apps = await listApplications(db, USER, PROFILE);

    const e1 = await createEvent(db, USER, {
      applicationId: apps[0].id,
      kind: 'interview',
      title: 'Phỏng vấn vòng 1',
      startsAt: '2026-10-26T14:30',
    });
    expect(e1.ok).toBe(true);

    const e2 = await createEvent(db, USER, {
      applicationId: null,
      kind: 'reminder',
      title: 'Chuẩn bị câu hỏi hành vi',
      startsAt: '2026-10-25T09:00',
    });
    expect(e2.ok).toBe(true);

    const events = await listEvents(db, USER);
    expect(events).toHaveLength(2);
    expect(events[0].title).toBe('Chuẩn bị câu hỏi hành vi'); // sớm hơn đứng trước
    expect(events[1].jobTitle).toBe('Backend Go'); // JOIN tên việc làm
    expect(events[0].jobTitle).toBeNull(); // sự kiện tự do
  });

  it('gắn application của user khác → 404', async () => {
    const db = await setup();
    await decideMatch(db, USER, 'job-a', 'shortlist');
    const apps = await listApplications(db, USER, PROFILE);
    const result = await createEvent(db, OTHER, {
      applicationId: apps[0].id,
      kind: 'deadline',
      title: 'Hạn nộp',
      startsAt: '2026-10-26T23:59',
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.status).toBe(404);
  });

  it('xóa application kéo theo sự kiện (CASCADE)', async () => {
    const db = await setup();
    await decideMatch(db, USER, 'job-a', 'shortlist');
    const apps = await listApplications(db, USER, PROFILE);
    await createEvent(db, USER, {
      applicationId: apps[0].id,
      kind: 'deadline',
      title: 'Hạn nộp hồ sơ',
      startsAt: '2026-10-27T23:59',
    });

    await deleteApplication(db, USER, apps[0].id);
    const events = await listEvents(db, USER);
    expect(events).toHaveLength(0);
  });
});
