<script lang="ts">
  import type { HistogramData } from "../lib/types";

  interface Props {
    data: HistogramData;
    /** unit appended to axis and tooltip values, e.g. "tok/s" */
    unit?: string;
    /** short noun for the tooltip's count line, e.g. "请求" */
    countLabel?: string;
  }

  let { data, unit = "tok/s", countLabel = "请求" }: Props = $props();

  const height = 180;
  const pad = { top: 18, right: 12, bottom: 32, left: 40 };

  let width = $state(0);
  const chartW = $derived(Math.max(0, width - pad.left - pad.right));
  const chartH = height - pad.top - pad.bottom;
  const baseline = pad.top + chartH;

  const barFill = "var(--chart-1)";

  const range = $derived(data.max - data.min);
  const degenerate = $derived(range <= 0 || data.bins.length <= 1);
  const maxCount = $derived(Math.max(1, ...data.bins));
  const barWidth = $derived(degenerate ? Math.min(48, chartW) : chartW / data.bins.length);
  const barX = (i: number) => (degenerate ? pad.left + (chartW - barWidth) / 2 : pad.left + i * barWidth);

  function xOf(value: number): number {
    if (range <= 0) return pad.left + chartW / 2;
    const f = Math.min(1, Math.max(0, (value - data.min) / range));
    return pad.left + f * chartW;
  }

  const yTicks = $derived([...new Set([0, Math.round(maxCount / 2), maxCount])]);

  const xTicks = $derived.by(() => {
    if (degenerate) return [{ x: pad.left + chartW / 2, label: fmt(data.min) }];
    const n = width < 360 ? 3 : 5;
    const out: { x: number; label: string }[] = [];
    for (let i = 0; i < n; i++) {
      const f = i / (n - 1);
      const value = data.min + f * range;
      out.push({ x: pad.left + f * chartW, label: fmt(value) });
    }
    return out;
  });

  const percentileMarks = $derived([
    { key: "p50", label: "P50", value: data.p50, tone: "text-primary" },
    { key: "p95", label: "P95", value: data.p95, tone: "text-amber-600 dark:text-amber-400" },
    { key: "p99", label: "P99", value: data.p99, tone: "text-muted-foreground" },
  ]);

  let hovered = $state<number | null>(null);

  function fmt(value: number): string {
    const digits = range >= 100 || value >= 100 ? 0 : range >= 10 ? 1 : 2;
    return value.toFixed(digits);
  }

  function binRange(i: number): [number, number] {
    const start = data.min + i * data.binSize;
    return [start, start + data.binSize];
  }

  function onMove(e: PointerEvent) {
    const rect = (e.currentTarget as SVGElement).getBoundingClientRect();
    const localX = ((e.clientX - rect.left) / rect.width) * width;
    if (degenerate) {
      hovered = localX >= barX(0) && localX <= barX(0) + barWidth ? 0 : null;
      return;
    }
    const i = Math.floor((localX - pad.left) / barWidth);
    hovered = i >= 0 && i < data.bins.length ? i : null;
  }

  const hoveredInfo = $derived.by(() => {
    if (hovered === null || hovered < 0 || hovered >= data.bins.length) return null;
    const [from, to] = binRange(hovered);
    const count = data.bins[hovered];
    const cx = barX(hovered) + barWidth / 2;
    const pct = width > 0 ? Math.min(82, Math.max(18, (cx / width) * 100)) : 50;
    return { from, to, count, pct };
  });

  const lowClipped = $derived((data.out_low ?? 0) > 0);
  const highClipped = $derived((data.out_high ?? 0) > 0);
</script>

<div class="relative w-full" bind:clientWidth={width}>
  {#if width > 0}
    {#if hoveredInfo}
      <div
        class="bg-popover/95 text-popover-foreground pointer-events-none absolute -top-1 z-10 -translate-x-1/2 rounded-lg border border-border/80 px-2.5 py-1 text-[11px] whitespace-nowrap shadow-md backdrop-blur-xs"
        style:left="{hoveredInfo.pct}%"
      >
        <span class="font-mono font-medium tabular-nums">
          {fmt(hoveredInfo.from)} – {fmt(hoveredInfo.to)} {unit}
        </span>
        <span class="text-muted-foreground mx-1">·</span>
        <span class="font-semibold tabular-nums">{hoveredInfo.count} 次{countLabel}</span>
      </div>
    {/if}

    <svg
      {width}
      {height}
      class="block select-none"
      role="img"
      aria-label={`分布直方图，${unit}，P50 ${fmt(data.p50)}，P95 ${fmt(data.p95)}`}
      onpointermove={onMove}
      onpointerleave={() => (hovered = null)}
    >
      {#each yTicks as count (count)}
        {@const y = baseline - (count / maxCount) * chartH}
        <line
          x1={pad.left}
          x2={width - pad.right}
          y1={y}
          y2={y}
          stroke="currentColor"
          class="text-border"
          stroke-dasharray={count === 0 ? undefined : "2 3"}
          stroke-width="1"
        />
        <text x={pad.left - 8} {y} dy="0.32em" text-anchor="end" class="fill-muted-foreground text-[10px] tabular-nums">
          {count}
        </text>
      {/each}

      {#each data.bins as count, i (i)}
        {@const barHeight = maxCount > 0 ? (count / maxCount) * chartH : 0}
        {@const x = barX(i)}
        {@const isHot = hovered === i}
        <rect
          x={x + 1}
          y={baseline - barHeight}
          width={Math.max(barWidth - 2, 1)}
          height={barHeight}
          rx={3}
          fill={barFill}
          opacity={hovered === null ? 0.78 : isHot ? 1 : 0.32}
          class="transition-opacity duration-150"
        />
      {/each}

      {#each percentileMarks as mark (mark.key)}
        <line
          x1={xOf(mark.value)}
          x2={xOf(mark.value)}
          y1={pad.top}
          y2={baseline}
          stroke="currentColor"
          class={mark.key === "p50" ? "text-foreground/75" : "text-muted-foreground/60"}
          stroke-width="1.5"
          stroke-dasharray="3 3"
        />
      {/each}

      <line
        x1={pad.left}
        x2={width - pad.right}
        y1={baseline}
        y2={baseline}
        stroke="currentColor"
        class="text-border"
        stroke-width="1"
      />

      {#each xTicks as tick (tick.x)}
        <text x={tick.x} y={height - 14} text-anchor="middle" class="fill-muted-foreground text-[10px] tabular-nums">
          {tick.label}
        </text>
      {/each}
      <text x={width - pad.right} y={height - 2} text-anchor="end" class="fill-muted-foreground/80 text-[10px]">
        {unit}
      </text>

      {#if lowClipped}
        <text x={pad.left + 2} y={pad.top + 8} class="fill-muted-foreground text-[10px]">
          &lt;{data.out_low}
        </text>
      {/if}
      {#if highClipped}
        <text x={width - pad.right - 2} y={pad.top + 8} text-anchor="end" class="fill-muted-foreground text-[10px]">
          {data.out_high}&gt;
        </text>
      {/if}
    </svg>

    <div class="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11px]">
      {#each percentileMarks as mark (mark.key)}
        <span class="bg-muted/60 border-border/60 inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 tabular-nums">
          <span
            class="inline-block h-0 w-2.5 border-t-[1.5px] border-dashed"
            style="border-color: color-mix(in oklch, var(--foreground) 60%, transparent)"
          ></span>
          <span class="text-muted-foreground">{mark.label}</span>
          <span class="font-medium {mark.tone}">{fmt(mark.value)}</span>
        </span>
      {/each}
      {#if lowClipped || highClipped}
        <span class="text-muted-foreground text-[10px]">已按 P1–P99 截取，端点桶含离群值</span>
      {/if}
    </div>
  {/if}
</div>
