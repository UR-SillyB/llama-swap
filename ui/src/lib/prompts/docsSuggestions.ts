/**
 * The questions offered on the empty Help page.
 *
 * These are the first thing a new user reads, so they do double duty: they
 * show that the agent answers questions about *this* server, and they name
 * features most people never find. Someone who does not know llama-swap can
 * run several models at once, or resolve one model ID to a different model per
 * request, will never think to ask -- so the list asks for them.
 *
 * Two rules for editing:
 *
 *   1. Every question must be answerable from `docs/kb/` or the running
 *      config. A suggestion the agent cannot answer teaches the reader that
 *      Help does not work, which is worse than offering nothing. The comment
 *      above each group names the article that answers it.
 *   2. Keep them short enough to read at a glance -- roughly two lines in the
 *      button at a narrow width.
 *   3. Add new questions at the end. Each one is shown with its position in
 *      this list ("#12."), so inserting in the middle renumbers everything
 *      after it and the number someone wrote down stops meaning what it did.
 */
export const DOCS_SUGGESTIONS: string[] = [
  // The running config, read through config__get_config.
  "llama-swap 有哪些我还没用到的实用功能？",
  "当前配置里都有哪些模型？",
  "哪些模型会常驻内存？它们占用了多少显存/内存？",

  // guides/routing/groups-and-matrix, guides/routing/profiles-and-selectors
  "如何让多个模型同时保持就绪状态？",
  "如何在不同的模型组合（Profile）之间快速切换？",
  "可以让同一个模型名在每次请求时动态选择不同模型吗？",

  // guides/model-runtime/ttl-and-unloading, .../troubleshooting-model-wont-load
  "如何设置在空闲 5 分钟后自动卸载模型？",
  "某个模型无法启动，应该如何排查修复？",

  // guides/connectivity/remote-peers, examples/peers-and-multi-host
  "如何调用另一台机器上的模型服务？",

  // guides/operations/startup-preloading-and-hooks
  "如何在启动时自动预加载最常用的模型？",

  // guides/routing/capacity-and-queues
  "单个模型最多可以同时处理多少个并发请求？",

  // guides/api-integration/filters-and-request-rewriting
  "如何防止客户端应用覆盖模型原有的采样参数？",

  // guides/configuration/macros
  "如何避免在每个模型下重复编写冗长的启动命令？",

  // guides/api-integration/api-keys-and-auth
  "如何避免把 API 密钥明文写进配置文件？",

  // guides/model-runtime/capabilities-and-model-listings
  "如何告诉客户端某个模型支持图像识别或工具调用？",

  // guides/model-runtime/client-compatibility-and-loading-feedback
  "模型还在加载时客户端请求就超时失败，该怎么解决？",

  // guides/operations/observability-storage-and-activity
  "排查问题时可以开启请求和响应内容抓包保存吗？",

  // guides/api-integration/mcp-endpoint
  "如何将支持 MCP 的客户端连接到此服务端？",

  // guides/operations/tailcat
  "如何通过其他网络环境安全访问本服务？",

  // guides/operations/container-security
  "如何在容器环境中更安全地运行 llama-swap？",

  // guides/model-runtime/writing-cmd
  "最精简可用的模型启动配置怎么写？",
  "模型启动成功但请求没有回复，可能是什么原因？",
  "除了 llama-server，还能对接其他推理引擎吗？",
  "如何在 llama-server 中开启工具调用支持？",
  "如何指定某个模型只运行在特定的几张 GPU 上？",
  "如何向后端服务转发不同于外部请求名的模型 ID？",

  // guides/model-runtime/ttl-and-unloading
  "模型自动卸载策略是如何触发的？",
  "如何彻底停止并清理 Docker 容器化的模型？",
  "如何立即手动卸载当前正在运行的模型？",
  "哪些模型适合配置为常驻加载不卸载？",

  // guides/model-runtime/capabilities-and-model-listings,
  // guides/model-runtime/client-compatibility-and-loading-feedback
  "模型明明声明支持工具调用，为什么实际不会触发？",
  "如何向客户端应用展示更友好的模型别名？",
  "如何让客户端界面显示模型正在加载的进度提示？",

  // guides/model-runtime/troubleshooting-model-wont-load,
  // guides/connectivity/proxy-timeouts
  "如何确保 llama-swap 准确判断模型已启动就绪？",
  "在哪里可以查看模型启动失败的具体原因？",
  "模型启动耗时很长，应该调大哪些超时设置？",

  // guides/routing/groups-and-matrix
  "如何合理编排可以共存运行的模型分组？",
  "如何在切换对话模型时保持向量模型始终在线？",
  "如何防止长任务期间慢速模型被提前卸载？",

  // guides/routing/capacity-and-queues
  "如何限制单个模型的最大并发请求数？",
  "如何让实时对话请求优先于批量任务执行？",

  // guides/routing/profiles-and-selectors
  "如何优先路由到当前已经加载就绪的模型？",
  "如何配置仅在本地模型繁忙时自动溢出到远程节点？",
  "如何在特定配置方案（Profile）中隐藏某些模型？",

  // guides/connectivity/remote-peers, examples/peers-and-multi-host
  "多个节点存在同名模型时该如何区分调用？",
  "如何为响应较慢的远程节点放宽超时时间？",
  "如何把云端 API 模型与本地模型混用调度？",

  // guides/connectivity/upstream-passthrough
  "如何防止浏览器加载静态文件误触发模型启动？",

  // guides/api-integration/api-keys-and-auth
  "如何配置 API Key 鉴权并实现不停机热更新密钥？",
  "什么场景下需要在前端再套一层反向代理做权限控制？",

  // guides/api-integration/filters-and-request-rewriting
  "如何在不重载模型的情况下提供多套预设参数？",
  "如何过滤剔除上游模型不支持的请求字段？",
  "模型别名映射与请求参数改写的生效顺序是怎样的？",

  // guides/api-integration/mcp-endpoint
  "如何将 MCP 客户端接入 llama-swap 的内置文档助手？",
  "有哪些 MCP 工具可以直接检查当前服务端配置状态？",

  // guides/configuration/macros
  "如何使用宏（Macro）为多个模型复用同一套配置？",
  "如何利用环境变量将敏感密钥隔离在配置文件之外？",

  // guides/operations/startup-preloading-and-hooks
  "如何在 llama-swap 启动阶段自动加载指定模型？",
  "什么情况下适合配置服务启动钩子（Hooks）？",

  // guides/operations/observability-storage-and-activity
  "在哪里查看慢请求诊断与模型历史活动统计？",
  "排查复杂问题时如何扩大历史记录的保留时长？",

  // guides/operations/tailcat
  "如何限制通过 Tailcat 访问当前服务的权限范围？",
  "如何通过 Tailcat 组网连接到另一台远程服务器？",

];

/** How many suggestions the Help page shows at once. */
export const SUGGESTION_COUNT = 4;

/** One question, with the number it is shown under. */
export interface DocsSuggestion {
  /** Its position in the pool, from 1. Shown to the reader as "#12.". */
  number: number;
  question: string;
}

/**
 * The pool, numbered. The number is the question's place in the list, so it
 * names a specific topic rather than a slot on screen: four are shown at a
 * time, and "#12" is the same question every time it comes up.
 */
export const NUMBERED_SUGGESTIONS: DocsSuggestion[] = DOCS_SUGGESTIONS.map((question, index) => ({
  number: index + 1,
  question,
}));

/**
 * Draws suggestions at random, without repeats, in ascending order.
 *
 * The draw is what makes the list a tour: a reader who comes back, or clears
 * the chat, is shown a different corner of llama-swap rather than the same
 * four questions they already decided they did not need. The order is not part
 * of that -- four numbers going up read as a list, the same four shuffled read
 * as a mistake -- so the randomness picks which questions, not where they sit.
 */
export function pickSuggestions(
  count: number = SUGGESTION_COUNT,
  pool: DocsSuggestion[] = NUMBERED_SUGGESTIONS,
): DocsSuggestion[] {
  const shuffled = [...pool];
  // Fisher-Yates. Sorting by a random comparator is the tempting one-liner and
  // it is not a uniform shuffle.
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  return shuffled.slice(0, Math.max(0, count)).sort((a, b) => a.number - b.number);
}
