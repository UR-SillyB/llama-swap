<script lang="ts">
	import { link } from "svelte-spa-router";
	import { LoaderCircle } from "@lucide/svelte";
	import { EmptyState, ErrorState, Panel, StatusBadge } from "../kit/index.js";
	import RelativeTime from "../shell/RelativeTime.svelte";
	import { createResource } from "$lib/resource.js";
	import { onRevision } from "$lib/sseRefresh.js";
	import { getAlerts, getOpsEventsHistory, opsEventRevision } from "../../stores/api.js";
	import { opsEventTypeLabel } from "$lib/localize.js";
	import type { AlertsResponse, OpsEvent } from "$lib/types.js";

	const FALLBACK_POLL_MS = 60_000;

	const alertsRes = createResource<AlertsResponse>("monitor:alerts", () => getAlerts(), {
		pollMs: FALLBACK_POLL_MS,
	});
	const eventsRes = createResource<OpsEvent[]>("monitor:events", () => getOpsEventsHistory(30), {
		pollMs: FALLBACK_POLL_MS,
	});

	const alertsInfo = $derived($alertsRes.data);
	const opsEvents = $derived($eventsRes.data ?? []);

	$effect(() => {
		return onRevision(
			opsEventRevision,
			() => {
				void alertsRes.refresh(true);
				void eventsRes.refresh(true);
			},
			{ throttleMs: 5_000 },
		);
	});
</script>

<Panel title="告警与事件" description="规则告警、模型生命周期与运维事件。">
	{#snippet actions()}
		{#if $alertsRes.refreshing || $eventsRes.refreshing}
			<LoaderCircle class="text-muted-foreground size-3.5 animate-spin" aria-hidden="true" />
		{/if}
	{/snippet}

	<div class="text-muted-foreground mb-3 text-xs tabular-nums">
		{#if alertsInfo}
			5 分钟错误率
			<span class={alertsInfo.err_rate_5m > 0 ? "text-warning-fg font-semibold" : "text-foreground"}>
				{alertsInfo.err_rate_5m.toFixed(1)}%
			</span>
			· 触发 {alertsInfo.active_count} / 共 {alertsInfo.rules.length} 条规则
		{:else if $alertsRes.error}
			告警状态不可用
		{/if}
	</div>

	{#if alertsInfo && alertsInfo.rules.length > 0}
		<div class="mb-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
			{#each alertsInfo.rules as rule (rule.name)}
				<div class={["rounded-lg border p-2 text-xs", rule.active ? "border-destructive/30 bg-destructive/10" : "bg-muted/40 border-transparent"]}>
					<div class="flex items-center justify-between gap-2">
						<span class="font-medium">{rule.name}</span>
						<StatusBadge tone={rule.active ? "destructive" : "neutral"} size="sm">
							{rule.active ? "告警中" : "正常"}
						</StatusBadge>
					</div>
					<div class="text-muted-foreground mt-1 tabular-nums">
						{rule.metric} {rule.op} {rule.threshold} ({rule.for_seconds}s)
						{#if rule.value !== undefined} · 当前 {rule.value.toFixed(1)}{/if}
					</div>
				</div>
			{/each}
		</div>
	{:else if alertsInfo && !alertsInfo.enabled}
		<p class="text-muted-foreground mb-3 text-xs">告警功能未启用。</p>
	{/if}

	{#if $eventsRes.error && opsEvents.length === 0}
		<ErrorState message={$eventsRes.error.message} onretry={() => void eventsRes.refresh(true)} />
	{:else if opsEvents.length === 0}
		<EmptyState title="暂无运维事件记录" description="模型加载、卸载与告警事件会显示在这里。" class="py-6" />
	{:else}
		<div class="border-border/70 max-h-72 divide-y overflow-y-auto rounded-xl border text-xs">
			{#each opsEvents as ev (ev.id || `${ev.timestamp}-${ev.event_type}-${ev.model}`)}
				<div class="flex flex-wrap items-center gap-2 px-3 py-2">
					<RelativeTime ts={ev.timestamp} class="text-subtle-foreground font-mono tabular-nums" />
					<StatusBadge
						tone={ev.severity === "error" ? "destructive" : ev.severity === "warn" ? "warning" : "neutral"}
						size="sm"
					>
						{opsEventTypeLabel(ev.event_type)}
					</StatusBadge>
					{#if ev.model}
						<a
							href={`/models/${encodeURIComponent(ev.model)}`}
							use:link
							class="text-link font-medium hover:underline"
							title="查看模型 {ev.model}"
						>
							{ev.model}
						</a>
					{/if}
					<span
						class={[
							"min-w-0 flex-1 truncate",
							ev.severity === "error" ? "text-destructive-fg" : ev.severity === "warn" ? "text-warning-fg" : "text-muted-foreground",
						].join(" ")}
					>
						{ev.detail}
					</span>
					<a href="#/logs" class="text-link shrink-0 hover:underline">查看日志</a>
				</div>
			{/each}
		</div>
	{/if}
</Panel>