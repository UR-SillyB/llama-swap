<script lang="ts">
  import { hoverTime } from "./hover";
  import { isDarkMode, themeName } from "../../stores/theme";
  import { gapOf, type Points } from "../../lib/perfData";

  interface Props {
    /** utilization per core, in core order */
    cores: Points[];
    from: number;
    to: number;
    maxGap: number;
    /** the core under the pointer, or null */
    hoverCore?: number | null;
    /**
     * While false (panel collapsed, page hidden) the canvas is not redrawn:
     * the data signals are not read (ui-redesign 8.4).
     */
    active?: boolean;
  }

  let { cores, from, to, maxGap, hoverCore = $bindable(null), active = true }: Props = $props();

  let width = $state(0);
  let canvas: HTMLCanvasElement | undefined = $state();

  // rows shrink as cores grow, so 8 and 64 cores both fit
  const rowH = $derived(Math.max(3, Math.min(10, Math.floor(160 / Math.max(1, cores.length)))));
  const height = $derived(rowH * cores.length);

  type RGB = [number, number, number];

  // Off-screen probes painted with the --heat-0..4 tokens: computed
  // background-color gives the resolved rgb() the canvas needs.
  const HEAT_STEPS = 5;
  function heatStops(root: HTMLElement): RGB[] {
    const stops: RGB[] = [];
    const probes = root.querySelectorAll<HTMLElement>("[data-heat-probe]");
    for (const probe of probes) {
      const parsed = parseRgb(getComputedStyle(probe).backgroundColor);
      if (parsed) stops.push(parsed);
    }
    return stops;
  }

  function parseRgb(color: string): RGB | undefined {
    const m = color.match(/rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,\s/]+([\d.%]+))?/);
    if (!m) return undefined;
    const alpha = m[4] !== undefined ? parseFloat(m[4].endsWith("%") ? String(parseFloat(m[4]) / 100) : m[4]) : 1;
    if (alpha === 0) return undefined;
    return [Number(m[1]), Number(m[2]), Number(m[3])];
  }

  function heatOf(stops: RGB[], f: number): RGB {
    const pos = Math.min(stops.length - 1, Math.max(0, f * (stops.length - 1)));
    const i = Math.min(stops.length - 2, Math.floor(pos));
    const t = pos - i;
    const a = stops[i];
    const b = stops[i + 1];
    return [
      Math.round(a[0] + (b[0] - a[0]) * t),
      Math.round(a[1] + (b[1] - a[1]) * t),
      Math.round(a[2] + (b[2] - a[2]) * t),
    ];
  }

  // Depends on themeName/isDarkMode so a theme switch repaints with the new
  // token values; reads `cores`/`from`/`to` only while active, so a collapsed
  // panel or hidden page never recomputes.
  $effect(() => {
    void themeName;
    void $isDarkMode;
    if (!active || !canvas || width === 0) return;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);

    const stops = heatStops(canvas.parentElement ?? canvas);
    if (stops.length < 2) return;
    const span = to - from;
    const x = (t: number) => ((t - from) / span) * width;

    cores.forEach((p, row) => {
      const top = row * rowH;
      const gap = gapOf(p, maxGap);
      for (let i = 0; i < p.t.length; i++) {
        // a reading covers the interval before it
        const prev = i > 0 && p.t[i] - p.t[i - 1] <= gap ? p.t[i - 1] : p.t[i] - gap / 2;
        const x0 = Math.max(0, x(prev));
        const x1 = x(p.t[i]);
        if (x1 <= 0) continue;
        const f = Math.min(1, Math.max(0, p.v[i] / 100));
        const [r, g, b] = heatOf(stops, f);
        ctx.fillStyle = `rgba(${r},${g},${b},${(0.06 + 0.94 * Math.pow(f, 0.75)).toFixed(3)})`;
        // 1px gap between rows keeps them readable
        ctx.fillRect(x0, top, Math.max(1, x1 - x0 + 0.5), rowH - (rowH > 4 ? 1 : 0));
      }
    });
  });

  const hoverX = $derived(
    $hoverTime !== null && $hoverTime >= from && $hoverTime <= to ? ((($hoverTime - from) / (to - from)) * width) : null,
  );

  function onMove(e: PointerEvent) {
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const f = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
    hoverTime.set(from + f * (to - from));
    const row = Math.floor((e.clientY - rect.top) / rowH);
    hoverCore = row >= 0 && row < cores.length ? row : null;
  }
</script>

<div
  class="relative w-full"
  bind:clientWidth={width}
  style:height="{height}px"
  role="img"
  aria-label="各核心 CPU 利用率热力图，颜色从低到高对应 0% 到 100%"
  onpointermove={onMove}
  onpointerleave={() => {
    hoverTime.set(null);
    hoverCore = null;
  }}
>
  <canvas bind:this={canvas} class="block" style:width="{width}px" style:height="{height}px"></canvas>
  {#if hoverX !== null}
    <div class="pointer-events-none absolute inset-y-0 w-px bg-muted-foreground/60" style:left="{hoverX}px"></div>
  {/if}
  {#if hoverCore !== null}
    <div
      class="pointer-events-none absolute inset-x-0 outline outline-1 outline-muted-foreground/60"
      style:top="{hoverCore * rowH}px"
      style:height="{rowH}px"
    ></div>
  {/if}
  <!-- Hidden probes: computed colors of the --heat-0..4 tokens for the canvas.
       Kept in the DOM (not :global) so the ramp always follows the theme. -->
  <div class="pointer-events-none absolute size-0 overflow-hidden opacity-0" aria-hidden="true">
    {#each Array.from({ length: HEAT_STEPS }, (_, i) => i) as step (step)}
      <span data-heat-probe style:background-color={`var(--heat-${step})`}></span>
    {/each}
  </div>
</div>
