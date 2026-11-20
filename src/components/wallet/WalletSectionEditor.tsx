import { useState } from 'react';
import { toast } from 'sonner';
import {
  AwardIcon,
  BriefcaseIcon,
  CheckCircle2Icon,
  ChevronDownIcon,
  ChevronUpIcon,
  FolderGit2Icon,
  GraduationCapIcon,
  LanguagesIcon,
  PenLineIcon,
  PlusIcon,
  SparklesIcon,
  TrashIcon,
  UserRoundIcon,
  XIcon,
  AlertCircleIcon,
  ArrowRightIcon,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { cn } from '@/lib/utils';
import type { WalletKind } from '@/lib/schemas/wallet';

// US-17 (ADR-041): editor cho một loại "giấy tờ" trong ví. Trang SSR truyền sẵn
// items; mọi mutation đi qua /api/wallet/items rồi reload (SSR lại từ D1) —
// không giữ state server song song phía client.
// ADR-120 Compact Section List: mỗi lĩnh vực MỘT hàng tiêu đề (icon + tên +
// số mục + nút Thêm) — KHÔNG empty-state card lớn; form mở inline ngay dưới
// hàng khi thêm/sửa, lĩnh vực khác giữ nguyên trạng thái thu gọn.

type ListKind = 'experience' | 'education' | 'certification' | 'language' | 'project';
type Draft = Record<string, string | boolean>;

export interface WalletItemProp {
  id: string;
  updatedAt: string;
  data: Record<string, unknown>;
}

export interface BasicInfoDefaults {
  fullName: string;
  email: string;
  githubUrl: string;
  website: string;
  location: string;
}

interface Props {
  kind: WalletKind;
  items: WalletItemProp[];
  /** Onboarding mode (ADR-041): prefill, nút Bỏ qua, redirect sau lần lưu đầu. */
  onboarding?: boolean;
  defaults?: BasicInfoDefaults;
  next?: string;
  /** ADR-121 accordion: WalletAccordion tự render header nhóm — editor chỉ còn
   * nội dung (items + form + nút thêm cuối list). */
  hideHeader?: boolean;
}

// Đồng bộ kiểu input với ChangePasswordForm / AuthScreen cho nhất quán hệ thống
const inputClass = 'h-10 bg-background px-3';
const labelClass = 'text-xs font-semibold text-foreground';
const iconBtnClass =
  'flex size-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted/60 hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:opacity-50';
const addBtnClass =
  'inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-border bg-card px-3 text-[13px] font-medium text-foreground transition-colors hover:bg-muted disabled:opacity-50';

// Header mỗi lĩnh vực — map nội bộ theo kind (props island phải serializable
// nên icon/label không truyền từ .astro được). WalletAccordion (ADR-121) import
// lại map này để render header accordion.
export const SECTION_META: Record<WalletKind, { label: string; unit: string; Icon: typeof BriefcaseIcon }> = {
  basic_info: { label: 'Hồ sơ cơ bản', unit: 'mục', Icon: UserRoundIcon },
  experience: { label: 'Kinh nghiệm làm việc', unit: 'vị trí', Icon: BriefcaseIcon },
  education: { label: 'Học vấn', unit: 'bằng cấp', Icon: GraduationCapIcon },
  certification: { label: 'Chứng chỉ', unit: 'chứng chỉ', Icon: AwardIcon },
  skill: { label: 'Kỹ năng', unit: 'kỹ năng', Icon: SparklesIcon },
  language: { label: 'Ngoại ngữ', unit: 'ngôn ngữ', Icon: LanguagesIcon },
  project: { label: 'Dự án', unit: 'dự án', Icon: FolderGit2Icon },
};

function SectionHeader({
  kind,
  count,
  action,
}: {
  kind: WalletKind;
  count: string;
  action?: React.ReactNode;
}) {
  const { label, unit, Icon } = SECTION_META[kind];
  return (
    <div className="flex min-h-11 items-center justify-between gap-3 py-1.5">
      <div className="flex min-w-0 items-center gap-2.5">
        <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        <span className="truncate text-sm font-semibold text-foreground">{label}</span>
        <span className="shrink-0 text-[13px] tabular-nums text-muted-foreground">
          {count} {unit}
        </span>
      </div>
      {action}
    </div>
  );
}

async function callWalletApi<T = { ok: boolean; id?: string }>(url: string, method: string, body?: unknown): Promise<T> {
  const response = await fetch(url, {
    method,
    credentials: 'same-origin',
    headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  if (!response.ok) {
    let message = 'Không thể lưu lúc này — hãy thử lại.';
    try {
      const result = (await response.json()) as { error?: string; message?: string };
      message = result.message ?? result.error ?? message;
    } catch {
      // body lỗi không phải JSON — dùng message mặc định
    }
    throw new Error(message);
  }
  try {
    return (await response.json()) as T;
  } catch {
    return { ok: true } as unknown as T;
  }
}

function splitList(value: string): string[] {
  return value
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

function splitLines(value: string): string[] {
  return value
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean);
}

function itemToDraft(data: Record<string, unknown>): Draft {
  const draft: Draft = {};
  for (const [key, value] of Object.entries(data)) {
    if (Array.isArray(value)) draft[key] = value.join(key === 'tech' ? ', ' : '\n');
    else if (typeof value === 'boolean') draft[key] = value;
    else draft[key] = value == null ? '' : String(value);
  }
  return draft;
}

function draftValue(draft: Draft, key: string): string {
  const v = draft[key];
  return typeof v === 'string' ? v.trim() : '';
}

interface FieldDef {
  key: string;
  label: string;
  type?: 'text' | 'textarea' | 'checkbox';
  placeholder?: string;
  hint?: string;
}

interface ListMeta {
  fields: FieldDef[];
  summary: (d: Record<string, unknown>) => { title: string; meta: string };
  hasContent: (d: Draft) => boolean;
  /** Field bắt buộc tối thiểu cho validate on-blur trong ItemForm. */
  requiredKeys: string[];
  emptyError: string;
}

const LIST_META: Record<ListKind, ListMeta> = {
  experience: {
    fields: [
      { key: 'title', label: 'Vị trí', placeholder: 'Senior Frontend Developer' },
      { key: 'company', label: 'Công ty', placeholder: 'FPT Software' },
      { key: 'start', label: 'Bắt đầu', placeholder: '2020-01' },
      { key: 'end', label: 'Kết thúc', placeholder: '2022-06', hint: 'Bỏ trống nếu đang làm việc' },
      { key: 'current', label: 'Tôi đang làm việc ở vị trí này', type: 'checkbox' },
      { key: 'description', label: 'Mô tả công việc', type: 'textarea' },
      { key: 'highlights', label: 'Thành tích nổi bật', type: 'textarea', hint: 'Mỗi dòng một thành tích' },
    ],
    summary: (d) => {
      const title = [String(d.title ?? ''), String(d.company ?? '')].filter(Boolean).join(' @ ') || 'Kinh nghiệm';
      const period = d.current
        ? `${d.start ? `${String(d.start)} – ` : ''}nay`
        : [d.start, d.end].filter(Boolean).map(String).join(' – ');
      return { title, meta: period };
    },
    hasContent: (d) => Boolean(draftValue(d, 'company') || draftValue(d, 'title')),
    requiredKeys: ['company', 'title'],
    emptyError: 'Hãy nhập ít nhất công ty hoặc vị trí.',
  },
  education: {
    fields: [
      { key: 'school', label: 'Trường', placeholder: 'ĐH Bách Khoa Hà Nội' },
      { key: 'degree', label: 'Bằng cấp', placeholder: 'Cử nhân' },
      { key: 'field', label: 'Chuyên ngành', placeholder: 'Khoa học máy tính' },
      { key: 'start', label: 'Bắt đầu', placeholder: '2014' },
      { key: 'end', label: 'Kết thúc', placeholder: '2018' },
    ],
    summary: (d) => ({
      title: String(d.school ?? '') || 'Học vấn',
      meta: [d.field, [d.start, d.end].filter(Boolean).map(String).join(' – ')].filter(Boolean).map(String).join(' · '),
    }),
    hasContent: (d) => Boolean(draftValue(d, 'school') || draftValue(d, 'degree')),
    requiredKeys: ['school', 'degree'],
    emptyError: 'Hãy nhập ít nhất tên trường hoặc bằng cấp.',
  },
  certification: {
    fields: [
      { key: 'name', label: 'Tên chứng chỉ', placeholder: 'AWS Solutions Architect' },
      { key: 'issuer', label: 'Tổ chức cấp', placeholder: 'Amazon Web Services' },
      { key: 'year', label: 'Năm', placeholder: '2023' },
    ],
    summary: (d) => ({
      title: String(d.name ?? ''),
      meta: [d.issuer, d.year].filter(Boolean).map(String).join(' · '),
    }),
    hasContent: (d) => Boolean(draftValue(d, 'name')),
    requiredKeys: ['name'],
    emptyError: 'Hãy nhập tên chứng chỉ.',
  },
  language: {
    fields: [
      { key: 'name', label: 'Ngôn ngữ', placeholder: 'English' },
      { key: 'level', label: 'Trình độ', placeholder: 'IELTS 7.0' },
    ],
    summary: (d) => ({ title: String(d.name ?? ''), meta: String(d.level ?? '') }),
    hasContent: (d) => Boolean(draftValue(d, 'name')),
    requiredKeys: ['name'],
    emptyError: 'Hãy nhập tên ngôn ngữ.',
  },
  project: {
    fields: [
      { key: 'name', label: 'Tên dự án', placeholder: 'Việc Nhanh AI' },
      { key: 'url', label: 'Liên kết', placeholder: 'https://github.com/user/repo' },
      { key: 'description', label: 'Mô tả', type: 'textarea' },
      { key: 'tech', label: 'Công nghệ', hint: 'Phân tách bởi dấu phẩy', placeholder: 'Astro, React, D1' },
    ],
    summary: (d) => ({ title: String(d.name ?? ''), meta: String(d.url ?? '') }),
    hasContent: (d) => Boolean(draftValue(d, 'name')),
    requiredKeys: ['name'],
    emptyError: 'Hãy nhập tên dự án.',
  },
};

const EMPTY_DRAFT: Record<ListKind, Draft> = {
  experience: { company: '', title: '', start: '', end: '', current: false, description: '', highlights: '' },
  education: { school: '', degree: '', field: '', start: '', end: '' },
  certification: { name: '', issuer: '', year: '' },
  language: { name: '', level: '' },
  project: { name: '', description: '', url: '', tech: '' },
};

function draftToData(kind: ListKind, draft: Draft): Record<string, unknown> {
  const s = (key: string) => draftValue(draft, key);
  switch (kind) {
    case 'experience':
      return {
        company: s('company'),
        title: s('title'),
        start: s('start') || undefined,
        end: draft.current ? undefined : s('end') || undefined,
        current: !!draft.current,
        description: s('description'),
        highlights: splitLines(s('highlights')),
      };
    case 'education':
      return {
        school: s('school'),
        degree: s('degree'),
        field: s('field') || undefined,
        start: s('start') || undefined,
        end: s('end') || undefined,
      };
    case 'certification':
      return { name: s('name'), issuer: s('issuer') || undefined, year: s('year') || undefined };
    case 'language':
      return { name: s('name'), level: s('level') || undefined };
    case 'project':
      return { name: s('name'), description: s('description'), url: s('url') || undefined, tech: splitList(s('tech')) };
  }
}

interface ItemFormProps {
  fields: FieldDef[];
  draft: Draft;
  onDraftChange: (key: string, value: string | boolean) => void;
  onSave: () => void;
  onCancel?: () => void;
  busy: boolean;
  saveLabel: string;
  /** Field bắt buộc tối thiểu (mỗi nhóm có 1-2 field "tên") — validate on
   *  blur (pattern ADR-254: không validate khi gõ) thay vì đợi bấm Lưu. */
  requiredKeys?: string[];
  /** Thông điệp lỗi khi field bắt buộc bỏ trống. */
  requiredError?: string;
}

function ItemForm({ fields, draft, onDraftChange, onSave, onCancel, busy, saveLabel, requiredKeys = [], requiredError = 'Nhập thông tin này để lưu mục.' }: ItemFormProps) {
  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const fieldError = (key: string): string | null => {
    if (!touched[key] || !requiredKeys.includes(key)) return null;
    return String(draft[key] ?? '').trim() === '' ? requiredError : null;
  };
  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-1 gap-4">
        {fields.map((field) => {
          if (field.type === 'checkbox') {
            return (
              <label key={field.key} className="flex items-center gap-2.5 sm:col-span-2">
                <Checkbox
                  checked={!!draft[field.key]}
                  onCheckedChange={(checked) => onDraftChange(field.key, checked === true)}
                  disabled={busy}
                />
                <span className={labelClass}>{field.label}</span>
              </label>
            );
          }
          if (field.type === 'textarea') {
            return (
              <label key={field.key} className="block space-y-1.5 sm:col-span-2">
                <span className={labelClass}>{field.label}</span>
                <Textarea
                  value={String(draft[field.key] ?? '')}
                  onChange={(e) => onDraftChange(field.key, e.target.value)}
                  disabled={busy}
                  rows={3}
                  placeholder={field.placeholder}
                  className="min-h-24 bg-background"
                />
                {field.hint && <span className="block text-[11px] text-muted-foreground">{field.hint}</span>}
              </label>
            );
          }
          const err = fieldError(field.key);
          return (
            <label key={field.key} className="block space-y-1.5">
              <span className={labelClass}>{field.label}</span>
              <Input
                type="text"
                value={String(draft[field.key] ?? '')}
                onChange={(e) => onDraftChange(field.key, e.target.value)}
                onBlur={() => setTouched((t) => ({ ...t, [field.key]: true }))}
                disabled={busy}
                placeholder={field.placeholder}
                aria-invalid={err ? true : undefined}
                className={inputClass}
              />
              {err ? (
                <span className="block text-[11px] font-medium text-destructive">{err}</span>
              ) : (
                field.hint && <span className="block text-[11px] text-muted-foreground">{field.hint}</span>
              )}
            </label>
          );
        })}
      </div>
      <div className="flex items-center gap-2.5">
        <Button size="sm" onClick={onSave} disabled={busy}>
          {busy ? 'Đang lưu…' : saveLabel}
        </Button>
        {onCancel && (
          <Button size="sm" variant="outline" onClick={onCancel} disabled={busy}>
            Huỷ
          </Button>
        )}
      </div>
    </div>
  );
}

function ListEditor({ kind, items, hideHeader = false }: { kind: ListKind; items: WalletItemProp[]; hideHeader?: boolean }) {
  const meta = LIST_META[kind];
  const [editing, setEditing] = useState<{ id: string | null; draft: Draft } | null>(null);
  const [busy, setBusy] = useState(false);
  const [armedId, setArmedId] = useState<string | null>(null);

  const startAdd = () => {
    setArmedId(null);
    setEditing({ id: null, draft: { ...EMPTY_DRAFT[kind] } });
  };
  const startEdit = (item: WalletItemProp) => {
    setArmedId(null);
    setEditing({ id: item.id, draft: itemToDraft(item.data) });
  };

  const save = async () => {
    if (!editing || busy) return;
    if (!meta.hasContent(editing.draft)) {
      toast.error(meta.emptyError);
      return;
    }
    setBusy(true);
    try {
      const data = draftToData(kind, editing.draft);
      if (editing.id) {
        await callWalletApi(`/api/wallet/items/${editing.id}`, 'PATCH', { data });
        toast.success('Đã lưu thay đổi — Hồ sơ hiện hành được cập nhật.');
      } else {
        await callWalletApi('/api/wallet/items', 'POST', { kind, data });
        toast.success('Đã thêm mục vào ví.');
      }
      window.location.reload();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Không thể lưu lúc này.');
      setBusy(false);
    }
  };

  const remove = async (id: string) => {
    if (busy) return;
    setBusy(true);
    try {
      await callWalletApi(`/api/wallet/items/${id}`, 'DELETE');
      toast.success('Đã xóa mục khỏi ví.');
      window.location.reload();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Không thể xóa lúc này.');
      setBusy(false);
      setArmedId(null);
    }
  };

  // Đổi thứ tự (up/down) — thứ tự này quyết định trình tự trên CV tailor.
  const move = async (id: string, direction: 'up' | 'down') => {
    if (busy) return;
    setBusy(true);
    try {
      await callWalletApi(`/api/wallet/items/${id}`, 'PATCH', { move: direction });
      window.location.reload();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Không thể đổi thứ tự lúc này.');
      setBusy(false);
    }
  };

  const setDraftValue = (key: string, value: string | boolean) => {
    setEditing((prev) => (prev ? { ...prev, draft: { ...prev.draft, [key]: value } } : prev));
  };

  // Compact Section List (ADR-120) + accordion (ADR-121): header chỉ render khi
  // đứng độc lập; trong accordion editor chỉ còn items + form inline + nút thêm
  // cuối list; empty state là MỘT dòng + nút nhỏ (không card lớn).
  return (
    <div className="flex flex-col">
      {!hideHeader && (
        <SectionHeader
          kind={kind}
          count={String(items.length)}
          action={
            !editing ? (
              <button type="button" onClick={startAdd} disabled={busy} className={addBtnClass}>
                <PlusIcon className="size-3.5" aria-hidden="true" />
                Thêm mục
              </button>
            ) : undefined
          }
        />
      )}

      {editing && editing.id === null && (
        <div className={hideHeader ? 'pb-4' : 'border-t border-border/60 pb-4 pt-3'}>
          <ItemForm
            fields={meta.fields}
            draft={editing.draft}
            onDraftChange={setDraftValue}
            requiredKeys={meta.requiredKeys}
            requiredError={meta.emptyError}
            onSave={save}
            onCancel={() => setEditing(null)}
            busy={busy}
            saveLabel="Thêm mục"
          />
        </div>
      )}

      {items.length === 0 && !editing && (
        <p className={hideHeader ? 'py-1 text-[13px] text-muted-foreground' : 'hidden'}>
          Chưa có mục nào trong nhóm này.
        </p>
      )}

      {items.map((item, i) => {
        const { title, meta: metaText } = meta.summary(item.data);
        const isEditing = editing?.id === item.id;
        return (
          <div key={item.id} className="border-t border-border/60">
            {isEditing && editing ? (
              <div className="py-3">
                <ItemForm
                  fields={meta.fields}
                  draft={editing.draft}
                  onDraftChange={setDraftValue}
                  requiredKeys={meta.requiredKeys}
                  requiredError={meta.emptyError}
                  onSave={save}
                  onCancel={() => setEditing(null)}
                  busy={busy}
                  saveLabel="Lưu thay đổi"
                />
              </div>
            ) : (
              <div className="flex items-center justify-between gap-3 py-2">
                <div className="flex min-w-0 items-baseline gap-2.5">
                  <span className="font-mono text-[11px] tabular-nums text-muted-foreground/60">
                    {String(i + 1).padStart(2, '0')}
                  </span>
                  <div className="flex min-w-0 flex-wrap items-baseline gap-x-2">
                    <span className="truncate text-sm font-medium text-foreground">{title}</span>
                    {metaText && <span className="truncate text-[13px] text-muted-foreground">{metaText}</span>}
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-0.5">
                  <button
                    type="button"
                    onClick={() => move(item.id, 'up')}
                    title="Di chuyển lên"
                    aria-label={`Di chuyển ${title} lên`}
                    disabled={busy || i === 0}
                    className={iconBtnClass}
                  >
                    <ChevronUpIcon className="size-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => move(item.id, 'down')}
                    title="Di chuyển xuống"
                    aria-label={`Di chuyển ${title} xuống`}
                    disabled={busy || i === items.length - 1}
                    className={iconBtnClass}
                  >
                    <ChevronDownIcon className="size-3.5" />
                  </button>
                  <button type="button" onClick={() => startEdit(item)} title="Sửa mục" disabled={busy} className={iconBtnClass}>
                    <PenLineIcon className="size-3.5" />
                  </button>
                  {armedId === item.id ? (
                    <button
                      type="button"
                      onClick={() => remove(item.id)}
                      disabled={busy}
                      className="rounded-lg px-2 py-1 text-[11px] font-semibold uppercase text-destructive transition-colors hover:bg-destructive/10"
                    >
                      Xóa?
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setArmedId(item.id)}
                      title="Xóa mục"
                      disabled={busy}
                      className={iconBtnClass}
                    >
                      <TrashIcon className="size-3.5" />
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        );
      })}

      {!editing && hideHeader && (
        <button
          type="button"
          onClick={startAdd}
          disabled={busy}
          className="mt-1 flex w-full items-center gap-1.5 rounded-lg py-2 text-[13px] font-medium text-primary transition-colors hover:text-primary/75 disabled:opacity-50"
        >
          <PlusIcon className="size-3.5" aria-hidden="true" />
          Thêm mục
        </button>
      )}
    </div>
  );
}

const BASIC_FIELDS: FieldDef[] = [
  { key: 'fullName', label: 'Họ và tên', placeholder: 'Nguyễn Văn A' },
  { key: 'headline', label: 'Chức danh / Headline', placeholder: 'Full-stack Developer' },
  { key: 'email', label: 'Email liên hệ', placeholder: 'an@example.com' },
  { key: 'phone', label: 'Số điện thoại', placeholder: '090 123 4567' },
  { key: 'location', label: 'Địa chỉ', placeholder: 'Hà Nội' },
  { key: 'githubUrl', label: 'GitHub', placeholder: 'https://github.com/an' },
  { key: 'website', label: 'Website / Portfolio', placeholder: 'https://an.dev' },
  { key: 'summary', label: 'Giới thiệu bản thân', type: 'textarea' },
];

function BasicInfoEditor({
  item,
  onboarding = false,
  defaults,
  next = '',
  hideHeader = false,
}: {
  item: WalletItemProp | null;
  onboarding?: boolean;
  defaults?: BasicInfoDefaults;
  next?: string;
  hideHeader?: boolean;
}) {
  // F33 (ADR-214): chặn backslash + control chars (mirror sanitizeRedirect auth)
  const safeNext = next.startsWith('/') && !next.startsWith('//') && !/[\\\u0000-\u001f]/.test(next) ? next : '';
  const [open, setOpen] = useState(!item || onboarding);
  const [draft, setDraft] = useState<Draft>(() =>
    item
      ? itemToDraft(item.data)
      : {
          fullName: defaults?.fullName ?? '',
          headline: '',
          summary: '',
          email: defaults?.email ?? '',
          phone: '',
          location: defaults?.location ?? '',
          githubUrl: defaults?.githubUrl ?? '',
          website: defaults?.website ?? '',
        }
  );
  const [busy, setBusy] = useState(false);
  const [skipping, setSkipping] = useState(false);
  // dateOfBirth UI không hỏi nhưng phải gửi lại nguyên giá trị để không mất dữ liệu backfill (ADR-041)
  const dateOfBirth = typeof item?.data.dateOfBirth === 'string' && item.data.dateOfBirth ? item.data.dateOfBirth : undefined;

  const setDraftValue = (key: string, value: string | boolean) => setDraft((prev) => ({ ...prev, [key]: value }));

  const save = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const s = (key: string) => draftValue(draft, key);
      const data = {
        fullName: s('fullName'),
        headline: s('headline'),
        summary: s('summary'),
        email: s('email') || undefined,
        phone: s('phone') || undefined,
        location: s('location') || undefined,
        githubUrl: s('githubUrl') || undefined,
        website: s('website') || undefined,
        dateOfBirth,
      };
      if (item) {
        await callWalletApi(`/api/wallet/items/${item.id}`, 'PATCH', { data });
        toast.success('Đã lưu Hồ sơ cơ bản.');
        window.location.reload();
      } else {
        await callWalletApi('/api/wallet/items', 'POST', { kind: 'basic_info', data });
        if (onboarding) {
          toast.success('Hồ sơ cơ bản đã sẵn sàng — bạn có thể bắt đầu đối chiếu.');
          window.location.href = safeNext || '/dashboard?welcome=1';
        } else {
          toast.success('Đã tạo Hồ sơ cơ bản trong ví.');
          window.location.reload();
        }
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Không thể lưu lúc này.');
      setBusy(false);
    }
  };

  const skip = async () => {
    if (busy || skipping) return;
    setSkipping(true);
    try {
      await callWalletApi('/api/wallet/skip', 'POST');
      window.location.href = safeNext || '/dashboard';
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Không thể bỏ qua lúc này.');
      setSkipping(false);
    }
  };

  const summaryParts = [
    draftValue(draft, 'fullName') || (item ? '(Chưa có tên)' : ''),
    draftValue(draft, 'headline'),
    draftValue(draft, 'email') || draftValue(draft, 'location'),
  ].filter(Boolean);

  return (
    <div className="flex flex-col">
      {!hideHeader && (
        <SectionHeader
          kind="basic_info"
          count={item ? '1' : '0'}
          action={
            !open ? (
              <button type="button" onClick={() => setOpen(true)} className={addBtnClass}>
                <PenLineIcon className="size-3.5" aria-hidden="true" />
                Chỉnh sửa
              </button>
            ) : undefined
          }
        />
      )}
      {!hideHeader && !open && summaryParts.length > 0 && (
        <div className="border-t border-border/60 py-2">
          <p className="truncate text-sm text-foreground/80">{summaryParts.join(' · ')}</p>
        </div>
      )}
      {(open || hideHeader) && (
        <div className={hideHeader ? '' : 'border-t border-border/60 py-3'}>
          <ItemForm
            fields={BASIC_FIELDS}
            draft={draft}
            onDraftChange={setDraftValue}
            onSave={save}
            onCancel={item && !onboarding ? () => setOpen(false) : undefined}
            busy={busy}
            saveLabel={onboarding ? 'Lưu & bắt đầu' : item ? 'Lưu thay đổi' : 'Lưu'}
          />
          {onboarding && (
            <div className="mt-3 flex flex-wrap items-center gap-3">
              <Button size="sm" variant="ghost" onClick={skip} disabled={busy || skipping}>
                {skipping ? 'Đang bỏ qua…' : 'Bỏ qua lúc này'}
              </Button>
              <p className="text-[11px] leading-4 text-muted-foreground">
                Chỉ cần họ tên là đủ bắt đầu — các giấy tờ khác bổ sung sau bất cứ lúc nào.
              </p>
            </div>
          )}
          {item && !onboarding && (
            <p className="mt-3 text-[11px] leading-4 text-muted-foreground">
              Họ tên và liên hệ ở đây dùng cho CV tối ưu và cách hệ thống gọi tên bạn. Ngày sinh (nếu đã có từ dữ liệu cũ)
              được giữ nguyên mà không hiển thị.
            </p>
          )}
        </div>
      )}
    </div>
  );
}

interface SkillDraft {
  name: string;
  level: string;
  years: string;
}

const EMPTY_SKILL_DRAFT: SkillDraft = {
  name: '',
  level: '',
  years: '',
};

const POPULAR_SKILL_CHIPS = [
  'React',
  'TypeScript',
  'Node.js',
  'Python',
  'Tailwind CSS',
  'Docker',
  'PostgreSQL',
  'Next.js',
  'Figma',
  'AWS',
  'Git',
];

const LEVEL_LABELS: Record<string, string> = {
  beginner: 'Cơ bản',
  intermediate: 'Trung cấp',
  advanced: 'Thành thạo',
};

function SkillEditor({ items, hideHeader = false }: { items: WalletItemProp[]; hideHeader?: boolean }) {
  const [editing, setEditing] = useState<{ id: string | null; draft: SkillDraft } | null>(null);
  const [busy, setBusy] = useState(false);
  const [armedId, setArmedId] = useState<string | null>(null);

  const isDialogOpen = editing !== null;

  const startAdd = () => {
    setArmedId(null);
    setEditing({ id: null, draft: { ...EMPTY_SKILL_DRAFT } });
  };
  const startEdit = (item: WalletItemProp) => {
    setArmedId(null);
    setEditing({
      id: item.id,
      draft: {
        name: String(item.data.name ?? ''),
        level: item.data.level ? String(item.data.level) : '',
        years: item.data.years != null ? String(item.data.years) : '',
      },
    });
  };

  const setDraftValue = (key: keyof SkillDraft, value: string) => {
    setEditing((prev) => (prev ? { ...prev, draft: { ...prev.draft, [key]: value } } : prev));
  };

  const closeDialog = () => {
    if (busy) return;
    setEditing(null);
  };

  const move = async (id: string, direction: 'up' | 'down') => {
    if (busy) return;
    setBusy(true);
    try {
      await callWalletApi(`/api/wallet/items/${id}`, 'PATCH', { move: direction });
      window.location.reload();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Không thể đổi thứ tự lúc này.');
      setBusy(false);
    }
  };

  const remove = async (id: string) => {
    if (busy) return;
    setBusy(true);
    try {
      await callWalletApi(`/api/wallet/items/${id}`, 'DELETE');
      toast.success('Đã xóa kỹ năng khỏi ví.');
      window.location.reload();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Không thể xóa lúc này.');
      setBusy(false);
      setArmedId(null);
    }
  };

  const save = async () => {
    if (!editing || busy) return;
    const rawName = editing.draft.name.trim();
    if (!rawName) {
      toast.error('Hãy nhập tên kỹ năng.');
      return;
    }

    setBusy(true);
    const level = editing.draft.level ? editing.draft.level : undefined;
    const yearsNum = editing.draft.years.trim() ? Number(editing.draft.years) : undefined;
    const years = yearsNum != null && !Number.isNaN(yearsNum) && yearsNum >= 0 ? yearsNum : undefined;

    try {
      if (editing.id) {
        // Edit single skill
        await callWalletApi(`/api/wallet/items/${editing.id}`, 'PATCH', {
          data: { name: rawName, level, years },
        });
        toast.success('Đã lưu thay đổi kỹ năng.');
      } else {
        // Check if multiple comma-separated
        const tokens = rawName
          .split(/[,;\n]+/)
          .map((s) => s.trim())
          .filter(Boolean);

        if (tokens.length > 1) {
          for (const token of tokens) {
            await callWalletApi('/api/wallet/items', 'POST', {
              kind: 'skill',
              data: { name: token, level, years },
            });
          }
          toast.success(`Đã thêm ${tokens.length} kỹ năng vào ví.`);
        } else {
          await callWalletApi('/api/wallet/items', 'POST', {
            kind: 'skill',
            data: { name: rawName, level, years },
          });
          toast.success(`Đã thêm kỹ năng "${rawName}".`);
        }
      }
      setEditing(null);
      window.location.reload();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Không thể lưu lúc này.');
      setBusy(false);
    }
  };

  const count = items.length;
  const isReady = count >= 3;

  const editingIndex = editing?.id ? items.findIndex((i) => i.id === editing.id) : -1;

  // Compact (ADR-120) + accordion (ADR-121): chip kỹ năng — bấm chip sửa (dialog
  // nhỏ giữ đủ trình độ/năm/đổi thứ tự), × hover xóa (2 bước như trước).
  return (
    <div className="flex flex-col">
      {!hideHeader && (
        <SectionHeader
          kind="skill"
          count={String(count)}
          action={
            <button type="button" onClick={startAdd} disabled={busy} className={addBtnClass}>
              <PlusIcon className="size-3.5" aria-hidden="true" />
              Thêm kỹ năng
            </button>
          }
        />
      )}

      {count < 3 && (
        <div className="border-t border-border/60 py-2">
          <p className="flex items-center gap-2 text-[13px] text-amber-800">
            <AlertCircleIcon className="size-3.5 shrink-0 text-amber-600" aria-hidden="true" />
            Cần tối thiểu 3 kỹ năng để mở khóa đối chiếu việc làm (hiện có {count}/3).
          </p>
        </div>
      )}
      {count >= 3 && (
        <div className="border-t border-border/60 py-2">
          <p className="flex items-center justify-between gap-2 text-[13px] text-emerald-700">
            <span className="flex items-center gap-2">
              <CheckCircle2Icon className="size-3.5 shrink-0 text-emerald-600" aria-hidden="true" />
              Đã đủ điều kiện đối chiếu việc làm ({count} kỹ năng).
            </span>
            <a href="/dashboard" className="inline-flex shrink-0 items-center gap-1 font-medium hover:underline">
              Xem việc làm <ArrowRightIcon className="size-3" aria-hidden="true" />
            </a>
          </p>
        </div>
      )}

      {count > 0 && (
        <div className="flex flex-wrap gap-1.5 border-t border-border/60 py-2.5">
          {items.map((item) => {
            const name = String(item.data.name ?? '');
            const levelLabel = item.data.level ? (LEVEL_LABELS[String(item.data.level)] ?? null) : null;
            const years = item.data.years != null ? Number(item.data.years) : undefined;
            return (
              <span
                key={item.id}
                className="group inline-flex max-w-full items-center gap-1.5 rounded-full border border-border bg-muted/50 py-1 pl-2.5 pr-1.5 text-[13px]"
              >
                <button
                  type="button"
                  onClick={() => startEdit(item)}
                  title={`Sửa kỹ năng ${name}`}
                  aria-label={`Sửa kỹ năng ${name}`}
                  disabled={busy}
                  className="truncate font-medium text-foreground transition-colors hover:text-primary"
                >
                  {name}
                </button>
                {levelLabel && <span className="shrink-0 text-[11px] text-muted-foreground">{levelLabel}</span>}
                {years !== undefined && years > 0 && (
                  <span className="shrink-0 text-[11px] text-muted-foreground/70">{years}n</span>
                )}
                {armedId === item.id ? (
                  <button
                    type="button"
                    onClick={() => remove(item.id)}
                    disabled={busy}
                    className="grid size-4 shrink-0 place-items-center rounded-full text-[10px] font-bold text-destructive transition-colors hover:bg-destructive/10"
                    title="Xóa kỹ năng"
                  >
                    ?
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setArmedId(item.id)}
                    title="Xóa kỹ năng"
                    aria-label={`Xóa kỹ năng ${name}`}
                    disabled={busy}
                    className="grid size-4 shrink-0 place-items-center rounded-full text-muted-foreground/50 transition-colors hover:bg-destructive/10 hover:text-destructive"
                  >
                    <XIcon className="size-3" />
                  </button>
                )}
              </span>
            );
          })}
        </div>
      )}

      {count === 0 && hideHeader && (
        <p className="border-t border-border/60 py-2 text-[13px] text-muted-foreground">Chưa có kỹ năng nào.</p>
      )}

      {hideHeader && (
        <button
          type="button"
          onClick={startAdd}
          disabled={busy}
          className="mt-1 flex w-full items-center gap-1.5 rounded-lg py-2 text-[13px] font-medium text-primary transition-colors hover:text-primary/75 disabled:opacity-50"
        >
          <PlusIcon className="size-3.5" aria-hidden="true" />
          Thêm kỹ năng
        </button>
      )}

      {/* Dialog thêm/sửa kỹ năng — nhỏ gọn, giữ gợi ý + thêm nhiều cùng lúc */}
      <Dialog open={isDialogOpen} onOpenChange={(open) => !open && closeDialog()}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{editing?.id ? 'Chỉnh sửa kỹ năng' : 'Thêm kỹ năng mới'}</DialogTitle>
            <DialogDescription>
              {editing?.id
                ? 'Cập nhật lại thông tin kỹ năng chuyên môn của bạn.'
                : 'Nhập tên kỹ năng, trình độ và số năm kinh nghiệm để đối chiếu việc làm.'}
            </DialogDescription>
          </DialogHeader>

          {editing && (
            <div className="flex flex-col gap-4 py-2">
              <div className="space-y-1.5">
                <label htmlFor="skill-dialog-name" className={labelClass}>
                  Tên kỹ năng <span className="text-destructive">*</span>
                </label>
                <Input
                  id="skill-dialog-name"
                  type="text"
                  value={editing.draft.name}
                  onChange={(e) => setDraftValue('name', e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      void save();
                    }
                  }}
                  disabled={busy}
                  placeholder="ví dụ: React, TypeScript, Docker..."
                  className={inputClass}
                  autoFocus
                />
                {!editing.id && (
                  <div className="pt-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[11px] text-muted-foreground">Gợi ý nhanh:</span>
                      {POPULAR_SKILL_CHIPS.map((chip) => (
                        <button
                          key={chip}
                          type="button"
                          onClick={() => setDraftValue('name', chip)}
                          disabled={busy}
                          className="rounded-md border border-border/80 bg-muted/40 px-2 py-0.5 text-[11px] text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                        >
                          + {chip}
                        </button>
                      ))}
                    </div>
                    <p className="mt-1.5 text-[11px] text-muted-foreground">
                      Có thể nhập nhiều kỹ năng cách nhau bởi dấu phẩy (vd: <code>React, Docker, Figma</code>).
                    </p>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 gap-4">
                <div className="space-y-1.5">
                  <label htmlFor="skill-dialog-level" className={labelClass}>
                    Trình độ / Mức độ thành thạo
                  </label>
                  <select
                    id="skill-dialog-level"
                    value={editing.draft.level}
                    onChange={(e) => setDraftValue('level', e.target.value)}
                    disabled={busy}
                    className="h-10 w-full rounded-md border border-input bg-background px-3 text-xs font-medium text-foreground outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/25"
                  >
                    <option value="">-- Chưa chỉ định --</option>
                    <option value="beginner">Cơ bản (Beginner - Nắm khái niệm)</option>
                    <option value="intermediate">Trung cấp (Intermediate - Đã làm thực tế)</option>
                    <option value="advanced">Thành thạo (Advanced - Chuyên sâu)</option>
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="skill-dialog-years" className={labelClass}>
                    Số năm kinh nghiệm
                  </label>
                  <Input
                    id="skill-dialog-years"
                    type="number"
                    min="0"
                    max="60"
                    step="1"
                    value={editing.draft.years}
                    onChange={(e) => setDraftValue('years', e.target.value)}
                    disabled={busy}
                    placeholder="ví dụ: 2"
                    className={inputClass}
                  />
                </div>
              </div>
            </div>
          )}

          <DialogFooter className="gap-2 pt-2 sm:gap-0">
            {editing?.id && (
              <div className="mr-auto flex items-center gap-0.5">
                <button
                  type="button"
                  onClick={() => move(editing.id!, 'up')}
                  disabled={busy || editingIndex <= 0}
                  title="Di chuyển lên (thứ tự trên CV)"
                  className={iconBtnClass}
                >
                  <ChevronUpIcon className="size-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => move(editing.id!, 'down')}
                  disabled={busy || editingIndex < 0 || editingIndex >= items.length - 1}
                  title="Di chuyển xuống (thứ tự trên CV)"
                  className={iconBtnClass}
                >
                  <ChevronDownIcon className="size-3.5" />
                </button>
              </div>
            )}
            <Button size="sm" variant="outline" onClick={closeDialog} disabled={busy}>
              Hủy
            </Button>
            <Button
              size="sm"
              onClick={save}
              disabled={busy || !editing?.draft.name.trim()}
              className="font-semibold"
            >
              {busy ? 'Đang lưu…' : editing?.id ? 'Lưu thay đổi' : 'Thêm kỹ năng'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export default function WalletSectionEditor({ kind, items, onboarding, defaults, next, hideHeader }: Props) {
  if (kind === 'basic_info')
    return (
      <BasicInfoEditor item={items[0] ?? null} onboarding={onboarding} defaults={defaults} next={next} hideHeader={hideHeader} />
    );
  if (kind === 'skill') return <SkillEditor items={items} hideHeader={hideHeader} />;
  return <ListEditor kind={kind} items={items} hideHeader={hideHeader} />;
}
