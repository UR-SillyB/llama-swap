<script lang="ts">
	import { Activity, ArrowRight, Cpu, PowerOff, Thermometer, Zap } from "@lucide/svelte";
	import * as DropdownMenu from "$lib/components/ui/dropdown-menu/index.js";
	import { cn } from "$lib/utils.js";
	import { ConfirmDialog, StateDot, StatusBadge } from "../kit/index.js";
	import { createResource } from "$lib/resource.js";
	import { formatGiB, selectComputeSnapshotGpus } from "$lib/gpuFilter.js";
	import { onRevision } from "$lib/sseRefresh.js";
	import type { PerformanceSnapshot } from "$lib/types.js";
	import {
		fetchPerformanceSnapshot,
		getAlerts,
		inferencePaused,
		models,
		opsEventRevision,
		unloadAllModels,
		unloadSingleModel,
	} from "../../stores/api.js";
	import { connectionState } from "../../stores/theme.js";
	import { toast } from "../../stores/toast.js";

	const SNAPSHOT_POLL_MS = 5_000;
	const ALERTS_POLL_MS = 30_000;

	const snapshotRes = createResource<PerformanceSnapshot | null>(
		"shell:gpu-snapshot",
		() => fetchPerformanceSnapshot(),
		{ pollMs: SNAPSHOT_POLL_MS, pauseWhenHidden: true },
	);
	const alertsRes = createResource("shell:gpu-alerts", () => getAlerts(), {
		pollMs: ALERTS_POLL_MS,
		pauseWhenHidden: true,
	});

	let menuOpen = $state(false);
	let releaseOpen = $state(false);
	let releasing = $state(false);
	let unloadingIds = $state<string[]>([]);

	const runningModels = $derived($models.filter((model) => !model.peerID && model.state === "ready"));
	const activeAlerts = $derived(($alertsRes.data?.rules ?? []).filter((rule) => rule.active));

	const gpuSummary = $derived.by(() => {
		const selected = selectComputeSnapshotGpus($snapshotRes.data);
		return selected ?? {
			used: undefined as number | undefined,
			total: undefined as number | undefined,
			memPercent: undefined as number | undefined,
			util: undefined as number | undefined,
			temp: undefined as number | undefined,
			power: undefined as number | undefined,
			count: 0,
			label: "GPU",
		};
	});

	const status = $derived.by(() => {
		if ($connectionState === "disconnected") return { tone: "destructive" as const, label: "连接断开" };
		if ($inferencePaused) return { tone: "warning" as const, label: "推理已暂停" };
		if (gpuSummary.used !== undefined && gpuSummary.total !== undefined) {
			return {
				tone: runningModels.length > 0 ? ("success" as const) : ("neutral" as const),
				label: `${formatGiB(gpuSummary.used)} / ${formatGiB(gpuSummary.total)} GiB · ${runningModels.length} 运行中`,
			};
		}
		if ($snapshotRes.data?.enabled) {
			return { tone: "neutral" as const, label: runningModels.length > 0 ? `${runningModels.length} 运行中` : "GPU 空闲" };
		}
		return { tone: "neutral" as const, label: "GPU 遥测不可用" };
	});

	const memPercent = $derived(gpuSummary.memPercent ?? 0);

	// The trigger turns amber when inference is paused or VRAM runs hot, and
	// destructive when the server connection is down.
	const triggerTone = $derived.by(() => {
		if ($connectionState === "disconnected") return "border-destructive/50 bg-destructive/10 text-destructive-fg";
		if ($inferencePaused || memPercent >= 80) return "border-warning/50 bg-warning/10 text-warning-fg";
		return "border-border bg-card hover:border-primary/60";
	});

	const barTone = $derived(memPercent >= 80 ? "bg-warning" : "bg-primary");

	function metricText(value: number | undefined, digits = 0, unit = ""): string {
		return value === undefined ? "—" : `${value.toFixed(digits)}${unit}`;
	}

	function modelMeta(lastTps: number | undefined, ttl: number | undefined): string {
		const tps = lastTps === undefined ? "—" : `${lastTps.toFixed(1)} tok/s`;
		return ttl ? `${tps} · TTL ${ttl}s` : tps;
	}

	async function unloadModel(id: string): Promise<void> {
		if (unloadingIds.includes(id)) return;
		unloadingIds = [...unloadingIds, id];
		try {
			await unloadSingleModel(id);
			toast.success(`已卸载模型 ${id}`);
		} catch (error) {
			toast.error(`卸载模型 ${id} 失败：${error instanceof Error ? error.message : String(error)}`);
		} finally {
			unloadingIds = unloadingIds.filter((current) => current !== id);
		}
	}

	async function releaseAll(): Promise<void> {
		if (releasing) return;
		releasing = true;
		try {
			await unloadAllModels();
			toast.success("已卸载全部模型");
		} catch (error) {
			toast.error(`卸载全部模型失败：${error instanceof Error ? error.message : String(error)}`);
		} finally {
			releasing = false;
		}
	}

	$effect(() => {
		return onRevision(opsEventRevision, () => {
			void alertsRes.refresh(true);
		}, { throttleMs: 5_000 });
	});
</script>

<DropdownMenu.Root bind:open={menuOpen}>
	<DropdownMenu.Trigger>
		{#snippet child({ props })}
			<button
				{...props}
				type="button"
				class={cn(
					"focus-visible:ring-ring/50 inline-flex h-8 max-w-[13rem] shrink-0 items-center gap-2 rounded-full border px-3 text-xs font-medium tabular-nums shadow-2xs outline-none transition-colors duration-150 focus-visible:ring-2",
					triggerTone,
				)}
				aria-label={`GPU 资源：${status.label}`}
			>
				<StateDot tone={status.tone} pulse={$connectionState === "connecting"} />
				<span class="truncate">{status.label}</span>
			</button>
		{/snippet}
	</DropdownMenu.Trigger>
	<DropdownMenu.Content
		align="end"
		class="border-border-strong bg-popover w-[min(23rem,calc(100vw-1.5rem))] rounded-xl border p-4 shadow-lg"
	>
		<div class="flex items-center justify-between gap-2">
			<div class="flex items-center gap-2">
				<Cpu class="text-muted-foreground size-4" aria-hidden="true" />
				<span class="text-sm font-semibold">全机实时算力与实例</span>
			</div>
			<StatusBadge tone={status.tone} size="sm">{status.label}</StatusBadge>
		</div>

		<div class="mt-3.5">
			<div class="text-muted-foreground mb-1.5 flex items-center justify-between text-xs">
				<span>{gpuSummary.label} 显存</span>
				<span class="tabular-nums">
					{gpuSummary.used === undefined || gpuSummary.total === undefined
						? "暂无读数"
						: `${formatGiB(gpuSummary.used)} / ${formatGiB(gpuSummary.total)} GiB · ${memPercent.toFixed(1)}%`}
				</span>
			</div>
			<div class="bg-muted h-1.5 overflow-hidden rounded-full">
				<div class={cn("h-full rounded-full transition-[width] duration-300", barTone)} style:width={`${memPercent}%`}></div>
			</div>
		</div>

		<div class="mt-3.5 grid grid-cols-3 gap-2 text-xs">
			<div class="bg-surface-sunken border-border/60 rounded-lg border p-2.5">
				<div class="text-muted-foreground flex items-center gap-1"><Thermometer class="size-3" />温度</div>
				<div class="mt-0.5 font-medium tabular-nums">{metricText(gpuSummary.temp, 0, "°C")}</div>
			</div>
			<div class="bg-surface-sunken border-border/60 rounded-lg border p-2.5">
				<div class="text-muted-foreground flex items-center gap-1"><Zap class="size-3" />功耗</div>
				<div class="mt-0.5 font-medium tabular-nums">{metricText(gpuSummary.power, 0, " W")}</div>
			</div>
			<div class="bg-surface-sunken border-border/60 rounded-lg border p-2.5">
				<div class="text-muted-foreground flex items-center gap-1"><Activity class="size-3" />利用率</div>
				<div class="mt-0.5 font-medium tabular-nums">{metricText(gpuSummary.util, 0, "%")}</div>
			</div>
		</div>

		<div class="mt-3.5">
			<div class="text-muted-foreground mb-1.5 text-xs font-medium">运行中的模型</div>
			{#if runningModels.length === 0}
				<p class="text-muted-foreground rounded-lg border border-dashed px-2 py-3 text-center text-xs">
					当前没有已就绪的本地模型
				</p>
			{:else}
				<ul class="max-h-36 space-y-0.5 overflow-y-auto">
					{#each runningModels as model (model.id)}
						<li class="hover:bg-accent/60 flex items-center gap-2 rounded-lg px-1.5 py-1 transition-colors">
							<StateDot tone="success" />
							<a
								href={`#/models/${encodeURIComponent(model.id)}`}
								class="text-link min-w-0 flex-1 truncate font-mono text-xs hover:underline"
								onclick={() => (menuOpen = false)}
							>
								{model.id}
							</a>
							<span class="text-subtle-foreground shrink-0 text-[11px] tabular-nums">
								{modelMeta(model.last_tps, model.ttl)}
							</span>
							<button
								type="button"
								class="border-border text-muted-foreground hover:border-destructive/50 hover:bg-destructive/12 hover:text-destructive-fg focus-visible:ring-ring/50 shrink-0 rounded-full border px-2 py-0.5 text-[11px] font-medium outline-none transition-colors focus-visible:ring-2 disabled:pointer-events-none disabled:opacity-50"
								title={`卸载模型 ${model.id}`}
								disabled={unloadingIds.includes(model.id)}
								onclick={() => void unloadModel(model.id)}
							>
								卸载
							</button>
						</li>
					{/each}
				</ul>
			{/if}
		</div>

		{#if activeAlerts.length > 0}
			<div class="mt-3.5">
				<div class="text-muted-foreground mb-1.5 text-xs font-medium">活跃告警</div>
				<ul class="space-y-1">
					{#each activeAlerts as rule (rule.name)}
						<li class="border-destructive/25 bg-destructive/12 text-destructive-fg rounded-lg border px-2.5 py-2 text-xs">
							<div class="font-medium">{rule.name}</div>
							{#if rule.message}<div class="mt-0.5 opacity-80">{rule.message}</div>{/if}
						</li>
					{/each}
				</ul>
			</div>
		{/if}

		<div class="border-border mt-3.5 flex items-center justify-between gap-2 border-t pt-3">
			<button
				type="button"
				class="text-destructive-fg hover:bg-destructive/12 focus-visible:ring-ring/50 inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium outline-none transition-colors focus-visible:ring-2 disabled:pointer-events-none disabled:opacity-50"
				disabled={runningModels.length === 0 || releasing}
				onclick={() => {
					menuOpen = false;
					releaseOpen = true;
				}}
			>
				<PowerOff class="size-3.5" aria-hidden="true" />
				释放全部模型
			</button>
			<a
				href="#/monitor"
				class="bg-primary hover:bg-primary-hover focus-visible:ring-ring/50 text-primary-foreground inline-flex h-8 shrink-0 items-center gap-1 rounded-lg px-2.5 text-xs font-medium outline-none transition-colors focus-visible:ring-2"
				onclick={() => (menuOpen = false)}
			>
				打开算力监控
				<ArrowRight class="size-3.5" aria-hidden="true" />
			</a>
		</div>
	</DropdownMenu.Content>
</DropdownMenu.Root>

<ConfirmDialog
	bind:open={releaseOpen}
	title={`释放全部 ${runningModels.length} 个运行中的模型？`}
	description="全部本地模型将从显存中卸载，再次调用时需要重新加载。"
	confirmLabel="释放全部模型"
	tone="destructive"
	loading={releasing}
	onconfirm={releaseAll}
/>