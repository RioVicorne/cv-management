import { useMemo, useState, type ChangeEvent, type FormEvent } from 'react';
import { Loader2Icon, PlusIcon, XIcon } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

// ADR-044: onboarding ví gộp 1 màn — Hồ sơ cơ bản + Kỹ năng + Học vấn để ví đủ
// điều kiện đối chiếu (wallet-readiness) ngay sau bước đầu tiên. Vẫn lưu tuần tự
// qua POST /api/wallet/items có sẵn (mỗi lần ghi tự rebuildActiveProfile — chỉ D1).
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

interface EducationDraft {
  school: string;
  degree: string;
  field: string;
  start: string;
  end: string;
}

const emptyEducation: EducationDraft = { school: '', degree: '', field: '', start: '', end: '' };

function safeNext(next: string): string {
  return next.startsWith('/') && !next.startsWith('//') ? next : '';
}

async function postItem(kind: string, data: Record<string, unknown>): Promise<void> {
  const res = await fetch('/api/wallet/items', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ kind, data }),
  });
  const body = (await res.json().catch(() => ({}))) as { message?: string; error?: string };
  if (!res.ok) throw new Error(body.message ?? body.error ?? `Lỗi ${res.status}`);
}

export default function OnboardingBoard({ defaults, next }: OnboardingBoardProps) {
  const [basic, setBasic] = useState({
    fullName: defaults.fullName,
    headline: '',
    email: defaults.email,
    location: defaults.location,
    githubUrl: defaults.githubUrl,
    website: defaults.website,
  });
  const [skills, setSkills] = useState<string[]>([]);
  const [skillInput, setSkillInput] = useState('');
  const [education, setEducation] = useState<EducationDraft[]>([]);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState('');
  const [error, setError] = useState('');

  const skillReady = skills.length >= 3;
  const backgroundReady = education.some((e) => e.school.trim() || e.degree.trim());
  const set = (key: keyof typeof basic) => (event: ChangeEvent<HTMLInputElement>) =>
    setBasic((prev) => ({ ...prev, [key]: event.currentTarget.value }));

  const addSkill = () => {
    const name = skillInput.trim();
    if (!name) return;
    if (skills.some((s) => s.toLowerCase() === name.toLowerCase())) {
      setSkillInput('');
      return;
    }
    setSkills((prev) => [...prev, name]);
    setSkillInput('');
  };

  const updateEducation = (index: number, key: keyof EducationDraft, value: string) => {
    setEducation((prev) => prev.map((e, i) => (i === index ? { ...e, [key]: value } : e)));
  };

  const save = async () => {
    if (busy) return;
    setError('');
    if (!basic.fullName.trim()) {
      setError('Họ tên là bắt buộc — đây là định danh của Ví hồ sơ.');
      return;
    }
    const invalidEdu = education.find((e) => !e.school.trim() && !e.degree.trim());
    if (invalidEdu) {
      setError('Mỗi mục học vấn cần ít nhất Trường hoặc Bằng cấp/Chuyên ngành.');
      return;
    }
    setBusy(true);
    try {
      const steps = 1 + skills.length + education.length;
      let done = 0;
      setProgress(`Đang lưu (0/${steps})…`);
      await postItem('basic_info', {
        fullName: basic.fullName.trim(),
        headline: basic.headline.trim() || undefined,
        email: basic.email.trim() || undefined,
        location: basic.location.trim() || undefined,
        githubUrl: basic.githubUrl.trim() || undefined,
        website: basic.website.trim() || undefined,
      });
      done += 1;
      for (const name of skills) {
        setProgress(`Đang lưu (${done}/${steps})…`);
        await postItem('skill', { name });
        done += 1;
      }
      for (const edu of education) {
        setProgress(`Đang lưu (${done}/${steps})…`);
        await postItem('education', {
          school: edu.school.trim() || undefined,
          degree: edu.degree.trim() || undefined,
          field: edu.field.trim() || undefined,
          start: edu.start.trim() || undefined,
          end: edu.end.trim() || undefined,
        });
        done += 1;
      }
      window.location.href = safeNext(next) || '/dashboard?welcome=1';
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Không thể lưu. Hãy thử lại.');
      setBusy(false);
      setProgress('');
    }
  };

  const skip = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await fetch('/api/wallet/skip', { method: 'POST', credentials: 'same-origin' });
      window.location.href = safeNext(next) || '/dashboard';
    } catch {
      setError('Không bỏ qua được. Hãy thử lại.');
      setBusy(false);
    }
  };

  const gateHint = useMemo(() => {
    if (!skillReady || !backgroundReady) {
      const missing = [!skillReady && '≥3 kỹ năng', !backgroundReady && '≥1 mục học vấn'].filter(Boolean).join(' · ');
      return `Đủ điều kiện đối chiếu khi có: ${missing}. Có thể bỏ qua và bổ sung sau.`;
    }
    return 'Ví đã đủ điều kiện đối chiếu — bấm Lưu & bắt đầu.';
  }, [skillReady, backgroundReady]);

  return (
    <div className="space-y-4">
      {/* 01 · Hồ sơ cơ bản */}
      <section className="rounded-lg border border-border bg-card p-5 sm:p-6" aria-labelledby="ob-basic">
        <div className="flex items-baseline gap-3">
          <span className="font-mono text-xs text-muted-foreground">01</span>
          <h2 id="ob-basic" className="text-sm font-semibold">Hồ sơ cơ bản</h2>
          <span className="ml-auto text-xs text-muted-foreground">Bắt buộc: họ tên</span>
        </div>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="ob-fullname">Họ tên *</Label>
            <Input id="ob-fullname" value={basic.fullName} onChange={set('fullName')} className="h-10 bg-background" maxLength={120} placeholder="Nguyễn Văn A" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="ob-headline">Vị trí chuyên môn</Label>
            <Input id="ob-headline" value={basic.headline} onChange={set('headline')} className="h-10 bg-background" maxLength={120} placeholder="Frontend Developer" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="ob-email">Email</Label>
            <Input id="ob-email" type="email" value={basic.email} onChange={set('email')} className="h-10 bg-background" placeholder="ban@email.com" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="ob-location">Địa chỉ</Label>
            <Input id="ob-location" value={basic.location} onChange={set('location')} className="h-10 bg-background" placeholder="Hà Nội" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="ob-github">GitHub</Label>
            <Input id="ob-github" value={basic.githubUrl} onChange={set('githubUrl')} className="h-10 bg-background" placeholder="github.com/…" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="ob-website">Website</Label>
            <Input id="ob-website" value={basic.website} onChange={set('website')} className="h-10 bg-background" placeholder="https://…" />
          </div>
        </div>
      </section>

      {/* 02 · Kỹ năng */}
      <section className="rounded-lg border border-border bg-card p-5 sm:p-6" aria-labelledby="ob-skills">
        <div className="flex items-baseline gap-3">
          <span className="font-mono text-xs text-muted-foreground">02</span>
          <h2 id="ob-skills" className="text-sm font-semibold">Kỹ năng hiện có</h2>
          <span className={`ml-auto text-xs ${skillReady ? 'text-emerald-600 dark:text-emerald-400' : 'text-muted-foreground'}`}>
            {skills.length}/3 tối thiểu
          </span>
        </div>
        <div className="mt-4 flex gap-2">
          <Input
            value={skillInput}
            onChange={(event) => setSkillInput(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                addSkill();
              }
            }}
            className="h-10 bg-background"
            placeholder="VD: React, Figma, SQL…"
            aria-label="Thêm kỹ năng"
          />
          <Button type="button" variant="outline" onClick={addSkill} className="h-10 gap-1.5 px-3">
            <PlusIcon className="size-4" />
            <span>Thêm</span>
          </Button>
        </div>
        {skills.length > 0 && (
          <div className="mt-3 flex flex-wrap gap-1.5">
            {skills.map((skill) => (
              <Badge key={skill} variant="secondary" className="gap-1 py-1 pl-2.5 font-mono text-xs">
                {skill}
                <button
                  type="button"
                  aria-label={`Xóa ${skill}`}
                  className="ml-0.5 rounded-sm opacity-60 transition-opacity hover:opacity-100"
                  onClick={() => setSkills((prev) => prev.filter((s) => s !== skill))}
                >
                  <XIcon className="size-3" />
                </button>
              </Badge>
            ))}
          </div>
        )}
      </section>

      {/* 03 · Học vấn */}
      <section className="rounded-lg border border-border bg-card p-5 sm:p-6" aria-labelledby="ob-education">
        <div className="flex items-baseline gap-3">
          <span className="font-mono text-xs text-muted-foreground">03</span>
          <h2 id="ob-education" className="text-sm font-semibold">Học vấn / Chuyên ngành</h2>
          <span className={`ml-auto text-xs ${backgroundReady ? 'text-emerald-600 dark:text-emerald-400' : 'text-muted-foreground'}`}>
            {education.length} mục
          </span>
        </div>
        {education.length > 0 && (
          <div className="mt-4 space-y-3">
            {education.map((edu, index) => (
              <div key={index} className="rounded-md border border-border bg-muted/25 p-4">
                <div className="flex items-center justify-between">
                  <span className="font-mono text-xs text-muted-foreground">{String(index + 1).padStart(2, '0')}</span>
                  <button
                    type="button"
                    aria-label={`Xóa mục học vấn ${index + 1}`}
                    className="text-muted-foreground transition-colors hover:text-destructive"
                    onClick={() => setEducation((prev) => prev.filter((_, i) => i !== index))}
                  >
                    <XIcon className="size-4" />
                  </button>
                </div>
                <div className="mt-3 grid gap-3 sm:grid-cols-2">
                  <Input value={edu.school} onChange={(e) => updateEducation(index, 'school', e.currentTarget.value)} className="h-9 bg-background" placeholder="Trường học" aria-label="Trường học" />
                  <Input value={edu.degree} onChange={(e) => updateEducation(index, 'degree', e.currentTarget.value)} className="h-9 bg-background" placeholder="Bằng cấp / Chuyên ngành" aria-label="Bằng cấp" />
                  <Input value={edu.start} onChange={(e) => updateEducation(index, 'start', e.currentTarget.value)} className="h-9 bg-background" placeholder="Từ (2019)" aria-label="Bắt đầu" />
                  <Input value={edu.end} onChange={(e) => updateEducation(index, 'end', e.currentTarget.value)} className="h-9 bg-background" placeholder="Đến (2023)" aria-label="Kết thúc" />
                </div>
              </div>
            ))}
          </div>
        )}
        <Button type="button" variant="outline" onClick={() => setEducation((prev) => [...prev, { ...emptyEducation }])} className="mt-3 h-9 gap-1.5 text-xs">
          <PlusIcon className="size-3.5" />
          Thêm mục học vấn
        </Button>
      </section>

      {error && <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2.5 text-sm leading-5 text-destructive">{error}</p>}

      <div className="flex flex-col gap-3 border-t border-border pt-4 sm:flex-row sm:items-center">
        <Button type="button" onClick={save} disabled={busy} className="h-11 gap-2 px-6 font-semibold sm:w-fit">
          {busy && <Loader2Icon className="size-4 animate-spin" aria-hidden="true" />}
          {busy ? (progress || 'Đang lưu…') : 'Lưu & bắt đầu'}
        </Button>
        <Button type="button" variant="ghost" onClick={skip} disabled={busy} className="h-11 text-muted-foreground hover:text-foreground">
          Bỏ qua lúc này
        </Button>
        <p className="text-xs leading-5 text-muted-foreground sm:ml-auto sm:max-w-64 sm:text-right">{gateHint}</p>
      </div>
    </div>
  );
}
