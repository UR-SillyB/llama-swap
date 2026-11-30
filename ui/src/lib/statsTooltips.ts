import type { PhaseStats } from "./types";

/** The phases a stats line can describe. */
export type PhaseKind = "prompt" | "reasoning" | "response" | "generation";

export type PhaseMetric = "tokens" | "time" | "speed" | "perToken";

export const PHASE_LABEL: Record<PhaseKind, string> = {
  prompt: "提示词",
  reasoning: "思考过程",
  response: "正式回复",
  generation: "总生成",
};

/** One-line description of a phase, for its row label. */
export const PHASE_TOOLTIP: Record<PhaseKind, string> = {
  prompt: "提示词处理：模型在开始生成前读取本次请求发送的全部内容。",
  reasoning: "思考过程：模型在正式输出回复前产生的推理/思维链内容。",
  response: "正式回复：在思考过程之后展示给用户的可见回复内容。",
  generation: "总生成：本轮模型产出的全部内容，包含思考过程与正式回复。",
};

const SPLIT_NOTE =
  " ~ 估算值：后端仅返回整轮生成的总计数量，界面按流式分片划分思考过程与正式回复（分界点为首个正式回复 Token）。";
const CHUNK_NOTE = " ~ 根据流式分片临时估算，待后端返回最终计数后更新。";
const BROWSER_NOTE = " ~ 由浏览器端计时测量，非后端上报耗时。";

/** Tooltip for one value of a phase, explaining what it measures and how. */
export function phaseValueTooltip(kind: PhaseKind, metric: PhaseMetric, phase: PhaseStats): string {
  const approxSpeed = phase.approxTokens || phase.approxTimings;
  switch (metric) {
    case "tokens":
      switch (kind) {
        case "prompt":
          return "提示词 Token：本轮发送给模型的全部内容（系统提示、历史记录和当前消息），含命中缓存的 Token。";
        case "reasoning":
          return "思考 Token：正式回复前生成的推理 Token。" + (phase.approxTokens ? SPLIT_NOTE : "");
        case "response":
          return "回复 Token：最终展示给用户的回复内容。" + (phase.approxTokens ? SPLIT_NOTE : "");
        case "generation":
          return "生成 Token：思考过程与正式回复合计。" + (phase.approxTokens ? CHUNK_NOTE : "");
      }
      break;
    case "time":
      switch (kind) {
        case "prompt":
          return phase.approxTimings
            ? "首字延迟 (TTFT)，由浏览器端测量：涵盖排队等待、模型加载及提示词处理。"
            : "预填充耗时：后端处理未命中缓存的提示词 Token 所用时间。";
        case "reasoning":
          return "思考耗时：从首个思考 Token 到首个正式回复 Token 之间的时间。" + (phase.approxTimings ? BROWSER_NOTE : "");
        case "response":
          return "回复耗时：从首个正式回复 Token 到最后一个 Token 之间的时间。" + (phase.approxTimings ? BROWSER_NOTE : "");
        case "generation":
          return phase.approxTimings
            ? "生成耗时：浏览器端测量的从首个到最后一个流式 Token 的总耗时。"
            : "生成耗时：后端生成全部 Token（含思考与回复）所用的时间。";
      }
      break;
    case "speed":
      switch (kind) {
        case "prompt":
          return (
            "预填充速度：每秒处理的提示词 Token 数（仅统计未命中缓存部分）。" +
            (phase.approxTimings ? " ~ 基于浏览器端测量的首字延迟计算。" : "")
          );
        case "reasoning":
          return "思考速度：每秒生成的思考 Token 数。" + (approxSpeed ? " ~ 基于估算值推导。" : "");
        case "response":
          return "回复速度：每秒生成的正式回复 Token 数。" + (approxSpeed ? " ~ 基于估算值推导。" : "");
        case "generation":
          return "总生成速度：本轮生成阶段每秒产出的 Token 数。" + (approxSpeed ? " ~ 基于估算值推导。" : "");
      }
      break;
    case "perToken":
      return kind === "prompt"
        ? "处理单个未缓存提示词 Token 的平均耗时。"
        : "生成单个 Token 的平均耗时（生成速度的倒数）。";
  }
  return "";
}

/** Tooltips for the details under the stats table. */
export const DETAIL_TOOLTIP = {
  cached:
    "命中后端 KV 缓存的提示词 Token 数，无需重新预填充。括号内为占全部提示词的比例。",
  draft:
    "投机采样 / MTP：草稿模型提议的 Token 数、主模型接受数及接受率。比率越高代表加速收益越显著。",
  firstToken:
    "从发送请求到收到首个流式 Token 的时间（浏览器端测量），包含排队、模型加载与提示词处理。",
  wall: "从发送请求到收到最后一个流式 Token 的总耗时（浏览器端测量）。",
  context:
    "本轮对话占用的模型上下文窗口比例：(提示词 + 生成 Token) / 模型上下文长度。",
  stop: "生成停止原因：模型自然结束、达到 max_tokens 上限、触发工具调用或被用户手动取消。",
  waiting: "正在等待首字响应：请求已发出，模型尚未输出首个 Token。",
  columnTokens: "Token 数量。带 ~ 表示估算值，悬停数值可查看计算方式。",
  columnTime: "各阶段耗时。",
  columnSpeed: "各阶段每秒处理/生成的 Token 数。",
  columnPerToken: "各阶段平均每个 Token 的耗时。",
} as const;
