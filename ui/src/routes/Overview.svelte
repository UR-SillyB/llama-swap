<script lang="ts">
	import { untrack } from "svelte";
	import { link } from "svelte-spa-router";
	import {
		Activity,
		ArrowRight,
		Boxes,
		Cpu,
		Gauge,
		MemoryStick,
		Pause,
		Play,
		PowerOff,
		Zap,
	} from "@lucide/svelte";
	import { Button } from "$lib/components/ui/button/index.js";
	import OverviewKpiCard from "../components/OverviewKpiCard.svelte";
	import ModelLoadButton from "../components/ModelLoadButton.svelte";
	import RelativeTime from "../components/shell/RelativeTime.svelte";
	import {
		ConfirmDialog,
		EmptyState,
		InlineAlert,
		PageContainer,
		PageHeader,
		Panel,
		SkeletonRows,
		StateDot,
		StatusBadge,
	} from "../components/kit/index.js";
	import {
		activityRevision,
		cancelInflightRequest,
		fetchEnvironment,
		fetchPerformanceSnapshot,
		getActivity,
		getActivityInspect,
		getActivityStats,
		getAlerts,
		inferencePaused,
		inflightRequestEntries,
		models,
		pauseInference,
		resumeInference,
		unloadAllModels,
	} from "../stores/api.js";
	import { connectionState } from "../stores/theme.js";
	import { now1s } from "../stores/clock.js";
	import { showUnlistedModels } from "../stores/modelDisplay.js";
	import { toast } from "../stores/toast.js";
	import { createResource } from "../lib/resource.js";
	import { onRevision } from "../lib/sseRefresh.js";
	import { formatBytes, liveElapsedMs } from "../lib/inflight.js";
	import { pauseInferenceConfirm, resumeInferenceConfirm, unloadAllConfirm } from "../lib/inference.js";
	import { formatDuration, formatTokenCount } from "../lib/format.js";
	import {
		extractSystemTelemetry,
		formatGiB,
		selectComputeEnvGpus,
		selectComputeSnapshotGpus,
	} from "../lib/gpuFilter.js";
	import { httpStatusTone, modelStatus } from "../lib/status.js";
	import type {
		ActivityInspectReport,
		ActivityPage,
		ActivityStatsData,
		AlertsResponse,
		EnvironmentResponse,
		InflightRequestEntry,
		Model,
		PerformanceSnapshot,
	} from "../lib/types.js";

	const POLL_MS = 5_000;
	const ENV_POLL_MS = 15_000;
	const ALERTS_POLL_MS = 30_000;

	const snapshotRes = createResource<PerformanceSnapshot | null>(
		"overview:snapshot",
		() => fetchPerformanceSnapshot(),
		{ pollMs: POLL_MS },
	);
	const envRes = createResource<EnvironmentResponse | null>(
		"overview:environment",
		() => fetchEnvironment(),
		{ pollMs: ENV_POLL_MS },
	);
	const statsRes = createResource<ActivityStatsData>(
		"overview:stats",
		() => getActivityStats(),
		{ pollMs: POLL_MS },
	);
	const inspectRes = createResource<ActivityInspectReport>(
		"overview:inspect",
		() => getActivityInspect(),
		{ pollMs: ENV_POLL_MS },
	);
	const activityRes = createResource<ActivityPage>(
		"overview:activity",
		() => getActivity({ limit: 30, sort: "id", order: "desc" }),
		{ pollMs: POLL_MS },
	);
	const alertsRes = createResource<AlertsResponse>(
		"overview:alerts",
		() => getAlerts(),
		{ pollMs: ALERTS_POLL_MS },
	);

	let pauseDialogOpen = $state(false);
	let unloadDialogOpen = $state(false);
	let togglingPause = $state(false);
	let unloadingAll = $state(false);
	let cancelingIds = $state<string[]>([]);

	const recentActivity = $derived($activityRes.data?.data ?? []);
	const latestCompleted = $derived(recentActivity.slice(0, 8));

	const speedSamples = $derived(
		recentActivity
			.filter((entry) => entry.tokens.tokens_per_second > 0)
			.reverse(),
	);
	const ttftSamples = $derived(
		recentActivity
			.filter((entry) => typeof entry.ttft_ms === "number" && entry.ttft_ms >= 0)
			.map((entry) => entry.ttft_ms as number),
	);

	const currentSpeed = $derived.by(() => {
		const stats = $statsRes.data;
		const windowSpeed = stats?.window_tokens_per_second;
		const latest = speedSamples[speedSamples.length - 1]?.tokens.tokens_per_second;
		return (windowSpeed !== undefined && windowSpeed > 0 ? windowSpeed : undefined) ?? latest ?? stats?.avg_tokens_per_second ?? 0;
	});
	const peakSpeed = $derived.by(() => {
		const values = speedSamples.map((entry) => entry.tokens.tokens_per_second);
		return values.length ? Math.max(...values) : 0;
	});
	const avgTtft = $derived($statsRes.data?.avg_ttft_ms ?? percentile(ttftSamples, 0.5));
	const p50Ttft = $derived($statsRes.data?.p50_ttft_ms ?? percentile(ttftSamples, 0.5));
	const p95Ttft = $derived($statsRes.data?.p95_ttft_ms ?? percentile(ttftSamples, 0.95));
	const errorRate = $derived($alertsRes.data?.err_rate_5m ?? 0);

	const gpuTelemetry = $derived.by(
		() => selectComputeSnapshotGpus($snapshotRes.data) ?? selectComputeEnvGpus($envRes.data),
	);

	const systemTelemetry = $derived.by(() => extractSystemTelemetry($snapshotRes.data, $envRes.data));

	const usage = $derived.by(() => {
		const stats = $statsRes.data;
		const total = stats?.total_requests ?? 0;
		const error = stats?.error_requests ?? 0;
		const success = stats?.success_requests ?? Math.max(0, total - error);
		const input = stats?.total_input_tokens ?? 0;
		const output = stats?.total_output_tokens ?? 0;
		const cache = stats?.total_cache_tokens ?? 0;
		return {
			total,
			success,
			error,
			input,
			output,
			cache,
			totalTokens: input + output,
			successRate: total > 0 ? (success / total) * 100 : undefined,
			cacheRate: (cache / Math.max(1, input)) * 100,
		};
	});

	const modelUsage = $derived.by(() => {
		const summaries = $inspectRes.data?.model_summaries ?? [];
		const rows = summaries.map((summary) => ({
			summary,
			tokenTotal: Math.max(0, summary.total_input_tokens) + Math.max(0, summary.total_output_tokens),
		}));
		const grandTotal = rows.reduce((sum, row) => sum + row.tokenTotal, 0);
		const top = rows
			.sort(
				(a, b) =>
					b.tokenTotal - a.tokenTotal ||
					b.summary.requests - a.summary.requests ||
					a.summary.model.localeCompare(b.summary.model, undefined, { numeric: true }),
			)
			.slice(0, 6);
		return { top, grandTotal };
	});

	const localModels = $derived(
		$models.filter((model) => !model.peerID && ($showUnlistedModels || !model.unlisted)),
	);
	const runningModels = $derived(localModels.filter((model) => model.state === "ready"));
	const quickModels = $derived.by(() => {
		const rank = (model: Model) =>
			model.state === "ready" ? 0 : model.state === "starting" ? 1 : model.state === "stopping" ? 2 : 3;
		return [...localModels]
			.sort((a, b) => rank(a) - rank(b) || a.id.localeCompare(b.id, undefined, { numeric: true }))
			.slice(0, 6);
	});

	// Speed trend chart geometry: fixed 420x148 viewBox, plot inset so the
	// endpoint dot never clips at the edges.
	const CHART_W = 420;
	const CHART_H = 148;
	const CHART_INSET = 6;
	const CHART_TOP = 10;
	const CHART_BOTTOM = CHART_H - 8;

	const chart = $derived.by(() => {
		const values = speedSamples.slice(-40).map((entry) => entry.tokens.tokens_per_second);
		if (values.length < 2) return null;
		const left = CHART_INSET;
		const right = CHART_W - CHART_INSET;
		const max = Math.max(...values, 1) * 1.15;
		const points = values.map((value, index) => ({
			x: left + (index / (values.length - 1)) * (right - left),
			y: CHART_BOTTOM - (value / max) * (CHART_BOTTOM - CHART_TOP),
		}));
		// Catmull-Rom smoothing through the samples for a calm, crisp curve.
		let line = `M ${points[0].x.toFixed(2)} ${points[0].y.toFixed(2)}`;
		for (let i = 0; i < points.length - 1; i++) {
			const p0 = points[i - 1] ?? points[i];
			const p1 = points[i];
			const p2 = points[i + 1];
			const p3 = points[i + 2] ?? p2;
			const c1x = p1.x + (p2.x - p0.x) / 6;
			const c1y = p1.y + (p2.y - p0.y) / 6;
			const c2x = p2.x - (p3.x - p1.x) / 6;
			const c2y = p2.y - (p3.y - p1.y) / 6;
			line += ` C ${c1x.toFixed(2)} ${c1y.toFixed(2)}, ${c2x.toFixed(2)} ${c2y.toFixed(2)}, ${p2.x.toFixed(2)} ${p2.y.toFixed(2)}`;
		}
		const area = `${line} L ${right},${CHART_BOTTOM} L ${left},${CHART_BOTTOM} Z`;
		const gridFractions = [0.25, 0.5, 0.75];
		return {
			line,
			area,
			last: points[points.length - 1],
			gridYs: gridFractions.map(
				(fraction) => CHART_TOP + fraction * (CHART_BOTTOM - CHART_TOP),
			),
			baseline: CHART_BOTTOM,
		};
	});

	function percentile(values: number[], p: number): number | undefined {
		if (values.length === 0) return undefined;
		const sorted = [...values].sort((a, b) => a - b);
		const index = Math.min(sorted.length - 1, Math.max(0, Math.round((sorted.length - 1) * p)));
		return sorted[index];
	}

	function formatPercent(value: number | undefined, digits = 0): string {
		return value === undefined ? "—" : `${value.toFixed(digits)}%`;
	}

	// Compact token counts: 1.42M / 86.4K / 4,210.
	function formatCompact(value: number): string {
		if (!Number.isFinite(value)) return "—";
		const abs = Math.abs(value);
		if (abs >= 1_000_000) return `${(value / 1_000_000).toFixed(2)}M`;
		if (abs >= 10_000) return `${(value / 1_000).toFixed(1)}K`;
		return Math.round(value).toLocaleString();
	}

	function formatElapsed(request: InflightRequestEntry): string {
		void $now1s;
		return `${(liveElapsedMs(request.elapsed_ms, request.client_received_at_ms, performance.now()) / 1000).toFixed(1)}s`;
	}

	function errorMessage(error: unknown): string {
		return error instanceof Error ? error.message : String(error);
	}

	async function confirmTogglePause(): Promise<void> {
		if (togglingPause) return;
		togglingPause = true;
		try {
			if ($inferencePaused) {
				await resumeInference();
				toast.success("已恢复推理");
			} else {
				await pauseInference();
				toast.success("已暂停推理并卸载本地模型");
			}
		} catch (error) {
			toast.error(`切换推理状态失败：${errorMessage(error)}`);
		} finally {
			togglingPause = false;
		}
	}

	async function confirmUnloadAll(): Promise<void> {
		if (unloadingAll) return;
		unloadingAll = true;
		try {
			await unloadAllModels();
			toast.success(`已卸载 ${runningModels.length} 个运行中的模型`);
		} catch (error) {
			toast.error(`卸载全部模型失败：${errorMessage(error)}`);
		} finally {
			unloadingAll = false;
		}
	}

	async function cancelInflight(id: string): Promise<void> {
		if (cancelingIds.includes(id)) return;
		cancelingIds = [...cancelingIds, id];
		try {
			await cancelInflightRequest(id);
			toast.success("已中止请求");
		} catch (error) {
			toast.error(`中止请求失败：${errorMessage(error)}`);
		} finally {
			cancelingIds = cancelingIds.filter((current) => current !== id);
		}
	}

	$effect(() => {
		return onRevision(activityRevision, () => {
			void statsRes.refresh(true);
			void inspectRes.refresh(true);
			void activityRes.refresh(true);
		}, { throttleMs: 2_000 });
	});

	// Keep the first paint stable when the event stream is still connecting.
	$effect(() => {
		const connected = $connectionState === "connected";
		untrack(() => {
			if (connected) {
				void statsRes.refresh(true);
				void inspectRes.refresh(true);
				void activityRes.refresh(true);
			}
		});
	});
</script>

<PageContainer layout="dashboard">
	<PageHeader
		title="运行总览"
		description="一屏掌控性能指标、Token 用量、模型调度、实时速度与活跃请求"
		icon={Gauge}
	>
		{#snippet meta()}
			{#if $inferencePaused}
				<StatusBadge tone="warning" size="sm" dot>推理已暂停</StatusBadge>
			{/if}
			{#if $connectionState === "connected"}
				<StatusBadge tone="success" size="sm" dot>实时同步</StatusBadge>
			{:else}
				<StatusBadge tone="neutral" size="sm" dot>离线</StatusBadge>
			{/if}
		{/snippet}
		{#snippet actions()}
			<Button variant="outline" size="sm" onclick={() => (pauseDialogOpen = true)} disabled={togglingPause}>
				{#if $inferencePaused}<Play class="size-4" />{:else}<Pause class="size-4" />{/if}
				{$inferencePaused ? "恢复推理" : "暂停推理"}
			</Button>
			<Button
				variant="outline"
				size="sm"
				onclick={() => (unloadDialogOpen = true)}
				disabled={runningModels.length === 0 || unloadingAll}
			>
				<PowerOff class="size-4" />
				释放全部
			</Button>
		{/snippet}
	</PageHeader>

	{#if $statsRes.error && !$statsRes.data}
		<InlineAlert tone="destructive" title="加载运行指标失败" description={$statsRes.error.message} />
	{/if}

	<section class="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4" aria-label="核心性能指标">
		<OverviewKpiCard
			label={gpuTelemetry ? `${gpuTelemetry.label} · 显存` : "独立显存"}
			value={gpuTelemetry
				? `${formatGiB(gpuTelemetry.used)} / ${formatGiB(gpuTelemetry.total)}`
				: "—"}
			unit={gpuTelemetry ? "GiB" : undefined}
			hint={gpuTelemetry
				? `显存 ${formatPercent(gpuTelemetry.memPercent, 1)} · 负载 ${formatPercent(gpuTelemetry.util)} · ${gpuTelemetry.temp === undefined ? "—" : `${gpuTelemetry.temp.toFixed(0)}°C`} · ${gpuTelemetry.power === undefined ? "—" : `${gpuTelemetry.power.toFixed(0)}W`}`
				: "未检测到独立计算显卡"}
			href="/monitor"
			icon={Cpu}
			percent={gpuTelemetry?.memPercent}
			tone={gpuTelemetry?.memPercent !== undefined && gpuTelemetry.memPercent >= 85
				? "warning"
				: "default"}
		/>
		<OverviewKpiCard
			label="系统内存"
			value={systemTelemetry.total !== undefined
				? `${formatGiB(systemTelemetry.used)} / ${formatGiB(systemTelemetry.total)}`
				: "—"}
			unit={systemTelemetry.total !== undefined ? "GiB" : undefined}
			hint={`内存 ${formatPercent(systemTelemetry.memPercent, 1)} · CPU ${formatPercent(systemTelemetry.cpu, 1)}${systemTelemetry.load1m === undefined ? "" : ` · 负载 ${systemTelemetry.load1m.toFixed(2)}`}`}
			href="/monitor"
			icon={MemoryStick}
			percent={systemTelemetry.memPercent}
			tone={systemTelemetry.memPercent !== undefined && systemTelemetry.memPercent >= 85
				? "warning"
				: "default"}
		/>
		<OverviewKpiCard
			label="实时生成速度"
			value={currentSpeed.toFixed(1)}
			unit="tok/s"
			hint={`平均 TTFT ${avgTtft === undefined ? "—" : formatDuration(Math.round(avgTtft))} · 峰值 ${peakSpeed.toFixed(1)} tok/s`}
			href="/activity"
			icon={Zap}
			valueAccent
		/>
		<OverviewKpiCard
			label="实时活跃请求"
			value={String($inflightRequestEntries.length)}
			unit="进行中"
			hint={`近 5 分钟错误率 ${errorRate.toFixed(1)}% · 共 ${usage.total.toLocaleString()} 条请求`}
			href="/activity"
			icon={Activity}
			tone={$inflightRequestEntries.length > 0 ? "success" : "default"}
		/>
	</section>

	<Panel
		title="累计用量与模型消耗"
		description="Token 吞吐总量、缓存命中率与各模型消耗占比"
	>
		{#snippet actions()}
			<a href="/activity" use:link class="text-link inline-flex items-center gap-1 text-xs hover:underline">
				查看完整活动与导出 <ArrowRight class="size-3.5" />
			</a>
		{/snippet}

		<div class="grid grid-cols-2 gap-3 lg:grid-cols-4">
			<div class="rounded-xl border border-border bg-surface-sunken/70 p-3.5">
				<div class="text-muted-foreground text-xs font-medium">总请求量</div>
				<div class="mt-1 text-xl font-semibold tabular-nums">{usage.total.toLocaleString()}</div>
				<div class="text-subtle-foreground mt-1 truncate text-xs tabular-nums" title={`成功 ${usage.success} · 失败 ${usage.error}`}>
					成功 {usage.success.toLocaleString()} · 失败 {usage.error.toLocaleString()}{usage.successRate === undefined ? "" : ` · 成功率 ${usage.successRate.toFixed(1)}%`}
				</div>
			</div>
			<div class="rounded-xl border border-border bg-surface-sunken/70 p-3.5">
				<div class="text-muted-foreground text-xs font-medium">总 Token 用量</div>
				<div class="mt-1 text-xl font-semibold tabular-nums">{formatCompact(usage.totalTokens)}</div>
				<div class="text-subtle-foreground mt-1 truncate text-xs tabular-nums" title={`输入 ${usage.input} · 输出 ${usage.output}`}>
					输入 {formatCompact(usage.input)} · 输出 {formatCompact(usage.output)}
				</div>
			</div>
			<div class="rounded-xl border border-border bg-surface-sunken/70 p-3.5">
				<div class="text-muted-foreground text-xs font-medium">输出与缓存命中</div>
				<div class="mt-1 text-xl font-semibold tabular-nums">{formatCompact(usage.output)}</div>
				<div class="text-subtle-foreground mt-1 truncate text-xs tabular-nums" title={`缓存命中 ${usage.cache}`}>
					缓存命中 {formatCompact(usage.cache)} ({usage.cacheRate.toFixed(1)}%)
				</div>
			</div>
			<div class="rounded-xl border border-border bg-surface-sunken/70 p-3.5">
				<div class="text-muted-foreground text-xs font-medium">加权平均速率</div>
				<div class="mt-1 text-xl font-semibold tabular-nums">
					{$statsRes.data?.avg_tokens_per_second === undefined ? "—" : $statsRes.data.avg_tokens_per_second.toFixed(1)}
					<span class="text-subtle-foreground text-xs font-normal">tok/s</span>
				</div>
				<div class="text-subtle-foreground mt-1 truncate text-xs tabular-nums">
					平均耗时 {$statsRes.data?.avg_duration_ms === undefined ? "—" : formatDuration($statsRes.data.avg_duration_ms)} · 提示词处理 {$statsRes.data?.avg_prompt_per_second === undefined ? "—" : $statsRes.data.avg_prompt_per_second.toFixed(1)} tok/s
				</div>
			</div>
		</div>

		{#if modelUsage.top.length > 0}
			<div class="mt-4 overflow-x-auto rounded-lg border border-border">
				<table class="w-full text-xs">
					<thead>
						<tr class="bg-surface-sunken/60 text-muted-foreground border-b border-border text-left">
							<th class="px-4 py-2 font-medium whitespace-nowrap">模型</th>
							<th class="px-3 py-2 text-right font-medium whitespace-nowrap">请求数</th>
							<th class="px-3 py-2 font-medium whitespace-nowrap">Token 用量（输入 / 输出）</th>
							<th class="px-3 py-2 text-right font-medium whitespace-nowrap">平均速度</th>
							<th class="px-4 py-2 text-right font-medium whitespace-nowrap">平均 TTFT</th>
						</tr>
					</thead>
					<tbody class="divide-y divide-border">
						{#each modelUsage.top as row (row.summary.model)}
							<tr class="hover:bg-accent/40 tabular-nums">
								<td class="max-w-[13rem] px-4 py-2 font-medium">
									<a
										href={`/models/${encodeURIComponent(row.summary.model)}`}
										use:link
										title={row.summary.model}
										class="text-link block truncate font-mono hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
									>{row.summary.model}</a>
								</td>
								<td class="px-3 py-2 text-right whitespace-nowrap">
									{row.summary.requests.toLocaleString()}
									{#if row.summary.error_count > 0}
										<span class="bg-destructive/12 text-destructive-fg ml-1.5 inline-flex items-center rounded px-1 py-px text-[11px] font-medium whitespace-nowrap">
											错 {row.summary.error_count}
										</span>
									{/if}
								</td>
								<td class="px-3 py-2">
									<div class="whitespace-nowrap">
										入 {formatCompact(row.summary.total_input_tokens)} / 出 {formatCompact(row.summary.total_output_tokens)}
									</div>
									<div class="bg-muted mt-1.5 h-1.5 w-full overflow-hidden rounded-full">
										<div
											class="bg-primary h-full rounded-full"
											style:width={`${(row.tokenTotal / Math.max(1, modelUsage.grandTotal)) * 100}%`}
										></div>
									</div>
								</td>
								<td class="px-3 py-2 text-right whitespace-nowrap">
									{row.summary.avg_tokens_per_second > 0 ? `${row.summary.avg_tokens_per_second.toFixed(1)} tok/s` : "—"}
								</td>
								<td class="px-4 py-2 text-right whitespace-nowrap">
									{row.summary.avg_ttft_ms > 0 ? formatDuration(Math.round(row.summary.avg_ttft_ms)) : "—"}
								</td>
							</tr>
						{/each}
					</tbody>
				</table>
			</div>
		{:else if $inspectRes.loading && !$inspectRes.data}
			<div class="text-muted-foreground px-4 py-8 text-center text-xs">正在加载模型消耗数据…</div>
		{:else}
			<div class="text-muted-foreground px-4 py-8 text-center text-xs">
				暂无模型消耗数据，请求进入后将按模型统计 Token 用量与占比。
			</div>
		{/if}
	</Panel>

	<section class="grid grid-cols-1 gap-4 xl:grid-cols-[1.35fr_1fr]">
		<Panel title="模型状态与快启停" description="本地模型优先显示运行中的条目。" flush>
			{#snippet actions()}
				<StatusBadge tone={runningModels.length ? "success" : "neutral"} size="sm" dot>
					{runningModels.length} / {localModels.length} 运行中
				</StatusBadge>
				<a href="/models" use:link class="text-link inline-flex items-center gap-1 text-xs hover:underline">
					全部模型与策略 <ArrowRight class="size-3.5" />
				</a>
			{/snippet}

			{#if localModels.length === 0}
				<EmptyState icon={Boxes} title="暂无本地模型" description="在配置文件中添加 models 后，这里会显示快启停入口。" />
			{:else}
				<div class="overflow-x-auto">
					<table class="w-full text-xs">
						<thead>
							<tr class="bg-surface-sunken/60 text-muted-foreground border-b border-border text-left">
								<th class="px-4 py-2 font-medium whitespace-nowrap">模型</th>
								<th class="px-3 py-2 font-medium whitespace-nowrap">状态</th>
								<th class="px-3 py-2 font-medium whitespace-nowrap">速度 / TTL</th>
								<th class="px-4 py-2 text-right font-medium whitespace-nowrap">操作</th>
							</tr>
						</thead>
						<tbody class="divide-y divide-border">
							{#each quickModels as model (model.id)}
								{@const status = modelStatus(model)}
								<tr class="hover:bg-accent/40">
									<td class="max-w-[14rem] px-4 py-2.5 font-medium">
										<a
											href={`/models/${encodeURIComponent(model.id)}`}
											use:link
											title={model.id}
											class="text-link block truncate font-mono hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
										>{model.id}</a>
									</td>
									<td class="px-3 py-2.5 whitespace-nowrap">
										<StatusBadge tone={status.tone} size="sm">{status.label}</StatusBadge>
									</td>
									<td class="px-3 py-2.5 text-muted-foreground tabular-nums whitespace-nowrap">
										{#if model.last_tps !== undefined || model.ttl !== undefined}
											{#if model.last_tps !== undefined}<span>{model.last_tps.toFixed(1)} tok/s</span>{/if}
											{#if model.ttl !== undefined}
												<span class="text-subtle-foreground">{model.last_tps !== undefined ? " · " : ""}TTL {model.ttl}s</span>
											{/if}
										{:else}
											—
										{/if}
									</td>
									<td class="px-4 py-2.5 text-right whitespace-nowrap">
										<ModelLoadButton {model} size="sm" />
									</td>
								</tr>
							{/each}
						</tbody>
					</table>
				</div>
			{/if}
		</Panel>

		<Panel title="实时速度趋势" description="最近完成请求的 Token 生成速度。">
			{#snippet actions()}
				<StatusBadge tone="brand" size="sm" class="tabular-nums">{currentSpeed.toFixed(1)} tok/s</StatusBadge>
				<a href="/activity" use:link class="text-link inline-flex items-center gap-1 text-xs hover:underline">
					速度分布 <ArrowRight class="size-3.5" />
				</a>
			{/snippet}

			{#if $activityRes.loading && speedSamples.length === 0}
				<SkeletonRows rows={4} />
			{:else if speedSamples.length < 2}
				<EmptyState title="暂无速度采样" description="产生流式请求后，这里会显示实时 tok/s 趋势。" />
			{:else}
				{#if chart}
					<svg
						viewBox="0 0 {CHART_W} {CHART_H}"
						class="aspect-[420/148] w-full"
						role="img"
						aria-label="最近请求生成速度趋势"
					>
						<defs>
							<linearGradient id="overview-speed-area" x1="0" y1="0" x2="0" y2="1">
								<stop offset="0%" style="stop-color: var(--primary); stop-opacity: 0.26;"></stop>
								<stop offset="100%" style="stop-color: var(--primary); stop-opacity: 0.02;"></stop>
							</linearGradient>
						</defs>
						{#each chart.gridYs as gridY (gridY)}
							<line x1={CHART_INSET} y1={gridY} x2={CHART_W - CHART_INSET} y2={gridY} stroke="var(--border)" stroke-width="1" stroke-dasharray="3 3"></line>
						{/each}
						<line x1={CHART_INSET} y1={chart.baseline} x2={CHART_W - CHART_INSET} y2={chart.baseline} stroke="var(--border)" stroke-width="1"></line>
						<path d={chart.area} fill="url(#overview-speed-area)"></path>
						<path d={chart.line} fill="none" stroke="var(--primary)" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"></path>
						<circle cx={chart.last.x} cy={chart.last.y} r="4.5" fill="var(--primary)" stroke="var(--card)" stroke-width="2"></circle>
					</svg>
				{/if}
				<div class="text-muted-foreground mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs tabular-nums">
					<span>峰值 <span class="text-foreground font-medium">{peakSpeed.toFixed(1)} tok/s</span></span>
					<span>P50 TTFT <span class="text-foreground font-medium">{p50Ttft === undefined ? "—" : formatDuration(Math.round(p50Ttft))}</span></span>
					<span>P95 TTFT <span class="text-foreground font-medium">{p95Ttft === undefined ? "—" : formatDuration(Math.round(p95Ttft))}</span></span>
				</div>
			{/if}
		</Panel>
	</section>

	<Panel title="实时请求流" description="进行中请求置顶，下面显示最近完成的请求。" flush>
		{#snippet actions()}
			<StatusBadge tone={$inflightRequestEntries.length ? "brand" : "neutral"} size="sm" class="tabular-nums">
				{$inflightRequestEntries.length} 个进行中
			</StatusBadge>
			<a href="/activity" use:link class="text-link inline-flex items-center gap-1 text-xs hover:underline">
				完整请求与诊断 <ArrowRight class="size-3.5" />
			</a>
		{/snippet}

		{#if $inflightRequestEntries.length === 0 && $activityRes.loading && latestCompleted.length === 0}
			<div class="p-4"><SkeletonRows rows={4} /></div>
		{:else if $inflightRequestEntries.length === 0 && latestCompleted.length === 0}
			<div class="p-4">
				<EmptyState title="暂无请求记录" description="经过 llama-swap 的请求会显示在这里。" />
			</div>
		{:else}
			<div class="overflow-x-auto">
				<table class="w-full text-xs">
					<thead>
						<tr class="bg-surface-sunken/60 text-muted-foreground border-b border-border text-left">
							<th class="px-4 py-2 font-medium whitespace-nowrap">状态 / 路径</th>
							<th class="px-3 py-2 font-medium whitespace-nowrap">模型</th>
							<th class="px-3 py-2 font-medium whitespace-nowrap">Token 用量</th>
							<th class="px-3 py-2 font-medium whitespace-nowrap">速度 / TTFT</th>
							<th class="px-4 py-2 text-right font-medium whitespace-nowrap">操作 / 时间</th>
						</tr>
					</thead>
					<tbody class="divide-y divide-border">
						{#each $inflightRequestEntries as request (request.id)}
							<tr class="hover:bg-accent/40">
								<td class="px-4 py-2.5">
									<div class="flex min-w-0 items-center gap-2">
										<StateDot tone="brand" pulse />
										<StatusBadge tone="brand" size="sm" class="shrink-0">进行中</StatusBadge>
										<span
											class="text-muted-foreground min-w-0 truncate font-mono"
											title={`${request.method} ${request.req_path}`}
										>{request.method} {request.req_path}</span>
									</div>
								</td>
								<td class="max-w-[11rem] px-3 py-2.5">
									<a
										href={`/models/${encodeURIComponent(request.model)}`}
										use:link
										class="text-link block truncate font-mono hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
									>{request.model}</a>
								</td>
								<td class="px-3 py-2.5 text-muted-foreground tabular-nums whitespace-nowrap">
									{formatElapsed(request)} · {formatBytes(request.resp_bytes)}
								</td>
								<td class="px-3 py-2.5 text-muted-foreground">—</td>
								<td class="px-4 py-2.5 text-right whitespace-nowrap">
									<Button
										variant="outline"
										size="sm"
										disabled={cancelingIds.includes(request.id)}
										onclick={() => void cancelInflight(request.id)}
									>
										中止
									</Button>
								</td>
							</tr>
						{/each}
						{#each latestCompleted as entry (entry.id)}
							<tr class="hover:bg-accent/40">
								<td class="px-4 py-2.5">
									<div class="flex min-w-0 items-center gap-2">
										<StatusBadge
											tone={httpStatusTone(entry.resp_status_code)}
											size="sm"
											class="shrink-0 font-mono tabular-nums"
										>
											HTTP {entry.resp_status_code}
										</StatusBadge>
										<span class="text-muted-foreground min-w-0 truncate font-mono" title={entry.req_path}>
											{entry.req_path}
										</span>
									</div>
								</td>
								<td class="max-w-[11rem] px-3 py-2.5">
									<a
										href={`/models/${encodeURIComponent(entry.model)}`}
										use:link
										class="text-link block truncate font-mono hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
									>{entry.model}</a>
								</td>
								<td class="px-3 py-2.5 tabular-nums whitespace-nowrap">
									入 {formatTokenCount(entry.tokens.input_tokens)} / 出 {formatTokenCount(entry.tokens.output_tokens)}
								</td>
								<td class="px-3 py-2.5 text-muted-foreground tabular-nums whitespace-nowrap">
									{entry.tokens.tokens_per_second > 0 ? `${entry.tokens.tokens_per_second.toFixed(1)} tok/s` : "—"}
									· TTFT {entry.ttft_ms === undefined ? "—" : formatDuration(Math.round(entry.ttft_ms))}
								</td>
								<td class="px-4 py-2.5 text-right whitespace-nowrap">
									<RelativeTime ts={entry.timestamp} class="text-subtle-foreground" />
								</td>
							</tr>
						{/each}
					</tbody>
				</table>
			</div>
		{/if}
	</Panel>

	<ConfirmDialog
		bind:open={pauseDialogOpen}
		title={$inferencePaused ? resumeInferenceConfirm.title : pauseInferenceConfirm.title}
		description={$inferencePaused ? resumeInferenceConfirm.description : pauseInferenceConfirm.description}
		confirmLabel={$inferencePaused ? resumeInferenceConfirm.confirmLabel : pauseInferenceConfirm.confirmLabel}
		loading={togglingPause}
		onconfirm={confirmTogglePause}
	/>
	<ConfirmDialog
		bind:open={unloadDialogOpen}
		title={unloadAllConfirm(runningModels.length).title}
		description={unloadAllConfirm(runningModels.length).description}
		confirmLabel={unloadAllConfirm(runningModels.length).confirmLabel}
		tone="destructive"
		loading={unloadingAll}
		onconfirm={confirmUnloadAll}
	/>
</PageContainer>