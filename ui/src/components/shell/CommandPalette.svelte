<script lang="ts">
	import { ArrowUpRight, Layers, Pause, Play, SunMoon, Trash } from "@lucide/svelte";
	import { push } from "svelte-spa-router";
	import * as Command from "$lib/components/ui/command/index.js";
	import * as Dialog from "$lib/components/ui/dialog/index.js";
	import { ConfirmDialog, StateDot } from "../kit/index.js";
	import { visibleApps, type ExternalApp } from "$lib/apps.js";
	import { modelStatus } from "$lib/status.js";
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

	// Ready local models only - peer models live on their nodes, not here.
	let readyCount = $derived($models.filter((m) => !m.peerID && m.state === "ready").length);

	function errorMessage(error: unknown): string {
		return error instanceof Error ? error.message : String(error);
	}

	// Close the dialog before navigating (5.3 rule 3).
	async function go(path: string): Promise<void> {
		open = false;
		await push(path);
	}

	// An app is a full page served by an upstream (ui-redesign 12.10), not a
	// hash route: the whole document navigates, optionally to a tool's hash.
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

	async function doPause(): Promise<void> {
		pauseConfirmOpen = false;
		try {
			await pauseInference();
			toast.success("推理已暂停");
		} catch (error) {
			toast.error(`暂停推理失败: ${errorMessage(error)}`);
		}
	}

	async function doResume(): Promise<void> {
		try {
			await resumeInference();
			toast.success("推理已恢复");
		} catch (error) {
			toast.error(`恢复推理失败: ${errorMessage(error)}`);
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
		// Land focus in the search input, not the first tabbable element.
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
			<Command.Input placeholder="搜索页面、模型和操作…" aria-label="搜索页面、模型和操作" bind:ref={inputRef} />
			<Command.List class="max-h-[min(60vh,380px)]">
				<Command.Empty>没有匹配的结果</Command.Empty>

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
								value={`页面 ${app.title}`}
								keywords={app.keywords}
								onSelect={() => openApp(app)}
							>
								<Icon class="size-4" aria-hidden="true" />
								<span>{app.title}</span>
								<ArrowUpRight class="text-subtle-foreground ml-auto size-3.5" aria-hidden="true" />
							</Command.Item>
							{#each app.sections ?? [] as section (section.hash)}
								<Command.Item
									value={`页面 ${app.title} › ${section.title}`}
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
								onSelect={() => {
									open = false;
									void doResume();
								}}
							>
								<Play class="size-4" aria-hidden="true" />
								<span>恢复推理</span>
							</Command.Item>
						{:else}
							<Command.Item
								value="暂停推理"
								keywords={["pause", "resume", "推理", "暂停"]}
								onSelect={() => {
									open = false;
									openPauseConfirm();
								}}
							>
								<Pause class="size-4" aria-hidden="true" />
								<span>暂停推理</span>
							</Command.Item>
						{/if}
						<Command.Item
							value="全部卸载"
							keywords={["unload", "卸载", "模型"]}
							disabled={readyCount === 0}
							onSelect={() => {
								open = false;
								openUnloadConfirm();
							}}
						>
							<Trash class="size-4" aria-hidden="true" />
							<span>全部卸载</span>
						</Command.Item>
				</Command.Group>
			</Command.List>
		</Command.Root>
	</Dialog.Content>
</Dialog.Root>

<!-- Confirmations live outside the palette dialog so they stay mounted after
     the palette closes (the action item closes the palette first). -->
<ConfirmDialog
	bind:open={pauseConfirmOpen}
	title="暂停推理？"
	description="暂停期间，服务器将拒绝所有推理请求；已加载的模型保持加载。"
	confirmLabel="暂停推理"
	onconfirm={doPause}
/>
<ConfirmDialog
	bind:open={unloadConfirmOpen}
	title="卸载全部 {readyCount} 个已就绪的模型？"
	description="全部本地模型将从显存中卸载，再次调用时需要重新加载。"
	confirmLabel="全部卸载"
	tone="destructive"
	onconfirm={doUnloadAll}
/>
