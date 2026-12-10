export type ConnectionState = "connected" | "connecting" | "disconnected";
export type ModelStatus = "ready" | "starting" | "stopping" | "stopped" | "shutdown" | "unknown";
export type ThemeMode = "light" | "dark" | "system";
export type AccentTheme = "default" | "ocean" | "violet" | "emerald" | "rose" | "amber" | "slate" | "sunset";

export interface ModelCapabilities {
  vision?: boolean;
  audio_transcriptions?: boolean;
  audio_speech?: boolean;
  image_generation?: boolean;
  image_to_image?: boolean;
  function_calling?: boolean;
  reranker?: boolean;
  embeddings?: boolean;
  decisions?: boolean;
}

export interface ModelModalities {
  in: string[];
  out: string[];
}

export interface Model {
  id: string;
  state: ModelStatus;
  name: string;
  description: string;
  unlisted: boolean;
  peerID: string;
  playgroundType?: "model" | "peer" | "selector" | "profile";
  aliases?: string[];
  capabilities?: ModelCapabilities;
  modalities?: ModelModalities;
  context_length?: number;
  readySince?: string;
  uptimeMs?: number;
  readyAt?: number;
  loadingProgress?: number;
  loadingMessage?: string;
  strategy?: string;
  targets?: string[];
  port?: number;
  pinned?: boolean;
  ttl?: number;
  idle_ms?: number;
  cold_loads?: number;
  last_load_ms?: number;
  crashes_10m?: number;
  breaker_until?: string;
  start_error?: string;
  last_tps?: number;
  last_prompt_tps?: number;
}

export interface Profile {
  id: string;
  description: string;
  pins: Record<string, string>;
}

export interface ProfileState {
  active: string | null;
  profiles: Profile[];
}

export interface TokenMetrics {
  cache_tokens: number;
  draft_tokens: number;
  draft_acc_tokens: number;
  draft_rounds: number;
  input_tokens: number;
  output_tokens: number;
  prompt_per_second: number;
  tokens_per_second: number;
}

export interface ActivityLogEntry {
  id: number;
  timestamp: string;
  src: string;
  model: string;
  task?: string;
  req_path: string;
  resp_content_type: string;
  resp_status_code: number;
  tokens: TokenMetrics;
  duration_ms: number;
  ttft_ms?: number;
  queue_ms?: number;
  cold_load?: boolean;
  speed_estimated?: boolean;
  capture_id?: string;
  has_capture: boolean;
  error_msg?: string;
  metadata?: Record<string, string>;
}

export interface ActivityPage {
  data: ActivityLogEntry[];
  page: number;
  limit: number;
  total: number;
  total_pages: number;
}

export interface InflightRequestEntry {
  id: string;
  timestamp: string;
  model: string;
  req_path: string;
  method: string;
  req_headers: Record<string, string>;
  remote_ip: string;
  resp_headers: Record<string, string>;
  resp_bytes: number;
  elapsed_ms: number;
  client_received_at_ms?: number;
  metadata?: Record<string, string>;
}

export interface InFlightStats {
  operation: "snapshot" | "upsert" | "remove";
  requests?: InflightRequestEntry[];
  request?: InflightRequestEntry;
  id?: string;
}

export interface PerfDevice {
  id: string;
  kind: "system" | "cpu" | "net" | "gpu" | string;
  index: number;
  name: string;
}

export interface PerfSeries {
  device: string;
  metric: string;
  unit: string;
  source: string;
  t: number[];
  v: number[];
}

export interface PerformanceResponse {
  enabled: boolean;
  now: number;
  devices: PerfDevice[];
  series: PerfSeries[];
  waitingForModel?: string[];
}

export interface PerformanceSnapshotMetric {
  device: string;
  metric: string;
  value: number;
  unit: string;
  source: string;
  time_ms: number;
}

export interface PerformanceSnapshot {
  enabled: boolean;
  now: number;
  devices: PerfDevice[];
  metrics: PerformanceSnapshotMetric[];
  waitingForModel?: string[];
}

export interface EnvironmentResponse {
  now: number;
  os: string;
  arch: string;
  environment: string;
  environment_name?: string;
  perf_enabled: boolean;
  server: {
    pid: number;
    version: string;
    uptime_ms: number;
    go_version: string;
    goroutines: number;
    go_alloc_bytes: number;
    process_rss_bytes?: number;
    process_cpu_percent?: number;
    paused: boolean;
    draining: boolean;
    inflight_count: number;
  };
  host: {
    cpu_util_percent?: number;
    cpu_cores?: number;
    mem_total_bytes?: number;
    mem_used_bytes?: number;
    mem_available_bytes?: number;
    mem_used_percent?: number;
    swap_total_bytes?: number;
    swap_used_bytes?: number;
    load_1m?: number;
    load_5m?: number;
    load_15m?: number;
    temp_celsius?: number;
  };
  disks: Array<{
    mount: string;
    total_bytes: number;
    used_bytes: number;
    free_bytes: number;
    used_percent: number;
  }>;
  gpus?: Array<{
    id: string;
    index: number;
    name: string;
    source?: string;
    util_percent?: number;
    mem_used_bytes?: number;
    mem_total_bytes?: number;
    temp_celsius?: number;
    mem_temp_celsius?: number;
    fan_percent?: number;
    power_watts?: number;
    clock_sm_mhz?: number;
    clock_mem_mhz?: number;
    throttled?: boolean;
    throttle_reason?: string;
    pstate?: string;
  }>;
  gpu_procs?: Array<{
    gpu_uuid: string;
    pid: number;
    name: string;
    used_mib: number;
  }>;
  models: Array<{
    model: string;
    state: string;
    pid?: number;
    uptime_ms?: number;
    inflight: number;
    rss_bytes?: number;
    cpu_percent?: number;
  }>;
}

export interface ActivityStatsData {
  total_requests: number;
  success_requests?: number;
  error_requests?: number;
  total_input_tokens: number;
  total_output_tokens: number;
  total_cache_tokens: number;
  avg_prompt_per_second?: number;
  avg_tokens_per_second?: number;
  avg_ttft_ms?: number;
  avg_duration_ms?: number;
  p50_tokens_per_second?: number;
  p95_tokens_per_second?: number;
  p50_ttft_ms?: number;
  p95_ttft_ms?: number;
  window_seconds?: number;
  window_tokens_per_second?: number;
}

export interface ActivityInspectModelSummary {
  model: string;
  requests: number;
  success_count: number;
  error_count: number;
  error_rate_percent: number;
  avg_duration_ms: number;
  p95_duration_ms: number;
  avg_ttft_ms: number;
  p95_ttft_ms: number;
  avg_tokens_per_second: number;
  p50_tokens_per_second: number;
  avg_prompt_per_second: number;
  total_input_tokens: number;
  total_output_tokens: number;
}

export interface ActivityInspectReport {
  analyzed_at: string;
  total_requests: number;
  success_requests: number;
  error_requests: number;
  error_rate_percent: number;
  slow_requests: number;
  slow_duration_ms: number;
  slow_tps: number;
  status_breakdown: Array<{ status_code: number; count: number }>;
  top_errors: Array<{ error_msg: string; model?: string; count: number; last_seen: string }>;
  model_summaries: ActivityInspectModelSummary[];
  failed_samples: ActivityLogEntry[];
  slow_samples: ActivityLogEntry[];
}

export interface AlertsResponse {
  enabled: boolean;
  os: string;
  active_count: number;
  err_rate_5m: number;
  rules: Array<{
    name: string;
    metric: string;
    op: string;
    threshold: number;
    for_seconds: number;
    severity: string;
    active: boolean;
    value?: number;
    firing_since?: string;
    message: string;
  }>;
}

export interface OpsEvent {
  id: number;
  timestamp: string;
  os: string;
  event_type: string;
  model?: string;
  detail?: string;
  severity: string;
}

export interface PerfSeriesResponse {
  metric: string;
  hours: number;
  os: string;
  device: string;
  oses: string[];
  current_os: string;
  series: Array<{
    timestamp: string;
    os: string;
    host?: string;
    device_id: string;
    metric: string;
    value: number;
    min: number;
    max: number;
    count: number;
  }>;
  persisted: boolean;
  retention_h: number;
}

export interface DoctorReport {
  timestamp: string;
  os: string;
  arch: string;
  hostname: string;
  checks: Array<{
    id: string;
    name: string;
    status: "pass" | "warn" | "fail" | "info";
    detail: string;
    value?: string;
    recommendation?: string;
  }>;
  summary: { pass: number; warn: number; fail: number; info: number };
}

export interface TailcatStatus {
  enabled: boolean;
  address: string;
  models: string[];
}

export interface PeerStatus {
  id: string;
  models: number;
  catalog?: {
    peerID: string;
    source?: "cache" | "live";
    fetchedAt?: string;
    lastError?: string;
    available: number;
    models: number;
  };
}

export interface ReqRespCapture {
  id: number;
  req_path: string;
  req_headers: Record<string, string>;
  req_body: string;
  resp_headers: Record<string, string>;
  resp_body: string;
}

export interface VersionInfo {
  build_date: string;
  commit: string;
  version: string;
}

export interface ToastItem {
  id: string;
  type: "info" | "success" | "warning" | "error";
  title: string;
  description?: string;
}
