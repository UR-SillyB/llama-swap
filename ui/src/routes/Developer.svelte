<script lang="ts">
	import { get } from "svelte/store";
	import { location as routerLocation } from "svelte-spa-router";
	import { Cat, Terminal } from "@lucide/svelte";
	import * as Tabs from "$lib/components/ui/tabs/index.js";
	import {
		CodeBlock,
		CopyButton,
		EmptyState,
		PageContainer,
		PageHeader,
		Panel,
		SegmentedControl,
		StatusBadge,
	} from "../components/kit/index.js";
	import RerankInterface from "../components/playground/RerankInterface.svelte";
	import ConcurrencyInterface from "../components/playground/ConcurrencyInterface.svelte";
	import ImageInterface from "../components/playground/ImageInterface.svelte";
	import Tailcat from "./Tailcat.svelte";
	import { tailcatStatus } from "../stores/api.js";
	import { apiUrl } from "$lib/apiPath.js";
	import { readQueryValue, routeQuery, setQuery } from "../lib/urlState.js";

	const tabIds = ["api", "lab", "tailcat"] as const;
	type DeveloperTab = (typeof tabIds)[number];
	const toolIds = ["rerank", "concurrency", "image"] as const;
	type DeveloperTool = (typeof toolIds)[number];

	const tabItems: { id: DeveloperTab; label: string }[] = [
		{ id: "api", label: "API 端点与示例" },
		{ id: "lab", label: "开发调试台" },
		{ id: "tailcat", label: "Tailcat 远程组网" },
	];
	const toolItems: { value: DeveloperTool; label: string }[] = [
		{ value: "rerank", label: "重排" },
		{ value: "concurrency", label: "并发压测" },
		{ value: "image", label: "原始生图 API" },
	];

	function isTab(value: string | null): value is DeveloperTab {
		return value !== null && (tabIds as readonly string[]).includes(value);
	}
	function isTool(value: string | null): value is DeveloperTool {
		return value !== null && (toolIds as readonly string[]).includes(value);
	}
	function aliasDefault(location: string): DeveloperTab {
		return location === "/tailcat" ? "tailcat" : "api";
	}

	let selectedTab = $state<DeveloperTab>(isTab(readQueryValue("tab")) ? (readQueryValue("tab") as DeveloperTab) : aliasDefault(get(routerLocation)));
	let selectedTool = $state<DeveloperTool>(isTool(readQueryValue("tool")) ? (readQueryValue("tool") as DeveloperTool) : "rerank");

	$effect(() => {
		const location = $routerLocation;
		const query = $routeQuery;
		const queryTab = query.get("tab");
		const nextTab = isTab(queryTab) ? queryTab : aliasDefault(location);
		if (selectedTab !== nextTab) selectedTab = nextTab;
		const queryTool = query.get("tool");
		const nextTool = isTool(queryTool) ? queryTool : "rerank";
		if (selectedTool !== nextTool) selectedTool = nextTool;
	});

	$effect(() => {
		const location = $routerLocation;
		if (location !== "/developer" && location !== "/tailcat") return;
		const tab = selectedTab;
		const tool = selectedTool;
		const currentTab = readQueryValue("tab");
		const currentTool = readQueryValue("tool");
		if (currentTab === tab && (tab !== "lab" || currentTool === tool)) return;
		setQuery(
			{ tab, tool: tab === "lab" ? tool : null },
			{ replace: true },
		);
	});

	const endpointGroups = $derived([
		{
			title: "文本与对话",
			items: [
				{ method: "POST", path: "/v1/chat/completions", description: "聊天补全与工具调用" },
				{ method: "POST", path: "/v1/completions", description: "传统文本补全" },
				{ method: "POST", path: "/v1/embeddings", description: "向量化" },
				{ method: "POST", path: "/v1/rerank", description: "重排" },
			],
		},
		{
			title: "语音与图像",
			items: [
				{ method: "POST", path: "/v1/audio/speech", description: "语音合成 (TTS)" },
				{ method: "POST", path: "/v1/audio/transcriptions", description: "语音转写 (ASR)" },
				{ method: "GET", path: "/v1/audio/voices?model=<model-id>", description: "查询模型可用音色" },
				{ method: "POST", path: "/v1/images/generations", description: "图像生成" },
			],
		},
		{
			title: "文档解析上游",
			items: [
				{ method: "POST", path: "/upstream/mineru/v1/file_parse", description: "MinerU 单步文件解析" },
			],
		},
	]);
</script>

<PageContainer layout="dashboard">
	<Tabs.Root value={selectedTab} onValueChange={(value) => value && isTab(value) && (selectedTab = value)}>
		<PageHeader title="接入与调试" description="API 示例、开发调试台与 Tailcat 远程组网。" icon={Terminal}>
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

		<Tabs.Content value="api" class="flex flex-col gap-4">
			{#if selectedTab === "api"}
				{#each endpointGroups as group (group.title)}
					<Panel title={group.title} description="所有端点都相对于当前 llama-swap 挂载前缀。">
						<div class="divide-y divide-border">
							{#each group.items as item (item.path)}
								<div class="flex flex-wrap items-center gap-2 py-2.5">
									<StatusBadge tone={item.method === "GET" ? "info" : "brand"} size="sm" class="font-mono">
										{item.method}
									</StatusBadge>
									<code class="min-w-0 flex-1 break-all font-mono text-xs">{item.path}</code>
									<span class="text-muted-foreground w-full text-xs sm:w-auto">{item.description}</span>
									<CopyButton text={item.path} label={`复制 ${item.path}`} size="icon-xs" />
								</div>
							{/each}
						</div>
					</Panel>
				{/each}

				<Panel title="调用示例" description="将 <model-id> 替换为 /v1/models 返回的模型 ID。">
					<CodeBlock
						title="chat.sh"
						language="bash"
						code={`curl -X POST "${apiUrl("/v1/chat/completions")}" \\
  -H "Content-Type: application/json" \\
  -d '{
    "model": "<model-id>",
    "messages": [{"role": "user", "content": "你好"}],
    "stream": true
  }'`}
					/>
					<CodeBlock
						class="mt-3"
						title="voices.sh"
						language="bash"
						code={`curl -X GET "${apiUrl("/v1/audio/voices?model=<model-id>")}"`}
					/>
					<CodeBlock
						class="mt-3"
						title="file_parse.sh"
						language="bash"
						code={`curl -X POST "${apiUrl("/upstream/mineru/v1/file_parse")}" \\
  -F "files=@./document.pdf"`}
					/>
				</Panel>
			{/if}
		</Tabs.Content>

		<Tabs.Content value="lab" class="flex flex-col gap-4">
			{#if selectedTab === "lab"}
				<div class="flex flex-wrap items-center justify-between gap-3">
					<SegmentedControl
						options={toolItems}
						bind:value={selectedTool}
						ariaLabel="开发调试工具"
					/>
					<span class="text-muted-foreground text-xs">这些工具已从“对话与语音”移入运维控制台。</span>
				</div>
				<div class="min-h-[36rem]">
					{#if selectedTool === "rerank"}
						<RerankInterface />
					{:else if selectedTool === "concurrency"}
						<ConcurrencyInterface />
					{:else}
						<ImageInterface />
					{/if}
				</div>
			{/if}
		</Tabs.Content>

		<Tabs.Content value="tailcat" class="flex flex-col gap-4">
			{#if selectedTab === "tailcat"}
				{#if $tailcatStatus.enabled}
					<Tailcat />
				{:else}
					<Panel>
						<EmptyState
							icon={Cat}
							title="Tailcat 组网未启用"
							description="当前配置没有启用 Tailcat 监听器。启用后，可在这里获取连接令牌、分享节点配置并查看组网请求。"
						/>
					</Panel>
				{/if}
			{/if}
		</Tabs.Content>
	</Tabs.Root>
</PageContainer>