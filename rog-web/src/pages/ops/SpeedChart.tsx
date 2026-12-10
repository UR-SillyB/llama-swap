import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { cn } from "@/lib/format";

export interface ChartPoint {
  label: string;
  value: number;
  sub?: string;
}

export interface SmoothLineChartProps {
  points: ChartPoint[];
  unit?: string;
  colorVar?: string;
  height?: number;
  emptyText?: string;
  className?: string;
}

const PAD_L = 48;
const PAD_R = 14;
const PAD_T = 14;
const PAD_B = 26;
const FALLBACK_W = 640;

function fmt(v: number): string {
  if (!Number.isFinite(v)) return "0";
  const a = Math.abs(v);
  if (a >= 1000) return v.toFixed(0);
  if (a >= 10) return v.toFixed(1);
  if (a >= 1) return v.toFixed(2);
  return v.toFixed(3);
}

function catmullRom(pts: Array<{ x: number; y: number }>): string {
  if (pts.length === 0) return "";
  if (pts.length < 3) return pts.map((p, i) => `${i === 0 ? "M" : "L"} ${p.x} ${p.y}`).join(" ");
  let d = `M ${pts[0].x} ${pts[0].y}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i - 1] ?? pts[i];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[i + 2] ?? p2;
    const c1x = p1.x + (p2.x - p0.x) / 6;
    const c1y = p1.y + (p2.y - p0.y) / 6;
    const c2x = p2.x - (p3.x - p1.x) / 6;
    const c2y = p2.y - (p3.y - p1.y) / 6;
    d += ` C ${c1x} ${c1y}, ${c2x} ${c2y}, ${p2.x} ${p2.y}`;
  }
  return d;
}

export function SmoothLineChart({
  points,
  unit,
  colorVar = "var(--chart-1)",
  height = 220,
  emptyText = "暂无数据",
  className,
}: SmoothLineChartProps) {
  const gradId = useId().replace(/[:]/g, "");
  const wrapRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(FALLBACK_W);
  const [hover, setHover] = useState<number | null>(null);

  useLayoutEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const update = () => setWidth(el.clientWidth || FALLBACK_W);
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const geo = useMemo(() => {
    const w = Math.max(width, 240);
    const plotW = w - PAD_L - PAD_R;
    const plotH = height - PAD_T - PAD_B;
    const values = points.map((p) => p.value);
    let min = values.length ? Math.min(...values) : 0;
    let max = values.length ? Math.max(...values) : 1;
    if (min === max) {
      const pad = Math.abs(max) * 0.1 || 1;
      min -= pad;
      max += pad;
    }
    const span = max - min;
    const xFor = (i: number) =>
      points.length <= 1 ? PAD_L + plotW / 2 : PAD_L + (i / (points.length - 1)) * plotW;
    const yFor = (v: number) => PAD_T + (1 - (v - min) / span) * plotH;
    const coords = points.map((p, i) => ({ x: xFor(i), y: yFor(p.value) }));
    return { w, plotW, plotH, min, max, xFor, yFor, coords };
  }, [points, width, height]);

  const labelIdx = useMemo(() => {
    const n = points.length;
    const maxLabels = Math.min(n, 6);
    const step = n <= 1 ? 1 : Math.ceil((n - 1) / (maxLabels - 1));
    const out: number[] = [];
    for (let i = 0; i < n; i += step) out.push(i);
    if (out[out.length - 1] !== n - 1) out.push(n - 1);
    return out;
  }, [points.length]);

  useEffect(() => {
    if (hover !== null && hover >= points.length) setHover(null);
  }, [points.length, hover]);

  if (points.length === 0) {
    return (
      <div
        ref={wrapRef}
        className={cn(
          "flex items-center justify-center rounded-xl border border-border bg-card text-sm text-subtle-foreground",
          className,
        )}
        style={{ height }}
      >
        {emptyText}
      </div>
    );
  }

  const { w, plotW, plotH, min, max, coords } = geo;
  const linePath = catmullRom(coords);
  const areaPath = `${linePath} L ${coords[coords.length - 1].x} ${PAD_T + plotH} L ${coords[0].x} ${PAD_T + plotH} Z`;
  const gridLines = [0, 0.25, 0.5, 0.75, 1].map((t) => PAD_T + t * plotH);

  const onMove = (e: React.MouseEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const ratio = plotW <= 0 ? 0 : (x - PAD_L) / plotW;
    const idx = Math.round(ratio * (points.length - 1));
    setHover(Math.min(points.length - 1, Math.max(0, idx)));
  };

  const hp = hover !== null ? coords[hover] : null;
  const hoverPoint = hover !== null ? points[hover] : null;
  const tooltipLeft = hp ? Math.min(Math.max(hp.x, 70), w - 70) : 0;

  return (
    <div ref={wrapRef} className={cn("relative w-full", className)}>
      <svg
        width={w}
        height={height}
        role="img"
        aria-label="趋势图"
        className="block touch-none select-none"
        onMouseMove={onMove}
        onMouseLeave={() => setHover(null)}
      >
        <defs>
          <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" style={{ stopColor: colorVar, stopOpacity: 0.28 }} />
            <stop offset="100%" style={{ stopColor: colorVar, stopOpacity: 0 }} />
          </linearGradient>
        </defs>

        {gridLines.map((y, i) => (
          <line
            key={i}
            x1={PAD_L}
            y1={y}
            x2={w - PAD_R}
            y2={y}
            className="stroke-border"
            strokeWidth={1}
            strokeDasharray={i === 0 || i === gridLines.length - 1 ? undefined : "3 4"}
          />
        ))}

        <text x={PAD_L - 8} y={PAD_T + 4} textAnchor="end" className="fill-subtle-foreground" fontSize={10}>
          {fmt(max)}
        </text>
        <text x={PAD_L - 8} y={PAD_T + plotH + 4} textAnchor="end" className="fill-subtle-foreground" fontSize={10}>
          {fmt(min)}
        </text>

        <path d={areaPath} fill={`url(#${gradId})`} />
        <path d={linePath} fill="none" style={{ stroke: colorVar }} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />

        {labelIdx.map((i) => (
          <text
            key={i}
            x={coords[i].x}
            y={height - 8}
            textAnchor="middle"
            className="fill-subtle-foreground"
            fontSize={10}
          >
            {points[i].label}
          </text>
        ))}

        {hp && (
          <g>
            <line x1={hp.x} y1={PAD_T} x2={hp.x} y2={PAD_T + plotH} className="stroke-border-strong" strokeWidth={1} strokeDasharray="4 3" />
            <circle cx={hp.x} cy={hp.y} r={4.5} style={{ fill: colorVar }} className="stroke-card" strokeWidth={2} />
          </g>
        )}
      </svg>

      {hp && hoverPoint && (
        <div
          className="pointer-events-none absolute z-10 -translate-x-1/2 -translate-y-full rounded-lg border border-border bg-popover px-2.5 py-1.5 text-xs shadow-lg"
          style={{ left: tooltipLeft, top: hp.y - 10 }}
        >
          <div className="font-medium text-foreground tabular-nums">
            {fmt(hoverPoint.value)}
            {unit ? <span className="ml-0.5 text-subtle-foreground">{unit}</span> : null}
          </div>
          <div className="text-subtle-foreground">{hoverPoint.label}</div>
          {hoverPoint.sub ? <div className="text-subtle-foreground">{hoverPoint.sub}</div> : null}
        </div>
      )}
    </div>
  );
}