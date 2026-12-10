<script lang="ts">
	import { get } from "svelte/store";
	import { location as routerLocation } from "svelte-spa-router";
	import { Gauge } from "@lucide/svelte";
	import * as Tabs from "$lib/components/ui/tabs/index.js";
	import { PageContainer, PageHeader } from "../components/kit/index.js";
	import LiveTelemetry from "../components/monitor/LiveTelemetry.svelte";
	import HistoryTrends from "../components/monitor/HistoryTrends.svelte";
	import AlertsEvents from "../components/monitor/AlertsEvents.svelte";
	import Hardware from "./Hardware.svelte";
	import { readQueryValue, routeQuery, setQuery } from "../lib/urlState.js";

	const tabIds = ["live", "history", "alerts", "hardware"] as const;
	type MonitorTab = (typeof tabIds)[number];
	const tabItems: { id: MonitorTab; label: string }[] = [
		{ id: "live", label: "实时遥测" },
		{ id: "history", label: "历史趋势" },
		{ id: "alerts", label: "告警与事件" },
		{ id: "hardware", label: "硬件体检" },
	];

	function isTab(value: string | null): value is MonitorTab {
		return value !== null && (tabIds as readonly string[]).includes(value);
	}

	function aliasDefault(location: string): MonitorTab {
		return location === "/hardware" ? "hardware" : "live";
	}

	function initialTab(): MonitorTab {
		const fromURL = readQueryValue("tab");
		return isTab(fromURL) ? fromURL : aliasDefault(get(routerLocation));
	}

	let selectedTab = $state<MonitorTab>(initialTab());

	// The URL wins on entry and for back/forward. Hidden aliases keep their
	// canonical default when no explicit ?tab= is present.
	$effect(() => {
		const location = $routerLocation;
		const queryTab = $routeQuery.get("tab");
		const next = isTab(queryTab) ? queryTab : aliasDefault(location);
		if (selectedTab !== next) selectedTab = next;
	});

	$effect(() => {
		const location = $routerLocation;
		if (location !== "/monitor" && location !== "/performance" && location !== "/hardware") return;
		const tab = selectedTab;
		if (readQueryValue("tab") === tab) return;
		setQuery({ tab }, { replace: true });
	});
</script>

<PageContainer layout="dashboard">
	<Tabs.Root value={selectedTab} onValueChange={(value) => value && isTab(value) && (selectedTab = value)}>
		<PageHeader
			title="算力与监控"
			description="实时遥测、历史趋势、告警事件与硬件体检。"
			icon={Gauge}
		>
			{#snippet tabs()}
				<Tabs.List
					variant="underline"
					class="max-w-full justify-start overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
				>
					{#each tabItems as tab (tab.id)}
						<Tabs.Trigger value={tab.id} class="flex-none px-3">{tab.label}</Tabs.Trigger>
					{/each}
				</Tabs.List>
			{/snippet}
		</PageHeader>

		<Tabs.Content value="live" class="flex flex-col gap-4">
			{#if selectedTab === "live"}
				<LiveTelemetry />
			{/if}
		</Tabs.Content>
		<Tabs.Content value="history" class="flex flex-col gap-4">
			{#if selectedTab === "history"}
				<HistoryTrends />
			{/if}
		</Tabs.Content>
		<Tabs.Content value="alerts" class="flex flex-col gap-4">
			{#if selectedTab === "alerts"}
				<AlertsEvents />
			{/if}
		</Tabs.Content>
		<Tabs.Content value="hardware" class="flex flex-col gap-4">
			{#if selectedTab === "hardware"}
				<Hardware embedded />
			{/if}
		</Tabs.Content>
	</Tabs.Root>
</PageContainer>