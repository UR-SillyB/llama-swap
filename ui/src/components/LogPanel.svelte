<script lang="ts">
  import { tick } from "svelte";
  import { persistentStore } from "../stores/persistent";
  import { connectionState, isDarkMode } from "../stores/theme";
  import { toast } from "../stores/toast";
  import { ansiToHtml } from "../lib/ansi";
  import {
    appendedText,
    countLines,
    filterLogText,
    LogChunkBuffer,
    normalizeLogFontSize,
    type LogFontSize,
  } from "../lib/logChunks";
  import {
    ArrowDown,
    Download,
    Eraser,
    ScrollText,
    Search,
    SearchX,
    Type,
    WrapText,
  } from "@lucide/svelte";
  import { Button } from "$lib/components/ui/button/index.js";
  import { Input } from "$lib/components/ui/input/index.js";
  import { Card } from "$lib/components/ui/card/index.js";
  import * as Tooltip from "$lib/components/ui/tooltip/index.js";
  import { CopyButton, EmptyState, SkeletonRows, StatusBadge } from "./kit/index.js";

  interface Props {
    id: string;
    title: string;
    logData: string;
    /**
     * Stream health for the staleness badge. Defaults to the global
     * /api/events state, which is the only meaningful signal for callers
     * (model detail) that stream logData themselves.
     */
    streamState?: "connected" | "connecting" | "disconnected";
    /** Empty-state hint describing which events appear in this panel. */
    emptyHint?: string;
  }

  let { id, title, logData, streamState, emptyHint }: Props = $props();

  let filterRegex = $state("");

  // id is captured once: the component is keyed by id at its call sites.
  // svelte-ignore state_referenced_locally
  const storedFontSize = persistentStore<LogFontSize | "xxs" | "xs" | "small" | "normal">(
    `logPanel-${id}-fontSize`,
    12,
  );
  // svelte-ignore state_referenced_locally
  const wrapTextStore = persistentStore<boolean>(`logPanel-${id}-wrapText`, false);
  // svelte-ignore state_referenced_locally
  const showFilterStore = persistentStore<boolean>(`logPanel-${id}-showFilter`, false);

  let initialized = false;
  let cleared = $state(false); // read by the empty/skeleton branches below
  let lastIncoming = "";
  let lastEvicted = 0;
  let lastRenderKey = "";
  let pendingScrollDelta = "";
  let frame: number | null = null;
  const buffer = new LogChunkBuffer();
  const htmlByChunkId = new Map<number, string>();

  let displayChunks = $state<{ id: number; html: string }[]>([]);
  let filteredText = $state("");
  let newWhileScrolled = $state(0);

  const fontSize = $derived(normalizeLogFontSize($storedFontSize));
  const fontSizeClass = $derived(
    fontSize === 12 ? "text-xs" : fontSize === 13 ? "text-[13px]" : "text-sm",
  );
  const filter = $derived(filterLogText(filteredText, filterRegex));
  const streamStateValue = $derived(streamState ?? $connectionState);
  const stale = $derived(
    $connectionState === "disconnected" || streamStateValue === "disconnected",
  );

  /**
   * Rebuild the visible chunk list. Stable chunks keep their cached HTML; only
   * the buffer's dirty chunks (the growing tail, a trimmed head) are
   * re-highlighted, and everything only when the filter or theme changed.
   */
  function rebuild(): void {
    const renderKey = `${filterRegex}\u0000${$isDarkMode ? 1 : 0}`;
    const themeOrFilterChanged = renderKey !== lastRenderKey;
    lastRenderKey = renderKey;

    const visible = buffer.visibleChunks;
    const live = new Set<number>();
    for (const chunk of visible) live.add(chunk.id);
    for (const cachedId of htmlByChunkId.keys()) {
      if (!live.has(cachedId)) htmlByChunkId.delete(cachedId);
    }
    const dirty = new Set(buffer.consumeDirtyIds());

    // Every cached page belongs to one filter and theme: drop them all when
    // either changes, or a chunk that no longer matches would keep its old page.
    if (themeOrFilterChanged) htmlByChunkId.clear();

    const next: { id: number; html: string }[] = [];
    for (const chunk of visible) {
      let html = htmlByChunkId.get(chunk.id);
      if (html === undefined || dirty.has(chunk.id)) {
        const source = filterRegex ? filterLogText(chunk.text, filterRegex) : { text: chunk.text, error: false };
        html = source.error || !source.text ? "" : ansiToHtml(source.text, $isDarkMode);
        // "" is cached too: a chunk without matches must not be re-filtered every frame.
        htmlByChunkId.set(chunk.id, html);
      }
      if (html !== "") next.push({ id: chunk.id, html });
    }
    displayChunks = next;
    filteredText = buffer.text;
  }

  function scheduleRender(): void {
    if (frame !== null) return;
    frame = requestAnimationFrame(() => {
      frame = null;
      const delta = pendingScrollDelta;
      pendingScrollDelta = "";
      const added = Math.max(0, countLines(delta) - (buffer.evictedLines - lastEvicted));
      lastEvicted = buffer.evictedLines;
      if (userScrolledUp) {
        newWhileScrolled += added;
      } else {
        void scrollToBottom();
      }
      rebuild();
    });
  }

  // Cancel a queued frame when the panel unmounts.
  $effect(() => () => {
    if (frame !== null) cancelAnimationFrame(frame);
  });

  $effect(() => {
    const next = logData;
    if (!initialized) {
      initialized = true;
      lastIncoming = next;
      buffer.update(next);
      lastRenderKey = `${filterRegex}\u0000${$isDarkMode ? 1 : 0}`;
      rebuild();
      void scrollToBottom();
      return;
    }
    if (next === lastIncoming) return;

    const delta = appendedText(lastIncoming, next);
    lastIncoming = next;
    if (cleared && delta !== null) {
      // 清空 only clears the display; later store appends keep flowing in.
      buffer.appendData(delta);
    } else {
      cleared = false;
      buffer.update(next);
    }
    pendingScrollDelta += delta ?? next;
    scheduleRender();
  });

  // A filter or theme change re-highlights every visible chunk exactly once.
  $effect(() => {
    void filterRegex;
    void $isDarkMode;
    if (!initialized) return;
    scheduleRender();
  });

  function toggleFontSize(): void {
    storedFontSize.set(fontSize === 12 ? 13 : fontSize === 13 ? 14 : 12);
  }

  function toggleWrapText(): void {
    wrapTextStore.update((previous) => !previous);
  }

  function toggleFilter(): void {
    showFilterStore.update((shown) => !shown);
  }

  function clearFilter(): void {
    filterRegex = "";
  }

  function clearDisplay(): void {
    cleared = true;
    buffer.clear();
    // clear() keeps the eviction counter, so the "new lines" count restarts from here.
    lastEvicted = buffer.evictedLines;
    newWhileScrolled = 0;
    htmlByChunkId.clear();
    displayChunks = [];
    filteredText = "";
    toast.info("已清空显示");
  }

  function downloadLogs(): void {
    const blob = new Blob([filter.text], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `${id}-logs.txt`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  let preElement: HTMLPreElement | undefined = $state();
  let userScrolledUp = $state(false);

  function handleScroll(): void {
    if (!preElement) return;
    const { scrollTop, scrollHeight, clientHeight } = preElement;
    userScrolledUp = scrollHeight - scrollTop - clientHeight > 40;
    if (!userScrolledUp) newWhileScrolled = 0;
  }

  async function scrollToBottom(): Promise<void> {
    await tick();
    if (preElement) preElement.scrollTop = preElement.scrollHeight;
    userScrolledUp = false;
    newWhileScrolled = 0;
  }
</script>

<Card class="flex h-full min-h-0 w-full flex-col gap-0 overflow-hidden py-0">
  <div class="flex min-h-12 flex-wrap items-center gap-2 border-b px-3 py-2">
    <div class="flex min-w-0 items-center gap-2">
      <h2 class="truncate text-sm font-semibold">{title}</h2>
      {#if stale}
        <StatusBadge tone="neutral" size="sm" title="日志流已断开，显示的是最近一次收到的日志">
          数据可能已过期
        </StatusBadge>
      {/if}
    </div>

    <div class="ml-auto flex min-w-0 flex-wrap items-center justify-end gap-1">
      <div class="{$showFilterStore ? 'block' : 'hidden'} w-full sm:block sm:w-40 xl:w-52">
        <Input
          type="search"
          class="h-8 text-xs"
          placeholder="过滤（正则）"
          aria-label="过滤日志（正则表达式）"
          aria-invalid={filter.error}
          aria-describedby={filter.error ? `${id}-regex-error` : undefined}
          bind:value={filterRegex}
        />
      </div>

      <div class="sm:hidden">
        <Tooltip.Root>
          <Tooltip.Trigger>
            {#snippet child({ props })}
              <Button
                {...props}
                variant="ghost"
                size="icon-sm"
                class="relative"
                aria-label={$showFilterStore
                  ? "隐藏日志过滤"
                  : filterRegex
                    ? `显示日志过滤（正在过滤：${filterRegex}）`
                    : "显示日志过滤"}
                aria-expanded={$showFilterStore}
                onclick={toggleFilter}
              >
                {#if $showFilterStore}<SearchX />{:else}<Search />{/if}
                <!-- The input may be hidden while its filter still applies. -->
                {#if filterRegex && !$showFilterStore}
                  <span class="bg-primary absolute top-1 right-1 size-1.5 rounded-full" aria-hidden="true"></span>
                {/if}
              </Button>
            {/snippet}
          </Tooltip.Trigger>
          <Tooltip.Content>{$showFilterStore ? "隐藏过滤" : "过滤日志"}</Tooltip.Content>
        </Tooltip.Root>
      </div>

      <Tooltip.Root>
        <Tooltip.Trigger>
          {#snippet child({ props })}
            <Button
              {...props}
              variant="ghost"
              size="icon-sm"
              aria-label={`切换日志字号，当前 ${fontSize} 像素`}
              onclick={toggleFontSize}
            >
              <Type />
              <span class="sr-only">{fontSize}</span>
            </Button>
          {/snippet}
        </Tooltip.Trigger>
        <Tooltip.Content>字号 {fontSize} px · 点击切换 12 / 13 / 14</Tooltip.Content>
      </Tooltip.Root>

      <Tooltip.Root>
        <Tooltip.Trigger>
          {#snippet child({ props })}
            <Button
              {...props}
              variant="ghost"
              size="icon-sm"
              aria-label="切换自动换行"
              aria-pressed={$wrapTextStore}
              onclick={toggleWrapText}
            >
              <WrapText class={$wrapTextStore ? "text-primary" : ""} />
            </Button>
          {/snippet}
        </Tooltip.Trigger>
        <Tooltip.Content>{$wrapTextStore ? "关闭自动换行" : "开启自动换行"}</Tooltip.Content>
      </Tooltip.Root>

      <CopyButton text={filter.text} label="复制日志" />
      <Tooltip.Root>
        <Tooltip.Trigger>
          {#snippet child({ props })}
            <Button {...props} variant="ghost" size="icon-sm" aria-label="下载日志" onclick={downloadLogs}>
              <Download />
            </Button>
          {/snippet}
        </Tooltip.Trigger>
        <Tooltip.Content>下载当前显示的日志（.txt）</Tooltip.Content>
      </Tooltip.Root>
      <Tooltip.Root>
        <Tooltip.Trigger>
          {#snippet child({ props })}
            <Button {...props} variant="ghost" size="icon-sm" aria-label="清空显示" onclick={clearDisplay}>
              <Eraser />
            </Button>
          {/snippet}
        </Tooltip.Trigger>
        <Tooltip.Content>清空本地显示，不影响服务端</Tooltip.Content>
      </Tooltip.Root>
    </div>
  </div>

  {#if filter.error}
    <div id={`${id}-regex-error`} role="alert" class="border-b px-3 py-1.5 text-xs text-destructive-fg">
      正则表达式无效，请修正后再过滤。
    </div>
  {/if}

  <div class="relative min-h-0 flex-1 bg-surface-sunken">
    {#if logData === "" && !cleared && !filterRegex && streamStateValue === "connecting"}
      <div class="h-full overflow-hidden p-3" aria-label="正在加载日志">
        <SkeletonRows rows={5} />
      </div>
    {:else if filter.text === ""}
      <EmptyState
        icon={ScrollText}
        title={filter.error ? "正则表达式无效" : filterRegex ? "没有匹配的日志" : "暂无日志"}
        description={filter.error
          ? "请修正过滤条件；无效的正则表达式不会显示未过滤的日志。"
          : filterRegex
            ? "当前过滤条件没有匹配的日志，请调整条件或清除过滤。"
            : (emptyHint ?? "代理启动、模型加载、健康检查和推理请求等事件会出现在这里。")}
        class="h-full"
      >
        {#snippet action()}
          {#if filterRegex && !filter.error}
            <Button variant="outline" size="sm" onclick={clearFilter}>清除过滤条件</Button>
          {/if}
        {/snippet}
      </EmptyState>
    {:else}
      <pre
        bind:this={preElement}
        onscroll={handleScroll}
        class="h-full overflow-auto p-3 font-mono leading-5 {$wrapTextStore
          ? 'whitespace-pre-wrap break-words'
          : 'whitespace-pre'} {fontSizeClass}"
      >{#each displayChunks as chunk (chunk.id)}<span data-log-chunk={chunk.id}>{@html chunk.html}</span>{/each}</pre>
    {/if}

    {#if userScrolledUp}
      <Button
        variant="outline"
        size="sm"
        class="absolute right-4 bottom-4 z-10 bg-popover"
        onclick={scrollToBottom}
        aria-label={`跳到最新，${newWhileScrolled} 条新日志`}
      >
        <ArrowDown />
        跳到最新（{newWhileScrolled} 条新日志）
      </Button>
    {/if}
  </div>
</Card>
