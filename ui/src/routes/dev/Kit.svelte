<script lang="ts">
	import { Activity, Boxes, Cpu, Inbox, Loader2, Plus } from "@lucide/svelte";
	import { Button } from "$lib/components/ui/button/index.js";
	import * as Table from "$lib/components/ui/table/index.js";
	import * as Tabs from "$lib/components/ui/tabs/index.js";
	import type { Model } from "$lib/types";
	import type { Tone } from "$lib/status";
	import { toast } from "../../stores/toast.js";
	import {
		CodeBlock,
		ConfirmDialog,
		CopyButton,
		EmptyState,
		ErrorState,
		InlineAlert,
		KeyValueList,
		ModelStateBadge,
		PageContainer,
		PageHeader,
		Panel,
		SearchInput,
		SegmentedControl,
		SkeletonRows,
		SkeletonStat,
		StateDot,
		StatCard,
		StatusBadge,
		Toaster,
		Toolbar,
	} from "../../components/kit/index.js";

	const tones: Tone[] = ["neutral", "brand", "success", "warning", "destructive", "info"];

	let kitTab = $state("basics");
	let searchValue = $state("");
	let segmentMd = $state("charts");
	let segmentSm = $state("day");
	let dataState = $state("data");
	let confirmOpen = $state(false);
	let destructiveOpen = $state(false);

	// toggle-group primitives clear the value when the active option is clicked
	// again; the control keeps it selected instead.
	function showSegmentValue(v: string): string {
		return v || "(保持选中)";
	}

	async function slowDestructiveConfirm(): Promise<void> {
		await new Promise((resolve) => setTimeout(resolve, 800));
		toast.success("已删除示例资源");
	}

	function popFourToasts(): void {
		toast.info("第 1 条");
		toast.info("第 2 条");
		toast.info("第 3 条");
		toast.info("第 4 条：最旧的被挤掉");
	}

	function startRefresh(): void {
		dataState = "refreshing";
		setTimeout(() => {
			if (dataState === "refreshing") dataState = "data";
		}, 1200);
	}

	const sampleModels: Model[] = [
		{ id: "qwen3-8b", state: "ready", name: "Qwen3-8B", description: "", unlisted: false, peerID: "" },
		{ id: "qwen3-32b", state: "starting", name: "Qwen3-32B", description: "", unlisted: false, peerID: "", loadingProgress: 0.42 },
		{ id: "glm4-9b", state: "starting", name: "GLM-4-9B", description: "", unlisted: false, peerID: "" },
		{ id: "yi-1.5-9b", state: "stopping", name: "Yi-1.5-9B", description: "", unlisted: false, peerID: "" },
		{ id: "deepseek-7b", state: "stopped", name: "DeepSeek-7B", description: "", unlisted: false, peerID: "" },
		{
			id: "llama3-70b",
			state: "ready",
			name: "Llama3-70B",
			description: "",
			unlisted: false,
			peerID: "",
			breaker_until: new Date(Date.now() + 3600_000).toISOString(),
		},
		{ id: "mistral-7b", state: "stopped", name: "Mistral-7B", description: "", unlisted: false, peerID: "", start_error: "端口被占用" },
		{ id: "peer-gpt-oss", state: "ready", name: "gpt-oss-20b（节点）", description: "", unlisted: false, peerID: "node-alpha" },
	];

	const sampleKvItems = [
		{ label: "版本", value: "v278", copy: "v278" },
		{ label: "构建时间", value: "2026-12-01 08:30:00" },
		{ label: "模型目录", value: "./models", mono: true, copy: "./models" },
		{ label: "事件流", value: "已连接" },
	];

	const dataStateOptions = [
		{ value: "skeleton", label: "骨架屏" },
		{ value: "data", label: "数据" },
		{ value: "empty", label: "空" },
		{ value: "error", label: "错误" },
		{ value: "refreshing", label: "刷新中" },
	];

	const activityRows = [
		{ id: 1042, model: "Qwen3-8B", path: "/v1/chat/completions", status: 200, ms: "1.2 s" },
		{ id: 1041, model: "GLM-4-9B", path: "/v1/completions", status: 503, ms: "0.3 s" },
		{ id: 1040, model: "Qwen3-32B", path: "/v1/chat/completions", status: 404, ms: "0.1 s" },
	];
</script>

<PageContainer layout="dashboard">
	<Tabs.Root bind:value={kitTab}>
		<PageHeader
			title="组件库"
			description="Kit 组件的全部色调与状态一览，供开发时核对，不进入生产构建。"
			icon={Boxes}
		>
			{#snippet meta()}
				<StateDot tone="success" label="组件就绪" />
				<span>19 个组件</span>
				<StatusBadge tone="neutral" size="sm">仅开发模式</StatusBadge>
			{/snippet}
			{#snippet actions()}
				<Button variant="outline" size="sm" onclick={() => (kitTab = "basics")}>基础组件</Button>
				<Button variant="outline" size="sm" onclick={() => (kitTab = "feedback")}>反馈与覆盖层</Button>
			{/snippet}
			{#snippet tabs()}
				<Tabs.List variant="underline" class="w-full">
					<Tabs.Trigger value="basics" class="flex-none">基础组件</Tabs.Trigger>
					<Tabs.Trigger value="feedback" class="flex-none">反馈与覆盖层</Tabs.Trigger>
				</Tabs.List>
			{/snippet}
		</PageHeader>

		<Tabs.Content value="basics">
			<div class="flex flex-col gap-6">
				<section class="flex flex-col gap-2">
					<h2 class="text-sm font-semibold">StatCard 统计卡片</h2>
					<div class="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
						<StatCard label="请求数" value="12,847" hint="最近 5 分钟" />
						<StatCard label="错误率" value="2.4" unit="%" tone="destructive" hint="2 个活跃告警" />
						<StatCard label="P50 生成速度" value="38.2" unit="tok/s" tone="success" icon={Activity} />
						<StatCard label="显存占用" value="18.4" unit="GB" tone="brand" icon={Cpu} href="#/" />
						<StatCard label="可点击卡片" value="1,024" hint="整卡热区" onclick={() => toast.info("点击了统计卡片")} />
						<StatCard label="提示片段" value="7" tone="info">
							{#snippet hint()}
								<span>支持 <b>富文本</b> 提示</span>
							{/snippet}
						</StatCard>
						<StatCard label="警示" value="3" unit="个" tone="warning" hint="慢请求 3 条" />
						<StatCard label="中性色条" value="88" hint="无强调色" tone="neutral" />
					</div>
				</section>

				<section class="flex flex-col gap-2">
					<h2 class="text-sm font-semibold">Panel 面板</h2>
					<div class="grid grid-cols-1 gap-4 xl:grid-cols-2">
						<Panel title="普通面板" description="标题 + 描述 + 操作区">
							{#snippet actions()}
								<Button variant="ghost" size="sm" onclick={() => toast.success("已刷新")}>刷新</Button>
							{/snippet}
							<p class="text-sm">正文默认 p-4。标题 14/600，描述 12 次要文字，操作在右侧。</p>
						</Panel>
						<Panel title="带页脚的面板">
							<p class="text-sm">页脚用 border-t 分隔。</p>
							{#snippet footer()}
								<p class="text-muted-foreground text-xs">共 3 条记录 · 最近更新 1 分钟前</p>
							{/snippet}
						</Panel>
						<Panel
							title="可折叠面板"
							description="折叠状态持久化到 localStorage（storageKey）"
							collapsible
							storageKey="dev-kit-panel-open"
						>
							<p class="text-sm">折叠时头部边框、正文和页脚一起隐藏；再展开后内容状态保留。</p>
						</Panel>
						<Panel flush>
							<Toolbar>
								{#snippet start()}
									<SearchInput bind:value={searchValue} placeholder="搜索模型名或 ID" class="max-w-72" />
								{/snippet}
								{#snippet end()}
									<SegmentedControl
										size="sm"
										ariaLabel="活动时间窗"
										options={[
											{ value: "day", label: "最近 1 天" },
											{ value: "week", label: "最近 7 天" },
										]}
										bind:value={segmentSm}
									/>
								{/snippet}
							</Toolbar>
							<div class="mt-3 max-h-40 overflow-auto">
								<Table.Root>
									<Table.Header>
										<Table.Row>
											<Table.Head>模型</Table.Head>
											<Table.Head>路径</Table.Head>
											<Table.Head>状态</Table.Head>
											<Table.Head class="text-right tabular-nums">耗时</Table.Head>
										</Table.Row>
									</Table.Header>
									<Table.Body>
										{#each activityRows as row (row.id)}
											<Table.Row>
												<Table.Cell>{row.model}</Table.Cell>
												<Table.Cell class="font-mono text-xs">{row.path}</Table.Cell>
												<Table.Cell>
													<StatusBadge size="sm" dot tone={row.status < 400 ? "success" : row.status < 500 ? "warning" : "destructive"}>
														{row.status}
													</StatusBadge>
												</Table.Cell>
												<Table.Cell class="text-right tabular-nums">{row.ms}</Table.Cell>
											</Table.Row>
										{/each}
									</Table.Body>
								</Table.Root>
							</div>
						</Panel>
					</div>
				</section>

				<section class="flex flex-col gap-2">
					<h2 class="text-sm font-semibold">StatusBadge 与 StateDot</h2>
					<div class="flex flex-wrap items-center gap-2">
						{#each tones as tone (tone)}
							<StatusBadge {tone} dot>{tone}</StatusBadge>
						{/each}
					</div>
					<div class="flex flex-wrap items-center gap-2">
						{#each tones as tone (tone)}
							<StatusBadge {tone} size="sm">{tone}</StatusBadge>
						{/each}
					</div>
					<div class="flex flex-wrap items-center gap-3">
						<StateDot tone="success" label="就绪" />
						<StateDot tone="warning" pulse label="加载中" />
						<StateDot tone="destructive" label="故障" />
						<StateDot tone="info" label="提示" />
						<StateDot tone="brand" label="品牌" />
						<StateDot tone="neutral" label="空闲" />
						<StateDot tone="success" pulse />
					</div>
				</section>

				<section class="flex flex-col gap-2">
					<h2 class="text-sm font-semibold">ModelStateBadge 模型状态</h2>
					<div class="flex flex-wrap items-center gap-2">
						{#each sampleModels as model (model.id)}
							<ModelStateBadge {model} />
						{/each}
					</div>
					<div class="flex flex-wrap items-center gap-2">
						{#each sampleModels.slice(0, 3) as model (model.id)}
							<ModelStateBadge {model} size="sm" />
						{/each}
					</div>
				</section>

				<section class="flex flex-col gap-2">
					<h2 class="text-sm font-semibold">SegmentedControl 分段控件</h2>
					<div class="flex flex-wrap items-center gap-4">
						<SegmentedControl
							ariaLabel="视图切换示例"
							options={[
								{ value: "charts", label: "图表" },
								{ value: "table", label: "表格", icon: Activity },
								{ value: "raw", label: "原始数据", icon: Cpu },
								{ value: "off", label: "禁用项", disabled: true },
							]}
							bind:value={segmentMd}
						/>
						<span class="text-muted-foreground text-xs">
							当前：{showSegmentValue(segmentMd)}（重复点击选中项应保持选中；选项具备 radio 语义）
						</span>
					</div>
				</section>

				<section class="flex flex-col gap-2">
					<h2 class="text-sm font-semibold">Skeleton 骨架屏</h2>
					<div class="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
						<SkeletonStat />
						<SkeletonStat />
						<SkeletonStat />
						<SkeletonStat />
					</div>
					<SkeletonRows rows={4} />
				</section>

				<section class="flex flex-col gap-2">
					<h2 class="text-sm font-semibold">KeyValueList 键值列表</h2>
					<Panel title="关于">
						<KeyValueList items={sampleKvItems} columns={2} />
					</Panel>
				</section>

				<section class="flex flex-col gap-2">
					<h2 class="text-sm font-semibold">SearchInput 搜索输入</h2>
					<SearchInput bind:value={searchValue} placeholder="输入后 150ms 防抖同步，Enter 立即生效" class="max-w-sm" />
					<p class="text-muted-foreground text-xs">当前值：{searchValue || "（空）"}</p>
				</section>
			</div>
		</Tabs.Content>

		<Tabs.Content value="feedback">
			<div class="flex flex-col gap-6">
				<section class="flex flex-col gap-2">
					<h2 class="text-sm font-semibold">InlineAlert 提示条</h2>
					<div class="flex flex-col gap-2">
						<InlineAlert tone="info" title="提示" description="这是一条中性信息。" />
						<InlineAlert tone="success" title="体检通过" description="全部 12 项检查正常。" />
						<InlineAlert tone="warning" title="近 5 分钟错误率 7.2%">
							{#snippet action()}
								<Button variant="outline" size="xs">仅查看失败请求</Button>
							{/snippet}
						</InlineAlert>
						<InlineAlert tone="destructive" title="连接已断开" description="正在尝试重连…" />
						<InlineAlert tone="brand" title="新版本可用" description="v279 已发布。" />
						<InlineAlert tone="neutral" title="GPU 监控已暂停" description="加载任意模型后自动恢复。" />
					</div>
				</section>

				<section class="flex flex-col gap-2">
					<h2 class="text-sm font-semibold">CopyButton 与 CodeBlock</h2>
					<div class="flex flex-wrap items-center gap-3">
						<CopyButton text="npx llama-swap" />
						<CopyButton text="npx llama-swap" size="icon-xs" variant="outline" />
						<CopyButton text="npx llama-swap" size="sm" variant="outline" />
						<CopyButton text="npx llama-swap" label="复制命令" size="sm" variant="outline" />
					</div>
					<CodeBlock
						language="yaml"
						title="config.example.yaml"
						code={"models:\n  qwen3-8b:\n    cmd: |-\n      llama-server --host 127.0.0.1 --port ${PORT}\n        -m ./models/qwen3-8b.gguf\n    ttl: 300"}
						maxHeight="8rem"
					/>
					<CodeBlock masked code="sk-llamaswap-0123456789abcdef" title="接入令牌" />
					<CodeBlock wrap code={"这是一段很长很长的输出，开启 wrap 后自动换行而不是横向滚动，适合日志摘要场景。".repeat(3)} />
				</section>

				<section class="flex flex-col gap-2">
					<h2 class="text-sm font-semibold">空状态与错误状态</h2>
					<div class="grid grid-cols-1 gap-4 xl:grid-cols-2">
						<Panel title="EmptyState">
							<EmptyState icon={Inbox} title="还没有生成结果" description="上传图片、填好指令后点击开始生成。">
								{#snippet action()}
									<Button size="sm"><Plus /> 查看文档</Button>
								{/snippet}
							</EmptyState>
						</Panel>
						<Panel title="ErrorState">
							<ErrorState
								message="请求 /api/metrics/activity 失败：502 Bad Gateway"
								onretry={() => toast.info("已重新请求")}
							/>
						</Panel>
					</div>
				</section>

				<section class="flex flex-col gap-2">
					<h2 class="text-sm font-semibold">数据完备状态（骨架 / 数据 / 空 / 错误 / 刷新中）</h2>
					<Panel
						title="请求明细"
						description="第一次加载显示骨架屏；刷新时保留旧数据，仅标题旁显示转圈"
					>
						{#snippet actions()}
							<SegmentedControl size="sm" ariaLabel="数据状态切换" options={dataStateOptions} bind:value={dataState} />
							<Button variant="ghost" size="sm" onclick={startRefresh}>
								<Loader2 class={dataState === "refreshing" ? "" : "hidden"} />
								刷新
							</Button>
						{/snippet}
						{#if dataState === "skeleton"}
							<SkeletonRows rows={3} />
						{:else if dataState === "data"}
							<Table.Root>
								<Table.Header>
									<Table.Row>
										<Table.Head>模型</Table.Head>
										<Table.Head class="text-right tabular-nums">请求数</Table.Head>
										<Table.Head class="text-right tabular-nums">错误数</Table.Head>
									</Table.Row>
								</Table.Header>
								<Table.Body>
									<Table.Row>
										<Table.Cell>Qwen3-8B</Table.Cell>
										<Table.Cell class="text-right tabular-nums">6,204</Table.Cell>
										<Table.Cell class="text-right tabular-nums">12</Table.Cell>
									</Table.Row>
									<Table.Row>
										<Table.Cell>GLM-4-9B</Table.Cell>
										<Table.Cell class="text-right tabular-nums">3,551</Table.Cell>
										<Table.Cell class="text-right tabular-nums">207</Table.Cell>
									</Table.Row>
								</Table.Body>
							</Table.Root>
						{:else if dataState === "empty"}
							<EmptyState icon={Inbox} title="没有匹配的请求" description="换个筛选条件，或等待新请求进入。" />
						{:else if dataState === "error"}
							<ErrorState message="加载请求明细失败" onretry={() => (dataState = "data")} />
						{:else}
							<div class="flex flex-col gap-2">
								<SkeletonRows rows={2} />
								<p class="text-muted-foreground flex items-center gap-1.5 text-xs">
									<Loader2 class="size-3.5 animate-spin" /> 正在刷新，旧数据保持显示
								</p>
							</div>
						{/if}
					</Panel>
				</section>

				<section class="flex flex-col gap-2">
					<h2 class="text-sm font-semibold">ConfirmDialog 确认对话框</h2>
					<div class="flex flex-wrap items-center gap-2">
						<Button variant="outline" size="sm" onclick={() => (confirmOpen = true)}>打开普通确认框</Button>
						<Button variant="destructive" size="sm" onclick={() => (destructiveOpen = true)}>打开危险确认框</Button>
					</div>
					<ConfirmDialog
						bind:open={confirmOpen}
						title="重置界面偏好？"
						description="主题、布局和筛选条件会恢复默认值，此操作无法撤销。"
						confirmLabel="重置偏好"
						onconfirm={() => {
							toast.success("偏好已重置");
						}}
						oncancel={() => {
							toast.info("已取消重置");
						}}
					/>
					<ConfirmDialog
						bind:open={destructiveOpen}
						title="卸载全部 3 个已就绪的模型？"
						description="正在处理中的请求会等待完成后再卸载。"
						confirmLabel="卸载全部"
						tone="destructive"
						onconfirm={slowDestructiveConfirm}
					/>
				</section>

				<section class="flex flex-col gap-2">
					<h2 class="text-sm font-semibold">Toast 提示消息</h2>
					<div class="flex flex-wrap items-center gap-2">
						<Button variant="outline" size="sm" onclick={() => toast.success("模型已卸载")}>成功</Button>
						<Button variant="outline" size="sm" onclick={() => toast.error("卸载失败：进程未响应")}>错误（6 秒）</Button>
						<Button variant="outline" size="sm" onclick={() => toast.info("已切换到节点 node-alpha")}>信息</Button>
						<Button variant="outline" size="sm" onclick={() => toast.warning("显存余量不足 2 GB")}>警告</Button>
						<Button
							variant="outline"
							size="sm"
							onclick={() =>
								toast.info("已暂停推理", {
									action: { label: "撤销", onClick: () => toast.success("已恢复推理") },
								})}
						>
							带操作按钮
						</Button>
						<Button variant="outline" size="sm" onclick={() => toast.info("常驻提示（duration: 0）", { duration: 0 })}>
							常驻
						</Button>
						<Button variant="outline" size="sm" onclick={popFourToasts}>一次四条</Button>
					</div>
					<Toaster />
				</section>
			</div>
		</Tabs.Content>
	</Tabs.Root>
</PageContainer>
