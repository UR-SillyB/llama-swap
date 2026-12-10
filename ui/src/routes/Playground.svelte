<script lang="ts">
	import { get } from "svelte/store";
	import { replace } from "svelte-spa-router";
	import { fly } from "svelte/transition";
	import { cubicOut } from "svelte/easing";
	import {
		BookOpen,
		MessageSquare,
		Mic,
		Radio,
		SlidersHorizontal,
		Volume2,
		X,
	} from "@lucide/svelte";
	import { Button } from "$lib/components/ui/button/index.js";
	import { Input } from "$lib/components/ui/input/index.js";
	import { Label } from "$lib/components/ui/label/index.js";
	import * as Select from "$lib/components/ui/select/index.js";
	import { Textarea } from "$lib/components/ui/textarea/index.js";
	import ChatInterface from "../components/playground/ChatInterface.svelte";
	import AudioInterface from "../components/playground/AudioInterface.svelte";
	import SpeechInterface from "../components/playground/SpeechInterface.svelte";
	import RealtimeInterface from "../components/playground/RealtimeInterface.svelte";
	import DocsInterface from "../components/playground/DocsInterface.svelte";
	import { refreshPlaygroundModels } from "$lib/hooks/playground-models.svelte";
	import { location as routerLocation } from "svelte-spa-router";
	import { readQueryValue, routeQuery, setQuery } from "../lib/urlState.js";
	import {
		isPlaygroundTab,
		migratedPlaygroundTool,
		playgroundTabs,
		requestPlaygroundModel,
		resetUnknownPlaygroundTab,
		selectedPlaygroundTab,
		type PlaygroundTab,
	} from "../stores/playground.js";
	import {
		chatEndpointStore,
		chatMaxTokensStore,
		chatMinPStore,
		chatParameterEnabledStore,
		chatSystemPromptStore,
		chatTemperatureStore,
		chatTopKStore,
		chatTopPStore,
	} from "../stores/playgroundParams.js";
	import { helpAgentEnabled } from "../stores/api.js";
	import type { Endpoint } from "../lib/chatApi.js";

	const modeIcons: Record<PlaygroundTab, typeof MessageSquare> = {
		chat: MessageSquare,
		speech: Volume2,
		audio: Mic,
		realtime: Radio,
		docs: BookOpen,
	};

	const modeDescriptions: Record<PlaygroundTab, string> = {
		chat: "日常对话、图像理解与工具调用。",
		speech: "把文本合成为自然语音。",
		audio: "把音频转写为文本。",
		realtime: "实时双向语音对话。",
		docs: "基于 llama-swap 文档回答配置与使用问题。",
	};

	resetUnknownPlaygroundTab();
	const initialTab = readQueryValue("tab");
	const legacyTool = migratedPlaygroundTool(initialTab);
	if (legacyTool) {
		void replace(`/developer?tab=lab&tool=${legacyTool}`);
	} else if (isPlaygroundTab(initialTab) && (initialTab !== "docs" || get(helpAgentEnabled))) {
		selectedPlaygroundTab.set(initialTab);
	}

	let observedQueryTab = initialTab;
	let observedModel = readQueryValue("model");
	let playgroundActive = get(routerLocation) === "/playground";
	let drawerOpen = $state(false);
	if (observedModel) requestPlaygroundModel(get(selectedPlaygroundTab), observedModel);

	refreshPlaygroundModels();

	let visibleModes = $derived(
		playgroundTabs.filter((tab) => tab.id !== "docs" || $helpAgentEnabled),
	);
	let currentMode = $derived(playgroundTabs.find((tab) => tab.id === $selectedPlaygroundTab) ?? playgroundTabs[0]);

	// The docs mode is guarded by helpagent.disable; a stale selection falls
	// back to chat before the URL is synchronised.
	$effect(() => {
		if ($selectedPlaygroundTab === "docs" && !$helpAgentEnabled) {
			selectedPlaygroundTab.set("chat");
		}
	});

	// Only consume query parameters while this route is visible. The router's
	// own location guards against writing this page's state into another hash.
	$effect(() => {
		const active = $routerLocation === "/playground";
		const query = $routeQuery;
		const queryTab = query.get("tab");
		const queryModel = query.get("model");

		if (!active) {
			playgroundActive = false;
			return;
		}

		const entered = !playgroundActive;
		playgroundActive = true;

		const migrated = migratedPlaygroundTool(queryTab);
		if (migrated) {
			void replace(`/developer?tab=lab&tool=${migrated}`);
			return;
		}

		if (entered || queryTab !== observedQueryTab) {
			if (isPlaygroundTab(queryTab)) {
				if (get(selectedPlaygroundTab) !== queryTab) selectedPlaygroundTab.set(queryTab);
			} else {
				setQuery({ tab: get(selectedPlaygroundTab) }, { replace: true });
			}
		}

		if (entered || queryModel !== observedModel) {
			if (queryModel) requestPlaygroundModel(get(selectedPlaygroundTab), queryModel);
		}

		observedQueryTab = queryTab;
		observedModel = queryModel;
	});

	$effect(() => {
		const tab = $selectedPlaygroundTab;
		if ($routerLocation !== "/playground") return;
		if (readQueryValue("tab") !== tab) setQuery({ tab }, { replace: true });
	});

	function selectMode(tab: PlaygroundTab): void {
		selectedPlaygroundTab.set(tab);
	}
</script>

<div class="relative flex h-full min-h-0 bg-background">
	<aside class="bg-card border-border hidden w-[220px] shrink-0 flex-col border-r md:flex">
		<div class="border-b px-4 py-3">
			<div class="text-sm font-semibold">对话与语音</div>
			<div class="text-muted-foreground mt-0.5 text-xs">日常 AI 交互空间</div>
		</div>
		<nav class="flex-1 space-y-1 overflow-y-auto p-2" aria-label="交互模式">
			{#each visibleModes as mode (mode.id)}
				{@const Icon = modeIcons[mode.id]}
				<button
					type="button"
					aria-pressed={$selectedPlaygroundTab === mode.id}
					onclick={() => selectMode(mode.id)}
					class="focus-visible:ring-ring/50 flex w-full items-start gap-2.5 rounded-lg px-3 py-2.5 text-left text-sm outline-none focus-visible:ring-2 {$selectedPlaygroundTab === mode.id
						? 'bg-primary/10 text-primary font-medium'
						: 'text-muted-foreground hover:bg-accent hover:text-foreground'}"
				>
					<Icon class="mt-0.5 size-4 shrink-0" aria-hidden="true" />
					<span class="min-w-0">
						<span class="block truncate">{mode.label}</span>
						<span class="text-muted-foreground mt-0.5 block text-xs font-normal">{modeDescriptions[mode.id]}</span>
					</span>
				</button>
			{/each}
		</nav>
		<div class="border-t p-2">
			<Button
				variant={drawerOpen ? "secondary" : "outline"}
				size="sm"
				class="w-full"
				aria-expanded={drawerOpen}
				onclick={() => (drawerOpen = !drawerOpen)}
			>
				<SlidersHorizontal class="size-4" />
				参数抽屉
			</Button>
		</div>
	</aside>

	<div class="flex min-w-0 flex-1 flex-col">
		<div class="bg-card/40 flex shrink-0 items-center gap-2 overflow-x-auto border-b px-3 py-2 md:hidden [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
			{#each visibleModes as mode (mode.id)}
				{@const Icon = modeIcons[mode.id]}
				<button
					type="button"
					aria-pressed={$selectedPlaygroundTab === mode.id}
					onclick={() => selectMode(mode.id)}
					class="focus-visible:ring-ring/50 inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md border px-2.5 text-xs font-medium outline-none focus-visible:ring-2 {$selectedPlaygroundTab === mode.id
						? 'border-primary/20 bg-primary/10 text-primary'
						: 'border-border-strong bg-card text-muted-foreground'}"
				>
					<Icon class="size-3.5" aria-hidden="true" />
					{mode.label}
				</button>
			{/each}
			<Button
				variant="outline"
				size="icon-sm"
				class="ml-auto shrink-0"
				aria-expanded={drawerOpen}
				aria-label="切换参数抽屉"
				onclick={() => (drawerOpen = !drawerOpen)}
			>
				<SlidersHorizontal class="size-4" />
			</Button>
		</div>

		<div class="flex min-h-0 flex-1">
			<div class="min-h-0 min-w-0 flex-1 p-4 sm:p-6">
				{#each playgroundTabs as tab (tab.id)}
					{@const visible = tab.id !== "docs" || $helpAgentEnabled}
					<div class="h-full min-h-0" class:hidden={$selectedPlaygroundTab !== tab.id || !visible}>
						{#if tab.id === "chat"}
							<ChatInterface />
						{:else if tab.id === "speech"}
							<SpeechInterface />
						{:else if tab.id === "audio"}
							<AudioInterface />
						{:else if tab.id === "realtime"}
							<RealtimeInterface />
						{:else if tab.id === "docs" && $helpAgentEnabled}
							<DocsInterface />
						{/if}
					</div>
				{/each}
			</div>

			{#if drawerOpen}
				<aside
					class="bg-card border-border absolute inset-y-0 right-0 z-20 flex w-80 max-w-full flex-col border-l shadow-xl md:static md:shadow-none"
					aria-label="参数抽屉"
					transition:fly={{ x: 24, duration: 180, easing: cubicOut }}
				>
					<div class="flex items-center justify-between gap-2 border-b px-4 py-3">
						<div>
							<div class="text-sm font-semibold">参数抽屉</div>
							<div class="text-muted-foreground mt-0.5 text-xs">{currentMode.label}</div>
						</div>
						<Button variant="ghost" size="icon-sm" aria-label="关闭参数抽屉" onclick={() => (drawerOpen = false)}>
							<X class="size-4" />
						</Button>
					</div>

					<div class="min-h-0 flex-1 space-y-5 overflow-y-auto p-4">
						{#if $selectedPlaygroundTab === "chat"}
							<div>
								<Label class="mb-1" for="drawer-system-prompt">系统提示词</Label>
								<Textarea
									id="drawer-system-prompt"
									class="resize-y min-h-24"
									placeholder="你是一个乐于助人的 AI 助手..."
									rows={4}
									bind:value={$chatSystemPromptStore}
								/>
							</div>

							<div>
								<Label class="mb-1" for="drawer-endpoint">接口端点</Label>
								<Select.Root
									type="single"
									value={$chatEndpointStore}
									onValueChange={(v) => v && chatEndpointStore.set(v as Endpoint)}
								>
									<Select.Trigger id="drawer-endpoint" class="w-full">/{$chatEndpointStore}</Select.Trigger>
									<Select.Content>
										<Select.Item value="v1/chat/completions">/v1/chat/completions</Select.Item>
										<Select.Item value="v1/messages">/v1/messages</Select.Item>
										<Select.Item value="v1/responses">/v1/responses</Select.Item>
									</Select.Content>
								</Select.Root>
							</div>

							<div class="space-y-4">
								<div>
									<div class="mb-1 flex items-center justify-between gap-2">
										<Label for="drawer-temperature">温度 {$chatTemperatureStore.toFixed(2)}</Label>
										<input type="checkbox" class="accent-primary" aria-label="启用温度参数" bind:checked={$chatParameterEnabledStore.temperature} />
									</div>
									<input id="drawer-temperature" type="range" min="0" max="2" step="0.05" class="accent-primary w-full" bind:value={$chatTemperatureStore} disabled={!$chatParameterEnabledStore.temperature} />
								</div>
								<div>
									<div class="mb-1 flex items-center justify-between gap-2">
										<Label for="drawer-top-p">Top P {$chatTopPStore.toFixed(2)}</Label>
										<input type="checkbox" class="accent-primary" aria-label="启用 Top P" bind:checked={$chatParameterEnabledStore.topP} />
									</div>
									<input id="drawer-top-p" type="range" min="0.01" max="1" step="0.01" class="accent-primary w-full" bind:value={$chatTopPStore} disabled={!$chatParameterEnabledStore.topP} />
								</div>
								<div>
									<div class="mb-1 flex items-center justify-between gap-2">
										<Label for="drawer-min-p">Min P {$chatMinPStore.toFixed(2)}</Label>
										<input type="checkbox" class="accent-primary" aria-label="启用 Min P" bind:checked={$chatParameterEnabledStore.minP} />
									</div>
									<input id="drawer-min-p" type="range" min="0" max="1" step="0.01" class="accent-primary w-full" bind:value={$chatMinPStore} disabled={!$chatParameterEnabledStore.minP} />
								</div>
								<div>
									<div class="mb-1 flex items-center justify-between gap-2">
										<Label for="drawer-top-k">Top K</Label>
										<input type="checkbox" class="accent-primary" aria-label="启用 Top K" bind:checked={$chatParameterEnabledStore.topK} />
									</div>
									<Input id="drawer-top-k" type="number" min="0" max="10000" step="1" bind:value={$chatTopKStore} disabled={!$chatParameterEnabledStore.topK} />
								</div>
								<div>
									<div class="mb-1 flex items-center justify-between gap-2">
										<Label for="drawer-max-tokens">最大输出 Token</Label>
										<input type="checkbox" class="accent-primary" aria-label="启用 Max Tokens" bind:checked={$chatParameterEnabledStore.maxTokens} />
									</div>
									<Input id="drawer-max-tokens" type="number" min="1" bind:value={$chatMaxTokensStore} disabled={!$chatParameterEnabledStore.maxTokens} />
								</div>
							</div>
						{:else}
							<div class="text-muted-foreground rounded-lg border border-dashed p-4 text-xs leading-relaxed">
								{modeDescriptions[$selectedPlaygroundTab]}<br /><br />
								该模式的专用参数保留在界面内，避免误触正在进行的语音或转写任务。
							</div>
						{/if}
					</div>
				</aside>
			{/if}
		</div>
	</div>
</div>