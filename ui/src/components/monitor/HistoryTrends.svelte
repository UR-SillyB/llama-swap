<script lang="ts">
	import { LoaderCircle } from "@lucide/svelte";
	import * as Select from "$lib/components/ui/select/index.js";
	import { ErrorState, Panel, Toolbar } from "../kit/index.js";
	import TimeChart, { type ChartSeries } from "../perf/TimeChart.svelte";
	import { createResource } from "$lib/resource.js";
	import { getPerfSeries } from "../../stores/api.js";
	import { niceMax, type Points } from "$lib/perfData.js";
	import { osFamilyLabel } from "$lib/localize.js";
	import type { PerfSeriesResponse } from "$lib/types.js";

	const STALE_MS = 5 * 60_000;
	const METRIC_LABELS: Record<string, string> = {
		"gpu.util": "GPU 利用率 (%)",
		"gpu.temp": "GPU 温度 (°C)",
		"gpu.mem.used": "GPU 显存 (字节)",
		"cpu.util": "CPU 利用率 (%)",
		"mem.used": "物理内存已用 (字节)",
		"mem.commit.used": "Windows 提交内存",
		"system.temp": "系统温度 (°C)",
	};
	const HOUR_LABELS: Record<string, string> = {
		"1": "1 小时 (原始)",
		"6": "6 小时 (1分钟)",
		"24": "24 小时 (1分钟)",
		"168": "7 天 (1小时)",
	};
	const OS_LABELS: Record<string, string> = {
		"": "全部系统",
		windows: "Windows",
		linux: "Linux",
		darwin: "macOS",
	};

	let historyMetric = $state("gpu.util");
	let historyHours = $state(24);
	let historyOS = $state("");

	const seriesRes = $derived(
		createResource<PerfSeriesResponse>(
			`monitor:series:${historyMetric}:${historyHours}:${historyOS}`,
			() => getPerfSeries({ metric: historyMetric, hours: historyHours, os: historyOS || undefined }),
			{ staleMs: STALE_MS, pollMs: STALE_MS },
		),
	);

	const historyParsed = $derived.by(() => {
		const pts = $seriesRes.data?.series ?? [];
		if (pts.length === 0) {
			const now = Date.now();
			return {
				from: now - historyHours * 3600_000,
				to: now,
				yMax: 100,
				series: [] as Array<{ os: string; color: string; chartSeries: ChartSeries }>,
			};
		}
		const byKey = new Map<string, { tsMap: Map<number, number> }>();
		let minT = Infinity;
		let maxT = -Infinity;
		let maxV = 0;
		for (const p of pts) {
			const t = Date.parse(p.timestamp);
			if (!Number.isFinite(t)) continue;
			if (t < minT) minT = t;
			if (t > maxT) maxT = t;
			if (p.value > maxV) maxV = p.value;
			let group = byKey.get(p.os);
			if (!group) {
				group = { tsMap: new Map() };
				byKey.set(p.os, group);
			}
			group.tsMap.set(t, p.value);
		}
		const oses = [...byKey.keys()].sort();
		const chartVar = (i: number): string => `var(--chart-${(i % 8) + 1})`;
		const out: Array<{ os: string; color: string; chartSeries: ChartSeries }> = [];
		for (const [i, osName] of oses.entries()) {
			const group = byKey.get(osName)!;
			const sortedT = [...group.tsMap.keys()].sort((a, b) => a - b);
			const points: Points = { t: sortedT, v: sortedT.map((k) => group.tsMap.get(k) ?? 0) };
			const color = chartVar(i);
			out.push({ os: osName, color, chartSeries: { points, color, fill: oses.length === 1 } });
		}
		const isPercent = historyMetric.endsWith(".util");
		return {
			from: minT === Infinity ? Date.now() - historyHours * 3600_000 : minT,
			to: maxT <= minT ? minT + 60_000 : maxT,
			yMax: isPercent ? 100 : niceMax(maxV || 100),
			series: out,
		};
	});

	const HISTORY_MAX_GAP = $derived(historyHours > 48 ? 7200_000 : historyHours > 2 ? 180_000 : 60_000);
</script>

<Panel
	title="历史趋势"
	description="持久化的长期指标，按操作系统对比（每 15 秒记录一次）。"
>
	{#snippet actions()}
		{#if $seriesRes.refreshing}
			<LoaderCircle class="text-muted-foreground size-3.5 animate-spin" aria-hidden="true" />
		{/if}
	{/snippet}

	<Toolbar>
		{#snippet start()}
			<Select.Root
				type="single"
				value={historyMetric}
				onValueChange={(v) => {
					if (v) historyMetric = v;
				}}
			>
				<Select.Trigger size="sm" class="text-xs" aria-label="历史指标">
					{METRIC_LABELS[historyMetric] ?? historyMetric}
				</Select.Trigger>
				<Select.Content>
					{#each Object.entries(METRIC_LABELS) as [val, lbl] (val)}
						<Select.Item value={val}>{lbl}</Select.Item>
					{/each}
				</Select.Content>
			</Select.Root>

			<Select.Root
				type="single"
				value={String(historyHours)}
				onValueChange={(v) => {
					if (v) historyHours = Number(v);
				}}
			>
				<Select.Trigger size="sm" class="text-xs" aria-label="历史时长">
					{HOUR_LABELS[String(historyHours)] ?? `${historyHours} 小时`}
				</Select.Trigger>
				<Select.Content>
					{#each Object.entries(HOUR_LABELS) as [val, lbl] (val)}
						<Select.Item value={val}>{lbl}</Select.Item>
					{/each}
				</Select.Content>
			</Select.Root>

			<Select.Root
				type="single"
				value={historyOS || "__all__"}
				onValueChange={(v) => {
					historyOS = v === "__all__" ? "" : (v ?? "");
				}}
			>
				<Select.Trigger size="sm" class="text-xs" aria-label="历史系统">
					{OS_LABELS[historyOS] ?? historyOS}
				</Select.Trigger>
				<Select.Content>
					{#each Object.entries(OS_LABELS) as [val, lbl] (val)}
						<Select.Item value={val}>{lbl}</Select.Item>
					{/each}
				</Select.Content>
			</Select.Root>
		{/snippet}
	</Toolbar>

	<div class="mt-3">
		{#if $seriesRes.error && historyParsed.series.length === 0}
			<ErrorState message={$seriesRes.error.message} onretry={() => void seriesRes.refresh(true)} />
		{:else if historyParsed.series.length === 0}
			<p class="text-muted-foreground text-xs">当前筛选暂无持久化采样数据（启用后每 15 秒自动记录一次）。</p>
		{:else}
			<div class="text-muted-foreground flex flex-wrap items-center gap-3 text-xs">
				{#each historyParsed.series as item (item.os)}
					<span class="inline-flex items-center gap-1.5">
						<i class="inline-block h-0.5 w-2.5 rounded-full" style:background={item.color}></i>
						{osFamilyLabel(item.os) !== "未知系统" ? osFamilyLabel(item.os) : item.os}
					</span>
				{/each}
				<span class="ml-auto tabular-nums">
					最大值 {historyMetric.includes(".used") ? historyParsed.yMax.toFixed(0) : historyParsed.yMax.toFixed(0)}
				</span>
			</div>
			<div class="mt-2">
				<TimeChart
					series={historyParsed.series.map((s) => s.chartSeries)}
					from={historyParsed.from}
					to={historyParsed.to}
					yMax={historyParsed.yMax}
					height={96}
					maxGap={HISTORY_MAX_GAP}
					label="跨系统持久化指标曲线"
				/>
			</div>
		{/if}
	</div>
</Panel>