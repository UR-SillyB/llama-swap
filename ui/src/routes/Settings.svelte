<script lang="ts">
  import { connectionState, themeName, themeMode, themes, type ThemeMode, type ThemeName } from "../stores/theme";
  import { versionInfo } from "../stores/api";
  import { showCapabilityTags } from "../stores/modelDisplay";
  import { showGenerationStats } from "../stores/generationStats";
  import * as Card from "$lib/components/ui/card/index.js";
  import * as Select from "$lib/components/ui/select/index.js";
  import * as Switch from "$lib/components/ui/switch/index.js";
  import * as Label from "$lib/components/ui/label/index.js";
  import { Boxes, Info, MessageSquare, Palette, Settings } from "@lucide/svelte";

  const modes: { value: ThemeMode; label: string }[] = [
    { value: "light", label: "浅色模式" },
    { value: "dark", label: "深色模式" },
    { value: "system", label: "跟随系统" },
  ];

  const themeSwatches: Record<ThemeName, string> = {
    default: "#0891b2",
    ocean: "#3b82f6",
    violet: "#8b5cf6",
    emerald: "#10b981",
    rose: "#f43f5e",
    amber: "#f59e0b",
    slate: "#475569",
    sunset: "#f97316",
    terminal: "#168f3f",
    mc: "#007a7a",
    solarized: "#268bd2",
  };

  const connectionLabels: Record<string, string> = {
    connected: "已连接",
    connecting: "连接中",
    disconnected: "已断开",
  };

  let themeLabel = $derived(themes.find((t) => t.value === $themeName)?.label ?? "默认");
  let modeLabel = $derived(modes.find((m) => m.value === $themeMode)?.label ?? "跟随系统");
</script>

<div class="mx-auto flex w-full max-w-3xl flex-col gap-4 pb-8">
  <Card.Root class="gap-0 py-0">
    <Card.Header class="flex flex-row items-center gap-3 px-4 py-3.5 sm:px-5">
      <span class="bg-primary/10 text-primary flex size-9 shrink-0 items-center justify-center rounded-xl border border-primary/20">
        <Settings class="size-4.5" />
      </span>
      <div>
        <h2 class="text-base font-semibold">系统设置</h2>
        <p class="text-muted-foreground mt-0.5 text-xs">
          自定义控制台外观主题、模型标签展示偏好、对话统计开关及版本信息。
        </p>
      </div>
    </Card.Header>
  </Card.Root>

  <Card.Root class="gap-0 py-0">
    <Card.Header class="flex flex-row items-center gap-2 border-b border-border/70 px-4 py-3 sm:px-5">
      <Palette class="text-primary size-4" />
      <Card.Title class="text-sm font-semibold">外观与主题</Card.Title>
    </Card.Header>
    <Card.Content class="divide-y divide-border/60 p-0">
      <div class="flex items-center justify-between gap-4 px-4 py-3.5 sm:px-5">
        <div>
          <div class="text-sm font-medium">主题配色</div>
          <p class="text-muted-foreground mt-0.5 text-xs">选择控制面板的整体色彩风格与强调色。</p>
        </div>
        <Select.Root
          type="single"
          value={$themeName}
          onValueChange={(v) => v && themeName.set(v as typeof $themeName)}
        >
          <Select.Trigger class="w-44">
            <span class="flex items-center gap-2">
              <span class="size-2.5 shrink-0 rounded-full" style:background={themeSwatches[$themeName]}></span>
              <span>{themeLabel}</span>
            </span>
          </Select.Trigger>
          <Select.Content>
            {#each themes as theme (theme.value)}
              <Select.Item value={theme.value}>
                <span class="flex items-center gap-2">
                  <span class="size-2.5 shrink-0 rounded-full" style:background={themeSwatches[theme.value]}></span>
                  <span>{theme.label}</span>
                </span>
              </Select.Item>
            {/each}
          </Select.Content>
        </Select.Root>
      </div>

      <div class="flex items-center justify-between gap-4 px-4 py-3.5 sm:px-5">
        <div>
          <div class="text-sm font-medium">显示模式</div>
          <p class="text-muted-foreground mt-0.5 text-xs">在浅色、深色或跟随系统外观之间切换。</p>
        </div>
        <Select.Root
          type="single"
          value={$themeMode}
          onValueChange={(v) => v && themeMode.set(v as ThemeMode)}
        >
          <Select.Trigger class="w-44">{modeLabel}</Select.Trigger>
          <Select.Content>
            {#each modes as mode (mode.value)}
              <Select.Item value={mode.value}>{mode.label}</Select.Item>
            {/each}
          </Select.Content>
        </Select.Root>
      </div>
    </Card.Content>
  </Card.Root>

  <Card.Root class="gap-0 py-0">
    <Card.Header class="flex flex-row items-center gap-2 border-b border-border/70 px-4 py-3 sm:px-5">
      <Boxes class="text-primary size-4" />
      <Card.Title class="text-sm font-semibold">模型与对话显示</Card.Title>
    </Card.Header>
    <Card.Content class="divide-y divide-border/60 p-0">
      <div class="flex items-start justify-between gap-4 px-4 py-3.5 sm:px-5">
        <div>
          <Label.Root for="show-capability-tags" class="text-sm font-medium">显示模型能力标签</Label.Root>
          <p class="text-muted-foreground mt-0.5 text-xs">
            在模型列表旁展示所有能力标签（如视觉、工具调用、上下文长度等），与详情页保持一致。
          </p>
        </div>
        <Switch.Root
          id="show-capability-tags"
          checked={$showCapabilityTags}
          onCheckedChange={(v) => showCapabilityTags.set(v)}
        />
      </div>

      <div class="flex items-start justify-between gap-4 px-4 py-3.5 sm:px-5">
        <div>
          <Label.Root for="show-generation-stats" class="flex items-center gap-1.5 text-sm font-medium">
            <MessageSquare class="text-muted-foreground size-3.5" />
            <span>显示对话生成统计</span>
          </Label.Root>
          <p class="text-muted-foreground mt-0.5 text-xs">
            在在线测试与文档助手的每条回复下方显示 Token 数量、首字延迟及生成速度明细。
          </p>
        </div>
        <Switch.Root
          id="show-generation-stats"
          checked={$showGenerationStats}
          onCheckedChange={(v) => showGenerationStats.set(v)}
        />
      </div>
    </Card.Content>
  </Card.Root>

  <Card.Root class="gap-0 py-0">
    <Card.Header class="flex flex-row items-center gap-2 border-b border-border/70 px-4 py-3 sm:px-5">
      <Info class="text-primary size-4" />
      <Card.Title class="text-sm font-semibold">运行与构建信息</Card.Title>
    </Card.Header>
    <Card.Content class="p-4 sm:p-5">
      <dl class="grid gap-3 text-sm sm:grid-cols-2">
        <div class="bg-muted/35 border-border/60 flex items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5">
          <dt class="text-muted-foreground text-xs">事件流状态</dt>
          <dd class="font-medium">{connectionLabels[$connectionState] ?? "未知"}</dd>
        </div>
        <div class="bg-muted/35 border-border/60 flex items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5">
          <dt class="text-muted-foreground text-xs">版本</dt>
          <dd class="font-mono text-xs font-medium">{$versionInfo?.version ?? "未知"}</dd>
        </div>
        <div class="bg-muted/35 border-border/60 flex items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5">
          <dt class="text-muted-foreground text-xs">提交哈希</dt>
          <dd class="font-mono text-xs font-medium">{$versionInfo?.commit?.substring(0, 7) ?? "未知"}</dd>
        </div>
        <div class="bg-muted/35 border-border/60 flex items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5">
          <dt class="text-muted-foreground text-xs">构建时间</dt>
          <dd class="font-mono text-xs font-medium">{$versionInfo?.build_date ?? "未知"}</dd>
        </div>
      </dl>
    </Card.Content>
  </Card.Root>
</div>
