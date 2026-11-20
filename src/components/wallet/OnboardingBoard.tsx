import { useRef, useState, type ChangeEvent, type FormEvent, type KeyboardEvent, type RefObject } from 'react';
import { flushSync } from 'react-dom';
import { Loader2Icon, PlusIcon, XIcon } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import type { JobInterest } from '@/lib/schemas/wallet';

// ADR-188 (thu gọn onboarding ADR-044): MỘT màn 5 ô — họ tên, vai trò, kỹ năng
// chính, số năm kinh nghiệm, loại hình việc — đủ để chạy đối chiếu ngay sau khi
// lưu (/dashboard?welcome=1). Học vấn/kinh nghiệm chi tiết bổ sung sau ở Ví. Vẫn
// lưu tuần tự qua POST /api/wallet/items (mỗi lần ghi tự rebuildActiveProfile —
// chỉ D1, không LLM).
export interface BasicInfoDefaults {
  fullName: string;
  email: string;
  githubUrl: string;
  website: string;
  location: string;
}

interface OnboardingBoardProps {
  defaults: BasicInfoDefaults;
  next: string;
}

type Field = 'fullName' | 'role' | 'skills' | 'years';
export type OnboardingErrors = Partial<Record<Field, string>>;

export interface OnboardingDraft {
  fullName: string;
  role: string;
  skills: string[];
  years: string;
}

export const MAX_SKILLS = 20;

/** Gợi ý kỹ năng phổ biến trong kho việc (ingest nặng tech/remote EN). */
const SKILL_SUGGESTIONS = ['React', 'TypeScript', 'Node.js', 'Python', 'SQL', 'English', 'Excel', 'Figma', 'Photoshop', 'Kế toán', 'Marketing', 'Sales'];
const MAX_SKILL_LENGTH = 60;
const MAX_YEARS = 45;
// Dấu phẩy để thêm kỹ năng; chấm phẩy/xuống dòng cho trường hợp dán cả danh sách.
const SKILL_SEPARATOR = /[,;\n]/;
const FIELD_ORDER: readonly Field[] = ['fullName', 'role', 'skills', 'years'];

const JOB_INTEREST_OPTIONS: ReadonlyArray<{ value: JobInterest; label: string }> = [
  { value: 'freelance', label: 'Freelance' },
  { value: 'full_time', label: 'Full-time' },
  { value: 'any', label: 'Cả hai' },
];

function safeNext(next: string): string {
  // F33 (ADR-214): chặn thêm backslash + control chars — '/\evil.com' vẫn qua
  // startsWith-only rồi browser chuẩn hóa '\' thành '/' (mirror sanitizeRedirect auth)
  return next.startsWith('/') && !next.startsWith('//') && !/[\\\u0000-\u001f]/.test(next) ? next : '';
}

function optional(value: string | undefined): string | undefined {
  return value?.trim() || undefined;
}

/** Gộp kỹ năng mới: chuẩn hoá khoảng trắng, bỏ rỗng/trùng (không phân biệt hoa thường), tối đa MAX_SKILLS. */
export function mergeSkills(current: readonly string[], incoming: readonly string[]): string[] {
  const merged = [...current];
  const seen = new Set(current.map((skill) => skill.toLowerCase()));
  for (const raw of incoming) {
    if (merged.length >= MAX_SKILLS) break;
    const name = raw.replace(/\s+/g, ' ').trim().slice(0, MAX_SKILL_LENGTH).trim();
    const key = name.toLowerCase();
    if (!name || seen.has(key)) continue;
    seen.add(key);
    merged.push(name);
  }
  return merged;
}

/** '' → undefined (bỏ trống); số nguyên 0–45 → số; còn lại → null (không hợp lệ). */
export function parseYears(raw: string): number | undefined | null {
  const value = raw.trim();
  if (value === '') return undefined;
  if (!/^\d+$/.test(value)) return null;
  const years = Number(value);
  return years <= MAX_YEARS ? years : null;
}

export function validateOnboarding(draft: OnboardingDraft): OnboardingErrors {
  const errors: OnboardingErrors = {};
  if (!draft.fullName.trim()) errors.fullName = 'Nhập họ tên.';
  if (!draft.role.trim()) errors.role = 'Nhập vai trò bạn muốn làm.';
  if (draft.skills.length === 0) errors.skills = 'Thêm ít nhất 1 kỹ năng.';
  if (parseYears(draft.years) === null) errors.years = `Nhập số từ 0 đến ${MAX_YEARS}.`;
  return errors;
}

async function postItem(kind: 'basic_info' | 'skill', data: Record<string, unknown>): Promise<void> {
  let res: Response;
  try {
    res = await fetch('/api/wallet/items', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ kind, data }),
    });
  } catch {
    throw new Error('Không kết nối được máy chủ. Hãy thử lại.');
  }
  const body = (await res.json().catch(() => ({}))) as { message?: string };
  if (!res.ok) {
    if (body.message) throw new Error(body.message);
    throw new Error(res.status === 401 ? 'Phiên đăng nhập đã hết hạn — hãy đăng nhập lại.' : `Không lưu được (lỗi ${res.status}).`);
  }
}

function FieldError({ id, message }: { id: string; message?: string }) {
  if (!message) return null;
  return (
    <p id={id} className="text-xs leading-5 text-destructive">
      {message}
    </p>
  );
}

export default function OnboardingBoard({ defaults, next }: OnboardingBoardProps) {
  const [fullName, setFullName] = useState(defaults.fullName);
  const [role, setRole] = useState('');
  const [skills, setSkills] = useState<string[]>([]);
  const [skillInput, setSkillInput] = useState('');

  // P1-5 (run-6): gợi ý kỹ năng phổ biến theo corpus việc (tech/remote nặng)
  // — bấm-là-thêm, lọc trùng với chip đã có, tối đa 8 dòng hiển thị.
  const skillSuggestions = SKILL_SUGGESTIONS.filter(
    (skill) => !skills.some((added) => added.toLowerCase() === skill.toLowerCase()),
  ).slice(0, 8);
  const [years, setYears] = useState('');
  const [jobInterest, setJobInterest] = useState<JobInterest>('any');
  const [errors, setErrors] = useState<OnboardingErrors>({});
  const [pending, setPending] = useState<'save' | 'skip' | null>(null);
  const [progress, setProgress] = useState('');
  const [error, setError] = useState('');
  // Kỹ năng đã lưu ở lần bấm trước bị lỗi giữa chừng — bấm lại không tạo bản trùng.
  const savedSkills = useRef(new Set<string>());
  const fullNameRef = useRef<HTMLInputElement>(null);
  const roleRef = useRef<HTMLInputElement>(null);
  const skillRef = useRef<HTMLInputElement>(null);
  const yearsRef = useRef<HTMLInputElement>(null);
  const fieldRefs: Record<Field, RefObject<HTMLInputElement | null>> = {
    fullName: fullNameRef,
    role: roleRef,
    skills: skillRef,
    years: yearsRef,
  };

  const busy = pending !== null;
  const skillsFull = skills.length >= MAX_SKILLS;
  const errorId = (field: Field): string | undefined => (errors[field] ? `ob-${field}-error` : undefined);
  const validateField = (field: Field, draft: OnboardingDraft) => {
    const message = validateOnboarding(draft)[field];
    setErrors((previous) => ({ ...previous, [field]: message }));
  };

  const addSkills = (parts: readonly string[]) => {
    setSkills((prev) => mergeSkills(prev, parts));
  };

  const onSkillChange = (event: ChangeEvent<HTMLInputElement>) => {
    const value = event.currentTarget.value;
    if (!SKILL_SEPARATOR.test(value)) {
      setSkillInput(value);
      return;
    }
    // Bắt dấu phẩy ở onChange thay vì keydown — bàn phím Android không báo phím ','.
    // Phần trước dấu phẩy thành chip, phần sau giữ lại để gõ tiếp (dán cả danh sách cũng được).
    const parts = value.split(SKILL_SEPARATOR);
    const rest = parts.pop() ?? '';
    addSkills(parts);
    setSkillInput(rest.trimStart());
  };

  const commitSkillInput = () => {
    if (skillInput.trim()) addSkills(skillInput.split(SKILL_SEPARATOR));
    setSkillInput('');
  };

  const onSkillKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    // Enter chốt bộ gõ tiếng Việt (IME) thì bỏ qua — Safari báo keyCode 229.
    if (event.key !== 'Enter' || event.nativeEvent.isComposing || event.keyCode === 229) return;
    event.preventDefault(); // Enter ở ô kỹ năng = thêm chip, không submit form
    commitSkillInput();
  };

  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    // Chữ đang gõ dở trong ô kỹ năng cũng được tính (bấm nút luôn mà chưa Enter).
    const allSkills = mergeSkills(skills, skillInput.split(SKILL_SEPARATOR));
    const found = validateOnboarding({ fullName, role, skills: allSkills, years });
    flushSync(() => {
      setSkills(allSkills);
      setSkillInput('');
      setErrors(found);
      setError('');
    });
    const firstInvalid = FIELD_ORDER.find((field) => found[field]);
    if (firstInvalid) {
      fieldRefs[firstInvalid].current?.focus();
      return;
    }

    setPending('save');
    const toSave = allSkills.filter((name) => !savedSkills.current.has(name.toLowerCase()));
    const steps = 1 + toSave.length;
    try {
      setProgress(`Đang lưu (0/${steps})…`);
      await postItem('basic_info', {
        fullName: fullName.trim(),
        headline: role.trim(),
        email: optional(defaults.email),
        location: optional(defaults.location),
        githubUrl: optional(defaults.githubUrl),
        website: optional(defaults.website),
        yearsExperience: parseYears(years) ?? undefined,
        jobInterest,
      });
      for (const [index, name] of toSave.entries()) {
        setProgress(`Đang lưu (${index + 1}/${steps})…`);
        await postItem('skill', { name });
        savedSkills.current.add(name.toLowerCase());
      }
      window.location.href = safeNext(next) || '/dashboard?welcome=1';
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Không thể lưu. Hãy thử lại.');
      setPending(null);
      setProgress('');
    }
  };

  const skip = async () => {
    if (busy) return;
    setPending('skip');
    setError('');
    try {
      const res = await fetch('/api/wallet/skip', { method: 'POST', credentials: 'same-origin' });
      if (!res.ok) throw new Error(`skip_failed_${res.status}`);
      window.location.href = safeNext(next) || '/dashboard';
    } catch {
      setError('Không bỏ qua được. Hãy thử lại.');
      setPending(null);
    }
  };

  const skillDescribedBy = ['ob-skills-hint', errorId('skills')].filter(Boolean).join(' ');

  return (
    <form
      onSubmit={save}
      noValidate
      aria-busy={busy}
      className="flex flex-col gap-5 md:rounded-lg md:border md:border-border md:bg-card md:p-6"
    >
      <div className="grid grid-cols-1 gap-5">
        <div className="space-y-1.5">
          <Label htmlFor="ob-fullname">Họ tên</Label>
          <Input
            ref={fullNameRef}
            id="ob-fullname"
            value={fullName}
            onChange={(event) => setFullName(event.currentTarget.value)}
            onBlur={(event) => validateField('fullName', { fullName: event.currentTarget.value, role, skills, years })}
            required
            autoComplete="name"
            maxLength={120}
            placeholder="Nguyễn Văn A"
            disabled={busy}
            aria-invalid={errors.fullName ? true : undefined}
            aria-describedby={errorId('fullName')}
            className="h-10 bg-background"
          />
          <FieldError id="ob-fullName-error" message={errors.fullName} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="ob-role">Vai trò bạn muốn làm</Label>
          <Input
            ref={roleRef}
            id="ob-role"
            value={role}
            onChange={(event) => setRole(event.currentTarget.value)}
            onBlur={(event) => validateField('role', { fullName, role: event.currentTarget.value, skills, years })}
            required
            autoComplete="organization-title"
            maxLength={120}
            placeholder="VD: Frontend Developer"
            disabled={busy}
            aria-invalid={errors.role ? true : undefined}
            aria-describedby={errorId('role')}
            className="h-10 bg-background"
          />
          <FieldError id="ob-role-error" message={errors.role} />
        </div>
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="ob-skill">Kỹ năng chính</Label>
        <Input
          ref={skillRef}
          id="ob-skill"
          value={skillInput}
          onChange={onSkillChange}
          onKeyDown={onSkillKeyDown}
          onBlur={() => {
            const allSkills = mergeSkills(skills, skillInput.split(SKILL_SEPARATOR));
            commitSkillInput();
            validateField('skills', { fullName, role, skills: allSkills, years });
          }}
          autoComplete="off"
          enterKeyHint="enter"
          placeholder={skillsFull ? `Tối đa ${MAX_SKILLS} kỹ năng` : 'VD: React, SQL — phẩy hoặc Enter để thêm'}
          disabled={busy || skillsFull}
          aria-required="true"
          aria-invalid={errors.skills ? true : undefined}
          aria-describedby={skillDescribedBy}
          className="h-10 bg-background"
        />
        {skills.length > 0 && (
          <ul aria-label="Kỹ năng đã thêm" className="flex flex-wrap gap-1.5 pt-1">
            {skills.map((skill) => (
              <li key={skill}>
                <Badge variant="secondary" className="gap-1 py-1 pl-2.5 text-xs">
                  {skill}
                  <button
                    type="button"
                    aria-label={`Xóa ${skill}`}
                    disabled={busy}
                    onClick={() => setSkills((prev) => prev.filter((s) => s !== skill))}
                    className="ml-0.5 inline-flex size-11 items-center justify-center rounded-sm opacity-70 transition-opacity hover:opacity-100 disabled:pointer-events-none"
                  >
                    <XIcon className="size-3" />
                  </button>
                </Badge>
              </li>
            ))}
          </ul>
        )}
        <p id="ob-skills-hint" className="text-xs leading-5 text-muted-foreground">
          {skills.length >= 3
            ? `Đã thêm ${skills.length} kỹ năng — có thể thêm nữa cho chính xác hơn`
            : `Đã thêm ${skills.length}/3 kỹ năng để gợi việc chính xác hơn`}
        </p>
        {/* P1-5 (run-6): gợi ý bấm-là-thêm cho user ít rành kỹ thuật — khỏi
            phải tự nghĩ + gõ đúng tên kỹ năng */}
        {skillSuggestions.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5" aria-label="Kỹ năng gợi ý">
            <span className="text-[11px] font-medium text-muted-foreground">Gợi ý:</span>
            {skillSuggestions.map((skill) => (
              <button
                key={skill}
                type="button"
                disabled={busy || skillsFull}
                onClick={() => addSkills([skill])}
                className="inline-flex min-h-8 items-center gap-1 rounded-full border border-border bg-card px-2.5 py-1 text-xs font-medium text-muted-foreground transition-colors hover:border-primary/40 hover:text-primary disabled:pointer-events-none disabled:opacity-50"
              >
                <PlusIcon className="size-3" aria-hidden="true" />
                {skill}
              </button>
            ))}
          </div>
        )}
        <FieldError id="ob-skills-error" message={errors.skills} />
      </div>

      <div className="grid grid-cols-1 gap-5">
        <div className="space-y-1.5">
          <Label htmlFor="ob-years">
            Số năm kinh nghiệm
            <span className="text-xs font-normal text-muted-foreground">(không bắt buộc)</span>
          </Label>
          <div className="flex items-center gap-2">
            <Input
              ref={yearsRef}
              id="ob-years"
              value={years}
              onChange={(event) => setYears(event.currentTarget.value.replace(/\D/g, '').slice(0, 2))}
              onBlur={(event) => validateField('years', { fullName, role, skills, years: event.currentTarget.value })}
              inputMode="numeric"
              pattern="[0-9]*"
              maxLength={2}
              autoComplete="off"
              placeholder="0"
              disabled={busy}
              aria-invalid={errors.years ? true : undefined}
              aria-describedby={errorId('years')}
              className="h-10 w-20 bg-background tabular-nums"
            />
            <span className="text-sm text-muted-foreground">năm</span>
          </div>
          <FieldError id="ob-years-error" message={errors.years} />
        </div>
        <fieldset disabled={busy} className="min-w-0">
          <legend className="text-sm leading-none font-medium">Loại hình việc quan tâm</legend>
          <div className="mt-1.5 flex flex-wrap gap-2">
            {JOB_INTEREST_OPTIONS.map((option) => (
              <label key={option.value} className="relative cursor-pointer">
                <input
                  type="radio"
                  name="ob-job-interest"
                  value={option.value}
                  checked={jobInterest === option.value}
                  onChange={() => setJobInterest(option.value)}
                  className="peer sr-only"
                />
                <span className="inline-flex h-11 items-center rounded-full border border-border bg-background px-4 text-sm font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground peer-checked:border-primary/20 peer-checked:bg-primary/10 peer-checked:text-primary peer-focus-visible:ring-2 peer-focus-visible:ring-ring/50 peer-disabled:cursor-not-allowed peer-disabled:opacity-50">
                  {option.label}
                </span>
              </label>
            ))}
          </div>
        </fieldset>
      </div>

      {error && (
        <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2.5 text-sm leading-5 text-destructive">
          {error}
        </p>
      )}

      <div className="flex flex-col gap-3 border-t border-border pt-4 sm:flex-row sm:items-center">
        <Button type="submit" disabled={busy} className="h-11 gap-2 px-6 font-semibold sm:w-fit">
          {pending === 'save' && <Loader2Icon className="size-4 animate-spin" aria-hidden="true" />}
          {pending === 'save' ? progress || 'Đang lưu…' : 'Tìm việc phù hợp ngay'}
        </Button>
        <Button
          type="button"
          variant="link"
          onClick={skip}
          disabled={busy}
          className="h-11 gap-2 text-muted-foreground hover:text-foreground"
        >
          {pending === 'skip' && <Loader2Icon className="size-4 animate-spin" aria-hidden="true" />}
          Bỏ qua
        </Button>
        <p className="text-xs leading-5 text-muted-foreground sm:ml-auto sm:text-right">
          Học vấn, kinh nghiệm bổ sung sau trong Ví.
        </p>
      </div>
    </form>
  );
}
