// Island chart "Tháng này đã dùng" (ADR-227): MỘT chart, user tự chọn kiểu
// hiển thị — Vòng tròn (donut) mặc định / Cột ngang; lựa chọn nhớ bằng
// localStorage. SVG tự vẽ SSR (không chart lib — Workers), chỉ dùng react +
// lucide-react (đã trong optimizeDeps — HC#15).

import { useEffect, useState } from 'react';
import { ChartPieIcon, ChartBarIcon } from 'lucide-react';

export interface UsageRowView {
  key: string;
  label: string;
  runs: number;
  /** Màu hex cố định theo tính năng (dùng cho SVG stroke + dot legend). */
  color: string;
}

interface UsageChartProps {
  rows: UsageRowView[];
  totalRuns: number;
}

type ChartView = 'donut' | 'bars';

const VIEW_STORAGE_KEY = 'credits-usage-chart-view';
const R = 56; // bán kính donut
const CIRC = 2 * Math.PI * R;

function Donut({ rows, totalRuns }: { rows: UsageRowView[]; totalRuns: number }) {
  let acc = 0;
  const segments = rows.map((r) => {
    const frac = totalRuns > 0 ? r.runs / totalRuns : 0;
    const seg = { ...r, len: Math.max(frac * CIRC - 2, 0.5), offset: acc };
    acc += frac * CIRC;
    return seg;
  });
  return (
    <div className="flex items-center gap-4 sm:gap-5">
      <svg viewBox="0 0 140 140" className="size-[132px] shrink-0 sm:size-[148px]" role="img" aria-label={`Tỉ lệ lượt dùng theo tính năng, tổng ${totalRuns} lượt`}>
        {/* Rãnh nền */}
        <circle cx="70" cy="70" r={R} fill="none" stroke="currentColor" strokeWidth="15" className="text-muted/50" />
        <g transform="rotate(-90 70 70)">
          {segments.map((s) => (
            <circle
              key={s.key}
              cx="70"
              cy="70"
              r={R}
              fill="none"
              stroke={s.color}
              strokeWidth="15"
              strokeDasharray={`${s.len} ${CIRC - s.len}`}
              strokeDashoffset={-s.offset}
            />
          ))}
        </g>
        <text x="70" y="66" textAnchor="middle" className="fill-foreground text-[26px] font-bold tabular-nums">
          {totalRuns}
        </text>
        <text x="70" y="86" textAnchor="middle" className="fill-muted-foreground text-[11px] font-medium">
          lượt tháng này
        </text>
      </svg>
      <ul className="flex min-w-0 flex-1 flex-col gap-2">
        {rows.map((r) => (
          <li key={r.key} className="flex items-center gap-2 text-[12.5px]">
            <span className="size-2.5 shrink-0 rounded-full" style={{ backgroundColor: r.color }} aria-hidden="true" />
            <span className="min-w-0 flex-1 truncate text-foreground">{r.label}</span>
            <span className="shrink-0 font-mono text-[11.5px] font-semibold tabular-nums text-muted-foreground">
              {r.runs} · {totalRuns > 0 ? Math.round((r.runs / totalRuns) * 100) : 0}%
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Bars({ rows }: { rows: UsageRowView[] }) {
  const max = Math.max(1, ...rows.map((r) => r.runs));
  return (
    <div className="flex flex-col gap-3.5">
      {rows.map((r) => (
        <div key={r.key} className="flex flex-col gap-1.5">
          <div className="flex items-baseline justify-between gap-2">
            <span className="min-w-0 truncate text-[12.5px] font-medium text-foreground">{r.label}</span>
            <span className="shrink-0 font-mono text-[11.5px] font-semibold tabular-nums text-muted-foreground">{r.runs} lượt</span>
          </div>
          <div className="h-2 overflow-hidden rounded-full bg-muted">
            <div
              className="h-full rounded-full transition-[width]"
              style={{ width: `${Math.round((r.runs / max) * 100)}%`, backgroundColor: r.color }}
            />
          </div>
        </div>
      ))}
    </div>
  );
}

export default function UsageChart({ rows, totalRuns }: UsageChartProps) {
  const [view, setView] = useState<ChartView>('donut');

  // Đọc lựa chọn cũ sau mount — tránh hydration mismatch (SSR luôn render donut)
  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(VIEW_STORAGE_KEY);
      if (saved === 'donut' || saved === 'bars') setView(saved);
    } catch {
      /* localStorage bị chặn — bỏ qua */
    }
  }, []);

  const changeView = (next: ChartView) => {
    setView(next);
    try {
      window.localStorage.setItem(VIEW_STORAGE_KEY, next);
    } catch {
      /* bỏ qua */
    }
  };

  return (
    <div className="flex flex-col gap-4 px-4 py-4 sm:px-5">
      <div className="inline-flex w-fit items-center rounded-lg border border-border p-0.5" role="group" aria-label="Kiểu hiển thị biểu đồ">
        <button
          type="button"
          onClick={() => changeView('donut')}
          aria-pressed={view === 'donut'}
          className={`inline-flex h-7 items-center gap-1.5 rounded-md px-2.5 text-[11.5px] font-semibold transition-colors ${
            view === 'donut' ? 'bg-foreground text-background' : 'text-muted-foreground hover:text-foreground'
          }`}
        >
          <ChartPieIcon className="size-3.5" aria-hidden="true" />
          Vòng tròn
        </button>
        <button
          type="button"
          onClick={() => changeView('bars')}
          aria-pressed={view === 'bars'}
          className={`inline-flex h-7 items-center gap-1.5 rounded-md px-2.5 text-[11.5px] font-semibold transition-colors ${
            view === 'bars' ? 'bg-foreground text-background' : 'text-muted-foreground hover:text-foreground'
          }`}
        >
          <ChartBarIcon className="size-3.5" aria-hidden="true" />
          Cột ngang
        </button>
      </div>
      {view === 'donut' ? <Donut rows={rows} totalRuns={totalRuns} /> : <Bars rows={rows} />}
      <p className="text-[11px] leading-relaxed text-muted-foreground">
        Chỉ tính lượt chạy thật (thành công, không tính kết quả dùng lại từ cache) — gồm cả lượt miễn phí đầu tiên.
      </p>
    </div>
  );
}
