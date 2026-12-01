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

  const height = 190;
  const pad = { top: 16, right: 12, bottom: 34, left: 42 };

  let width = $state(0);
  const chartW = $derived(Math.max(0, width - pad.left - pad.right));
  const chartH = height - pad.top - pad.bottom;
  const baseline = pad.top + chartH;

  // one series -> one color; percentiles are text ink, not extra hues
  const barFill = "var(--chart-1)";

  const range = $derived(data.max - data.min);
  // every value equal: one bucket, zero width. Draw a single narrow bar in
  // the middle with one label instead of five identical ticks.
  const degenerate = $derived(range <= 0 || data.bins.length <= 1);
  const maxCount = $derived(Math.max(1, ...data.bins));
  const barWidth = $derived(degenerate ? Math.min(48, chartW) : chartW / data.bins.length);
  const barX = (i: number) => (degenerate ? pad.left + (chartW - barWidth) / 2 : pad.left + i * barWidth);

  // x positions for the percentile rules, clamped into the plot
  function xOf(value: number): number {
    if (range <= 0) return pad.left + chartW / 2;
    const f = Math.min(1, Math.max(0, (value - data.min) / range));
    return pad.left + f * chartW;
  }

  /** y ticks at 0, half and full height; integers since bins are counts.
   * Deduplicated: with maxCount 1 the half tick rounds onto the top one. */
  const yTicks = $derived([...new Set([0, Math.round(maxCount / 2), maxCount])]);

  /** up to five x labels across the binned range */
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
    { key: "p50", label: "P50", value: data.p50 },
    { key: "p95", label: "P95", value: data.p95 },
    { key: "p99", label: "P99", value: data.p99 },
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
    // map the pointer to SVG user units (the svg is width-wide already, but
    // be safe if CSS ever scales it), then to a bin index.
    const rect = (e.currentTarget as SVGElement).getBoundingClientRect();
    const localX = ((e.clientX - rect.left) / rect.width) * width;
    if (degenerate) {
      hovered = localX >= barX(0) && localX <= barX(0) + barWidth ? 0 : null;
      return;
    }
    const i = Math.floor((localX - pad.left) / barWidth);
    hovered = i >= 0 && i < data.bins.length ? i : null;
  }

  // clip badge: which end buckets hold off-range values
  const lowClipped = $derived((data.out_low ?? 0) > 0);
  const highClipped = $derived((data.out_high ?? 0) > 0);
</script>

<div class="w-full" bind:clientWidth={width}>
  {#if width > 0}
    <svg
      {width}
      {height}
      class="block"
      role="img"
      aria-label={`分布直方图，${unit}，P50 ${fmt(data.p50)}，P95 ${fmt(data.p95)}`}
      onpointermove={onMove}
      onpointerleave={() => (hovered = null)}
    >
      <!-- horizontal grid: hairlines, one shade off the surface -->
      {#each yTicks as count (count)}
        {@const y = baseline - (count / maxCount) * chartH}
        <line
          x1={pad.left}
          x2={width - pad.right}
          y1={y}
          y2={y}
          stroke="currentColor"
          class="text-muted-foreground/25"
          stroke-width="1"
        />
        <text x={pad.left - 8} {y} dy="0.32em" text-anchor="end" class="fill-muted-foreground text-[10px]">
          {count}
        </text>
      {/each}

      <!-- bars: thin, 2px surface gap between neighbours -->
      {#each data.bins as count, i (i)}
        {@const barHeight = maxCount > 0 ? (count / maxCount) * chartH : 0}
        {@const x = barX(i)}
        {@const [from, to] = binRange(i)}
        <rect
          x={x + 1}
          y={baseline - barHeight}
          width={Math.max(barWidth - 2, 1)}
          height={barHeight}
          rx={2}
          fill={barFill}
          opacity={hovered === null || hovered === i ? 0.7 : 0.35}
          class="transition-opacity"
        >
          <title>{`${fmt(from)} – ${fmt(to)} ${unit}：${count} ${countLabel}`}</title>
        </rect>
      {/each}

      <!-- percentile rules: text ink + direct labels, not a hue per line -->
      {#each percentileMarks as mark (mark.key)}
        <line
          x1={xOf(mark.value)}
          x2={xOf(mark.value)}
          y1={pad.top}
          y2={baseline}
          stroke="currentColor"
          class="text-foreground/60"
          stroke-width="1.5"
          stroke-dasharray="3 2"
        />
      {/each}

      <!-- baseline -->
      <line
        x1={pad.left}
        x2={width - pad.right}
        y1={baseline}
        y2={baseline}
        stroke="currentColor"
        class="text-muted-foreground/40"
        stroke-width="1"
      />

      {#each xTicks as tick (tick.x)}
        <text x={tick.x} y={height - 16} text-anchor="middle" class="fill-muted-foreground text-[10px] tabular-nums">
          {tick.label}
        </text>
      {/each}
      <text x={width - pad.right} y={height - 3} text-anchor="end" class="fill-muted-foreground text-[10px]">
        {unit}
      </text>

      <!-- clipping is shown, never silent -->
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

    <div class="text-muted-foreground mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px]">
      {#each percentileMarks as mark (mark.key)}
        <span class="inline-flex items-center gap-1 tabular-nums">
          <span
            class="inline-block h-0 w-3 border-t-[1.5px] border-dashed"
            style="border-color: color-mix(in oklch, var(--foreground) 60%, transparent)"
          ></span>
          {mark.label} {fmt(mark.value)}
        </span>
      {/each}
      {#if lowClipped || highClipped}
        <span>· 已按 P1–P99 截取，端点桶内含离群值</span>
      {/if}
    </div>
  {/if}
</div>
