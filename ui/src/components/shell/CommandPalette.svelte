<script lang="ts">
	import { ArrowUpRight, Home, Layers, MessageSquare, Monitor, Pause, Play, SunMoon, Trash, WandSparkles, FileText } from "@lucide/svelte";
	import { push } from "svelte-spa-router";
	import * as Command from "$lib/components/ui/command/index.js";
	import * as Dialog from "$lib/components/ui/dialog/index.js";
	import { ConfirmDialog, StateDot } from "../kit/index.js";
	import { apps, visibleApps, type ExternalApp } from "$lib/apps.js";
	import { modelStatus } from "$lib/status.js";
	import { pauseInferenceConfirm, resumeInferenceConfirm, unloadAllConfirm } from "$lib/inference.js";
	import { visibleRoutes } from "$lib/routes.js";
	import {
		activeProfile,
		inferencePaused,
		models,
		pauseInference,
		profiles,
		resumeInference,
		setActiveProfile,
		unloadAllModels,
	} from "../../stores/api";
	import { toggleTheme } from "../../stores/theme";
	import { toast } from "../../stores/toast.js";

	interface Props {
		open?: boolean;
	}

	let { open = $bindable(false) }: Props = $props();

	let inputRef = $state<HTMLInputElement | null>(null);
	let pauseConfirmOpen = $state(false);
	let unloadConfirmOpen = $state(false);

	const studio = apps.find((app) => app.id === "image-gateway")!;
	const mineru = apps.find((app) => app.id === "mineru")!;

	// Ready local models only - peer models live on their nodes, not here.
	let readyCount = $derived($models.filter((m) => !m.peerID && m.state === "ready").length);

	function errorMessage(error: unknown): string {
		return error instanceof Error ? error.message : String(error);
	}

	// Close the dialog before navigating so focus is not left in a closed dialog.
	async function go(path: string): Promise<void> {
		open = false;
		await push(path);
	}

	function openApp(app: ExternalApp, hash = ""): void {
		open = false;
		window.location.assign(app.href + hash);
	}

	function openPauseConfirm(): void {
		open = false;
		pauseConfirmOpen = true;
	}

	function openUnloadConfirm(): void {
		open = false;
		unloadConfirmOpen = true;
	}

	async function confirmTogglePause(): Promise<void> {
		pauseConfirmOpen = false;
		try {
			if ($inferencePaused) {
				await resumeInference();
				toast.success("推理已恢复");
			} else {
				await pauseInference();
				toast.success("推理已暂停");
			}
		} catch (error) {
			toast.error(`切换推理状态失败: ${errorMessage(error)}`);
		}
	}

	async function doUnloadAll(): Promise<void> {
		unloadConfirmOpen = false;
		try {
			await unloadAllModels();
			toast.success("已卸载全部模型");
		} catch (error) {
			toast.error(`卸载全部模型失败: ${errorMessage(error)}`);
		}
	}

	async function switchProfile(id: string | null): Promise<void> {
		try {
			await setActiveProfile(id);
		} catch (error) {
			toast.error(`切换配置方案失败: ${errorMessage(error)}`);
		}
	}

	function handleOpenAutoFocus(event: Event): void {
		event.preventDefault();
		queueMicrotask(() => inputRef?.focus());
	}
</script>

<Dialog.Root bind:open>
	<Dialog.Content
		class="z-[60] overflow-hidden p-0 sm:max-w-lg"
		showCloseButton={false}
		onOpenAutoFocus={handleOpenAutoFocus}
	>
		<Dialog.Title class="sr-only">命令面板</Dialog.Title>
		<Command.Root loop class="h-auto w-full rounded-xl border-none">
			<Command.Input placeholder="搜索空间、页面、模型和操作…" aria-label="搜索空间、页面、模型和操作" bind:ref={inputRef} />
			<Command.List class="max-h-[min(60vh,380px)]">
				<Command.Empty>没有匹配的结果</Command.Empty>

				<Command.Group>
					<Command.GroupHeading>空间</Command.GroupHeading>
					<Command.Item value="空间 首页" keywords={["home", "portal", "首页", "门户"]} onSelect={() => { open = false; window.location.assign("../"); }}>
						<Home class="size-4" aria-hidden="true" />
						<span>首页</span>
					</Command.Item>
					<Command.Item value="空间 对话与语音" keywords={["playground", "chat", "对话", "语音"]} onSelect={() => void go("/playground")}>
						<MessageSquare class="size-4" aria-hidden="true" />
						<span>对话与语音</span>
					</Command.Item>
					<Command.Item value={`空间 ${studio.title}`} keywords={studio.keywords} onSelect={() => openApp(studio)}>
						<WandSparkles class="size-4" aria-hidden="true" />
						<span>{studio.title}</span>
						<ArrowUpRight class="text-subtle-foreground ml-auto size-3.5" aria-hidden="true" />
					</Command.Item>
					<Command.Item value={`空间 ${mineru.title}`} keywords={mineru.keywords} onSelect={() => openApp(mineru)}>
						<FileText class="size-4" aria-hidden="true" />
						<span>{mineru.title}</span>
						<ArrowUpRight class="text-subtle-foreground ml-auto size-3.5" aria-hidden="true" />
					</Command.Item>
					<Command.Item value="空间 运维控制台" keywords={["console", "ops", "运维", "控制台"]} onSelect={() => void go("/")}>
						<Monitor class="size-4" aria-hidden="true" />
						<span>运维控制台</span>
					</Command.Item>
				</Command.Group>

				<Command.Group>
					<Command.GroupHeading>页面</Command.GroupHeading>
					{#each $visibleRoutes as route (route.path)}
						<Command.Item
							value={`页面 ${route.title}`}
							keywords={route.keywords}
							onSelect={() => void go(route.path)}
						>
							{#if route.icon}
								{@const Icon = route.icon}
								<Icon class="size-4" aria-hidden="true" />
							{/if}
							<span>{route.title}</span>
						</Command.Item>
					{/each}
					{#each $visibleApps as app (app.id)}
						{@const Icon = app.icon}
						<Command.Item
							value={`应用 ${app.title}`}
							keywords={app.keywords}
							onSelect={() => openApp(app)}
						>
							<Icon class="size-4" aria-hidden="true" />
							<span>{app.title}</span>
							<ArrowUpRight class="text-subtle-foreground ml-auto size-3.5" aria-hidden="true" />
						</Command.Item>
						{#each app.sections ?? [] as section (section.hash)}
							<Command.Item
								value={`应用 ${app.title} › ${section.title}`}
								keywords={[app.title, ...app.keywords, ...(section.keywords ?? [])]}
								onSelect={() => openApp(app, section.hash)}
							>
								<span class="size-4" aria-hidden="true"></span>
								<span>
									<span class="text-muted-foreground">{app.title} ›</span>
									{section.title}
								</span>
							</Command.Item>
						{/each}
					{/each}
				</Command.Group>

				{#if $models.length > 0}
					<Command.Group>
						<Command.GroupHeading>模型</Command.GroupHeading>
						{#each $models as model (model.id)}
							<Command.Item
								value={model.id}
								keywords={model.name ? [model.name] : []}
								onSelect={() => void go(`/models/${encodeURIComponent(model.id)}`)}
							>
								<StateDot tone={modelStatus(model).tone} />
								<span class="font-mono">{model.id}</span>
							</Command.Item>
						{/each}
					</Command.Group>
				{/if}

				<Command.Group>
					<Command.GroupHeading>操作</Command.GroupHeading>
					<Command.Item
						value="切换主题模式"
						keywords={["theme", "dark", "light", "主题", "深色", "浅色"]}
						onSelect={() => {
							open = false;
							toggleTheme();
						}}
					>
						<SunMoon class="size-4" aria-hidden="true" />
						<span>切换主题模式</span>
					</Command.Item>
					{#if $profiles.length > 0}
						<Command.Item
							value="配置方案：无"
							keywords={["profile", "配置方案"]}
							onSelect={() => {
								open = false;
								void switchProfile(null);
							}}
						>
							<Layers class="size-4" aria-hidden="true" />
							<span class="font-mono">{$activeProfile ?? "无"}</span>
							<span class="text-muted-foreground">清除配置方案</span>
						</Command.Item>
						{#each $profiles as profile (profile.id)}
							<Command.Item
								value={`配置方案：${profile.id}`}
								keywords={["profile", "配置方案"]}
								onSelect={() => {
									open = false;
									void switchProfile(profile.id);
								}}
							>
								<Layers class="size-4" aria-hidden="true" />
								<span class="font-mono">{profile.id}</span>
								<span class="text-muted-foreground">切换配置方案</span>
							</Command.Item>
						{/each}
					{/if}
					{#if $inferencePaused}
						<Command.Item
							value="恢复推理"
							keywords={["resume", "pause", "推理", "暂停"]}
							onSelect={openPauseConfirm}
						>
							<Play class="size-4" aria-hidden="true" />
							<span>恢复推理</span>
						</Command.Item>
					{:else}
						<Command.Item
							value="暂停推理"
							keywords={["pause", "resume", "推理", "暂停", "卸载"]}
							onSelect={openPauseConfirm}
						>
							<Pause class="size-4" aria-hidden="true" />
							<span>暂停推理</span>
						</Command.Item>
					{/if}
					<Command.Item
						value="释放全部模型"
						keywords={["unload", "卸载", "模型", "释放"]}
						disabled={readyCount === 0}
						onSelect={openUnloadConfirm}
					>
						<Trash class="size-4" aria-hidden="true" />
						<span>释放全部模型</span>
					</Command.Item>
				</Command.Group>
			</Command.List>
		</Command.Root>
	</Dialog.Content>
</Dialog.Root>

<!-- Confirmations live outside the palette dialog so they stay mounted after
     the palette closes. Pause copy is shared with 模型调度. -->
<ConfirmDialog
	bind:open={pauseConfirmOpen}
	title={$inferencePaused ? resumeInferenceConfirm.title : pauseInferenceConfirm.title}
	description={$inferencePaused ? resumeInferenceConfirm.description : pauseInferenceConfirm.description}
	confirmLabel={$inferencePaused ? resumeInferenceConfirm.confirmLabel : pauseInferenceConfirm.confirmLabel}
	onconfirm={confirmTogglePause}
/>
<ConfirmDialog
	bind:open={unloadConfirmOpen}
	title={unloadAllConfirm(readyCount).title}
	description={unloadAllConfirm(readyCount).description}
	confirmLabel={unloadAllConfirm(readyCount).confirmLabel}
	tone="destructive"
	onconfirm={doUnloadAll}
/>