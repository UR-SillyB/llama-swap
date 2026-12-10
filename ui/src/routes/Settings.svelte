<script lang="ts">
  import { tick } from "svelte";
  import { ArrowUpRight, Check, RotateCcw, Settings } from "@lucide/svelte";
  import { Button } from "$lib/components/ui/button/index.js";
  import { Input } from "$lib/components/ui/input/index.js";
  import * as Label from "$lib/components/ui/label/index.js";
  import * as Switch from "$lib/components/ui/switch/index.js";
  import {
    ConfirmDialog,
    KeyValueList,
    PageContainer,
    PageHeader,
    Panel,
    SegmentedControl,
  } from "../components/kit/index.js";
  import {
    appTitle,
    connectionState,
    isDarkMode,
    themeMode,
    themeName,
    themes,
    type ThemeEntry,
    type ThemeMode,
  } from "../stores/theme";
  import { versionInfo } from "../stores/api";
  import { groupByClass, showCapabilityTags, showUnlistedModels } from "../stores/modelDisplay";
  import { showGenerationStats } from "../stores/generationStats";
  import { toast } from "../stores/toast.js";
  import { routeQuery } from "../lib/urlState";
  import { isComposingKey } from "../lib/ime";
  import { UI_PREF_KEYS, UI_PREF_PREFIXES, resetUiPrefs } from "../lib/uiPrefs";

  const SECTIONS = ["appearance", "panel", "display", "data", "about"] as const;
  type SettingsSection = (typeof SECTIONS)[number];

  const modeOptions: { value: ThemeMode; label: string }[] = [
    { value: "light", label: "浅色" },
    { value: "dark", label: "深色" },
    { value: "system", label: "跟随系统" },
  ];

  const accentThemes = themes.filter((theme) => theme.kind === "accent");
  const classicThemes = themes.filter((theme) => theme.kind === "classic");

  const connectionLabels: Record<string, string> = {
    connected: "已连接",
    connecting: "连接中",
    disconnected: "已断开",
  };

  const hasVersion = $derived(Boolean($versionInfo.version) && $versionInfo.version !== "unknown");
  const fullCommit = $derived($versionInfo.commit && $versionInfo.commit !== "unknown" ? $versionInfo.commit : "");
  const shortCommit = $derived(fullCommit ? fullCommit.substring(0, 7) : "未知");
  const buildDate = $derived($versionInfo.build_date && $versionInfo.build_date !== "unknown" ? $versionInfo.build_date : "未知");
  const eventStreamLabel = $derived(connectionLabels[$connectionState] ?? "未知");

  // svelte-ignore state_referenced_locally
  let titleDraft = $state($appTitle);
  let resetOpen = $state(false);
  let highlightedSection = $state<SettingsSection | null>(null);

  const resetKeyList = [...UI_PREF_KEYS, ...UI_PREF_PREFIXES.map((prefix) => `${prefix}*`)].join("、");

  function normalizeSection(value: string | null): SettingsSection {
    return SECTIONS.includes(value as SettingsSection) ? (value as SettingsSection) : SECTIONS[0];
  }

  // 每个分组都能用 #/settings?section=… 定位；无效值回退到“外观”。没有参数时
  // 不滚动也不高亮，页面停在顶部。
  $effect(() => {
    const requested = $routeQuery.get("section");
    if (requested === null) {
      highlightedSection = null;
      return;
    }
    const section = normalizeSection(requested);
    highlightedSection = section;
    void tick().then(() => {
      document.getElementById(`settings-${section}`)?.scrollIntoView({ block: "start", behavior: "auto" });
    });
    const timer = window.setTimeout(() => {
      highlightedSection = null;
    }, 1600);
    return () => window.clearTimeout(timer);
  });

  function sectionClass(section: SettingsSection): string {
    return `scroll-mt-20 rounded-xl ${highlightedSection === section ? "ring-2 ring-ring/50" : ""}`;
  }

  function swatchFor(theme: ThemeEntry, dark: boolean): string {
    return dark ? theme.swatch.dark : theme.swatch.light;
  }

  function normalizeTitle(value: string): string {
    return value.replace(/[\r\n]/g, "").trim().substring(0, 64) || "llama-swap";
  }

  function saveTitle(): void {
    const next = normalizeTitle(titleDraft);
    titleDraft = next;
    if (next === $appTitle) return;
    appTitle.set(next);
    toast.success("面板标题已保存");
  }

  function handleTitleKeydown(event: KeyboardEvent): void {
    if (event.key !== "Enter" || isComposingKey(event)) return;
    event.preventDefault();
    saveTitle();
    (event.currentTarget as HTMLInputElement).blur();
  }

  function handleReset(): void {
    try {
      const removed = resetUiPrefs(localStorage);
      toast.success(`已清除 ${removed.length} 项界面偏好，正在刷新…`);
      window.setTimeout(() => window.location.reload(), 250);
    } catch (cause) {
      toast.error(cause instanceof Error ? `重置界面偏好失败：${cause.message}` : "重置界面偏好失败");
      throw cause;
    }
  }
</script>

<PageContainer layout="form">
  <PageHeader title="系统设置" description="自定义控制台外观、面板标题、模型显示选项与本地界面数据。" icon={Settings} />

  <div id="settings-appearance" class={sectionClass("appearance")}>
    <Panel title="外观" description="选择浅色或深色模式，以及控制台的强调色或经典主题。">
      <div class="divide-y divide-border">
        <div class="grid gap-3 py-4 first:pt-0 last:pb-0 sm:grid-cols-[1fr_auto] sm:items-center">
          <div class="min-w-0">
            <div class="text-sm font-medium">主题模式</div>
            <p class="text-muted-foreground mt-0.5 text-xs">在浅色、深色或跟随系统外观之间切换。</p>
          </div>
          <SegmentedControl
            options={modeOptions}
            ariaLabel="主题模式"
            bind:value={() => $themeMode, (value) => themeMode.set(value as ThemeMode)}
          />
        </div>

        <div class="grid gap-3 py-4 first:pt-0 last:pb-0 sm:grid-cols-[1fr_auto] sm:items-start">
          <div class="min-w-0">
            <div class="text-sm font-medium">强调色</div>
            <p class="text-muted-foreground mt-0.5 text-xs">只调整品牌与链接颜色，保留中性色界面。</p>
          </div>
          <div class="grid w-full grid-cols-4 gap-2 sm:w-72" role="radiogroup" aria-label="强调色">
            {#each accentThemes as theme (theme.value)}
              {@const selected = $themeName === theme.value}
              <button
                type="button"
                role="radio"
                aria-checked={selected}
                aria-label={theme.label}
                class="flex min-w-0 cursor-pointer flex-col items-center gap-1.5 rounded-lg p-1 outline-none focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:ring-offset-2 focus-visible:ring-offset-background"
                onclick={() => themeName.set(theme.value)}
              >
                <span
                  class={`relative flex size-10 items-center justify-center rounded-lg border border-border/60 ${selected ? "ring-2 ring-ring ring-offset-2 ring-offset-background" : ""}`}
                  style:background={swatchFor(theme, $isDarkMode)}
                >
                  {#if selected}
                    <Check class="size-4 text-primary-foreground" aria-hidden="true" />
                  {/if}
                </span>
                <span class="w-full truncate text-center text-xs" title={theme.label}>{theme.label}</span>
              </button>
            {/each}
          </div>
        </div>

        <div class="grid gap-3 py-4 first:pt-0 last:pb-0 sm:grid-cols-[1fr_auto] sm:items-start">
          <div class="min-w-0">
            <div class="text-sm font-medium">经典主题</div>
            <p class="text-muted-foreground mt-0.5 text-xs">带有完整配色方案的终端、午夜指挥官与护眼主题。</p>
          </div>
          <div class="grid w-full grid-cols-3 gap-2 sm:w-96" role="radiogroup" aria-label="经典主题">
            {#each classicThemes as theme (theme.value)}
              {@const selected = $themeName === theme.value}
              <button
                type="button"
                role="radio"
                aria-checked={selected}
                class={`min-w-0 cursor-pointer rounded-lg border p-2 text-left outline-none transition-colors hover:border-border-strong focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:ring-offset-2 focus-visible:ring-offset-background ${selected ? "border-primary ring-1 ring-ring" : ""}`}
                onclick={() => themeName.set(theme.value)}
              >
                <span class="bg-surface-sunken block h-14 rounded-md border p-2" aria-hidden="true">
                  <span class="flex h-full flex-col gap-1.5">
                    <span class="flex items-center gap-1.5">
                      <span class="size-2 rounded-full" style:background={swatchFor(theme, $isDarkMode)}></span>
                      <span class="h-1.5 flex-1 rounded-sm" style:background={swatchFor(theme, $isDarkMode)}></span>
                    </span>
                    <span class="bg-muted-foreground/35 block h-1.5 w-5/6 rounded-sm"></span>
                    <span class="bg-muted block h-3 w-full rounded-sm"></span>
                  </span>
                </span>
                <span class="mt-2 flex items-center gap-1 text-xs font-medium">
                  {#if selected}<Check class="size-3 shrink-0 text-primary" aria-hidden="true" />{/if}
                  <span class="min-w-0 break-words">{theme.label}</span>
                </span>
              </button>
            {/each}
          </div>
        </div>
      </div>
    </Panel>
  </div>

  <div id="settings-panel" class={sectionClass("panel")}>
    <Panel title="面板" description="设置显示在侧边栏顶部和浏览器标题中的名称。">
      <div class="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-center">
        <div class="min-w-0">
          <Label.Root for="app-title-input" class="text-sm font-medium">面板标题</Label.Root>
          <p class="text-muted-foreground mt-0.5 text-xs">失焦或按 Enter 保存；去除换行与首尾空格，最多 64 个字符。</p>
        </div>
        <Input
          id="app-title-input"
          bind:value={titleDraft}
          class="w-full sm:w-72"
          maxlength={64}
          autocomplete="off"
          onblur={saveTitle}
          onkeydown={handleTitleKeydown}
        />
      </div>
    </Panel>
  </div>

  <div id="settings-display" class={sectionClass("display")}>
    <Panel title="显示" description="控制模型列表和在线测试中的信息密度；这些开关与对应页面共用设置。">
      <div class="divide-y divide-border">
        <div class="grid gap-3 py-4 first:pt-0 last:pb-0 sm:grid-cols-[1fr_auto] sm:items-center">
          <div class="min-w-0">
            <Label.Root for="show-capability-tags" class="text-sm font-medium">显示能力标签</Label.Root>
            <p class="text-muted-foreground mt-0.5 text-xs">在模型列表中显示上下文长度、视觉、工具调用等能力标签。</p>
          </div>
          <Switch.Root id="show-capability-tags" checked={$showCapabilityTags} onCheckedChange={(value) => showCapabilityTags.set(value)} />
        </div>

        <div class="grid gap-3 py-4 first:pt-0 last:pb-0 sm:grid-cols-[1fr_auto] sm:items-center">
          <div class="min-w-0">
            <Label.Root for="show-generation-stats" class="text-sm font-medium">显示生成统计</Label.Root>
            <p class="text-muted-foreground mt-0.5 text-xs">在在线测试与文档助手的回复下方显示 Token 数量、首字延迟和生成速度。</p>
          </div>
          <Switch.Root id="show-generation-stats" checked={$showGenerationStats} onCheckedChange={(value) => showGenerationStats.set(value)} />
        </div>

        <div class="grid gap-3 py-4 first:pt-0 last:pb-0 sm:grid-cols-[1fr_auto] sm:items-center">
          <div class="min-w-0">
            <Label.Root for="group-by-class" class="text-sm font-medium">模型按分类分组</Label.Root>
            <p class="text-muted-foreground mt-0.5 text-xs">在模型页按能力分类分组；与模型页的显示选项共用设置。</p>
          </div>
          <Switch.Root id="group-by-class" checked={$groupByClass} onCheckedChange={(value) => groupByClass.set(value)} />
        </div>

        <div class="grid gap-3 py-4 first:pt-0 last:pb-0 sm:grid-cols-[1fr_auto] sm:items-center">
          <div class="min-w-0">
            <Label.Root for="show-unlisted-models" class="text-sm font-medium">显示未列出的模型</Label.Root>
            <p class="text-muted-foreground mt-0.5 text-xs">在模型页显示上游标记为未列出的模型。</p>
          </div>
          <Switch.Root id="show-unlisted-models" checked={$showUnlistedModels} onCheckedChange={(value) => showUnlistedModels.set(value)} />
        </div>
      </div>
    </Panel>
  </div>

  <div id="settings-data" class={sectionClass("data")}>
    <Panel title="数据" description="恢复本浏览器中的界面布局与显示偏好，不影响服务器数据。">
      <div class="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-center">
        <div class="min-w-0">
          <div class="text-sm font-medium">重置界面偏好</div>
          <p class="text-muted-foreground mt-0.5 text-xs">清除下列偏好并刷新页面；操作前会显示完整键清单。</p>
        </div>
        <Button variant="destructive" size="sm" onclick={() => (resetOpen = true)}>
          <RotateCcw class="size-3.5" />
          重置界面偏好
        </Button>
      </div>
    </Panel>
  </div>

  <div id="settings-about" class={sectionClass("about")}>
    <Panel title="关于" description="当前 llama-swap 的版本、构建和实时事件流信息。">
      <KeyValueList
        columns={2}
        items={[
          { label: "版本", value: versionValue, mono: true },
          { label: "Commit", value: shortCommit, mono: true, copy: fullCommit || undefined },
          { label: "构建时间", value: buildDate, mono: true },
          { label: "事件流状态", value: eventStreamLabel },
        ]}
      />
    </Panel>
  </div>

  <ConfirmDialog
    bind:open={resetOpen}
    title="重置所有界面偏好？"
    description="将恢复主题、面板标题、侧边栏、模型显示、表格、日志、在线测试选择和性能监控时间窗的默认值，然后刷新页面。"
    confirmLabel="重置并刷新"
    tone="destructive"
    onconfirm={handleReset}
  >
    <div class="flex max-h-56 flex-col gap-2 overflow-auto rounded-lg bg-muted p-3 text-xs">
      <div>
        <div class="font-medium">会清除以下 localStorage 键：</div>
        <p class="text-muted-foreground mt-1 font-mono break-all">{resetKeyList}</p>
      </div>
      <p class="text-muted-foreground">
        在线测试的对话历史保存在 IndexedDB 中，会完整保留。不会更改服务器配置或模型数据；sessionStorage 中的 chunk-reload-at 也不会清除。
      </p>
    </div>
  </ConfirmDialog>
</PageContainer>

{#snippet versionValue()}
  {#if hasVersion}
    <a
      href={`https://github.com/mostlygeek/llama-swap/releases/tag/v${$versionInfo.version}`}
      target="_blank"
      rel="noopener noreferrer"
      class="inline-flex items-center gap-1 rounded-sm text-primary outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:ring-offset-2 focus-visible:ring-offset-background"
    >
      {$versionInfo.version}
      <ArrowUpRight aria-hidden="true" />
    </a>
  {:else}
    未知
  {/if}
{/snippet}
