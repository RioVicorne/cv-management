import { useState } from 'react';
import { toast } from 'sonner';
import {
  AlertCircleIcon,
  ArrowRightIcon,
  CheckCircle2Icon,
  CheckIcon,
  ChevronDownIcon,
  ChevronUpIcon,
  LightbulbIcon,
  PenLineIcon,
  PlusIcon,
  SearchIcon,
  SparklesIcon,
  TrashIcon,
  XIcon,
  ZapIcon,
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
}

// Đồng bộ kiểu input với ChangePasswordForm / AuthScreen cho nhất quán hệ thống
const inputClass = 'h-10 bg-background px-3';
const labelClass = 'text-xs font-semibold text-foreground';
const iconBtnClass =
  'flex size-8 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted/60 hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:opacity-50';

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
    emptyError: 'Hãy nhập tên chứng chỉ.',
  },
  language: {
    fields: [
      { key: 'name', label: 'Ngôn ngữ', placeholder: 'English' },
      { key: 'level', label: 'Trình độ', placeholder: 'IELTS 7.0' },
    ],
    summary: (d) => ({ title: String(d.name ?? ''), meta: String(d.level ?? '') }),
    hasContent: (d) => Boolean(draftValue(d, 'name')),
    emptyError: 'Hãy nhập tên ngôn ngữ.',
  },
  project: {
    fields: [
      { key: 'name', label: 'Tên dự án', placeholder: 'CV-Match' },
      { key: 'url', label: 'Liên kết', placeholder: 'https://github.com/user/repo' },
      { key: 'description', label: 'Mô tả', type: 'textarea' },
      { key: 'tech', label: 'Công nghệ', hint: 'Phân tách bởi dấu phẩy', placeholder: 'Astro, React, D1' },
    ],
    summary: (d) => ({ title: String(d.name ?? ''), meta: String(d.url ?? '') }),
    hasContent: (d) => Boolean(draftValue(d, 'name')),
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
}

function ItemForm({ fields, draft, onDraftChange, onSave, onCancel, busy, saveLabel }: ItemFormProps) {
  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-4 sm:grid-cols-2">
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
          return (
            <label key={field.key} className="block space-y-1.5">
              <span className={labelClass}>{field.label}</span>
              <Input
                type="text"
                value={String(draft[field.key] ?? '')}
                onChange={(e) => onDraftChange(field.key, e.target.value)}
                disabled={busy}
                placeholder={field.placeholder}
                className={inputClass}
              />
              {field.hint && <span className="block text-[11px] text-muted-foreground">{field.hint}</span>}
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

function ListEditor({ kind, items }: { kind: ListKind; items: WalletItemProp[] }) {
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

  return (
    <div>
      {items.length === 0 && !editing && (
        <div className="my-6 flex flex-col items-center justify-center rounded-xl border border-dashed border-border/80 bg-muted/20 p-8 text-center">
          <div className="mb-3 flex size-10 items-center justify-center rounded-lg bg-muted text-muted-foreground">
            <PlusIcon className="size-5" />
          </div>
          <p className="text-sm font-semibold text-foreground">Chưa có mục nào</p>
          <p className="mt-1 max-w-sm text-xs text-muted-foreground">
            Thêm thông tin để hồ sơ của bạn hoàn thiện hơn và tăng điểm phù hợp khi đối chiếu việc làm.
          </p>
          <Button size="sm" onClick={startAdd} className="mt-4 gap-1.5 font-semibold">
            <PlusIcon className="size-3.5" />
            Thêm mục đầu tiên
          </Button>
        </div>
      )}

      <div className="border-t border-border">
        {items.map((item, i) => {
          const { title, meta: metaText } = meta.summary(item.data);
          const isEditing = editing?.id === item.id;
          return (
            <div key={item.id} className="border-b border-border py-5">
              {isEditing && editing ? (
                <ItemForm
                  fields={meta.fields}
                  draft={editing.draft}
                  onDraftChange={setDraftValue}
                  onSave={save}
                  onCancel={() => setEditing(null)}
                  busy={busy}
                  saveLabel="Lưu thay đổi"
                />
              ) : (
                <div className="flex items-center justify-between gap-3">
                  <div className="flex min-w-0 items-baseline gap-3 sm:gap-4">
                    <span className="font-mono text-xs tabular-nums text-muted-foreground">
                      {String(i + 1).padStart(2, '0')}
                    </span>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-foreground">{title}</p>
                      {metaText && <p className="mt-1 truncate font-mono text-[10px] text-muted-foreground">{metaText}</p>}
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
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
                        className="rounded-lg px-2.5 py-1.5 font-mono text-[11px] font-semibold uppercase text-destructive transition-colors hover:bg-destructive/10"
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

        {editing && editing.id === null && (
          <div className="border-b border-border py-4">
            <ItemForm
              fields={meta.fields}
              draft={editing.draft}
              onDraftChange={setDraftValue}
              onSave={save}
              onCancel={() => setEditing(null)}
              busy={busy}
              saveLabel="Thêm mục"
            />
          </div>
        )}
      </div>

      {!editing && (
        <div className="mt-5">
          <Button size="sm" variant="outline" onClick={startAdd} disabled={busy} className="gap-1.5">
            <PlusIcon className="size-3.5" />
            Thêm mục
          </Button>
        </div>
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
}: {
  item: WalletItemProp | null;
  onboarding?: boolean;
  defaults?: BasicInfoDefaults;
  next?: string;
}) {
  const safeNext = next.startsWith('/') && !next.startsWith('//') ? next : '';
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

  return (
    <div className="border-t border-border pt-5">
      <ItemForm
        fields={BASIC_FIELDS}
        draft={draft}
        onDraftChange={setDraftValue}
        onSave={save}
        busy={busy}
        saveLabel={onboarding ? 'Lưu & bắt đầu' : 'Lưu'}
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
      {!onboarding && (
        <p className="mt-4 text-[11px] leading-4 text-muted-foreground">
          Họ tên và liên hệ ở đây dùng cho CV tối ưu và cách hệ thống gọi tên bạn. Ngày sinh (nếu đã có từ dữ liệu cũ) được
          giữ nguyên mà không hiển thị.
        </p>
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

function SkillEditor({ items }: { items: WalletItemProp[] }) {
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

  return (
    <div>
      {/* Readiness Strip */}
      <div className="mb-4">
        {count === 0 ? (
          <div className="flex items-center justify-between rounded-lg border border-amber-500/25 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-950 dark:text-amber-200">
            <div className="flex items-center gap-2">
              <AlertCircleIcon className="size-4 shrink-0 text-amber-600 dark:text-amber-400" />
              <span>Cần tối thiểu 3 kỹ năng để mở khóa tính năng đối chiếu việc làm.</span>
            </div>
          </div>
        ) : !isReady ? (
          <div className="flex items-center justify-between rounded-lg border border-amber-500/25 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-950 dark:text-amber-200">
            <div className="flex items-center gap-2">
              <AlertCircleIcon className="size-4 shrink-0 text-amber-600 dark:text-amber-400" />
              <span>
                Cần thêm {3 - count} kỹ năng nữa để đủ điều kiện đối chiếu (hiện có <strong>{count}/3</strong>).
              </span>
            </div>
          </div>
        ) : (
          <div className="flex items-center justify-between rounded-lg border border-emerald-500/25 bg-emerald-500/10 px-3.5 py-2 text-xs text-emerald-950 dark:text-emerald-200">
            <div className="flex items-center gap-2">
              <CheckCircle2Icon className="size-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
              <span>Đã đủ điều kiện đối chiếu việc làm ({count} kỹ năng đã lưu).</span>
            </div>
            <a
              href="/dashboard"
              className="inline-flex items-center gap-1 font-semibold text-emerald-700 hover:underline dark:text-emerald-300"
            >
              Xem việc làm <ArrowRightIcon className="size-3" />
            </a>
          </div>
        )}
      </div>

      {/* Empty State */}
      {items.length === 0 && (
        <div className="my-6 flex flex-col items-center justify-center rounded-xl border border-dashed border-border/80 bg-muted/20 p-8 text-center">
          <div className="mb-3 flex size-10 items-center justify-center rounded-lg bg-muted text-muted-foreground">
            <SparklesIcon className="size-5" />
          </div>
          <p className="text-sm font-semibold text-foreground">Chưa có kỹ năng nào trong ví</p>
          <p className="mt-1 max-w-sm text-xs text-muted-foreground">
            Nhập các kỹ năng chuyên môn của bạn để hệ thống tính điểm phù hợp với việc làm và may đo CV.
          </p>
          <Button size="sm" onClick={startAdd} className="mt-4 gap-1.5 font-semibold">
            <PlusIcon className="size-3.5" />
            Thêm kỹ năng đầu tiên
          </Button>
        </div>
      )}

      {/* Skills List */}
      {items.length > 0 && (
        <div className="border-t border-border">
          {items.map((item, i) => {
            const name = String(item.data.name ?? '');
            const level = item.data.level ? String(item.data.level) : '';
            const years = item.data.years != null ? Number(item.data.years) : undefined;
            const levelLabel =
              level === 'beginner'
                ? 'Cơ bản'
                : level === 'intermediate'
                  ? 'Trung cấp'
                  : level === 'advanced'
                    ? 'Thành thạo'
                    : null;

            return (
              <div key={item.id} className="border-b border-border py-4">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-3 sm:gap-4">
                    <span className="font-mono text-xs tabular-nums text-muted-foreground">
                      {String(i + 1).padStart(2, '0')}
                    </span>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="truncate text-sm font-semibold text-foreground">{name}</p>
                        {levelLabel && (
                          <span className="rounded-md border border-border bg-secondary/80 px-2 py-0.5 text-[10px] font-medium text-secondary-foreground">
                            {levelLabel}
                          </span>
                        )}
                        {years !== undefined && years > 0 && (
                          <span className="rounded-md border border-border/60 bg-muted/50 px-2 py-0.5 font-mono text-[10px] text-muted-foreground">
                            {years} năm KN
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      onClick={() => move(item.id, 'up')}
                      title="Di chuyển lên"
                      aria-label={`Di chuyển ${name} lên`}
                      disabled={busy || i === 0}
                      className={iconBtnClass}
                    >
                      <ChevronUpIcon className="size-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => move(item.id, 'down')}
                      title="Di chuyển xuống"
                      aria-label={`Di chuyển ${name} xuống`}
                      disabled={busy || i === items.length - 1}
                      className={iconBtnClass}
                    >
                      <ChevronDownIcon className="size-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => startEdit(item)}
                      title="Sửa kỹ năng"
                      aria-label={`Sửa kỹ năng ${name}`}
                      disabled={busy}
                      className={iconBtnClass}
                    >
                      <PenLineIcon className="size-3.5" />
                    </button>
                    {armedId === item.id ? (
                      <button
                        type="button"
                        onClick={() => remove(item.id)}
                        disabled={busy}
                        className="rounded-lg px-2.5 py-1.5 font-mono text-[11px] font-semibold uppercase text-destructive transition-colors hover:bg-destructive/10"
                      >
                        Xóa?
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setArmedId(item.id)}
                        title="Xóa kỹ năng"
                        aria-label={`Xóa kỹ năng ${name}`}
                        disabled={busy}
                        className={iconBtnClass}
                      >
                        <TrashIcon className="size-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Button to open popup form */}
      {items.length > 0 && (
        <div className="mt-5">
          <Button size="sm" variant="outline" onClick={startAdd} disabled={busy} className="gap-1.5 font-semibold">
            <PlusIcon className="size-3.5" />
            Thêm kỹ năng
          </Button>
        </div>
      )}

      {/* Pop-up Dialog for Add / Edit Skill */}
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

              <div className="grid gap-4 sm:grid-cols-2">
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

          <DialogFooter className="gap-2 sm:gap-0 pt-2">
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

export default function WalletSectionEditor({ kind, items, onboarding, defaults, next }: Props) {
  if (kind === 'basic_info')
    return <BasicInfoEditor item={items[0] ?? null} onboarding={onboarding} defaults={defaults} next={next} />;
  if (kind === 'skill') return <SkillEditor items={items} />;
  return <ListEditor kind={kind} items={items} />;
}
