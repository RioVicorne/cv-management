import { useState } from 'react';
import { CheckIcon, SparklesIcon, XIcon } from 'lucide-react';

// Màn xác nhận kỹ năng do AI trích xuất (ADR-056, restyle Stitch ADR-061):
// skill source 'extracted' chờ user duyệt trước khi được coi là dữ liệu xác nhận
// (user_confirmed) cho phân tích. "Bỏ" = DELETE mục ví thường; sau hành động
// nào cũng reload để SSR lại.

interface SkillItem {
  id: string;
  name: string;
}

export default function ConfirmSkills({ items }: { items: SkillItem[] }) {
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (items.length === 0) return null;

  async function act(id: string, kind: 'confirm' | 'discard') {
    setBusyId(id);
    setError(null);
    try {
      const res =
        kind === 'confirm'
          ? await fetch(`/api/wallet/items/${id}/confirm`, { method: 'POST' })
          : await fetch(`/api/wallet/items/${id}`, { method: 'DELETE' });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { message?: string } | null;
        setError(body?.message ?? 'Thao tác thất bại — thử lại.');
        return;
      }
      window.location.reload();
    } finally {
      setBusyId(null);
    }
  }

  return (
    <section className="mb-6 flex flex-col gap-4 rounded-xl bg-muted/50 p-5 sm:p-6" aria-label="Kỹ năng chờ xác nhận">
      <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-center">
        <div className="flex items-center gap-2.5">
          <span className="grid size-7 shrink-0 place-items-center rounded-md bg-muted text-foreground">
            <SparklesIcon className="size-4" aria-hidden="true" />
          </span>
          <div>
            <span className="block text-[15px] font-semibold leading-5">Kỹ năng AI đề xuất từ CV tải lên</span>
            <span className="text-[13px] leading-5 text-muted-foreground">
              Trích xuất tự động từ CV của bạn — xác nhận đúng mới được dùng khi đối chiếu.
            </span>
          </div>
        </div>
        <span className="folio-stamp stamp-neutral self-start px-2 py-1 sm:self-auto">
          Chờ duyệt ({String(items.length).padStart(2, '0')})
        </span>
      </div>

      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}

      <ul className="grid grid-cols-1 gap-3 md:grid-cols-3">
        {items.map((skill) => (
          <li
            key={skill.id}
            className="flex flex-col justify-between gap-3 rounded-lg border border-border bg-card p-4 shadow-sm"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-[15px] font-semibold leading-6">{skill.name}</span>
              <span className="folio-stamp stamp-outline">AI</span>
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                disabled={busyId === skill.id}
                onClick={() => void act(skill.id, 'confirm')}
                className="flex items-center justify-center gap-1 rounded bg-primary px-2 py-1.5 font-mono text-[11px] font-bold text-primary-foreground transition-colors hover:bg-primary/90 disabled:opacity-50"
              >
                <CheckIcon className="size-3.5" aria-hidden="true" />
                + Thêm vào ví
              </button>
              <button
                type="button"
                disabled={busyId === skill.id}
                onClick={() => void act(skill.id, 'discard')}
                className="flex items-center justify-center gap-1 rounded bg-muted px-2 py-1.5 font-mono text-[11px] text-foreground transition-colors hover:bg-muted/70 disabled:opacity-50"
              >
                <XIcon className="size-3.5" aria-hidden="true" />
                Bỏ qua
              </button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
