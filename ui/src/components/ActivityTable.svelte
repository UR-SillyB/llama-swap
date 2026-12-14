<script lang="ts">
  import type { ActivityLogEntry, InflightRequestEntry, ReqRespCapture } from "../lib/types";
  import { cancelInflightRequest, deleteCapture, getCapture, uiConfig } from "../stores/api";
  import { persistentStore } from "../stores/persistent";
  import { toast } from "../stores/toast";
  import { flip } from "svelte/animate";
  import { tick } from "svelte";
  import { SvelteSet } from "svelte/reactivity";
  import CaptureDialog from "./CaptureDialog.svelte";
  import {
    type ColumnDef,
    type SortingState,
    type VisibilityState,
    getCoreRowModel,
    getSortedRowModel,
  } from "@tanstack/table-core";
  import {
    FlexRender,
    createSvelteTable,
    renderComponent,
  } from "$lib/components/ui/data-table/index.js";
  import * as Table from "$lib/components/ui/table/index.js";
  import * as Card from "$lib/components/ui/card/index.js";
  import * as DropdownMenu from "$lib/components/ui/dropdown-menu/index.js";
  import * as Select from "$lib/components/ui/select/index.js";
  import { Button } from "$lib/components/ui/button/index.js";
  import {
    Columns3,
    ChevronLeft,
    ChevronRight,
    ChevronsLeft,
    ChevronsRight,
    ArrowUp,
    ArrowDown,
    ArrowUpDown,
    CircleX,
    Download,
    GripVertical,
    ListFilter,
    Loader2,
  } from "@lucide/svelte";
  import FilterDrawer from "./activity-table/FilterDrawer.svelte";
  import { activeFilterCount, type ActivityFilters } from "../lib/activityFilters";
  import HeaderLabel from "./activity-table/HeaderLabel.svelte";
  import ViewCaptureButton from "./activity-table/ViewCaptureButton.svelte";
  import MetaCell from "./activity-table/MetaCell.svelte";
  import ModelLink from "./activity-table/ModelLink.svelte";
  import MiddleEllipsis from "./activity-table/MiddleEllipsis.svelte";
  import SourceCell from "./activity-table/SourceCell.svelte";
  import SpeedCell from "./activity-table/SpeedCell.svelte";
  import StatusOrTaskCell from "./activity-table/StatusOrTaskCell.svelte";
  import ExportDialog from "./activity-table/ExportDialog.svelte";
  import { EmptyState, ErrorState, Panel, SkeletonRows, StatusBadge } from "./kit/index.js";
  import RelativeTime from "./shell/RelativeTime.svelte";
  import { cn } from "$lib/utils.js";
  import { formatDuration } from "../lib/format";
  import { buildActivityMarkdown, formatDrafted, formatPerRound } from "../lib/activityExport";
  import { elementToPngBlob } from "../lib/tableImage";
  import { formatBytes, liveElapsedMs, requestHeader, sessionID } from "../lib/inflight";
  import { mergeColumnVisibility } from "../lib/columnPrefs";

  // Page sizes stay within 100 per ui-redesign 8.4.
  const PAGE_SIZES = [10, 25, 50, 100];

  interface Props {
    metrics: ActivityLogEntry[];
    inflightRequests?: InflightRequestEntry[];
    storagePrefix: string;
    showModelColumn?: boolean;
    showSourceColumn?: boolean;
    showInflight?: boolean;
    showPagination?: boolean;
    page?: number;
    limit?: number;
    total?: number;
    totalPages?: number;
    onPageChange?: (page: number) => void;
    onPageSizeChange?: (limit: number) => void;
    sort?: string;
    order?: "asc" | "desc";
    onSortChange?: (sort: string, order: "asc" | "desc") => void;
    title?: string;
    compact?: boolean;
    emptyMessage?: string;
    cardClass?: string;
    filters?: ActivityFilters;
    onFiltersChange?: (filters: ActivityFilters) => void;
    // --- Added by WP7 (all optional; existing call sites keep working) -----
    /** Managed from outside (the page header's 筛选 control). undefined = the
     *  table owns the toggle and persists it under `${storagePrefix}-filter-open`. */
    filterOpen?: boolean | undefined;
    /** Hides the table's own filter toggle (the page header owns 筛选). */
    showFilterToggle?: boolean;
    /** Hides the table's export button (the page header owns 导出). */
    showExport?: boolean;
    /** Set false on phones, where the filter fields live in a Sheet. */
    filtersInline?: boolean;
    /** Keeps the capture dialog's 筛选此模型 action on the current page. */
    onCaptureFilterModel?: (model: string) => void;
    /** Small spinner next to the title while the parent refetches. */
    refreshing?: boolean;
    /** Completed requests that are not on this (post-page-1) view yet. */
    newCount?: number;
    /** True when the live stream is down and the rows may be stale. */
    staleData?: boolean;
    /** First load without rows: skeleton instead of the empty state. */
    loading?: boolean;
    /** Latest fetch failure message; offers 重试 when there are no rows. */
    error?: string;
    onretry?: () => void;
  }

  let {
    metrics,
    inflightRequests = [],
    storagePrefix,
    showModelColumn = true,
    showSourceColumn = true,
    showInflight = true,
    showPagination = false,
    page = 1,
    limit = 25,
    total = metrics.length,
    totalPages = metrics.length > 0 ? 1 : 0,
    onPageChange,
    onPageSizeChange,
    sort,
    order = "desc",
    onSortChange,
    title,
    compact = false,
    emptyMessage = "暂无请求活动记录",
    cardClass = "",
    filters,
    onFiltersChange,
    filterOpen = $bindable(undefined),
    showFilterToggle = true,
    showExport = true,
    filtersInline = true,
    onCaptureFilterModel,
    refreshing = false,
    newCount = 0,
    staleData = false,
    loading = false,
    error,
    onretry,
  }: Props = $props();

  // The filter drawer only renders when the parent owns filter state.
  let filtersEnabled = $derived(!!filters && !!onFiltersChange);
  let filterCount = $derived(filters ? activeFilterCount(filters) : 0);

  // svelte-ignore state_referenced_locally
  const storedFilterOpen = persistentStore<boolean>(`${storagePrefix}-filter-open`, false);
  // svelte-ignore state_referenced_locally
  let internalFilterOpen = $state($storedFilterOpen);
  let filterOpenResolved = $derived(filterOpen ?? internalFilterOpen);

  function setFilterOpen(open: boolean) {
    if (filterOpen === undefined) {
      internalFilterOpen = open;
      storedFilterOpen.set(open);
    } else {
      filterOpen = open;
    }
  }

  interface ColMeta {
    id: string;
    label: string;
    defaultVisible: boolean;
  }

  function buildColumnMeta(withModel: boolean, withSource: boolean): ColMeta[] {
    const cols: ColMeta[] = [
      { id: "id", label: "ID", defaultVisible: true },
      { id: "time", label: "时间", defaultVisible: true },
    ];
    if (withSource) cols.push({ id: "src", label: "来源/调用方", defaultVisible: true });
    if (withModel) cols.push({ id: "model", label: "模型", defaultVisible: true });
    cols.push(
      { id: "task", label: "任务", defaultVisible: true },
      { id: "req_path", label: "路径", defaultVisible: false },
      { id: "resp_status_code", label: "状态码", defaultVisible: true },
      { id: "resp_content_type", label: "内容类型", defaultVisible: false },
      { id: "cached", label: "缓存", defaultVisible: true },
      { id: "prompt", label: "提示词", defaultVisible: true },
      { id: "generated", label: "已生成", defaultVisible: true },
      { id: "drafted", label: "草稿接受率", defaultVisible: false },
      { id: "draft_acc_per_round", label: "每轮接受", defaultVisible: false },
      { id: "draft_per_round", label: "每轮草稿", defaultVisible: false },
      { id: "queue_ms", label: "上游排队", defaultVisible: false },
      { id: "cache_restore_ms", label: "KV 恢复", defaultVisible: false },
      { id: "prompt_ms", label: "预填充耗时", defaultVisible: false },
      { id: "decode_ms", label: "解码耗时", defaultVisible: false },
      { id: "prompt_speed", label: "预填充", defaultVisible: true },
      { id: "gen_speed", label: "解码", defaultVisible: true },
      { id: "ttft", label: "首字延迟", defaultVisible: true },
      { id: "queue", label: "排队耗时", defaultVisible: true },
      { id: "duration", label: "总耗时", defaultVisible: true },
      { id: "capture", label: "抓包", defaultVisible: true },
      { id: "meta", label: "元数据", defaultVisible: false }
    );
    return cols;
  }

  let columnMeta = $derived(buildColumnMeta(showModelColumn, showSourceColumn));

  let columnLabelMap = $derived(
    Object.fromEntries(columnMeta.map((c) => [c.id, c.label])) as Record<string, string>
  );

  let defaultVisibility = $derived.by(() => {
    const v: VisibilityState = {};
    for (const c of columnMeta) v[c.id] = c.defaultVisible;
    return v;
  });

  // svelte-ignore state_referenced_locally
  const storedVisibility = persistentStore<VisibilityState>(
    `${storagePrefix}-columns`,
    {}
  );

  // svelte-ignore state_referenced_locally
  // Merge over the defaults: keys missing from older saved settings must
  // keep their intended default, not fall through to TanStack's visible.
  let columnVisibility = $state<VisibilityState>(
    mergeColumnVisibility(defaultVisibility, $storedVisibility)
  );

  // svelte-ignore state_referenced_locally
  const storedColumnOrder = persistentStore<string[]>(`${storagePrefix}-column-order`, []);

  let defaultColumnOrder = $derived(columnMeta.map((c) => c.id));

  // svelte-ignore state_referenced_locally
  let columnOrder = $state<string[]>(
    $storedColumnOrder.length > 0 ? $storedColumnOrder : defaultColumnOrder
  );

  // Reconcile stored order against the current column set: drop stale ids
  // and append any new ones so all columns are always represented.
  $effect(() => {
    const known = new Set(columnMeta.map((c) => c.id));
    const order = columnOrder;
    const hasStale = order.some((k) => !known.has(k));
    const missing = columnMeta.filter((c) => !order.includes(c.id)).map((c) => c.id);
    if (hasStale || missing.length > 0) {
      const cleaned = order.filter((k) => known.has(k));
      columnOrder = [...cleaned, ...missing];
      storedColumnOrder.set(columnOrder);
    }
  });

  function buildInflightColumnMeta(withModel: boolean): ColMeta[] {
    const cols: ColMeta[] = [
      { id: "cancel", label: "操作", defaultVisible: true },
      { id: "elapsed", label: "已耗时", defaultVisible: true },
    ];
    if (withModel) cols.push({ id: "model", label: "模型", defaultVisible: true });
    cols.push(
      { id: "request", label: "请求", defaultVisible: true },
      { id: "identity", label: "来源地址", defaultVisible: true },
      { id: "user_agent", label: "客户端 (UA)", defaultVisible: true },
      { id: "session_id", label: "会话 ID", defaultVisible: true },
      { id: "bytes_received", label: "已接收字节", defaultVisible: true }
    );
    return cols;
  }

  let inflightColumnMeta = $derived(buildInflightColumnMeta(showModelColumn));
  let inflightColumnLabelMap = $derived(
    Object.fromEntries(inflightColumnMeta.map((column) => [column.id, column.label])) as Record<string, string>
  );
  let inflightDefaultVisibility = $derived.by(() => {
    const visibility: VisibilityState = {};
    for (const column of inflightColumnMeta) visibility[column.id] = column.defaultVisible;
    return visibility;
  });

  // svelte-ignore state_referenced_locally
  const storedInflightVisibility = persistentStore<VisibilityState>(
    `${storagePrefix}-inflight-columns`,
    {}
  );
  // svelte-ignore state_referenced_locally
  let inflightColumnVisibility = $state<VisibilityState>(
    mergeColumnVisibility(inflightDefaultVisibility, $storedInflightVisibility)
  );
  // svelte-ignore state_referenced_locally
  const storedInflightColumnOrder = persistentStore<string[]>(
    `${storagePrefix}-inflight-column-order`,
    []
  );
  let inflightDefaultColumnOrder = $derived(inflightColumnMeta.map((column) => column.id));
  // svelte-ignore state_referenced_locally
  let inflightColumnOrder = $state<string[]>(
    $storedInflightColumnOrder.length > 0
      ? $storedInflightColumnOrder
      : inflightDefaultColumnOrder
  );
  let visibleInflightColumns = $derived(
    inflightColumnOrder.filter((id) => inflightColumnVisibility[id] !== false)
  );

  $effect(() => {
    const known = new Set(inflightColumnMeta.map((column) => column.id));
    const hasStale = inflightColumnOrder.some((id) => !known.has(id));
    const missing = inflightColumnMeta
      .filter((column) => !inflightColumnOrder.includes(column.id))
      .map((column) => column.id);
    if (hasStale || missing.length > 0) {
      inflightColumnOrder = [
        ...inflightColumnOrder.filter((id) => known.has(id)),
        ...missing,
      ];
      storedInflightColumnOrder.set(inflightColumnOrder);
    }
  });

  // When onSortChange is provided the table sorts on the server: the sort
  // state is driven by the sort/order props and toggles are forwarded to the
  // parent. Otherwise it falls back to client-side sorting of the current page.
  let localSorting = $state<SortingState>([]);
  let inflightOpen = $state(true);
  let hadInflightRequests = false;
  let sorting = $derived<SortingState>(
    onSortChange ? (sort ? [{ id: sort, desc: order === "desc" }] : []) : localSorting
  );

  let selectedCapture = $state<ReqRespCapture | null>(null);
  let selectedActivity = $state<ActivityLogEntry | null>(null);
  let dialogOpen = $state(false);
  let exportOpen = $state(false);
  let exportTab = $state<"markdown" | "screenshot">("markdown");
  let exportMarkdown = $state("");
  let tableEl = $state<HTMLTableElement | null>(null);
  let loadingCaptureId = $state<number | null>(null);
  let cancelingInflightIds = $state<string[]>([]);
  let inflightNowMs = $state(performance.now());

  // A request arriving after an idle period opens the panel; a manual collapse
  // remains effective until the next idle-to-active transition.
  $effect(() => {
    const hasRequests = inflightRequests.length > 0;
    if (hasRequests && !hadInflightRequests) inflightOpen = true;
    hadInflightRequests = hasRequests;
  });

  // Only run the clock while the in-flight card is open.
  $effect(() => {
    if (!showInflight || !inflightOpen || inflightRequests.length === 0) return;

    // Refresh synchronously when the first request appears so the initial
    // render does not use the timestamp from when this component mounted.
    let last = performance.now();
    inflightNowMs = performance.now();

    // Throttle to 125ms; the elapsed time doesn't need updating every frame.
    let frame = 0;
    const tickFn = () => {
      const now = performance.now();
      if (now - last >= 125) {
        last = now;
        inflightNowMs = now;
      }
      frame = requestAnimationFrame(tickFn);
    };
    frame = requestAnimationFrame(tickFn);

    return () => cancelAnimationFrame(frame);
  });

  async function viewCapture(entry: ActivityLogEntry) {
    if (!entry.capture_id) return;
    loadingCaptureId = entry.id;
    const capture = await getCapture(entry.capture_id);
    loadingCaptureId = null;
    if (!capture) {
      // Pruned, or deleted from another tab since this row was fetched.
      deletedCaptureIds.add(entry.capture_id);
      toast.error("加载抓包失败，记录可能已过期");
      return;
    }
    // The dialog's Summary tab reads the activity record; keep the row that was
    // clicked rather than re-looking it up, since rows refresh underneath.
    selectedActivity = entry;
    selectedCapture = capture;
    dialogOpen = true;
  }

  // Rows come from the parent and refresh on their own schedule, so hide a
  // deleted capture's View button here until the next refresh drops it.
  const deletedCaptureIds = new SvelteSet<string>();

  async function deleteSelectedCapture() {
    const id = selectedActivity?.capture_id;
    if (!id) return;
    await deleteCapture(id);
    deletedCaptureIds.add(id);
    // The user may have closed this dialog and opened another capture while
    // the delete was in flight.
    if (selectedActivity?.capture_id === id) closeDialog();
  }

  function closeDialog() {
    dialogOpen = false;
    selectedCapture = null;
    selectedActivity = null;
  }

  // Built on demand rather than in a $derived: the source only matters while
  // the dialog is open, and activity refreshes land every second.
  function openExport() {
    exportMarkdown = buildActivityMarkdown(
      table.getRowModel().rows.map((row) => row.original),
      exportColumns
    );
    exportTab = "markdown";
    exportOpen = true;
  }

  /** Opens the export dialog straight onto the screenshot tab (page header's 导出 ▾). */
  export function openExportDialog(tab: "markdown" | "screenshot" = "markdown") {
    exportMarkdown = buildActivityMarkdown(
      table.getRowModel().rows.map((row) => row.original),
      exportColumns
    );
    exportTab = tab;
    exportOpen = true;
  }

  function closeExport() {
    exportOpen = false;
    exportMarkdown = "";
  }

  // Rasterize the table for the Screenshot tab. Meta and Capture must never
  // appear in an export: Capture is a button that fetches a body on click, and
  // Meta is free-form and unbounded. Both are temporarily hidden (if currently
  // visible) so the raster omits those columns, then restored afterwards.
  async function captureScreenshot(): Promise<Blob> {
    if (!tableEl) throw new Error("No table to export");
    const restore: string[] = [];
    for (const id of ["meta", "capture"]) {
      const column = table.getColumn(id);
      if (column?.getIsVisible()) {
        column.toggleVisibility(false);
        restore.push(id);
      }
    }
    // Let Svelte render the hidden columns out of the DOM before rasterizing.
    await tick();
    try {
      return await elementToPngBlob(tableEl);
    } finally {
      // Restore on failure too, or a rejected capture leaves the columns hidden.
      for (const id of restore) table.getColumn(id)?.toggleVisibility(true);
    }
  }

  async function cancelInflight(id: string) {
    if (cancelingInflightIds.includes(id)) return;
    cancelingInflightIds = [...cancelingInflightIds, id];
    try {
      await cancelInflightRequest(id);
    } catch (err) {
      toast.error(`取消请求失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      cancelingInflightIds = cancelingInflightIds.filter((current) => current !== id);
    }
  }

  function buildColumns(withModel: boolean, withSource: boolean): ColumnDef<ActivityLogEntry>[] {
    const cols: ColumnDef<ActivityLogEntry>[] = [
      {
        id: "id",
        accessorKey: "id",
        header: "ID",
        cell: ({ row }) => String(row.original.id),
      },
      {
        id: "time",
        accessorKey: "timestamp",
        header: "时间",
        cell: ({ row }) => renderComponent(RelativeTime, { ts: row.original.timestamp, class: "text-xs" }),
      },
    ];

    if (withSource) {
      cols.push({
        id: "src",
        accessorKey: "src",
        header: "来源/调用方",
        cell: ({ row }) => renderComponent(SourceCell, { source: row.original.src }),
      });
    }

    if (withModel) {
      cols.push({
        id: "model",
        accessorKey: "model",
        header: "模型",
        cell: ({ row }) =>
          renderComponent(ModelLink, { model: row.original.model }),
      });
    }

    cols.push(
      {
        id: "task",
        accessorKey: "task",
        header: "任务类型",
        cell: ({ row }) => renderComponent(StatusOrTaskCell, { kind: "task", value: row.original.task }),
      },
      {
        id: "req_path",
        accessorKey: "req_path",
        header: "路径",
        cell: ({ row }) => row.original.req_path || "-",
      },
      {
        id: "resp_status_code",
        accessorKey: "resp_status_code",
        header: "状态码",
        cell: ({ row }) => renderComponent(StatusOrTaskCell, { kind: "status", value: row.original.resp_status_code }),
      },
      {
        id: "resp_content_type",
        accessorKey: "resp_content_type",
        header: "内容类型",
        cell: ({ row }) => row.original.resp_content_type || "-",
      },
      {
        id: "cached",
        accessorFn: (row) => row.tokens.cache_tokens,
        header: () => renderComponent(HeaderLabel, { label: "缓存", tooltip: "命中缓存的提示词 Token" }),
        cell: ({ row }) =>
          row.original.tokens.cache_tokens > 0
            ? row.original.tokens.cache_tokens.toLocaleString()
            : "-",
      },
      {
        id: "prompt",
        accessorFn: (row) => row.tokens.input_tokens,
        header: () => renderComponent(HeaderLabel, { label: "提示词", tooltip: "完整提示词（包含缓存 Token）" }),
        cell: ({ row }) => row.original.tokens.input_tokens.toLocaleString(),
      },
      {
        id: "generated",
        accessorFn: (row) => row.tokens.output_tokens,
        header: "已生成",
        cell: ({ row }) => row.original.tokens.output_tokens.toLocaleString(),
      },
      {
        id: "drafted",
        accessorFn: (row) => row.tokens.draft_tokens,
        header: () => renderComponent(HeaderLabel, { label: "草稿接受率", tooltip: "投机解码接受率（已接受/总提议）" }),
        cell: ({ row }) =>
          formatDrafted(row.original.tokens.draft_tokens, row.original.tokens.draft_acc_tokens),
      },
      {
        id: "draft_acc_per_round",
        accessorFn: (row) =>
          row.tokens.draft_rounds > 0
            ? row.tokens.draft_acc_tokens / row.tokens.draft_rounds
            : -1,
        header: () =>
          renderComponent(HeaderLabel, {
            label: "每轮接受",
            tooltip: "投机解码每轮接受的草稿 Token 数（仅上报轮数的服务器有值）",
          }),
        cell: ({ row }) =>
          formatPerRound(row.original.tokens.draft_acc_tokens, row.original.tokens.draft_rounds),
      },
      {
        id: "draft_per_round",
        accessorFn: (row) =>
          row.tokens.draft_rounds > 0 ? row.tokens.draft_tokens / row.tokens.draft_rounds : -1,
        header: () =>
          renderComponent(HeaderLabel, {
            label: "每轮草稿",
            tooltip: "投机解码每轮起草的 Token 数（仅上报轮数的服务器有值）",
          }),
        cell: ({ row }) =>
          formatPerRound(row.original.tokens.draft_tokens, row.original.tokens.draft_rounds),
      },
      {
        id: "queue_ms",
        accessorKey: "tokens.queue_ms",
        header: () =>
          renderComponent(HeaderLabel, {
            label: "Queue",
            tooltip: "time the request waited in the server queue before processing (only gufo reports this)",
          }),
        cell: ({ row }) =>
          row.original.tokens.queue_ms < 0
            ? "-"
            : formatDuration(row.original.tokens.queue_ms, { subSecondMs: true }),
      },
      {
        id: "cache_restore_ms",
        accessorKey: "tokens.cache_restore_ms",
        header: () =>
          renderComponent(HeaderLabel, {
            label: "KV restore",
            tooltip: "KV-cache state restored before prefill (only gufo reports this)",
          }),
        cell: ({ row }) =>
          row.original.tokens.cache_restore_ms < 0
            ? "-"
            : formatDuration(row.original.tokens.cache_restore_ms, { subSecondMs: true }),
      },
      {
        id: "prompt_ms",
        accessorKey: "tokens.prompt_ms",
        header: () =>
          renderComponent(HeaderLabel, {
            label: "Prefill time",
            tooltip: "server-reported prefill duration (only servers that report phase timings fill this)",
          }),
        cell: ({ row }) =>
          row.original.tokens.prompt_ms < 0
            ? "-"
            : formatDuration(row.original.tokens.prompt_ms),
      },
      {
        id: "decode_ms",
        accessorKey: "tokens.decode_ms",
        header: () =>
          renderComponent(HeaderLabel, {
            label: "Decode time",
            tooltip: "server-reported decode duration (only servers that report phase timings fill this)",
          }),
        cell: ({ row }) =>
          row.original.tokens.decode_ms < 0
            ? "-"
            : formatDuration(row.original.tokens.decode_ms),
      },
      {
        id: "prompt_speed",
        accessorFn: (row) => row.tokens.prompt_per_second,
        header: "预填充",
        cell: ({ row }) =>
          renderComponent(SpeedCell, {
            speed: row.original.tokens.prompt_per_second,
            estimated: row.original.speed_estimated,
          }),
      },
      {
        id: "gen_speed",
        accessorFn: (row) => row.tokens.tokens_per_second,
        header: "解码",
        cell: ({ row }) =>
          renderComponent(SpeedCell, {
            speed: row.original.tokens.tokens_per_second,
            estimated: row.original.speed_estimated,
          }),
      },
      {
        id: "ttft",
        accessorFn: (row) => row.ttft_ms ?? -1,
        header: () => renderComponent(HeaderLabel, { label: "首字延迟", tooltip: "从请求发起至首个输出 Token 的耗时 (TTFT)" }),
        cell: ({ row }) => (row.original.ttft_ms && row.original.ttft_ms > 0 ? formatDuration(row.original.ttft_ms) : "-"),
      },
      {
        id: "queue",
        accessorFn: (row) => row.queue_ms ?? 0,
        header: () => renderComponent(HeaderLabel, { label: "排队耗时", tooltip: "排队与模型切换等待时间（❄ = 冷启动加载）" }),
        cell: ({ row }) => {
          const ms = row.original.queue_ms ?? 0;
          const base = ms > 0 ? formatDuration(ms) : "-";
          return row.original.cold_load ? `❄ ${base}` : base;
        },
      },
      {
        id: "duration",
        accessorKey: "duration_ms",
        header: "总耗时",
        cell: ({ row }) => formatDuration(row.original.duration_ms),
      },
      {
        id: "capture",
        header: "抓包",
        enableSorting: false,
        cell: ({ row }) =>
          renderComponent(ViewCaptureButton, {
            hasCapture:
              row.original.has_capture &&
              !deletedCaptureIds.has(row.original.capture_id ?? ""),
            loading: loadingCaptureId === row.original.id,
            onclick: () => viewCapture(row.original),
          }),
      },
      {
        id: "meta",
        header: "元数据",
        enableSorting: false,
        cell: ({ row }) =>
          renderComponent(MetaCell, { metadata: row.original.metadata }),
      }
    );
    return cols;
  }

  let columns = $derived(buildColumns(showModelColumn, showSourceColumn));

  const table = createSvelteTable({
    get data() {
      return metrics;
    },
    get columns() {
      return columns;
    },
    state: {
      get columnVisibility() {
        return columnVisibility;
      },
      get sorting() {
        return sorting;
      },
      get columnOrder() {
        return columnOrder;
      },
    },
    // svelte-ignore state_referenced_locally
    manualSorting: !!onSortChange,
    onSortingChange: (updater) => {
      const next = typeof updater === "function" ? updater(sorting) : updater;
      if (onSortChange) {
        const first = next[0];
        onSortChange(first?.id ?? "", first?.desc === false ? "asc" : "desc");
      } else {
        localSorting = next;
      }
    },
    onColumnOrderChange: (updater) => {
      columnOrder =
        typeof updater === "function" ? updater(columnOrder) : updater;
      storedColumnOrder.set(columnOrder);
    },
    onColumnVisibilityChange: (updater) => {
      columnVisibility =
        typeof updater === "function" ? updater(columnVisibility) : updater;
      storedVisibility.set(columnVisibility);
    },
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
  });

  // Precomputed (rather than filtered inline in the template) because the
  // animate:flip element must be the sole child of the each block.
  let menuColumnIds = $derived(
    columnOrder.filter((id) => table.getColumn(id)?.getCanHide() ?? false)
  );

  // Mirrors what is on screen (order and visibility), minus Capture and Meta:
  // Capture is a button that fetches a body on click (no text form), and Meta
  // is free-form and unbounded, so neither has a sensible markdown form.
  let exportColumns = $derived(
    table
      .getVisibleLeafColumns()
      .filter((column) => column.id !== "capture" && column.id !== "meta")
      .map((column) => ({ id: column.id, label: columnLabelMap[column.id] ?? column.id }))
  );

  // The header sticks to the top of the scrolling table container. It needs an
  // opaque background so rows pass underneath, and the bottom rule is drawn as
  // an inset shadow because a collapsed table border does not paint reliably on
  // a sticky cell. Rows are 40px (compact 32px) per ui-redesign 3.8.
  let thClass = $derived(
    (compact ? "px-2.5 py-2 h-9" : "px-3 py-2 h-10") +
      " bg-card/95 backdrop-blur-xs sticky top-0 z-10 text-xs font-medium text-muted-foreground shadow-[inset_0_-1px_0_var(--border)]"
  );
  let tdClass = $derived(
    compact ? "px-2.5 py-2 h-8 text-xs" : "px-3 py-2 h-10 text-sm tabular-nums"
  );
  let inflightThClass = $derived(compact ? "h-7 px-2 py-1" : "h-8 px-3 py-1.5");
  let inflightTdClass = $derived(compact ? "px-2 py-1" : "px-3 py-1.5");
  let pageCount = $derived(Math.max(totalPages, 1));
  let showFullPager = $derived(showPagination && !!onPageChange && total > 0);
  let visiblePages = $derived.by(() => {
    const maxButtons = 7;
    const count = pageCount;
    const current = Math.min(Math.max(page, 1), count);
    const half = Math.floor(maxButtons / 2);
    let start = Math.max(1, current - half);
    let end = Math.min(count, start + maxButtons - 1);
    start = Math.max(1, end - maxButtons + 1);
    return Array.from({ length: end - start + 1 }, (_, i) => start + i);
  });

  let exportFileName = $derived(
    "llama-swap-" + (title ? slugify(title) : "activity")
  );

  function slugify(value: string): string {
    return (
      value
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "") || "activity"
    );
  }

  function setServerPage(nextPage: number) {
    const clamped = Math.min(Math.max(nextPage, 1), pageCount);
    if (clamped !== page) onPageChange?.(clamped);
  }

  function setServerPageSize(nextLimit: number) {
    onPageSizeChange?.(nextLimit);
  }

  function sortIcon(state: false | "asc" | "desc") {
    if (state === "asc") return ArrowUp;
    if (state === "desc") return ArrowDown;
    return ArrowUpDown;
  }

  // A hovered row only yields once the pointer passes its midpoint in the
  // direction of travel. Without that hysteresis the swap fires as soon as
  // the pointer touches the neighbour and the rows oscillate.
  //
  // The midpoint comes from offsetTop/offsetHeight rather than
  // getBoundingClientRect() because the rect includes the in-flight
  // animate:flip transform: hit-testing a row that is still sliding compares
  // against a position that no longer matches where it will settle.
  function crossedMidpoint(e: DragEvent, movingDown: boolean): boolean {
    const el = e.currentTarget as HTMLElement | null;
    const parent = el?.offsetParent as HTMLElement | null;
    if (!el || !parent) return true;
    const top = parent.getBoundingClientRect().top - parent.scrollTop + el.offsetTop;
    const midpoint = top + el.offsetHeight / 2;
    return movingDown ? e.clientY > midpoint : e.clientY < midpoint;
  }

  let dragColId: string | null = $state(null);

  function handleColDragStart(e: DragEvent, colId: string) {
    dragColId = colId;
    if (e.dataTransfer) {
      e.dataTransfer.effectAllowed = "move";
      e.dataTransfer.setData("text/plain", colId);
    }
  }

  // Reorders columnOrder live as the drag crosses other rows, so the
  // animate:flip on each row animates the columns sliding out of the way
  // and the menu's order always matches what onColumnOrderChange applies
  // to the table.
  function handleColDragOver(e: DragEvent, colId: string) {
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = "move";
    if (!dragColId || dragColId === colId) return;
    const order = [...columnOrder];
    const fromIndex = order.indexOf(dragColId);
    const toIndex = order.indexOf(colId);
    if (fromIndex === -1 || toIndex === -1 || fromIndex === toIndex) return;
    if (!crossedMidpoint(e, toIndex > fromIndex)) return;
    order.splice(fromIndex, 1);
    order.splice(toIndex, 0, dragColId);
    columnOrder = order;
  }

  function handleColDrop(e: DragEvent) {
    e.preventDefault();
    dragColId = null;
    storedColumnOrder.set(columnOrder);
  }

  function handleColDragEnd() {
    dragColId = null;
    storedColumnOrder.set(columnOrder);
  }

  function formatInflightElapsed(request: InflightRequestEntry, nowMs: number): string {
    return `${(liveElapsedMs(request.elapsed_ms, request.client_received_at_ms, nowMs) / 1000).toFixed(2)}s`;
  }

  function toggleInflightColumn(id: string, visible: boolean) {
    inflightColumnVisibility = { ...inflightColumnVisibility, [id]: visible };
    storedInflightVisibility.set(inflightColumnVisibility);
  }

  let inflightDragColId: string | null = $state(null);

  function handleInflightColDragStart(e: DragEvent, id: string) {
    inflightDragColId = id;
    if (e.dataTransfer) {
      e.dataTransfer.effectAllowed = "move";
      e.dataTransfer.setData("text/plain", id);
    }
  }

  function handleInflightColDragOver(e: DragEvent, id: string) {
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = "move";
    if (!inflightDragColId || inflightDragColId === id) return;
    const next = [...inflightColumnOrder];
    const from = next.indexOf(inflightDragColId);
    const to = next.indexOf(id);
    if (from === -1 || to === -1 || from === to) return;
    if (!crossedMidpoint(e, to > from)) return;
    next.splice(from, 1);
    next.splice(to, 0, inflightDragColId);
    inflightColumnOrder = next;
  }

  function handleInflightColDrop(e: DragEvent) {
    e.preventDefault();
    inflightDragColId = null;
    storedInflightColumnOrder.set(inflightColumnOrder);
  }

  function clearInflightColumnDrag() {
    inflightDragColId = null;
    storedInflightColumnOrder.set(inflightColumnOrder);
  }
</script>

{#if showInflight}
  {#if inflightRequests.length === 0}
    <!-- Collapsed to a single line when nothing is running (ui-redesign 7.1). -->
    <Card.Root class="px-4 py-3 text-sm text-muted-foreground">
      当前没有进行中的请求
    </Card.Root>
  {:else}
    <Panel
      title="进行中的请求"
      flush
      collapsible
      bind:open={inflightOpen}
      storageKey={`${storagePrefix}-inflight-open`}
    >
      {#snippet actions()}
        <StatusBadge tone="neutral">
          {inflightRequests.length} 个进行中
        </StatusBadge>
        <DropdownMenu.Root>
          <DropdownMenu.Trigger>
            {#snippet child({ props })}
              <Button
                {...props}
                variant="ghost"
                size="icon-sm"
                aria-label="选择进行中请求列"
                title="选择进行中请求列"
              >
                <Columns3 class="size-4" />
              </Button>
            {/snippet}
          </DropdownMenu.Trigger>
          <DropdownMenu.Content align="end" class="max-h-[60vh] min-w-[18rem] overflow-y-auto p-0">
            <DropdownMenu.Label class="text-muted-foreground border-b px-3 py-2 text-xs font-medium">
              显示列 <span class="text-xs font-normal">(拖拽排序)</span>
            </DropdownMenu.Label>
            {#each inflightColumnOrder as columnId (columnId)}
              <div
                animate:flip={{ duration: 200 }}
                draggable="true"
                role="button"
                tabindex="-1"
                aria-label="拖拽排序 {inflightColumnLabelMap[columnId] ?? columnId}"
                ondragstart={(event) => handleInflightColDragStart(event, columnId)}
                ondragover={(event) => handleInflightColDragOver(event, columnId)}
                ondrop={handleInflightColDrop}
                ondragend={clearInflightColumnDrag}
                class={inflightDragColId === columnId ? "opacity-40" : ""}
              >
                <DropdownMenu.CheckboxItem
                  checked={inflightColumnVisibility[columnId] !== false}
                  onCheckedChange={(visible) => toggleInflightColumn(columnId, !!visible)}
                  closeOnSelect={false}
                >
                  <GripVertical class="text-muted-foreground/50 size-4 cursor-grab active:cursor-grabbing" />
                  <span class="flex-1">{inflightColumnLabelMap[columnId] ?? columnId}</span>
                </DropdownMenu.CheckboxItem>
              </div>
            {/each}
          </DropdownMenu.Content>
        </DropdownMenu.Root>
      {/snippet}

      <div class="overflow-x-auto border-t">
        <Table.Root class="min-w-full">
          <Table.Header>
            <Table.Row class="bg-muted/60">
              {#each visibleInflightColumns as columnId (columnId)}
                <Table.Head class={inflightThClass}>{inflightColumnLabelMap[columnId] ?? columnId}</Table.Head>
              {/each}
            </Table.Row>
          </Table.Header>
          <Table.Body>
            {#each inflightRequests as request (request.id)}
              <Table.Row>
                {#each visibleInflightColumns as columnId (columnId)}
                  <Table.Cell class={inflightTdClass}>
                    {#if columnId === "cancel"}
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        class="text-muted-foreground hover:text-destructive size-6"
                        onclick={() => cancelInflight(request.id)}
                        disabled={cancelingInflightIds.includes(request.id)}
                        title="取消请求"
                        aria-label="取消进行中的请求"
                      >
                        <CircleX class="size-4" />
                      </Button>
                    {:else if columnId === "elapsed"}
                      <span class="font-mono text-xs tabular-nums">
                        {formatInflightElapsed(request, inflightNowMs)}
                      </span>
                    {:else if columnId === "model"}
                      <ModelLink model={request.model} />
                    {:else if columnId === "request"}
                      {@const requestLabel = `${request.method || "-"} ${request.req_path || "-"}`}
                      <MiddleEllipsis value={requestLabel} tailLength={14} className="max-w-[20rem] font-mono text-xs" />
                    {:else if columnId === "identity"}
                      <MiddleEllipsis value={request.remote_ip} tailLength={8} className="max-w-[12rem] font-mono text-xs" />
                    {:else if columnId === "user_agent"}
                      {@const userAgent = requestHeader(request.req_headers, "User-Agent")}
                      <MiddleEllipsis value={userAgent} tailLength={18} className="max-w-[20rem] text-xs" />
                    {:else if columnId === "session_id"}
                      {@const session = sessionID(request.req_headers, $uiConfig.activity.session_id)}
                      <MiddleEllipsis value={session} tailLength={8} className="max-w-[14rem] font-mono text-xs" />
                    {:else if columnId === "bytes_received"}
                      <span class="font-mono text-xs tabular-nums">{formatBytes(request.resp_bytes)}</span>
                    {/if}
                  </Table.Cell>
                {/each}
              </Table.Row>
            {/each}
          </Table.Body>
        </Table.Root>
      </div>
    </Panel>
  {/if}
{/if}

<Panel title={title} flush class={cn("overflow-hidden", cardClass)}>
  {#snippet actions()}
    {#if title}
      <span class="text-muted-foreground text-xs tabular-nums">共 {total} 条</span>
    {/if}
    {#if refreshing}
      <Loader2 class="text-muted-foreground size-3.5 animate-spin" aria-label="正在刷新" />
    {/if}
    {#if staleData}
      <StatusBadge tone="neutral" size="sm">数据可能已过期</StatusBadge>
    {/if}
    {#if showFullPager && page > 1 && newCount > 0}
      <StatusBadge tone="warning" size="sm">有 {newCount} 条新请求</StatusBadge>
      <Button variant="outline" size="sm" class="h-7 text-xs" onclick={() => setServerPage(1)}>
        回到第一页
      </Button>
    {/if}
    <div class="ml-auto flex items-center gap-1">
      {#if showExport}
        <Button
          variant="ghost"
          size="icon-sm"
          class="text-muted-foreground"
          title="导出表格"
          aria-label="导出表格"
          onclick={openExport}
        >
          <Download class="size-4" />
        </Button>
      {/if}
      {#if filtersEnabled && showFilterToggle}
        <Button
          variant="ghost"
          size="icon-sm"
          class="text-muted-foreground {filterOpenResolved ? 'bg-muted' : ''}"
          title={filterOpenResolved ? "隐藏筛选条件" : "显示筛选条件"}
          aria-label={filterOpenResolved ? "隐藏筛选条件" : "显示筛选条件"}
          aria-expanded={filterOpenResolved}
          onclick={() => setFilterOpen(!filterOpenResolved)}
        >
          <ListFilter class="size-4" />
          {#if filterCount > 0}
            <span
              class="bg-primary absolute -right-0.5 -top-0.5 size-2 rounded-full"
              aria-hidden="true"
            ></span>
          {/if}
        </Button>
      {/if}
      <DropdownMenu.Root>
        <DropdownMenu.Trigger>
          {#snippet child({ props })}
            <Button
              {...props}
              variant="ghost"
              size="icon-sm"
              class="text-muted-foreground"
              title="列设置"
              aria-label="选择显示列"
            >
              <Columns3 class="size-4" />
            </Button>
          {/snippet}
        </DropdownMenu.Trigger>
        <DropdownMenu.Content align="end" class="max-h-[60vh] min-w-[18rem] overflow-y-auto p-0">
          <DropdownMenu.Label class="text-muted-foreground border-b px-3 py-2 text-xs font-medium">
            显示列 <span class="text-xs font-normal">(拖拽排序)</span>
          </DropdownMenu.Label>
          {#each menuColumnIds as columnId (columnId)}
            {@const column = table.getColumn(columnId)}
            <div
              animate:flip={{ duration: 200 }}
              draggable="true"
              role="button"
              tabindex="-1"
              aria-label="拖拽排序 {columnLabelMap[columnId] ?? columnId}"
              ondragstart={(e) => handleColDragStart(e, columnId)}
              ondragover={(e) => handleColDragOver(e, columnId)}
              ondrop={handleColDrop}
              ondragend={handleColDragEnd}
              class={dragColId === columnId ? "opacity-40" : ""}
            >
              <DropdownMenu.CheckboxItem
                checked={column?.getIsVisible() ?? false}
                onCheckedChange={(v) => column?.toggleVisibility(!!v)}
                closeOnSelect={false}
              >
                <GripVertical class="text-muted-foreground/50 size-4 cursor-grab active:cursor-grabbing" />
                <span class="flex-1">{columnLabelMap[columnId] ?? columnId}</span>
              </DropdownMenu.CheckboxItem>
            </div>
          {/each}
        </DropdownMenu.Content>
      </DropdownMenu.Root>
    </div>
  {/snippet}

  {#if filtersEnabled && filtersInline && filterOpenResolved && filters && onFiltersChange}
    <FilterDrawer
      {filters}
      onchange={onFiltersChange}
      showRows={showPagination && !!onPageSizeChange}
      {limit}
      onLimitChange={setServerPageSize}
    />
  {/if}

  <!--
    Table.Root always wraps the table in an overflow-x-auto div, and CSS
    promotes that box's overflow-y to auto as well, making it the sticky
    header's scrollport. Bounding its height here is what turns it into a real
    scrolling box so `sticky top-0` on the header has something to stick to.
    Horizontal scrolling stays on that same wrapper. Override the bound per
    call site by setting --activity-table-max-h (e.g.
    cardClass="[--activity-table-max-h:70vh]").
  -->
  <div class="[&>[data-slot=table-container]]:max-h-[var(--activity-table-max-h,60vh)] [&>[data-slot=table-container]]:overflow-y-auto">
    {#if loading && metrics.length === 0 && !error}
      <div class="py-2">
        <SkeletonRows rows={8} />
      </div>
    {:else if error && metrics.length === 0}
      <ErrorState message={error} {onretry} class="py-4" />
    {:else}
      <Table.Root bind:ref={tableEl} class="min-w-full">
        <Table.Header>
          {#each table.getHeaderGroups() as headerGroup (headerGroup.id)}
            <Table.Row>
              {#each headerGroup.headers as header (header.id)}
                <Table.Head class={thClass} colspan={header.colSpan}>
                  {#if !header.isPlaceholder}
                    {#if header.column.getCanSort()}
                      {@const sorted = header.column.getIsSorted()}
                      {@const Icon = sortIcon(sorted)}
                      <button
                        type="button"
                        class="text-muted-foreground hover:text-foreground focus-visible:ring-ring/50 -mx-1 inline-flex items-center gap-1 rounded-sm text-left outline-none focus-visible:ring-2"
                        onclick={() => header.column.toggleSorting(sorted === "asc")}
                      >
                        <FlexRender content={header.column.columnDef.header} context={header.getContext()} />
                        <Icon class={`size-3 ${sorted ? "text-foreground" : "opacity-50"}`} />
                      </button>
                    {:else}
                      <FlexRender content={header.column.columnDef.header} context={header.getContext()} />
                    {/if}
                  {/if}
                </Table.Head>
              {/each}
            </Table.Row>
          {/each}
        </Table.Header>
        <Table.Body>
          {#each table.getRowModel().rows as row (row.id)}
            <Table.Row>
              {#each row.getVisibleCells() as cell (cell.id)}
                <Table.Cell class={tdClass}>
                  <FlexRender content={cell.column.columnDef.cell} context={cell.getContext()} />
                </Table.Cell>
              {/each}
            </Table.Row>
          {/each}
        </Table.Body>
      </Table.Root>

      {#if metrics.length === 0}
        <EmptyState title={emptyMessage} class="py-10" />
      {/if}
    {/if}
  </div>

  {#if showFullPager}
    <div class="flex items-center justify-between gap-2 border-t px-4 py-2 text-sm">
      <span class="text-muted-foreground text-xs tabular-nums">共 {total} 条</span>

      <!-- Desktop: page-size picker + numbered pager. -->
      <div class="hidden items-center gap-2 sm:flex">
        <div class="flex items-center gap-1.5">
          <span class="text-muted-foreground text-xs">每页</span>
          <Select.Root
            type="single"
            value={String(limit)}
            onValueChange={(value) => setServerPageSize(Number(value))}
          >
            <Select.Trigger size="sm" class="h-7 w-[4.5rem] text-xs">
              {limit}
            </Select.Trigger>
            <Select.Content>
              {#each PAGE_SIZES as size (size)}
                <Select.Item value={String(size)}>{size}</Select.Item>
              {/each}
            </Select.Content>
          </Select.Root>
        </div>
        <div class="flex items-center gap-1">
          <Button
            variant="ghost"
            size="icon-sm"
            onclick={() => setServerPage(1)}
            disabled={page <= 1}
            title="第一页"
            aria-label="第一页"
          >
            <ChevronsLeft />
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            onclick={() => setServerPage(page - 1)}
            disabled={page <= 1}
            title="上一页"
            aria-label="上一页"
          >
            <ChevronLeft />
          </Button>
          {#each visiblePages as pageNumber (pageNumber)}
            <Button
              variant={pageNumber === page ? "secondary" : "ghost"}
              size="sm"
              class="h-7 min-w-7 px-2 text-xs tabular-nums"
              onclick={() => setServerPage(pageNumber)}
              disabled={pageNumber === page}
              aria-label="第 {pageNumber} 页"
              aria-current={pageNumber === page ? "page" : undefined}
            >
              {pageNumber}
            </Button>
          {/each}
          <Button
            variant="ghost"
            size="icon-sm"
            onclick={() => setServerPage(page + 1)}
            disabled={page >= pageCount}
            title="下一页"
            aria-label="下一页"
          >
            <ChevronRight />
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            onclick={() => setServerPage(pageCount)}
            disabled={page >= pageCount}
            title="最后一页"
            aria-label="最后一页"
          >
            <ChevronsRight />
          </Button>
        </div>
      </div>

      <!-- Phones: prev/next and a page indicator only (ui-redesign 7.1). -->
      <div class="flex items-center gap-1 sm:hidden">
        <Button
          variant="ghost"
          size="icon-sm"
          onclick={() => setServerPage(page - 1)}
          disabled={page <= 1}
          title="上一页"
          aria-label="上一页"
        >
          <ChevronLeft />
        </Button>
        <span class="text-muted-foreground text-xs tabular-nums">第 {page}/{pageCount} 页</span>
        <Button
          variant="ghost"
          size="icon-sm"
          onclick={() => setServerPage(page + 1)}
          disabled={page >= pageCount}
          title="下一页"
          aria-label="下一页"
        >
          <ChevronRight />
        </Button>
      </div>
    </div>
  {/if}
</Panel>

<CaptureDialog
  capture={selectedCapture}
  activity={selectedActivity}
  open={dialogOpen}
  onclose={closeDialog}
  onfiltermodel={onCaptureFilterModel}
  ondelete={deleteSelectedCapture}
/>

<ExportDialog
  markdown={exportMarkdown}
  captureScreenshot={captureScreenshot}
  fileName={exportFileName}
  open={exportOpen}
  initialTab={exportTab}
  onclose={closeExport}
/>
