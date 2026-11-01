// SVG chart helpers server-rendered dùng chung giữa các trang admin (extract từ
// admin/index.astro — ADR-153). Không island, không thư viện chart: đường cong
// smooth bằng Catmull-Rom → bezier, area đóng về đáy.

export const CHART_W = 560;
export const CHART_H = 150;
export const CHART_PAD_Y = 10;

export interface ChartGeometry {
  line: string;
  area: string;
}

export function chartGeometry(values: number[], max: number): ChartGeometry {
  if (values.length === 0) return { line: '', area: '' };
  const vals = values.length === 1 ? [values[0], values[0]] : values;
  const stepX = vals.length > 1 ? CHART_W / (vals.length - 1) : CHART_W;
  const pts = vals.map((v, i) => ({
    x: i * stepX,
    y: CHART_PAD_Y + (1 - Math.max(0, Math.min(v, max)) / max) * (CHART_H - CHART_PAD_Y * 2),
  }));
  let line = `M 0,${pts[0].y.toFixed(1)}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[Math.min(pts.length - 1, i + 2)];
    const c1x = p1.x + (p2.x - p0.x) / 6;
    const c1y = p1.y + (p2.y - p0.y) / 6;
    const c2x = p2.x - (p3.x - p1.x) / 6;
    const c2y = p2.y - (p3.y - p1.y) / 6;
    line += ` C ${c1x.toFixed(1)},${c1y.toFixed(1)} ${c2x.toFixed(1)},${c2y.toFixed(1)} ${p2.x.toFixed(1)},${p2.y.toFixed(1)}`;
  }
  const base = (CHART_H - CHART_PAD_Y).toFixed(1);
  const area = `${line} L ${pts[pts.length - 1].x.toFixed(1)},${base} L 0,${base} Z`;
  return { line, area };
}
