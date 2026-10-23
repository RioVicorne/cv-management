import { useState } from 'react';

// Màn xác nhận kỹ năng do AI trích xuất (ADR-056): skill source 'extracted' chờ
// user duyệt trước khi được coi là dữ liệu xác nhận (user_confirmed) cho phân
// tích. "Bỏ" = DELETE mục ví thường; sau hành động nào cũng reload để SSR lại.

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
    <section className="mb-4 rounded-lg border border-border bg-card p-4 sm:p-5" aria-label="Kỹ năng chờ xác nhận">
      <h2 className="text-sm font-semibold text-foreground">Kỹ năng AI trích xuất — chờ bạn xác nhận</h2>
      <p className="mt-1 text-xs leading-5 text-muted-foreground">
        Những kỹ năng dưới đây do AI đọc từ CV/tài liệu của bạn. Xác nhận đúng mới được dùng làm dữ liệu tin cậy khi
        đối chiếu; sai thì bỏ đi — bạn vẫn có thể thêm tay ở danh sách bên dưới.
      </p>
      {error && (
        <p role="alert" className="mt-2 text-sm text-destructive">
          {error}
        </p>
      )}
      <ul className="mt-3 flex flex-wrap gap-2">
        {items.map((skill) => (
          <li key={skill.id} className="flex items-center gap-1.5 rounded-full border border-border bg-muted/40 py-1 pl-3 pr-1">
            <span className="text-sm">{skill.name}</span>
            <button
              type="button"
              disabled={busyId === skill.id}
              onClick={() => void act(skill.id, 'confirm')}
              className="rounded-full bg-primary px-2.5 py-0.5 text-[11px] font-semibold text-primary-foreground hover:opacity-90 disabled:opacity-50"
            >
              Xác nhận
            </button>
            <button
              type="button"
              disabled={busyId === skill.id}
              onClick={() => void act(skill.id, 'discard')}
              aria-label={`Bỏ kỹ năng ${skill.name}`}
              className="rounded-full px-2 py-0.5 text-[11px] text-muted-foreground hover:text-foreground disabled:opacity-50"
            >
              Bỏ
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
