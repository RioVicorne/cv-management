import { useState } from 'react';
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  BriefcaseBusinessIcon,
  Building2Icon,
  FolderGit2Icon,
  GraduationCapIcon,
  LanguagesIcon,
  AwardIcon,
  PlusIcon,
  SaveIcon,
  SparklesIcon,
  Trash2Icon,
  UserRoundIcon,
} from 'lucide-react';
import type { CVProfile } from '@/lib/schemas/profile';
import {
  buildProfile,
  emptyCertification,
  emptyEducation,
  emptyExperience,
  emptyLanguage,
  emptyProject,
  profileToDraft,
  type DraftCertification,
  type DraftEducation,
  type DraftExperience,
  type DraftLanguage,
  type DraftProject,
} from '@/lib/profile-draft';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Checkbox } from '@/components/ui/checkbox';
import { Spinner } from '@/components/ui/spinner';
import { Field, FieldDescription, FieldGroup, FieldLabel } from '@/components/ui/field';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';

// Draft types + empty* factory + buildProfile/profileToDraft đã tách ra
// src/lib/profile-draft.ts (pure, test được không cần React — US-16/ADR-029).

const STEPS = ['Cá nhân', 'Nghề nghiệp', 'Kinh nghiệm', 'Bổ sung'] as const;
const STEP_DESCRIPTIONS = [
  'Thông tin liên hệ cơ bản — giúp CV tối ưu có phần đầu đầy đủ.',
  'Chức danh, giới thiệu và kỹ năng — dữ liệu quan trọng nhất cho việc chấm điểm matching.',
  'Kinh nghiệm làm việc và học vấn — bấm “Thêm” để nhập từng mục, mục nào không cần có thể bỏ trống.',
  'Dự án, chứng chỉ và ngoại ngữ — tùy chọn nhưng giúp CV tối ưu nổi bật hơn.',
] as const;

function patchItem<T>(list: T[], index: number, patch: Partial<T>): T[] {
  return list.map((item, i) => (i === index ? { ...item, ...patch } : item));
}

/** Chỉ nhận path nội bộ — chặn protocol-relative URL //evil.com (giống server). */
function sanitizeNext(value: string | undefined): string {
  return value && value.startsWith('/') && !value.startsWith('//') ? value : '/dashboard';
}

interface Props {
  defaultName?: string;
  defaultEmail?: string;
  /** Prefill từ metadata GitHub OAuth (ADR-040) — chỉ dùng khi user chưa có profile (create mode). */
  defaultGithubUrl?: string;
  defaultWebsite?: string;
  defaultLocation?: string;
  next?: string;
  /** 'edit' (US-16): điền sẵn hồ sơ có sẵn, lưu qua PATCH /api/cv/[id]. Mặc định 'create'. */
  mode?: 'create' | 'edit';
  /** Edit mode: hồ sơ active để điền sẵn (map qua profileToDraft). */
  initialProfile?: CVProfile;
  /** Edit mode: id row profiles cần PATCH. */
  profileId?: string;
}

function EntryCard({
  title,
  icon,
  onRemove,
  children,
}: {
  title: string;
  icon: React.ReactNode;
  onRemove: () => void;
  children: React.ReactNode;
}) {
  return (
    <div className="rounded-lg border border-border bg-muted/20 p-4">
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2 text-sm font-semibold text-foreground">
          {icon}
          <span className="truncate">{title}</span>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="size-7 shrink-0 text-muted-foreground hover:text-destructive"
          onClick={onRemove}
          title="Xóa mục này"
        >
          <Trash2Icon className="size-3.5" />
        </Button>
      </div>
      <FieldGroup className="mt-3 gap-3">{children}</FieldGroup>
    </div>
  );
}

export default function OnboardingWizard({
  defaultName,
  defaultEmail,
  defaultGithubUrl,
  defaultWebsite,
  defaultLocation,
  next,
  mode = 'create',
  initialProfile,
  profileId,
}: Props) {
  const isEdit = mode === 'edit';
  // Edit mode: điền sẵn từ hồ sơ active (US-16); create: prefill tên/email Google.
  const initial = isEdit && initialProfile ? profileToDraft(initialProfile) : null;

  const [step, setStep] = useState(0);
  const [stepError, setStepError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [skipping, setSkipping] = useState(false);

  // Bước 1 — Cá nhân
  const [fullName, setFullName] = useState(initial?.fullName ?? defaultName ?? '');
  const [dateOfBirth, setDateOfBirth] = useState(initial?.dateOfBirth ?? '');
  const [location, setLocation] = useState(initial?.location ?? defaultLocation ?? '');
  const [phone, setPhone] = useState(initial?.phone ?? '');
  const [email, setEmail] = useState(initial?.email ?? defaultEmail ?? '');
  const [githubUrl, setGithubUrl] = useState(initial?.githubUrl ?? defaultGithubUrl ?? '');
  const [website, setWebsite] = useState(initial?.website ?? defaultWebsite ?? '');

  // Bước 2 — Nghề nghiệp
  const [headline, setHeadline] = useState(initial?.headline ?? '');
  const [summary, setSummary] = useState(initial?.summary ?? '');
  const [skills, setSkills] = useState(initial?.skills ?? '');

  // Bước 3 — Kinh nghiệm & Học vấn
  const [experiences, setExperiences] = useState<DraftExperience[]>(initial?.experiences ?? []);
  const [education, setEducation] = useState<DraftEducation[]>(initial?.education ?? []);

  // Bước 4 — Dự án, Chứng chỉ, Ngoại ngữ
  const [projects, setProjects] = useState<DraftProject[]>(initial?.projects ?? []);
  const [certifications, setCertifications] = useState<DraftCertification[]>(initial?.certifications ?? []);
  const [languages, setLanguages] = useState<DraftLanguage[]>(initial?.languages ?? []);

  const nextStep = () => {
    if (step === 0 && !fullName.trim()) {
      setStepError('Vui lòng điền họ tên để tiếp tục.');
      return;
    }
    setStepError(null);
    setStep((s) => Math.min(s + 1, STEPS.length - 1));
  };

  const goBack = () => {
    setStepError(null);
    setStep((s) => Math.max(s - 1, 0));
  };

  const collectProfile = (): CVProfile =>
    buildProfile({
      fullName,
      dateOfBirth,
      location,
      phone,
      email,
      githubUrl,
      website,
      headline,
      summary,
      skills,
      experiences,
      education,
      projects,
      certifications,
      languages,
    });

  // [Hoàn tất]: nếu target là /dashboard thì LUÔN gắn ?welcome=1 — dashboard tự chạy
  // matching đầu tiên. Target khác (vd /profiles từ ?next) giữ nguyên.
  const finishTarget = (): string => {
    const url = new URL(sanitizeNext(next), window.location.origin);
    if (url.pathname === '/dashboard' || url.pathname === '/dashboard/') {
      url.searchParams.set('welcome', '1');
    }
    return url.pathname + url.search;
  };

  const complete = async () => {
    setSubmitting(true);
    try {
      const res = await fetch('/api/onboarding', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ profile: collectProfile() }),
      });
      const body = (await res.json()) as { id?: string; error?: string; message?: string; issues?: { message?: string }[] };
      if (!res.ok) {
        const detail = body.issues?.map((i) => i.message).filter(Boolean).join('; ');
        throw new Error(detail || body.message || body.error || `Lỗi ${res.status}`);
      }
      toast.success('Đã tạo hồ sơ! Hệ thống sẽ chạy matching đầu tiên cho bạn…');
      window.location.href = finishTarget();
    } catch (err) {
      toast.error(`Không lưu được hồ sơ: ${(err as Error).message}`);
      setSubmitting(false);
    }
  };

  // [Bỏ qua]: về next || /dashboard bình thường — KHÔNG gắn welcome=1
  const skip = async () => {
    if (!window.confirm('Bỏ qua thiết lập hồ sơ? Bạn có thể quay lại điền sau trong trang "CV của tôi".')) return;
    setSkipping(true);
    try {
      const res = await fetch('/api/onboarding', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ skip: true }),
      });
      if (!res.ok) throw new Error(`Lỗi ${res.status}`);
      toast.info('Đã bỏ qua — bạn có thể điền hồ sơ sau trong trang "CV của tôi".');
      window.location.href = sanitizeNext(next);
    } catch (err) {
      toast.error(`Có lỗi xảy ra: ${(err as Error).message}`);
      setSkipping(false);
    }
  };

  // [Lưu thay đổi] — edit mode (US-16/ADR-029): PATCH hồ sơ active, đứng ở bước nào
  // cũng lưu được; validate họ tên trước (rỗng → nhảy về bước 1 kèm báo lỗi).
  const save = async () => {
    if (!fullName.trim()) {
      setStep(0);
      setStepError('Vui lòng điền họ tên trước khi lưu.');
      return;
    }
    if (!profileId) {
      toast.error('Thiếu mã hồ sơ — không thể lưu.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch(`/api/cv/${profileId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ profile: collectProfile() }),
      });
      const body = (await res.json()) as { error?: string; message?: string; issues?: { message?: string }[] };
      if (!res.ok) {
        const detail = body.issues?.map((i) => i.message).filter(Boolean).join('; ');
        throw new Error(detail || body.message || body.error || `Lỗi ${res.status}`);
      }
      toast.success('Đã lưu thay đổi hồ sơ.');
      window.location.reload(); // về lại view read-only của /profile
    } catch (err) {
      toast.error(`Không lưu được thay đổi: ${(err as Error).message}`);
      setSubmitting(false);
    }
  };

  // [Huỷ] — edit mode: bỏ mọi thay đổi, về lại view read-only (chưa lưu gì nên reload là đủ).
  const cancelEdit = () => {
    window.location.reload();
  };

  return (
    <Card className="shadow-xs">
      <CardHeader className="pb-4">
        <div className="flex flex-col gap-3">
          <div className="flex items-center justify-between gap-3">
            <span className="font-mono text-xs text-muted-foreground">
              {isEdit ? 'Chỉnh sửa hồ sơ — ' : ''}Bước {step + 1}/{STEPS.length} — {STEPS[step]}
            </span>
            {!isEdit && (
              <button
                type="button"
                onClick={skip}
                disabled={submitting || skipping}
                className="text-xs text-muted-foreground underline-offset-4 transition-colors hover:text-foreground hover:underline disabled:opacity-50"
              >
                {skipping ? 'Đang bỏ qua…' : 'Bỏ qua, để sau'}
              </button>
            )}
          </div>
          {/* Edit mode (US-16): bấm thẳng vào thanh bước để nhảy tới mục cần sửa.
              Create mode: chỉ hiển thị tiến độ, giữ luồng tuần tự từng bước. */}
          <div className="grid grid-cols-4 gap-1.5" aria-hidden={!isEdit}>
            {STEPS.map((label, i) =>
              isEdit ? (
                <button
                  key={label}
                  type="button"
                  onClick={() => {
                    setStepError(null);
                    setStep(i);
                  }}
                  aria-label={`Tới bước ${i + 1}: ${label}`}
                  aria-current={i === step ? 'step' : undefined}
                  title={`Tới bước ${i + 1}: ${label}`}
                  className="group flex h-4 items-center"
                >
                  <span
                    className={cn(
                      'block h-1.5 w-full rounded-full transition-colors',
                      i <= step ? 'bg-foreground' : 'bg-border group-hover:bg-foreground/40'
                    )}
                  />
                </button>
              ) : (
                <div key={label} className={cn('h-1.5 rounded-full transition-colors', i <= step ? 'bg-foreground' : 'bg-border')} />
              )
            )}
          </div>
        </div>
        <CardTitle className="mt-2 text-lg font-semibold sm:text-xl">{STEPS[step]}</CardTitle>
        <CardDescription className="text-xs sm:text-sm">{STEP_DESCRIPTIONS[step]}</CardDescription>
      </CardHeader>

      <CardContent className="space-y-4">
        {step === 0 && (
          <FieldGroup className="gap-5">
            <div className="grid gap-5 sm:grid-cols-2">
              <Field>
                <FieldLabel htmlFor="ob-fullname">Họ và tên *</FieldLabel>
                <Input
                  id="ob-fullname"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Ví dụ: Nguyễn Văn A"
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="ob-dob">Ngày sinh</FieldLabel>
                <Input
                  id="ob-dob"
                  value={dateOfBirth}
                  onChange={(e) => setDateOfBirth(e.target.value)}
                  placeholder="Ví dụ: 15/01/1999"
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="ob-location">Địa chỉ</FieldLabel>
                <Input
                  id="ob-location"
                  value={location}
                  onChange={(e) => setLocation(e.target.value)}
                  placeholder="Ví dụ: Hà Nội, Việt Nam"
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="ob-phone">Số điện thoại</FieldLabel>
                <Input id="ob-phone" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="Ví dụ: 0912 345 678" />
              </Field>
              <Field>
                <FieldLabel htmlFor="ob-email">Email</FieldLabel>
                <Input
                  id="ob-email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                />
                <FieldDescription>Đã điền sẵn từ tài khoản Google của bạn.</FieldDescription>
              </Field>
              <Field>
                <FieldLabel htmlFor="ob-github">GitHub</FieldLabel>
                <Input
                  id="ob-github"
                  value={githubUrl}
                  onChange={(e) => setGithubUrl(e.target.value)}
                  placeholder="https://github.com/username"
                />
              </Field>
              <Field className="sm:col-span-2">
                <FieldLabel htmlFor="ob-website">Website / Portfolio</FieldLabel>
                <Input
                  id="ob-website"
                  value={website}
                  onChange={(e) => setWebsite(e.target.value)}
                  placeholder="https://your-site.com"
                />
              </Field>
            </div>
          </FieldGroup>
        )}

        {step === 1 && (
          <FieldGroup className="gap-4">
            <Field>
              <FieldLabel htmlFor="ob-headline">Chức danh / Headline</FieldLabel>
              <Input
                id="ob-headline"
                value={headline}
                onChange={(e) => setHeadline(e.target.value)}
                placeholder="Ví dụ: Senior Frontend Developer"
              />
            </Field>
            <Field>
              <FieldLabel htmlFor="ob-skills">Kỹ năng (cách nhau bởi dấu phẩy)</FieldLabel>
              <Textarea
                id="ob-skills"
                value={skills}
                onChange={(e) => setSkills(e.target.value)}
                rows={3}
                placeholder="React, TypeScript, Node.js, SQL..."
              />
              <FieldDescription>Kỹ năng là dữ liệu chính để hệ thống so khớp với yêu cầu của việc làm.</FieldDescription>
            </Field>
            <Field>
              <FieldLabel htmlFor="ob-summary">Giới thiệu bản thân</FieldLabel>
              <Textarea
                id="ob-summary"
                value={summary}
                onChange={(e) => setSummary(e.target.value)}
                rows={4}
                placeholder="Tóm tắt kinh nghiệm, định hướng nghề nghiệp..."
              />
            </Field>
          </FieldGroup>
        )}

        {step === 2 && (
          <FieldGroup className="gap-6">
            <div className="flex flex-col gap-3">
              <div className="flex items-center justify-between">
                <h3 className="flex items-center gap-2 text-sm font-semibold text-foreground">
                  <BriefcaseBusinessIcon className="size-4 text-muted-foreground" />
                  Kinh nghiệm làm việc
                </h3>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="gap-1.5 text-xs"
                  onClick={() => setExperiences((list) => [...list, emptyExperience()])}
                >
                  <PlusIcon className="size-3.5" />
                  <span>Thêm</span>
                </Button>
              </div>
              {experiences.length === 0 && (
                <p className="rounded-lg border border-dashed border-border p-4 text-center text-xs text-muted-foreground">
                  Chưa có kinh nghiệm nào — bấm “Thêm” để nhập, hoặc bỏ qua nếu bạn mới bắt đầu.
                </p>
              )}
              {experiences.map((exp, i) => (
                <EntryCard
                  key={i}
                  title={exp.title.trim() || exp.company.trim() || `Kinh nghiệm ${i + 1}`}
                  icon={<Building2Icon className="size-4 shrink-0 text-muted-foreground" />}
                  onRemove={() => setExperiences((list) => list.filter((_, idx) => idx !== i))}
                >
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Field>
                      <FieldLabel htmlFor={`exp-title-${i}`}>Chức danh</FieldLabel>
                      <Input
                        id={`exp-title-${i}`}
                        value={exp.title}
                        onChange={(e) => setExperiences((l) => patchItem(l, i, { title: e.target.value }))}
                        placeholder="Ví dụ: Frontend Developer"
                      />
                    </Field>
                    <Field>
                      <FieldLabel htmlFor={`exp-company-${i}`}>Công ty</FieldLabel>
                      <Input
                        id={`exp-company-${i}`}
                        value={exp.company}
                        onChange={(e) => setExperiences((l) => patchItem(l, i, { company: e.target.value }))}
                        placeholder="Ví dụ: FPT Software"
                      />
                    </Field>
                    <Field>
                      <FieldLabel htmlFor={`exp-start-${i}`}>Bắt đầu</FieldLabel>
                      <Input
                        id={`exp-start-${i}`}
                        value={exp.start}
                        onChange={(e) => setExperiences((l) => patchItem(l, i, { start: e.target.value }))}
                        placeholder="Ví dụ: 03/2021"
                      />
                    </Field>
                    <Field>
                      <FieldLabel htmlFor={`exp-end-${i}`}>Kết thúc</FieldLabel>
                      <Input
                        id={`exp-end-${i}`}
                        value={exp.current ? '' : exp.end}
                        disabled={exp.current}
                        onChange={(e) => setExperiences((l) => patchItem(l, i, { end: e.target.value }))}
                        placeholder={exp.current ? 'Đang làm việc' : 'Ví dụ: 08/2024'}
                      />
                    </Field>
                  </div>
                  <label className="flex w-fit items-center gap-2 text-sm text-muted-foreground">
                    <Checkbox
                      checked={exp.current}
                      onCheckedChange={(v) => setExperiences((l) => patchItem(l, i, { current: v === true }))}
                    />
                    Đang làm việc ở đây
                  </label>
                  <Field>
                    <FieldLabel htmlFor={`exp-desc-${i}`}>Mô tả công việc</FieldLabel>
                    <Textarea
                      id={`exp-desc-${i}`}
                      value={exp.description}
                      onChange={(e) => setExperiences((l) => patchItem(l, i, { description: e.target.value }))}
                      rows={2}
                      placeholder="Bạn đã làm gì, chịu trách nhiệm gì..."
                    />
                  </Field>
                  <Field>
                    <FieldLabel htmlFor={`exp-highlights-${i}`}>Thành tích nổi bật (mỗi dòng một ý)</FieldLabel>
                    <Textarea
                      id={`exp-highlights-${i}`}
                      value={exp.highlights}
                      onChange={(e) => setExperiences((l) => patchItem(l, i, { highlights: e.target.value }))}
                      rows={2}
                      placeholder={'Giảm 30% thời gian tải trang\nLead team 4 người'}
                    />
                  </Field>
                </EntryCard>
              ))}
            </div>

            <div className="flex flex-col gap-3">
              <div className="flex items-center justify-between">
                <h3 className="flex items-center gap-2 text-sm font-semibold text-foreground">
                  <GraduationCapIcon className="size-4 text-muted-foreground" />
                  Học vấn
                </h3>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="gap-1.5 text-xs"
                  onClick={() => setEducation((list) => [...list, emptyEducation()])}
                >
                  <PlusIcon className="size-3.5" />
                  <span>Thêm</span>
                </Button>
              </div>
              {education.map((edu, i) => (
                <EntryCard
                  key={i}
                  title={edu.school.trim() || edu.degree.trim() || `Học vấn ${i + 1}`}
                  icon={<GraduationCapIcon className="size-4 shrink-0 text-muted-foreground" />}
                  onRemove={() => setEducation((list) => list.filter((_, idx) => idx !== i))}
                >
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Field>
                      <FieldLabel htmlFor={`edu-school-${i}`}>Trường</FieldLabel>
                      <Input
                        id={`edu-school-${i}`}
                        value={edu.school}
                        onChange={(e) => setEducation((l) => patchItem(l, i, { school: e.target.value }))}
                        placeholder="Ví dụ: ĐH Bách Khoa Hà Nội"
                      />
                    </Field>
                    <Field>
                      <FieldLabel htmlFor={`edu-degree-${i}`}>Bằng cấp</FieldLabel>
                      <Input
                        id={`edu-degree-${i}`}
                        value={edu.degree}
                        onChange={(e) => setEducation((l) => patchItem(l, i, { degree: e.target.value }))}
                        placeholder="Ví dụ: Kỹ sư"
                      />
                    </Field>
                    <Field>
                      <FieldLabel htmlFor={`edu-field-${i}`}>Chuyên ngành</FieldLabel>
                      <Input
                        id={`edu-field-${i}`}
                        value={edu.field}
                        onChange={(e) => setEducation((l) => patchItem(l, i, { field: e.target.value }))}
                        placeholder="Ví dụ: Công nghệ thông tin"
                      />
                    </Field>
                    <div className="grid grid-cols-2 gap-3">
                      <Field>
                        <FieldLabel htmlFor={`edu-start-${i}`}>Từ</FieldLabel>
                        <Input
                          id={`edu-start-${i}`}
                          value={edu.start}
                          onChange={(e) => setEducation((l) => patchItem(l, i, { start: e.target.value }))}
                          placeholder="2017"
                        />
                      </Field>
                      <Field>
                        <FieldLabel htmlFor={`edu-end-${i}`}>Đến</FieldLabel>
                        <Input
                          id={`edu-end-${i}`}
                          value={edu.end}
                          onChange={(e) => setEducation((l) => patchItem(l, i, { end: e.target.value }))}
                          placeholder="2021"
                        />
                      </Field>
                    </div>
                  </div>
                </EntryCard>
              ))}
            </div>
          </FieldGroup>
        )}

        {step === 3 && (
          <FieldGroup className="gap-6">
            <div className="flex flex-col gap-3">
              <div className="flex items-center justify-between">
                <h3 className="flex items-center gap-2 text-sm font-semibold text-foreground">
                  <FolderGit2Icon className="size-4 text-muted-foreground" />
                  Dự án
                </h3>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="gap-1.5 text-xs"
                  onClick={() => setProjects((list) => [...list, emptyProject()])}
                >
                  <PlusIcon className="size-3.5" />
                  <span>Thêm</span>
                </Button>
              </div>
              {projects.map((proj, i) => (
                <EntryCard
                  key={i}
                  title={proj.name.trim() || `Dự án ${i + 1}`}
                  icon={<FolderGit2Icon className="size-4 shrink-0 text-muted-foreground" />}
                  onRemove={() => setProjects((list) => list.filter((_, idx) => idx !== i))}
                >
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Field>
                      <FieldLabel htmlFor={`proj-name-${i}`}>Tên dự án</FieldLabel>
                      <Input
                        id={`proj-name-${i}`}
                        value={proj.name}
                        onChange={(e) => setProjects((l) => patchItem(l, i, { name: e.target.value }))}
                        placeholder="Ví dụ: E-commerce App"
                      />
                    </Field>
                    <Field>
                      <FieldLabel htmlFor={`proj-url-${i}`}>Link dự án</FieldLabel>
                      <Input
                        id={`proj-url-${i}`}
                        value={proj.url}
                        onChange={(e) => setProjects((l) => patchItem(l, i, { url: e.target.value }))}
                        placeholder="https://github.com/username/project"
                      />
                    </Field>
                  </div>
                  <Field>
                    <FieldLabel htmlFor={`proj-desc-${i}`}>Mô tả</FieldLabel>
                    <Textarea
                      id={`proj-desc-${i}`}
                      value={proj.description}
                      onChange={(e) => setProjects((l) => patchItem(l, i, { description: e.target.value }))}
                      rows={2}
                      placeholder="Dự án làm gì, vai trò của bạn..."
                    />
                  </Field>
                  <Field>
                    <FieldLabel htmlFor={`proj-tech-${i}`}>Công nghệ (cách nhau bởi dấu phẩy)</FieldLabel>
                    <Input
                      id={`proj-tech-${i}`}
                      value={proj.tech}
                      onChange={(e) => setProjects((l) => patchItem(l, i, { tech: e.target.value }))}
                      placeholder="React, Node.js, PostgreSQL"
                    />
                  </Field>
                </EntryCard>
              ))}
            </div>

            <div className="flex flex-col gap-3">
              <div className="flex items-center justify-between">
                <h3 className="flex items-center gap-2 text-sm font-semibold text-foreground">
                  <AwardIcon className="size-4 text-muted-foreground" />
                  Chứng chỉ
                </h3>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="gap-1.5 text-xs"
                  onClick={() => setCertifications((list) => [...list, emptyCertification()])}
                >
                  <PlusIcon className="size-3.5" />
                  <span>Thêm</span>
                </Button>
              </div>
              {certifications.map((cert, i) => (
                <EntryCard
                  key={i}
                  title={cert.name.trim() || `Chứng chỉ ${i + 1}`}
                  icon={<AwardIcon className="size-4 shrink-0 text-muted-foreground" />}
                  onRemove={() => setCertifications((list) => list.filter((_, idx) => idx !== i))}
                >
                  <div className="grid gap-3 sm:grid-cols-3">
                    <Field>
                      <FieldLabel htmlFor={`cert-name-${i}`}>Tên chứng chỉ</FieldLabel>
                      <Input
                        id={`cert-name-${i}`}
                        value={cert.name}
                        onChange={(e) => setCertifications((l) => patchItem(l, i, { name: e.target.value }))}
                        placeholder="Ví dụ: AWS Solutions Architect"
                      />
                    </Field>
                    <Field>
                      <FieldLabel htmlFor={`cert-issuer-${i}`}>Tổ chức cấp</FieldLabel>
                      <Input
                        id={`cert-issuer-${i}`}
                        value={cert.issuer}
                        onChange={(e) => setCertifications((l) => patchItem(l, i, { issuer: e.target.value }))}
                        placeholder="Ví dụ: Amazon"
                      />
                    </Field>
                    <Field>
                      <FieldLabel htmlFor={`cert-year-${i}`}>Năm</FieldLabel>
                      <Input
                        id={`cert-year-${i}`}
                        value={cert.year}
                        onChange={(e) => setCertifications((l) => patchItem(l, i, { year: e.target.value }))}
                        placeholder="2024"
                      />
                    </Field>
                  </div>
                </EntryCard>
              ))}
            </div>

            <div className="flex flex-col gap-3">
              <div className="flex items-center justify-between">
                <h3 className="flex items-center gap-2 text-sm font-semibold text-foreground">
                  <LanguagesIcon className="size-4 text-muted-foreground" />
                  Ngoại ngữ
                </h3>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="gap-1.5 text-xs"
                  onClick={() => setLanguages((list) => [...list, emptyLanguage()])}
                >
                  <PlusIcon className="size-3.5" />
                  <span>Thêm</span>
                </Button>
              </div>
              {languages.map((lang, i) => (
                <div key={i} className="flex items-end gap-2">
                  <Field className="flex-1">
                    <FieldLabel htmlFor={`lang-name-${i}`}>Ngôn ngữ</FieldLabel>
                    <Input
                      id={`lang-name-${i}`}
                      value={lang.name}
                      onChange={(e) => setLanguages((l) => patchItem(l, i, { name: e.target.value }))}
                      placeholder="Ví dụ: Tiếng Anh"
                    />
                  </Field>
                  <Field className="flex-1">
                    <FieldLabel htmlFor={`lang-level-${i}`}>Trình độ</FieldLabel>
                    <Input
                      id={`lang-level-${i}`}
                      value={lang.level}
                      onChange={(e) => setLanguages((l) => patchItem(l, i, { level: e.target.value }))}
                      placeholder="Ví dụ: IELTS 7.0"
                    />
                  </Field>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="mb-0.5 size-9 shrink-0 text-muted-foreground hover:text-destructive"
                    onClick={() => setLanguages((list) => list.filter((_, idx) => idx !== i))}
                    title="Xóa ngoại ngữ này"
                  >
                    <Trash2Icon className="size-4" />
                  </Button>
                </div>
              ))}
            </div>
          </FieldGroup>
        )}

        {stepError && (
          <p role="alert" className="text-sm font-normal text-destructive">
            {stepError}
          </p>
        )}
      </CardContent>

      <CardFooter className="flex-row flex-wrap justify-between gap-2 border-t border-border/60 pt-4 sm:pt-4">
        {isEdit ? (
          <>
            {/* US-16: Huỷ + Lưu thay đổi luôn hiển thị ở mọi bước */}
            <Button
              type="button"
              variant="ghost"
              className="min-h-11 w-auto shrink-0"
              disabled={submitting}
              onClick={cancelEdit}
            >
              <span>Huỷ</span>
            </Button>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                aria-label="Quay lại bước trước"
                className="min-h-11 w-auto shrink-0 gap-2"
                disabled={step === 0 || submitting}
                onClick={goBack}
              >
                <ArrowLeftIcon className="size-4" />
                <span className="hidden sm:inline">Quay lại</span>
              </Button>
              {step < STEPS.length - 1 && (
                <Button
                  type="button"
                  variant="outline"
                  className="min-h-11 w-auto shrink-0 gap-2"
                  onClick={nextStep}
                >
                  <span className="hidden sm:inline">Tiếp tục</span>
                  <ArrowRightIcon className="size-4" />
                </Button>
              )}
              <Button
                type="button"
                onClick={save}
                disabled={submitting}
                size="default"
                className="min-h-11 w-auto shrink-0 gap-2 font-semibold shadow-xs"
              >
                {submitting ? (
                  <>
                    <Spinner className="size-4" />
                    <span>Đang lưu…</span>
                  </>
                ) : (
                  <>
                    <SaveIcon className="size-4" />
                    <span>Lưu thay đổi</span>
                  </>
                )}
              </Button>
            </div>
          </>
        ) : (
          <>
            <Button
              type="button"
              variant="outline"
              className="min-h-11 w-auto shrink-0 gap-2"
              disabled={step === 0 || submitting || skipping}
              onClick={goBack}
            >
              <ArrowLeftIcon className="size-4" />
              <span>Quay lại</span>
            </Button>

            {step < STEPS.length - 1 ? (
              <Button type="button" onClick={nextStep} className="min-h-11 w-auto shrink-0 gap-2 shadow-xs">
                <span>Tiếp tục</span>
                <ArrowRightIcon className="size-4" />
              </Button>
            ) : (
              <Button type="button" onClick={complete} disabled={submitting || skipping} size="default" className="min-h-11 w-auto shrink-0 gap-2 font-semibold shadow-xs">
            {submitting ? (
              <>
                <Spinner className="size-4" />
                <span>Đang tạo hồ sơ…</span>
              </>
            ) : (
              <>
                <SparklesIcon className="size-4" />
                <span className="sm:hidden">Hoàn tất</span>
                <span className="hidden sm:inline">Hoàn tất &amp; chạy matching</span>
              </>
            )}
          </Button>
            )}
          </>
        )}
      </CardFooter>
    </Card>
  );
}
