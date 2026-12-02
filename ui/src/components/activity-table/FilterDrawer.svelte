<script lang="ts">
  import {
    activeFilterCount,
    emptyActivityFilters,
    type ActivityFilters,
  } from "../../lib/activityFilters";
  import { Input } from "$lib/components/ui/input/index.js";
  import { Label } from "$lib/components/ui/label/index.js";
  import { Button } from "$lib/components/ui/button/index.js";
  import * as Select from "$lib/components/ui/select/index.js";
  import { SearchInput } from "../kit/index.js";

  // Capped at 100 per ui-redesign 8.4 (a list beyond 100 rows must paginate).
  const PAGE_SIZES = [10, 25, 50, 100];

  interface Props {
    filters: ActivityFilters;
    onchange: (filters: ActivityFilters) => void;
    showRows?: boolean;
    limit?: number;
    onLimitChange?: (limit: number) => void;
    /** Field grid without outer chrome, for embedding in a Sheet. */
    bare?: boolean;
  }

  let { filters, onchange, showRows = false, limit = 25, onLimitChange, bare = false }: Props = $props();

  // Committed on change rather than input so a partially typed number does not
  // trigger a fetch per keystroke.
  function update(patch: Partial<ActivityFilters>) {
    onchange({ ...filters, ...patch });
  }

  // SearchInput debounces locally; mirror its committed value back into the
  // filters through update() so the parent refetches.
  // svelte-ignore state_referenced_locally
  let searchDraft = $state(filters.search);
  $effect(() => {
    searchDraft = filters.search;
  });
  $effect(() => {
    const value = searchDraft;
    if (value !== filters.search) update({ search: value });
  });

  let canClear = $derived(activeFilterCount(filters) > 0);

  const taskOptions: { value: string; label: string }[] = [
    { value: "all", label: "全部" },
    { value: "chat", label: "对话" },
    { value: "embedding", label: "向量" },
    { value: "rerank", label: "重排" },
    { value: "image_generation", label: "生图" },
    { value: "speech", label: "语音合成" },
    { value: "transcription", label: "语音转写" },
  ];

  function taskLabel(value: string): string {
    if (value === "") return "全部";
    return taskOptions.find((option) => option.value === value)?.label ?? value;
  }
</script>

{#snippet fields()}
  <div class="flex flex-col gap-1.5">
    <Label for="filter-search" class="text-muted-foreground text-xs">搜索</Label>
    <SearchInput
      bind:value={searchDraft}
      placeholder="模型、路径、错误…"
      label="搜索请求"
      pageSearch
    />
  </div>

  <div class="flex flex-col gap-1.5">
    <span class="text-muted-foreground text-xs">状态</span>
    <Select.Root
      type="single"
      value={filters.status || "all"}
      onValueChange={(value) => update({ status: value === "all" ? "" : value })}
    >
      <Select.Trigger size="sm" class="h-8 w-full text-xs">
        {filters.status === "error" ? "仅错误" : filters.status === "2xx" ? "2xx 正常" : filters.status || "全部"}
      </Select.Trigger>
      <Select.Content>
        <Select.Item value="all">全部</Select.Item>
        <Select.Item value="error">仅错误</Select.Item>
        <Select.Item value="2xx">2xx 正常</Select.Item>
        <Select.Item value="4xx">4xx</Select.Item>
        <Select.Item value="5xx">5xx</Select.Item>
      </Select.Content>
    </Select.Root>
  </div>

  <div class="flex flex-col gap-1.5">
    <span class="text-muted-foreground text-xs">任务类型</span>
    <Select.Root
      type="single"
      value={filters.task || "all"}
      onValueChange={(value) => update({ task: value === "all" ? "" : value })}
    >
      <Select.Trigger size="sm" class="h-8 w-full text-xs">
        {taskLabel(filters.task)}
      </Select.Trigger>
      <Select.Content>
        {#each taskOptions as option (option.value)}
          <Select.Item value={option.value}>{option.label}</Select.Item>
        {/each}
      </Select.Content>
    </Select.Root>
  </div>

  <div class="flex flex-col gap-1.5">
    <Label for="filter-min-dur" class="text-muted-foreground text-xs">最小耗时 (ms)</Label>
    <Input
      id="filter-min-dur"
      type="number"
      min="1"
      step="100"
      placeholder="如 10000"
      class="h-8 text-xs"
      value={filters.minDurationMs}
      onchange={(event) => update({ minDurationMs: event.currentTarget.value })}
    />
  </div>

  <div class="flex flex-col gap-1.5">
    <Label for="filter-max-tps" class="text-muted-foreground text-xs">最大速度 (tok/s)</Label>
    <Input
      id="filter-max-tps"
      type="number"
      min="0.1"
      step="0.5"
      placeholder="如 5"
      class="h-8 text-xs"
      value={filters.maxTPS}
      onchange={(event) => update({ maxTPS: event.currentTarget.value })}
    />
  </div>

  <div class="flex flex-col gap-1.5">
    <span class="text-muted-foreground text-xs">抓包状态</span>
    <Select.Root
      type="single"
      value={filters.hasCapture || "all"}
      onValueChange={(value) => update({ hasCapture: value === "all" ? "" : value })}
    >
      <Select.Trigger size="sm" class="h-8 w-full text-xs">
        {filters.hasCapture === "true" ? "有抓包" : filters.hasCapture === "false" ? "无抓包" : "全部"}
      </Select.Trigger>
      <Select.Content>
        <Select.Item value="all">全部</Select.Item>
        <Select.Item value="true">有抓包</Select.Item>
        <Select.Item value="false">无抓包</Select.Item>
      </Select.Content>
    </Select.Root>
  </div>

  <div class="flex flex-col gap-1.5">
    <Label for="filter-min-id" class="text-muted-foreground text-xs">起始 ID</Label>
    <Input
      id="filter-min-id"
      type="number"
      min="1"
      step="1"
      placeholder="最小"
      class="h-8 text-xs"
      value={filters.minID}
      onchange={(event) => update({ minID: event.currentTarget.value })}
    />
  </div>

  <div class="flex flex-col gap-1.5">
    <Label for="filter-max-id" class="text-muted-foreground text-xs">结束 ID</Label>
    <Input
      id="filter-max-id"
      type="number"
      min="1"
      step="1"
      placeholder="最大"
      class="h-8 text-xs"
      value={filters.maxID}
      onchange={(event) => update({ maxID: event.currentTarget.value })}
    />
  </div>
{/snippet}

{#snippet rowsPicker()}
  {#if showRows && onLimitChange}
    <div class="flex items-center gap-2">
      <span class="text-muted-foreground text-xs">每页行数</span>
      <Select.Root
        type="single"
        value={String(limit)}
        onValueChange={(value) => onLimitChange(Number(value))}
      >
        <Select.Trigger size="sm" class="h-8 w-[5rem] text-xs">
          {limit}
        </Select.Trigger>
        <Select.Content>
          {#each PAGE_SIZES as size (size)}
            <Select.Item value={String(size)}>{size}</Select.Item>
          {/each}
        </Select.Content>
      </Select.Root>
    </div>
  {/if}
{/snippet}

{#snippet clearButton()}
  <Button
    variant="ghost"
    size="sm"
    class="h-8 text-xs"
    disabled={!canClear}
    onclick={() => onchange(emptyActivityFilters())}
  >
    清除筛选
  </Button>
{/snippet}

{#if bare}
  <div class="flex flex-col gap-4">
    <div class="grid grid-cols-2 gap-3">
      {@render fields()}
    </div>
    <div class="flex items-center justify-between gap-2">
      {@render clearButton()}
      {@render rowsPicker()}
    </div>
  </div>
{:else}
  <!-- Fluid columns instead of the old fixed widths (ui-redesign 7.1). -->
  <div class="bg-muted/30 px-4 py-3">
    <div class="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
      {@render fields()}
    </div>
    <div class="mt-3 flex items-center justify-between gap-2">
      {@render clearButton()}
      {@render rowsPicker()}
    </div>
  </div>
{/if}
