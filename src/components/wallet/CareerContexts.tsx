import { useCallback, useEffect, useMemo, useState } from 'react';
import { BriefcaseIcon, Loader2Icon, PlusIcon, StarIcon, XIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { INTENT_LABELS_VI, type OccupationIntent, type UserContext } from '@/lib/careers';

// ADR-134 Phase 1 — quản lý Ngữ cảnh nghề nghiệp trong ví (flag careerIntelEnabled).
// Island chỉ CRUD qua API; logic nghiệp vụ nằm server (ADR-144: UI không chứa rules).

interface TrackOption {
  id: string;
  code: string;
  nameVi: string;
}

interface OccupationOption {
  id: string;
  code: string;
  name: string;
  nameVi: string | null;
  defaultTrackId: string | null;
}

interface SpecializationOption {
  id: string;
  name: string;
  nameVi: string | null;
}

export interface CareerContextsProps {
  contexts: UserContext[];
  tracks: TrackOption[];
}

const selectClass =
  'h-10 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground outline-none transition-colors focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/25 disabled:opacity-50';

export default function CareerContexts({ contexts: initialContexts, tracks }: CareerContextsProps) {
  const [contexts, setContexts] = useState(initialContexts);
  const [occupations, setOccupations] = useState<OccupationOption[]>([]);
  const [busy, setBusy] = useState(false);
  const [touched, setTouched] = useState({ occupation: false, track: false });
  const [error, setError] = useState<string | null>(null);

  const [occupationId, setOccupationId] = useState('');
  const [specializations, setSpecializations] = useState<SpecializationOption[]>([]);
  const [specializationId, setSpecializationId] = useState('');
  const [trackId, setTrackId] = useState('');
  const [intent, setIntent] = useState<OccupationIntent>('active_job_hunt');
  const [isPrimary, setIsPrimary] = useState(false);

  useEffect(() => {
    fetch('/api/occupations?kind=occupation&limit=50')
      .then((r) => r.json() as Promise<{ items?: OccupationOption[] }>)
      .then((d) => setOccupations(d.items ?? []))
      .catch(() => setError('Không tải được danh sách nghề nghiệp.'));
  }, []);

  useEffect(() => {
    if (!occupationId) {
      setSpecializations([]);
      setSpecializationId('');
      return;
    }
    fetch(`/api/occupations/${occupationId}`)
      .then((r) => r.json() as Promise<{ specializations?: SpecializationOption[]; node?: { defaultTrackId?: string | null } }>)
      .then((d) => {
        setSpecializations(d.specializations ?? []);
        setTrackId((prev) => prev || d.node?.defaultTrackId || tracks[0]?.id || '');
      })
      .catch(() => setSpecializations([]));
  }, [occupationId, tracks]);

  const refresh = useCallback(async () => {
    const r = await fetch('/api/career/contexts');
    if (!r.ok) return;
    const d = (await r.json()) as { items?: UserContext[] };
    setContexts(d.items ?? []);
  }, []);

  const canSubmit = useMemo(() => occupationId !== '' && trackId !== '', [occupationId, trackId]);

  async function addContext(event: React.FormEvent) {
    event.preventDefault();
    if (!canSubmit) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/career/contexts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          occupationId,
          specializationId: specializationId || undefined,
          trackId,
          intent,
          isPrimary: isPrimary || contexts.length === 0,
        }),
      });
      if (!res.ok) {
        const d = (await res.json().catch(() => null)) as { message?: string } | null;
        throw new Error(d?.message ?? 'Không tạo được ngữ cảnh.');
      }
      setOccupationId('');
      setSpecializationId('');
      setIsPrimary(false);
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Lỗi không xác định.');
    } finally {
      setBusy(false);
    }
  }

  async function removeContext(id: string) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/career/contexts/${id}`, { method: 'DELETE' });
      if (!res.ok) throw new Error('Không xóa được ngữ cảnh.');
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Lỗi không xác định.');
    } finally {
      setBusy(false);
    }
  }

  async function makePrimary(id: string) {
    setBusy(true);
    try {
      await fetch(`/api/career/contexts/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ isPrimary: true }),
      });
      await refresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col">
      {contexts.length > 0 && (
        <ul className="divide-y divide-border border-b border-border">
          {contexts.map((c) => (
            <li key={c.id} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 py-3">
              <BriefcaseIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium text-foreground">
                  {c.occupationNameVi ?? c.occupationName}
                  {c.specializationName ? <span className="text-muted-foreground"> · {c.specializationName}</span> : null}
                </p>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  {c.trackNameVi} · {INTENT_LABELS_VI[c.intent]}
                </p>
              </div>
              {c.isPrimary ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-2 py-0.5 text-[11px] font-medium text-primary">
                  <StarIcon className="size-3" aria-hidden="true" />
                  Chính
                </span>
              ) : (
                <button
                  type="button"
                  onClick={() => makePrimary(c.id)}
                  disabled={busy}
                  className="rounded-md px-2 py-1 text-[11px] font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:opacity-50"
                >
                  Đặt chính
                </button>
              )}
              <button
                type="button"
                onClick={() => removeContext(c.id)}
                disabled={busy}
                aria-label={`Xóa ngữ cảnh ${c.occupationName}`}
                className="grid size-8 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive disabled:opacity-50"
              >
                <XIcon className="size-4" aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}

      <form onSubmit={addContext} aria-busy={busy} className="mt-4 grid grid-cols-1 gap-2.5">
        <label className="flex flex-col gap-1.5">
          <span className="text-xs font-medium text-foreground">Nghề nghiệp</span>
          <select
            value={occupationId}
            onChange={(e) => setOccupationId(e.target.value)}
            onBlur={() => setTouched((previous) => ({ ...previous, occupation: true }))}
            className={selectClass}
            aria-label="Chọn nghề nghiệp"
            aria-invalid={touched.occupation && !occupationId}
            aria-describedby={touched.occupation && !occupationId ? 'career-occupation-error' : undefined}
          >
            <option value="">— Chọn nghề —</option>
            {occupations.map((o) => (
              <option key={o.id} value={o.id}>
                {o.nameVi ?? o.name}
              </option>
            ))}
          </select>
          {touched.occupation && !occupationId && <span id="career-occupation-error" className="text-xs text-destructive">Chọn nghề nghiệp để tiếp tục.</span>}
        </label>
        {specializations.length > 0 && (
          <label className="flex flex-col gap-1.5">
            <span className="text-xs font-medium text-foreground">Chuyên môn hẹp (tùy chọn)</span>
            <select
              value={specializationId}
              onChange={(e) => setSpecializationId(e.target.value)}
              className={selectClass}
              aria-label="Chọn chuyên môn hẹp"
            >
              <option value="">— Tổng quát —</option>
              {specializations.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.nameVi ?? s.name}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="flex flex-col gap-1.5">
          <span className="text-xs font-medium text-foreground">Hướng phát triển</span>
          <select
            value={trackId}
            onChange={(e) => setTrackId(e.target.value)}
            onBlur={() => setTouched((previous) => ({ ...previous, track: true }))}
            className={selectClass}
            aria-label="Chọn hướng phát triển"
            aria-invalid={touched.track && !trackId}
            aria-describedby={touched.track && !trackId ? 'career-track-error' : undefined}
          >
            <option value="">— Chọn hướng —</option>
            {tracks.map((t) => (
              <option key={t.id} value={t.id}>
                {t.nameVi}
              </option>
            ))}
          </select>
          {touched.track && !trackId && <span id="career-track-error" className="text-xs text-destructive">Chọn hướng phát triển để tiếp tục.</span>}
        </label>
        <label className="flex flex-col gap-1.5">
          <span className="text-xs font-medium text-foreground">Mục tiêu hiện tại</span>
          <select
            value={intent}
            onChange={(e) => setIntent(e.target.value as OccupationIntent)}
            className={selectClass}
            aria-label="Chọn mục tiêu"
          >
            {Object.entries(INTENT_LABELS_VI).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <div className="flex flex-col items-start gap-2 sm:flex-row sm:items-end sm:justify-between">
          <label className="flex items-center gap-2 text-xs text-muted-foreground">
            <input
              type="checkbox"
              checked={isPrimary}
              onChange={(e) => setIsPrimary(e.target.checked)}
              className="size-4 rounded border-input accent-[var(--primary)]"
            />
            Đặt làm ngữ cảnh chính
          </label>
          <Button type="submit" size="sm" disabled={!canSubmit || busy} className="h-11 gap-1.5 text-xs">
            {busy ? <Loader2Icon className="size-3.5 animate-spin" aria-hidden="true" /> : <PlusIcon className="size-3.5" aria-hidden="true" />}
            Thêm ngữ cảnh
          </Button>
        </div>
        {!canSubmit && <p className="text-xs text-muted-foreground">Chọn nghề nghiệp và hướng phát triển để bật nút thêm.</p>}
      </form>
      {error && (
        <p role="alert" className="mt-2 text-xs text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
