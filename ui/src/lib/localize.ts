import type { DoctorCheck, MachineBenchmark } from "./types";

const MODEL_STATE_LABELS: Record<string, string> = {
  ready: "已就绪",
  stopped: "已停止",
  starting: "启动中",
  stopping: "停止中",
  unknown: "未知",
};

export function modelStateLabel(state: string | undefined): string {
  if (!state) return "未知";
  return MODEL_STATE_LABELS[state] ?? state;
}

export function modelStateBadgeClass(state: string | undefined): string {
  switch (state) {
    case "ready":
      return "bg-emerald-500/12 text-emerald-700 border-emerald-500/25 dark:text-emerald-300 dark:border-emerald-500/30";
    case "starting":
    case "stopping":
      return "bg-amber-500/12 text-amber-700 border-amber-500/25 dark:text-amber-300 dark:border-amber-500/30";
    case "stopped":
      return "bg-muted text-muted-foreground border-border/70";
    default:
      return "bg-muted text-muted-foreground border-border/70";
  }
}

const TASK_LABELS: Record<string, string> = {
  chat: "对话",
  embedding: "向量",
  embeddings: "向量",
  rerank: "重排",
  image_generation: "生图",
  image_edit: "修图",
  speech: "语音合成",
  transcription: "语音转写",
  decisions: "决策",
  completion: "补全",
};

export function taskLabel(task: string | undefined): string {
  if (!task) return "-";
  return TASK_LABELS[task] ?? task;
}

export function taskBadgeClass(task: string | undefined): string {
  switch (task) {
    case "chat":
      return "bg-sky-500/10 text-sky-700 dark:text-sky-300";
    case "embedding":
    case "embeddings":
      return "bg-teal-500/10 text-teal-700 dark:text-teal-300";
    case "rerank":
      return "bg-indigo-500/10 text-indigo-700 dark:text-indigo-300";
    case "image_generation":
    case "image_edit":
      return "bg-fuchsia-500/10 text-fuchsia-700 dark:text-fuchsia-300";
    case "speech":
    case "transcription":
      return "bg-amber-500/10 text-amber-700 dark:text-amber-300";
    case "decisions":
      return "bg-blue-500/10 text-blue-700 dark:text-blue-300";
    default:
      return "bg-muted text-muted-foreground";
  }
}

export function httpStatusBadgeClass(code: number | undefined): string {
  if (!code) return "bg-muted text-muted-foreground";
  if (code >= 500) return "bg-rose-500/12 text-rose-700 border-rose-500/25 dark:text-rose-300";
  if (code >= 400) return "bg-amber-500/12 text-amber-700 border-amber-500/25 dark:text-amber-300";
  if (code >= 200 && code < 300) return "bg-emerald-500/12 text-emerald-700 border-emerald-500/25 dark:text-emerald-300";
  return "bg-muted text-muted-foreground border-border/60";
}

const SELECTOR_STRATEGIES: Record<string, string> = {
  fit: "显存适配",
  spillover: "溢出调度",
  round_robin: "轮询调度",
  least_busy: "空闲优先",
  random: "随机分配",
  priority: "优先级",
  first_ready: "就绪优先",
};

export function selectorStrategyLabel(strategy: string | undefined): string {
  if (!strategy) return "默认策略";
  return SELECTOR_STRATEGIES[strategy] ?? strategy;
}

const ACCELERATOR_KINDS: Record<string, string> = {
  gpu: "GPU 显卡",
  npu: "NPU 加速卡",
  tpu: "TPU",
  cpu: "CPU",
  igpu: "集成显卡",
};

export function acceleratorKindLabel(kind: string | undefined): string {
  if (!kind) return "未知设备";
  return ACCELERATOR_KINDS[kind.toLowerCase()] ?? kind.toUpperCase();
}

const MEMORY_KINDS: Record<string, string> = {
  dedicated: "独立显存",
  unified: "统一内存",
  shared: "共享显存",
  unknown: "未知类型",
};

export function memoryKindLabel(kind: string | undefined): string {
  if (!kind) return "未知类型";
  return MEMORY_KINDS[kind.toLowerCase()] ?? kind;
}

const ENV_KINDS: Record<string, string> = {
  host: "物理主机",
  container: "容器环境",
  docker: "Docker 容器",
  vm: "虚拟机",
  wsl: "WSL 环境",
  kubernetes: "Kubernetes",
};

export function environmentKindLabel(kind: string | undefined): string {
  if (!kind) return "未知环境";
  return ENV_KINDS[kind.toLowerCase()] ?? kind;
}

const OS_NAMES: Record<string, string> = {
  darwin: "macOS",
  linux: "Linux",
  windows: "Windows",
  freebsd: "FreeBSD",
};

export function osFamilyLabel(family: string | undefined): string {
  if (!family) return "未知系统";
  return OS_NAMES[family.toLowerCase()] ?? family;
}

const TIER_LABELS: Record<string, string> = {
  cpu_only: "纯 CPU 推理",
  entry: "入门级算力",
  medium: "中端算力",
  high: "高性能算力",
};

export function inferenceTierLabel(tier: string | undefined): string {
  if (!tier) return "未知";
  return TIER_LABELS[tier] ?? tier;
}

export function formatInferenceCapacitySummary(cap: MachineBenchmark["inference_capacity"]): string {
  const gib = 1024 * 1024 * 1024;
  const effGiB = cap.effective_vram_bytes / gib;
  const ramPoolGiB = (cap.system_ram_bytes * 0.75) / gib;
  switch (cap.tier) {
    case "cpu_only":
      return `未检测到独立或统一 GPU 显存；纯 CPU 推理最多约可使用 ${ramPoolGiB.toFixed(1)} GiB 系统内存（推荐最大约 ${cap.recommended_max_q4_b.toFixed(0)}B 参数的 Q4 量化模型）。`;
    case "high":
      return `检测到约 ${effGiB.toFixed(1)} GiB 可用加速内存，适合运行 30B–70B+ 大规模量化模型。`;
    case "medium":
      return `检测到约 ${effGiB.toFixed(1)} GiB 可用加速内存，适合流畅运行 7B–24B 量化模型。`;
    case "entry":
      return `检测到约 ${effGiB.toFixed(1)} GiB 可用加速内存，适合运行 1B–8B 轻量级量化模型。`;
    default:
      return cap.summary;
  }
}

export function localizeDoctorValue(val?: string): string | undefined {
  if (!val) return val;
  return val
    .replace("unlimited", "无限制")
    .replace("enabled (HiberbootEnabled=1)", "已启用 (HiberbootEnabled=1)")
    .replace("disabled", "已禁用")
    .replace("rw, uid/umask set", "可读写，已配置 uid/umask")
    .replace("total", "总计")
    .replace("available", "可用")
    .replace("used", "已用")
    .replace("free on", "可用 · 挂载点")
    .replace("hard max", "硬上限");
}

export interface LocalizedDoctorCheck extends DoctorCheck {
  localizedName: string;
  localizedDetail: string;
  localizedValue?: string;
  localizedRecommendation?: string;
}

export function localizeDoctorCheck(chk: DoctorCheck): LocalizedDoctorCheck {
  const localizedValue = localizeDoctorValue(chk.value);
  let localizedName = chk.name;
  let localizedDetail = chk.detail;
  let localizedRecommendation = chk.recommendation;

  if (chk.id === "ram") {
    localizedName = "物理内存 (RAM)";
    if (chk.status === "pass") {
      localizedDetail = "主机内存充足，可满足模型权重与 KV 缓存分页需求。";
    } else if (chk.status === "fail") {
      localizedDetail = "检测到系统内存不足 8 GiB，加载较大模型或使用 Vulkan/CUDA 内存暂存时可能发生 OOM。";
      localizedRecommendation = "建议使用更小的量化版本（如 Q4_K_M ≤ 3B-4B）或增加物理内存。";
    } else if (chk.status === "warn" && chk.value) {
      localizedDetail = "系统内存低于 16 GiB，会限制 CPU 卸载及页缓存中并发存放多个模型权重。";
      localizedRecommendation = "建议同一时间仅保持一个模型加载（使用默认互斥组）或扩容内存。";
    }
  } else if (chk.id === "swap") {
    localizedName = chk.name.includes("Pagefile") ? "虚拟页面文件" : "交换分区 (Swap)";
    if (chk.value === "0 GiB") {
      localizedDetail = "未配置交换分区/页面文件，加载模型时突发内存分配可能导致进程被 OOM 终止。";
      localizedRecommendation = "建议配置至少 8–16 GiB 的 Swap 或启用系统托管页面文件。";
    } else if (chk.status === "warn") {
      localizedDetail = "交换分区使用率已超过 85%，交换模型权重时系统可能出现明显卡顿。";
      localizedRecommendation = "建议卸载空闲模型、减小上下文长度/批处理大小，或扩大交换空间。";
    } else if (chk.status === "pass") {
      localizedDetail = "交换空间/页面文件余量充足。";
    }
  } else if (chk.id === "disk_space") {
    localizedName = "磁盘剩余空间";
    if (chk.status === "fail") {
      localizedDetail = "可用磁盘空间严重不足（低于 5 GiB），SQLite 日志写入或临时文件可能失败。";
      localizedRecommendation = "请清理磁盘空间或将数据/模型目录迁移至更大容量的磁盘。";
    } else if (chk.status === "warn" && chk.value) {
      localizedDetail = "可用磁盘空间偏低（低于 20 GiB），剩余空间难以容纳更多 GGUF 权重或抓包记录。";
      localizedRecommendation = "请及时清理无用的抓包记录或临时模型文件。";
    } else if (chk.status === "pass") {
      localizedDetail = "磁盘可用空间充足。";
    }
  } else if (chk.id === "listen_port") {
    localizedName = "监听端口可用性";
    if (chk.status === "pass") {
      localizedDetail = `端口 ${chk.value ?? ""} 空闲且可正常绑定。`;
    } else {
      localizedDetail = `地址 ${chk.value ?? ""} 当前已被占用（若 llama-swap 正在该地址运行则属正常情况）。`;
    }
  } else if (chk.id === "macos_unified_mem") {
    localizedName = "macOS 统一内存架构";
    localizedDetail = "Apple Silicon 的 CPU 与 Metal GPU 共享系统内存，建议至少为 macOS 预留 4–8 GiB 空间。";
  } else if (chk.id === "linux_memlock") {
    localizedName = "Linux 锁定内存限制 (RLIMIT_MEMLOCK)";
    if (chk.status === "pass" && chk.value === "unlimited") {
      localizedDetail = "锁定内存上限无限制，--mlock 与锁页缓冲区可稳定工作。";
    } else if (chk.status === "pass") {
      localizedDetail = "RLIMIT_MEMLOCK 配置充足。";
    } else if (chk.status === "warn" && chk.value) {
      localizedDetail = "RLIMIT_MEMLOCK 过低（< 64 MiB），可能导致 llama.cpp 的 --mlock 或锁页缓冲区失败。";
      localizedRecommendation = "建议执行 'ulimit -l unlimited' 或配置 /etc/security/limits.d/99-memlock.conf。";
    }
  } else if (chk.id.startsWith("ntfs3_")) {
    const mountMatch = chk.name.match(/\((.+)\)/);
    localizedName = `NTFS3 共享挂载${mountMatch ? ` (${mountMatch[1]})` : ""}`;
    if (chk.status === "pass") {
      localizedDetail = "共享 NTFS 卷已以可读写及明确权限挂载。";
    } else if (chk.detail.includes("read-only")) {
      localizedDetail = "共享 NTFS 卷以只读方式挂载，写入日志、抓包或模型缓存将失败（常见于 Windows 快速启动导致卷处于脏状态）。";
      localizedRecommendation = "请关闭 Windows 快速启动或运行 ntfsfix 后重新以读写模式挂载。";
    } else {
      localizedDetail = "ntfs3 挂载缺少 uid=/umask= 参数，非 root 进程可能遇到权限拒绝。";
      localizedRecommendation = "请在 /etc/fstab 中添加 uid=1000,gid=1000,umask=022 挂载参数。";
    }
  } else if (chk.id === "win_fast_startup") {
    localizedName = "Windows 快速启动检查";
    if (chk.status === "pass") {
      localizedDetail = "快速启动已禁用，有利于双系统切换与 GPU 状态彻底重置。";
    } else if (chk.status === "warn") {
      localizedDetail = "Windows 快速启动已启用，关机后切换至 Linux 可能导致共享 NTFS 磁盘锁死或残留 GPU 状态。";
      localizedRecommendation = "建议执行 'powercfg /h off' 或在电源选项中关闭快速启动。";
    }
  } else if (chk.id === "win_commit_memory") {
    localizedName = "Windows 提交内存上限";
    if (chk.status === "pass") {
      localizedDetail = "Windows 虚拟提交内存余量健康。";
    } else if (chk.status === "warn") {
      localizedDetail = "虚拟提交内存使用率超过 85%，即使显存充足，大模型的 Vulkan/CPU 内存分配仍可能报 OOM。";
      localizedRecommendation = "建议在 NVMe SSD 上扩大页面文件或卸载空闲模型。";
    }
  }

  return {
    ...chk,
    localizedName,
    localizedDetail,
    localizedValue,
    localizedRecommendation,
  };
}

const OPS_EVENT_TYPES: Record<string, string> = {
  alert: "告警",
  model_load: "模型加载",
  model_unload: "模型卸载",
  model_crash: "模型崩溃",
  crash: "崩溃",
  breaker: "熔断",
  startup: "启动",
  shutdown: "关闭",
  pause: "暂停推理",
  resume: "恢复推理",
};

export function opsEventTypeLabel(eventType: string): string {
  return OPS_EVENT_TYPES[eventType] ?? eventType;
}
