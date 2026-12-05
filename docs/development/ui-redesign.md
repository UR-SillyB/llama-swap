# llama-swap Web UI 重构设计方案

> 状态：草案，待评审
> 适用范围：`ui/`（Svelte 5 + Tailwind CSS v4 + bits-ui/shadcn-svelte + svelte-spa-router），以及为前端缓存服务的 `internal/server/ui.go`。
> 读者：实施本方案的子代理与评审人。每个工作包（第 10 节）都能单独交给一个子代理，不需要再读其他工作包的内容。

本文分成三部分：

- 第 1–2 节：现状和目标，说明为什么改、改到什么程度。
- 第 3–9 节：规范，包括设计令牌、布局、导航、组件、页面、性能、可访问性。实施时以这些规范为准。
- 第 10–11 节：工作包、依赖顺序和验收方法。

---

## 0. 硬性约束

1. **技术栈不变。** 只使用仓库已有的 Svelte 5、Tailwind v4、bits-ui、`@lucide/svelte`、svelte-spa-router。**不新增任何运行时依赖。** 命令面板用 bits-ui 自带的 `Command` 原语，提示消息（Toast）自己实现，约 80 行。
2. **路由仍然是 hash 路由。** svelte-spa-router 加上 `use:link`；`vite.config.ts` 里的 `base: "./"` 和 `lib/apiPath.ts` 的路径前缀逻辑不能动，否则在反向代理子路径下会失效。
3. **API 契约不变。** 前端只改调用的时机和频率。服务端只改静态资源的缓存头（工作包 WP5），不改 `/api/*` 接口。
4. **保留现有能力。** 所有现有功能、localStorage 偏好、Playground 和 Help 切走后保留状态的行为都要保留。删除或改名的偏好键必须写迁移（附录 B）。
5. **遵守 `AGENTS.md`。** 改了 `ui/` 就跑 `make test-ui`；改了 Go 就跑 `gofmt -w`，再跑 `make test-dev`；提交前跑 `make test-all`。测试命名遵循 `TestServer_<名称>` 等现有约定。
6. **界面文案为简体中文**，术语见 9.3 节。

---

## 1. 现状诊断

### 1.1 视觉

- **没有统一的页面骨架。** ModelsDash、Settings、Performance、Hardware 各自手写一个“图标块 + 标题”的头部卡片；Activity、ModelDetail、LogViewer、Tailcat 没有页面头部。
- **外层尺寸各不相同。**
  - 容器宽度有三种：`max-w-[1600px]`、`max-w-3xl`，以及 ModelDetail 的无上限 + `p-0 sm:p-2`。
  - 区块间距有三种：`gap-4`、`space-y-4`、`space-y-5`。
  - 底部留白有两种：`pb-6`、`pb-8`。
- **卡片内部样式不统一。**
  - 头部内边距有 `py-2`、`py-2.5`、`py-3`、`py-3.5` 四种。
  - 内嵌小块有 `bg-muted/20`、`/25`、`/35` 混用，圆角有 `rounded-xl` 和 `rounded-md` 混用。
  - 胶囊标签有两种形状：`Tag.svelte` 用 `rounded-md`，其他页面手写 `rounded-full`。
- **状态色硬编码，切换主题后不跟随。**
  - 文件里直接写了 `emerald`、`amber`、`sky`、`green`、`yellow` 和十六进制颜色，例如 `Activity.svelte:163`、`ActivityStats.svelte:72/80/106/130`、`ModelsDash.svelte:619`、`CaptureDialog.svelte:236-237`、`Hardware.svelte:292-340`、`Performance.svelte:978/1014/1030-1040`、`CpuHeatmap.svelte:135-142`、`Tailcat.svelte:130/167`。
  - 只有 `destructive` 用了主题变量。
- **组件重复实现。**
  - 统计卡片的样式（`bg-muted/35 border-border/60 rounded-xl border p-3.5`）至少复制了 12 次。
  - 虚线框的空状态复制了 4 次，而现成的 `EmptyState.svelte` 没有页面在用。
  - 不少图标按钮是手写的 `<button>`，没有用 `Button size="icon-sm"`。
- **字号过小。** LogPanel 的最小字号是 `text-[0.5rem]`（8px），基本看不清。
- **11 套完整主题。** 每套都要覆盖约 30 个变量，`index.css` 有 146KB（brotli 压缩后 18.9KB），而且主题之间的观感差别很大。

### 1.2 导航（缺少进入和退出的入口）

| 问题 | 位置 |
|---|---|
| 模型详情页没有返回模型列表的入口，也没有面包屑 | `ModelDetail.svelte` |
| “模型不存在”页面用的是 `<a href="/">`，没有加 `use:link`，而且跳到首页而不是模型列表 | `ModelDetail.svelte:54-58` |
| 抓包对话框里的模型名是纯文本，不能跳到模型详情，也不能按该模型筛选 | `CaptureDialog.svelte:313` |
| 诊断表和错误 Top 列表里的模型名不能点击 | `Activity.svelte:284/330` |
| 模型详情页的请求活动标签没有入口跳到全局请求活动页（按该模型筛选） | `model/ModelActivityTab.svelte` |
| 运行日志页看不到模型日志，也无法跳到模型日志 | `LogViewer.svelte` |
| 性能监控、硬件体检、Tailcat 三个页面没有任何站内链接，模型、日志、设置、文档都跳不过去 | 三个页面 |
| 标签页状态不在 URL 里，无法分享、收藏或用浏览器后退恢复 | ModelDetail、Models、Logs、Playground |
| 未知路由会静默显示请求活动页，用户不知道地址错了 | `App.svelte:53` |
| 暂停、卸载、固定模型等操作失败时只写 `console.error`，用户看不到任何反馈 | `ModelsDash.svelte:53/65/201/232` 等 |
| 侧边栏把全部模型做成树（按分类和节点折叠），模型一多就很长，而且每次 `modelStatus` 事件都要重绘整棵树 | `AppSidebar.svelte` |

### 1.3 性能与带宽

以下数据来自当前构建产物 `internal/server/ui_dist/assets`，均为 brotli 压缩后的大小：

| 资源 | br 大小 | 说明 |
|---|---:|---|
| 应用外壳（`index` 44.6K、`apiPath` 33.5K、`popper` 18.2K、`separator` 7.1K、`api` 3.3K） | ≈ 107KB | 首屏必须加载 |
| `index.css` | 18.9KB | 其中大部分是 11 套主题 |
| Activity 路由（`Activity` 7.8K、`ActivityTable` 31.9K） | ≈ 40KB | 首页 |
| **启动时预加载的 Playground 和 Help**（`Playground` 32.9K、`markdown` 146.8K、`markdown.css` 6.4K、`playground-models` 22.7K、`Help` 8.1K） | **≈ 217KB** | `App.svelte:158-164` 在 `onMount` 里无条件 `import()`，从不打开这两个页面的用户也要下载 |
| `favicon.svg` | 27.1KB | 一个图标比整个 Activity 路由还大 |
| **首次访问合计** | **≈ 410KB** | |

请求频率方面：

- **静态资源没有缓存策略。** `serveCompressedFile` 没有设置 `Cache-Control`。`embed.FS` 里的文件修改时间是零值，所以 `http.ServeContent` 也不会发 `Last-Modified`，代码里也没有 `ETag`。浏览器无法确认缓存是否有效，推测每次访问都会重新下载全部资源。**实施 WP5 前先用 `curl -I` 确认。**
- **请求活动页刷新过于频繁。** 每收到一个 `activity` 事件，就并发请求 4 个接口（`activity`、`stats`、`inspect`、`alerts`）。节流只限制到每秒一次，所以在高负载下最多每秒 4 个请求，标签页切到后台也照样请求。
- **性能监控页每 5 秒拉一次完整历史。** 每 5 秒的轮询都会顺带调用 `loadLongTermData()`，也就是 `/api/alerts`、`/api/events/history` 和**完整的 24 小时** `/api/performance/series`（`Performance.svelte:85`）。
- **很多定时器和流不受页面可见性控制。**
  - ModelDetail 的运行时长每秒刷新一次。
  - Activity 和 ModelActivityTab 由 SSE 事件触发刷新。
  - LogViewer 和 ModelLogsTab 的日志流一直保持连接。
  - 每次进入页面都重新请求硬件、体检、测速，没有任何缓存。
- **一直在重绘的动画。** 连接状态点用了无限循环的 `animate-ping`，即使界面完全静止，浏览器也在不停重绘。

---

## 2. 目标与量化指标

**设计原则：**

- **克制。** 以中性色为底，只用一种强调色，状态色只用来表达状态。
- **信息密度适中。** 运维控制台每屏需要的信息较多，但每条信息都要有明确的层级。
- **从任何地方都能到达任何地方。** 每个页面都有入口和返回路径；页面上出现的每个实体（模型、请求、节点）都能点击跳到它自己的页面。
- **只为可见的内容请求数据。** 看不见的内容不请求、不轮询、不重绘。

**量化目标（实施后必须实测）：**

| 指标 | 当前 | 目标 |
|---|---:|---:|
| 首次访问 `/` 的传输量（冷缓存，br） | ≈ 410KB | **≤ 180KB** |
| 再次访问的静态资源传输量（热缓存） | 推测全部重新下载 | **只有 index.html，返回 304（小于 1KB）** |
| 首次打开在线测试的额外传输量 | ≈ 210KB | ≤ 130KB（markdown 代码块 ≤ 80KB） |
| 请求活动页在持续有请求时的平均请求数 | 最多 4 次/秒 | **≤ 1 次/秒** |
| 性能监控页每分钟请求数 | ≈ 60，其中 12 次是全量历史 | **≤ 20，全量历史 ≤ 1 次/5 分钟** |
| 标签页在后台时的轮询请求 | 有 | **0**（只保留 `/api/events` 这一条 SSE） |
| `index.css`（br） | 18.9KB | ≤ 12KB |

---

## 3. 设计令牌

### 3.1 实现方式

- 所有令牌都是 `ui/src/index.css` 里的 CSS 自定义属性，通过 `@theme inline` 映射成 Tailwind 工具类。
- 保留 shadcn 的变量名（`--background`、`--card`、`--primary` 等），这样 `lib/components/ui/*` 下的组件不用改。
- 新增的令牌见下表中标 ★ 的行。
- **禁止**在 `.svelte` 文件里使用 Tailwind 调色板颜色（例如 `text-emerald-600`）或十六进制颜色。WP1 会加一个测试来强制检查（见 3.9 节）。

### 3.2 颜色：浅色（默认主题）

| 令牌 | 值 | 用途 |
|---|---|---|
| `--background` | `#F6F7F9` | 页面底色 |
| `--card` / `--popover` | `#FFFFFF` | 卡片、浮层 |
| ★`--surface-sunken` | `#F9FAFB` | 代码块、日志、输入区等内凹区域 |
| `--muted` / `--secondary` | `#F2F4F7` | 次级背景、表头、统计卡片 |
| `--accent` | `#EEF0F4` | 悬停背景 |
| `--foreground` | `#101828` | 主文字 |
| `--secondary-foreground` | `#344054` | 次级按钮文字 |
| `--muted-foreground` | `#475467` | 次要文字、说明 |
| ★`--subtle-foreground` | `#667085` | 第三级文字，例如时间戳、单位（在白底上对比度 4.8:1） |
| ★`--placeholder` | `#98A2B3` | 只用于输入框占位符 |
| `--border` | `#E4E7EC` | 默认边框、分割线 |
| ★`--border-strong` | `#D0D5DD` | 输入框、悬停时的边框 |
| `--input` | `#D0D5DD` | 输入框边框 |
| `--primary` | `#4F46E5`（靛蓝） | 主按钮、选中状态、链接 |
| ★`--primary-hover` | `#4338CA` | 主按钮悬停 |
| `--primary-foreground` | `#FFFFFF` | 主色背景上的文字 |
| `--ring` | `#6366F1` | 焦点环 |
| `--link` | `#4338CA` | 正文链接 |

### 3.3 颜色：深色（默认主题）

| 令牌 | 值 |
|---|---|
| `--background` | `#0B0D12` |
| `--card` | `#12151C` |
| `--popover` | `#171B24` |
| ★`--surface-sunken` | `#0E1117` |
| `--muted` / `--secondary` | `#1A1F2A` |
| `--accent` | `#1F2531` |
| `--foreground` | `#F2F4F7` |
| `--secondary-foreground` | `#E4E7EC` |
| `--muted-foreground` | `#A3ACBA` |
| ★`--subtle-foreground` | `#7D8696` |
| ★`--placeholder` | `#5D6676` |
| `--border` | `rgb(255 255 255 / 8%)` |
| ★`--border-strong` | `rgb(255 255 255 / 14%)` |
| `--input` | `rgb(255 255 255 / 12%)` |
| `--primary` | `#818CF8` |
| ★`--primary-hover` | `#A5B4FC` |
| `--primary-foreground` | `#0B0D12` |
| `--ring` / `--link` | `#818CF8` |

深色模式下**卡片不加阴影**，层级只靠背景亮度和边框来区分。

侧边栏的令牌：

| 令牌 | 浅色 | 深色 |
|---|---|---|
| `--sidebar` | `#FBFBFC` | `#0E1117` |
| `--sidebar-border` | 同 `--border` | 同 `--border` |
| `--sidebar-accent` | `#EEF0F4` | `#1A1F2A` |
| `--sidebar-primary` | 同 `--primary` | 同 `--primary` |

### 3.4 语义状态色

每种状态有三个变量：

- `--x`：基础色，用于圆点、图标、进度条。
- ★`--x-fg`：用于在浅底上显示文字，保证 AA 对比度。
- 浅色背景不单独定义变量，直接用 Tailwind 的透明度写法 `bg-x/10`。

| 状态 | `--x`（浅/深） | `--x-fg`（浅/深） | 用途 |
|---|---|---|---|
| success | `#12B76A` / `#32D583` | `#067647` / `#75E0A7` | 就绪、成功、通过 |
| warning | `#F79009` / `#FDB022` | `#B54708` / `#FEC84B` | 加载中、警告、慢请求、实验性功能 |
| destructive | `#F04438` / `#F97066` | `#B42318` / `#FDA29B` | 失败、错误、危险操作 |
| info | `#2E90FA` / `#53B1FD` | `#175CD3` / `#84CAFF` | 提示、中性信息 |

**模型状态的映射**统一放在 `lib/modelClasses.ts`（或新建 `lib/status.ts`），各页面不要自己写：

| 模型状态 | 色调 | 文案 |
|---|---|---|
| `ready` | success | 就绪 |
| `starting` | warning | 加载中 |
| `stopping` | warning | 停止中 |
| `stopped` | neutral | 未加载 |
| 熔断或崩溃 | destructive | 故障 |
| 节点模型 | info | 远端 |

**HTTP 状态码：** 2xx 为 success，3xx 为 info，4xx 为 warning，5xx 为 destructive。

### 3.5 图表色

| 令牌 | 浅色 | 深色 |
|---|---|---|
| `--chart-1` | `#6366F1` | `#818CF8` |
| `--chart-2` | `#06B6D4` | `#22D3EE` |
| `--chart-3` | `#10B981` | `#34D399` |
| `--chart-4` | `#F59E0B` | `#FBBF24` |
| `--chart-5` | `#F43F5E` | `#FB7185` |
| ★`--chart-6` | `#8B5CF6` | `#A78BFA` |
| ★`--chart-7` | `#0EA5E9` | `#38BDF8` |
| ★`--chart-8` | `#84CC16` | `#A3E635` |

- **系列按顺序取色，不能跳着用。** 只有一个系列时用 `--chart-1`。
- **热力图**新增 ★`--heat-0` 到 `--heat-4`，从低到高依次为：
  - `--heat-0`：`--muted`
  - `--heat-1`：`color-mix(--primary 25%)`
  - `--heat-2`：`--primary`
  - `--heat-3`：`--warning`
  - `--heat-4`：`--destructive`
- `Performance.svelte` 里的 `--perf-1..3` 改用 `--chart-1..3`；`CpuHeatmap.svelte` 里的 `--heat-lo/mid/hi` 改用上面的热力图令牌。

### 3.6 主题策略

现在 11 套完整主题分为两类：

- **强调色主题（8 套）：** 默认（靛蓝）、海洋蓝、紫罗兰、翡翠绿、玫瑰红、琥珀橙、石板灰、日落橙。
  - 所有中性色都用默认值，只覆盖 `--primary`、`--primary-hover`、`--primary-foreground`、`--ring`、`--link`、`--sidebar-primary`、`--sidebar-ring`、`--chart-1` 这 8 个变量。
  - 选择器改为 `[data-accent="ocean"]` 和 `[data-accent="ocean"].dark`，每块大约 10 行。
- **经典主题（3 套）：** `terminal`、`mc`、`solarized`。
  - 保留现有的完整 `[data-theme]` 块，所有变量都覆盖。
  - 这三套主题没有定义新增的 ★ 令牌，所以在 `:root` 里用派生值兜底，经典主题不需要改动。例如：
    - `--border-strong: color-mix(in oklch, var(--border), var(--foreground) 15%)`
    - `--surface-sunken: var(--muted)`
    - `--subtle-foreground: var(--muted-foreground)`
    - `--success-fg: var(--success)`

**强调色取值（浅 / 深）：**

| 主题 | 浅色 | 深色 | 备注 |
|---|---|---|---|
| 默认（靛蓝） | `#4F46E5` | `#818CF8` | |
| 海洋蓝 | `#2563EB` | `#60A5FA` | |
| 紫罗兰 | `#7C3AED` | `#A78BFA` | |
| 翡翠绿 | `#059669` | `#34D399` | |
| 玫瑰红 | `#E11D48` | `#FB7185` | |
| 琥珀橙 | `#D97706` | `#FBBF24` | 浅色下 `--primary-foreground` 用 `#1F1300` |
| 石板灰 | `#475569` | `#94A3B8` | |
| 日落橙 | `#EA580C` | `#FB923C` | |

**存储兼容：**

- `stores/theme.ts` 里的 `ThemeName` 类型和 `theme-name` 存储键保持不变。
- `themes` 数组的每一项增加 `kind: "accent" | "classic"` 和 `swatch: { light, dark }` 两个字段。
- `App.svelte` 根据 `kind` 决定设置 `data-accent` 还是 `data-theme`。用户已保存的值无需迁移。
- 设置页的色块直接读取 `themes[].swatch`，删除 `Settings.svelte:18-30` 里的硬编码颜色。
- WP1 的测试要校验 `swatch` 和 `index.css` 里对应的 `--primary` 一致。

### 3.7 字体与排版

- **字体：** 沿用 `index.css` 里的系统字体栈，**不加载任何网络字体**。等宽字体沿用现有的字体栈。
- 数字一律加 `tabular-nums`。模型 ID、请求 ID、端口、日志用 `font-mono`。

| 层级 | Tailwind | 字号/行高 | 字重 | 用途 |
|---|---|---|---|---|
| 页面标题 | `text-xl sm:text-2xl tracking-tight` | 20–24 / 28–32 | 600 | `PageHeader` 的 H1，每页只有一个 |
| 区块标题 | `text-sm` | 14 / 20 | 600 | `Panel` 标题 |
| 正文 | `text-sm` | 14 / 20 | 400 | 默认 |
| 次要文字 | `text-xs text-muted-foreground` | 12 / 16 | 400 | 说明、元信息 |
| 标签和表头 | `text-xs text-muted-foreground` | 12 / 16 | 500 | 统计卡片标签、表头；中文不要用大写或加宽字距 |
| 统计数值 | `text-2xl tabular-nums` | 24 / 32 | 600 | `StatCard` |
| 数值单位 | `text-sm text-subtle-foreground` | 14 | 400 | 跟在数值后面，例如 `tok/s` |
| 日志和代码 | `font-mono text-xs` 或 `text-[13px]` | 12–13 / 18–20 | 400 | LogPanel 只提供 12、13、14 三档字号 |

- **最小字号 12px。** 只有计数徽标可以用 11px。删除 `text-[0.5rem]`、`text-[10px]`、`text-[11px]` 等写法。
- 全局的 `h1` 到 `h6` 基础样式（`index.css` 里 `@layer base` 部分）保留，但页面里不要直接写裸的 `<h1>`，改用 `PageHeader` 和 `Panel`。

### 3.8 间距、圆角、阴影、层级、动效、图标

**间距：** 以 4px 为单位。只允许用以下几种：

| 场景 | 取值 |
|---|---|
| 页面内边距 | `px-4 py-4`；`sm` 及以上用 `sm:px-6 sm:py-6` |
| 页面头部和正文之间 | `gap-6` |
| 区块之间 | `gap-4`，在 `PageContainer` 里统一设置 |
| 卡片头部 | `px-4 py-3`，最小高度 48px |
| 卡片正文 | `p-4`；紧凑表格是 `p-0` |
| 表格单元格 | `px-3 py-2`，行高 40px；紧凑模式 32px |
| 表单行 | 标签和控件之间 `gap-1.5`；行与行之间 `gap-4` |
| 统计卡片网格 | `gap-3`，列数 1 / `sm:2` / `xl:4` |

**圆角：** `--radius` 从 `0.625rem` 改为 `0.5rem`（8px）。

| 元素 | Tailwind | 实际大小 |
|---|---|---|
| 卡片、对话框 | `rounded-xl` | 12px |
| 按钮、输入框、下拉框 | `rounded-lg` | 8px |
| 徽标、标签 | `rounded-md` | 6px |
| 状态点、头像 | `rounded-full` | 只有这两种用 |

**阴影：**

| 元素 | 浅色 | 深色 |
|---|---|---|
| 卡片 | 不加阴影，只用 `border` | 不加阴影 |
| 下拉框、浮层 | `shadow-lg` | 不加阴影，加 `border-border-strong` |
| 对话框 | `shadow-xl` | 不加阴影 |

**层级（z-index）：**

| 层 | z-index |
|---|---:|
| 顶栏 | 20 |
| 侧边栏（移动端抽屉） | 30 |
| 全局横幅（推理暂停、连接断开） | 40 |
| 浮层 | 50 |
| 对话框 | 60 |
| 提示消息（Toast） | 70 |

**动效：**

| 场景 | 时长 | 缓动 |
|---|---:|---|
| 悬停、按下 | 150ms | `ease-out` |
| 抽屉、对话框、折叠 | 200ms | `ease-out` |
| 路由切换 | 120ms 淡入 | 只淡入，不滑动 |

- 遇到 `prefers-reduced-motion: reduce` 时，关闭所有过渡和无限动画。
- **禁止常驻的无限动画。** 连接状态点只在“正在连接”时 `animate-pulse`。`activity-link` 的渐变动画只在流式输出进行中开启（现在已经是这样）。

**图标：** `@lucide/svelte`，描边宽度 1.75。

| 位置 | 尺寸 |
|---|---:|
| 按钮内 | 16px |
| 导航 | 18px |
| 空状态插图 | 40px |

纯图标按钮必须加 `aria-label` 和 tooltip。

**断点：** 沿用 Tailwind 默认值。

| 断点 | 范围 | 布局 |
|---|---|---|
| `xs` | 小于 640 | 单列；侧边栏是抽屉；表格横向滚动 |
| `sm` | 640–767 | |
| `md` | 768–1023 | 侧边栏默认收起为图标栏 |
| `lg` | 1024–1279 | |
| `xl` | 1280 及以上 | 双列面板开始并排显示 |

### 3.9 令牌强制检查

WP1 新增 `ui/src/lib/designTokens.test.ts`（vitest，运行在 node 环境）。它扫描 `ui/src/**/*.svelte`，命中以下任意一条就判定失败：

- 正则 `\b(text|bg|border|ring|fill|stroke|from|to)-(slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3}\b`
- `<style>` 块或 `class` 属性里出现的 `#[0-9a-fA-F]{3,8}`

允许例外的文件只有一个白名单：`lib/components/ui/**`，并且其中每一条都要写明原因。

---

## 4. 布局

### 4.1 应用外壳

```
┌────────────────┬────────────────────────────────────────────────────────────┐
│ ◆ llama-swap   │ ≡  模型 / Qwen3-8B            [⌘K 搜索]  方案▾  ●已连接  ☾ │ ← 顶栏 56px，吸顶
│                ├────────────────────────────────────────────────────────────┤
│ 工作台          │                                                            │
│  ▣ 请求活动     │   PageHeader                                               │
│  ▣ 模型    3/12 │   标题 + 描述 ........................ [次要操作] [主操作] │
│  ▣ 在线测试     │   ─ 标签页（可选，下划线样式）─────────────────────────── │
│  ▣ Tailcat     │                                                            │
│ 运维            │   正文（PageContainer）                                     │
│  ▣ 运行日志     │                                                            │
│  ▣ 性能监控     │                                                            │
│  ▣ 硬件体检     │                                                            │
│ 已固定模型      │                                                            │
│  • Qwen3-8B    │                                                            │
│ ─────────────  │                                                            │
│  ? 帮助         │                                                            │
│  ⚙ 设置   v278 │                                                            │
└────────────────┴────────────────────────────────────────────────────────────┘
  侧边栏 240px（可拖动，范围 200–320），收起后为图标栏
```

**侧边栏**（`components/AppSidebar.svelte`，重写）：

- **头部：**
  - 品牌区：Logo 加 `appTitle`。
  - 删除 `contenteditable` 编辑标题的方式，改到“设置 › 面板”里修改。
  - 连接状态不再放在这里，挪到顶栏。
- **“工作台”分组：** 请求活动、模型、在线测试、Tailcat（仅在启用时显示）。
  - “模型”右侧显示 `就绪数/总数` 的计数徽标。
  - 有节点模型时，徽标的提示文字里加上节点模型的数量。
  - 在线测试正在生成时，在线测试和帮助这两项保留现有的流式动画（`activity-link`）。
- **“运维”分组：** 运行日志、性能监控（仅在 `performanceEnabled` 时显示）、硬件体检。
- **“已固定模型”分组：**
  - 显示固定的模型（`pinned`），如果少于 5 个，用最近访问过的模型补足，最多 5 项。
  - “最近访问”存放在新的持久化存储 `sidebar-recent-models` 中，元素是模型 ID 数组，最多 5 个。
  - 每项前面有一个状态点，点击进入该模型的详情页。
- **删除原来的整棵模型树**（按分类和节点折叠的那部分）。完整列表放在模型页，快速跳转用命令面板。相关存储的处理见附录 B。
- **底部：** 帮助、设置，以及版本号（`versionInfo.version`，次要文字，点击跳到“设置 › 关于”）。
- **主题切换**按钮挪到顶栏。

**顶栏**（新建 `components/shell/Topbar.svelte`）：

- 从左到右依次是：
  - 侧边栏开关
  - 面包屑（见 5.4 节）
  - 右侧区域：
    - 搜索按钮（文字“搜索 ⌘K”，`md` 以下只显示图标）
    - 配置方案选择器（只在存在配置方案时显示）
    - 连接状态
    - 主题模式切换
- 在线测试页在手机上，面包屑的最后一段仍然兼作标签切换的下拉框（现有行为，见 `App.svelte:186-209`），要保留。

**全局横幅**（新建 `components/shell/GlobalBanner.svelte`，替换 `App.svelte` 里手写的暂停横幅）：

- **推理已暂停：** warning 色调，内容为“推理已暂停，所有推理请求将被拒绝”，按钮是“恢复推理”。
- **连接断开超过 3 秒：** destructive 色调，内容为“与服务器的连接已断开，正在重连…”。短暂的网络抖动不弹出横幅。
- 横幅高度仍然通过 `--banner-h` 把整个布局往下推（沿用现有机制）。

### 4.2 页面模板

所有路由页面的根元素必须是 `PageContainer` 加上下面四种模板之一：

| 模板 | 容器宽度 | 滚动 | 结构 | 页面 |
|---|---|---|---|---|
| **A 仪表盘** | `max-w-[1440px] mx-auto` | 页面整体滚动 | PageHeader，然后统计行，然后若干 Panel | 请求活动、模型、性能监控、硬件体检、Tailcat |
| **B 详情** | `max-w-[1440px] mx-auto` | 页面整体滚动 | 返回按钮，然后实体头部 Panel，然后标签页，然后标签内容 | 模型详情 |
| **C 工作台** | 不限宽，占满高度 | 页面不滚动，内部区域各自滚动 | 紧凑的 PageHeader（不带描述），然后占满剩余高度的工作区 | 运行日志、在线测试、帮助 |
| **D 表单** | `max-w-3xl mx-auto` | 页面整体滚动 | PageHeader，然后若干分组 Panel（`sm` 以上左侧标签、右侧控件） | 设置 |

模板 C 的高度链：`main` 设置 `min-h-0 flex-1`，`PageContainer` 设置 `h-full flex flex-col`，工作区设置 `min-h-0 flex-1`。不允许出现双层滚动条。

---

## 5. 信息架构与导航

### 5.1 路由注册表（唯一数据源）

新建 `ui/src/lib/routes.ts`。侧边栏、面包屑、命令面板、`document.title` 和 404 判断都从这里读取，不要在多个地方分别维护路由信息。

```ts
import type { Component } from "svelte";
import type { Readable } from "svelte/store";

export type RouteLayout = "dashboard" | "detail" | "workbench" | "form";
export type NavGroup = "workspace" | "ops" | "footer" | "hidden";

export interface RouteMeta {
  path: string;              // svelte-spa-router 的路由模式，例如 "/models/:id"
  title: string;             // 中文标题
  icon?: Component;          // lucide 图标
  group: NavGroup;
  parent?: string;           // 面包屑和返回按钮的上级路由
  layout: RouteLayout;
  keepAlive?: boolean;       // 首次访问后一直挂载（在线测试、帮助）
  visible?: Readable<boolean>; // 条件显示，例如 performanceEnabled
  keywords?: string[];       // 命令面板的搜索关键词
}
```

| 路径 | 标题 | 分组 | 上级 | 模板 | 显示条件 |
|---|---|---|---|---|---|
| `/` | 请求活动（别名） | hidden | – | A | |
| `/activity` | 请求活动 | workspace | – | A | |
| `/models` | 模型 | workspace | – | A | |
| `/models/:id` | {模型名} | hidden | `/models` | B | |
| `/playground` | 在线测试 | workspace | – | C | 首次访问后保持挂载 |
| `/tailcat` | Tailcat 组网 | workspace | – | A | `tailcatStatus.enabled` |
| `/logs` | 运行日志 | ops | – | C | |
| `/performance` | 性能监控 | ops | – | A | `performanceEnabled` |
| `/hardware` | 硬件体检 | ops | – | A | |
| `/help` | 帮助 | footer | – | C | 首次访问后保持挂载；条件为 `helpAgentEnabled` |
| `/settings` | 设置 | footer | – | D | |
| `*` | 页面不存在 | hidden | – | – | 新建 `routes/NotFound.svelte` |

### 5.2 URL 规范（可深链、可分享、浏览器后退有效）

- 状态放在 hash 后面的查询串里（svelte-spa-router 的 `$querystring`）。
- 新建 `lib/urlState.ts`，提供读写函数：
  - `readQuery(): URLSearchParams`
  - `setQuery(patch, { replace: true })`
- **切换标签页、筛选**这类操作用 `replace`，不往历史记录里加条目，避免后退要按很多次。**跳到另一个页面**用 `push`。

| URL | 含义 |
|---|---|
| `#/activity?model=<id>&status=error&src=tc:` | 进入请求活动页时带上筛选条件。URL 里的条件覆盖 localStorage 里保存的条件；之后用户改筛选时，同步写回 URL（`replace`） |
| `#/models?tab=local\|peers\|selectors\|profiles&q=<搜索词>` | 模型页的标签和搜索；`modelsDashTab` 仍然记住上次的标签 |
| `#/models/<id>?tab=activity\|logs\|details` | 模型详情的标签，默认 `activity` |
| `#/logs?view=panels\|proxy\|upstream\|http` | 日志视图，替代 `logviewer-view-mode` 成为主数据源，存储键继续作为默认值 |
| `#/playground?tab=chat&model=<id>` | 打开指定标签并预选模型 |
| `#/settings?section=appearance\|panel\|display\|data\|about` | 滚动到对应分组 |

`status` 等参数和 `ActivityFilters` 之间的映射写在 `lib/activityFilters.ts` 里，并补充单元测试。

### 5.3 进入与退出规则（每个页面都必须满足）

1. **至少两个进入方式：** 侧边栏和命令面板。实体页还要能从所有展示该实体的地方点进去，见 5.5 节。
2. **始终有退出方式：**
   - 顶栏的面包屑总是可以点击回到上级。
   - B 模板的页面在左上角有“← 返回”按钮，由新建的 `BackButton` 实现，规则如下：
     - 如果上一条应用内路由存在，调用 `history.back()`。
     - 否则（例如直接打开链接或刷新后进入）调用 `push(parent)`。
   - 应用内路由栈由 `stores/route.ts` 记录，每次 `routeLoaded` 时 push，最多保留 20 条。
3. **对话框和抽屉：**
   - 可以用 `Esc`、关闭按钮、点击遮罩关闭。
   - 里面的站内链接要**先关闭对话框再跳转**。
   - 关闭后焦点回到触发它的元素。
4. **移动端侧边栏**在跳转时自动关闭（现有行为，保留）。
5. **滚动位置：**
   - 后退或前进时恢复该路由的 `main` 滚动位置（在内存里用 `Map<path, scrollTop>` 保存）。
   - 新的跳转滚动到顶部。
6. **保持挂载：** 在线测试和帮助**首次访问时才加载**，加载后一直挂载，用 `hidden` 隐藏，保持现有的状态保留行为。其他路由离开时卸载。
7. **404 页：** 显示“页面不存在”，并提供“返回请求活动”按钮和命令面板入口。不再静默显示请求活动页。
8. **配置导致页面不可用时**（例如关闭了帮助或性能监控，或 Tailcat 未启用）：直接打开该地址会显示 `EmptyState`，说明原因并给出“查看文档”（跳到 `/help`）的入口。现有的 `/help` 跳回 `/` 行为保留，并补一条提示消息“帮助已在配置中关闭”。

### 5.4 面包屑与页面标题

- 面包屑根据 `parent` 链生成，最后一段不可点击。规则：
  - 一级页面只显示一段，例如“请求活动”。
  - 模型详情显示“模型 / {name 或 id}”。
  - 在线测试显示“在线测试 / {标签名}”，手机上这一段兼作下拉框。
- `document.title` 的格式为 `{页面标题} · {appTitle}`。
- 连接状态不再用 emoji 放在标题里，改成在断开时加前缀“(离线)”。这是有意的行为变化，在变更说明里写明。

### 5.5 交叉链接矩阵

下表中的每一行都是**必须实现的**链接。“→ 模型”指跳到 `#/models/<id>`。

| 来源 | 元素 | 目标 |
|---|---|---|
| 请求活动：表格 | 模型单元格 | → 模型（现在已有，保留） |
| 请求活动：诊断 | 每个模型的速度表里的模型名、错误 Top 列表里的模型 | → 模型 |
| 请求活动：统计卡片 | “错误率”卡片 | 当前页面切换为 `status=error` 筛选 |
| 请求活动：告警横幅 | “仅查看失败请求” | 同上（已有） |
| 抓包对话框 | 模型标签 | 关闭对话框，→ 模型 |
| 抓包对话框 | “筛选此模型”按钮 | 关闭对话框，跳到 `#/activity?model=<id>` |
| 进行中请求 | 模型 | → 模型 |
| 模型页：列表行 | 整行 | → 模型（已有） |
| 模型页：列表行（更多菜单） | 查看请求、查看日志、在线测试 | `#/activity?model=` / `#/models/<id>?tab=logs` / `#/playground?tab=chat&model=` |
| 模型页：选择器、配置方案 | 目标模型 | → 模型（已有） |
| 模型详情：头部 | “在线测试”按钮 | `#/playground?tab=chat&model=<id>` |
| 模型详情：请求活动标签 | “在请求活动中查看全部 →” | `#/activity?model=<id>` |
| 模型详情：不存在 | 按钮 | `#/models`（主按钮）、`#/activity`（次按钮） |
| 运行日志 | “模型日志”下拉菜单 | 列出 `$models`，→ `#/models/<id>?tab=logs` |
| 性能监控：进程和模型 | 模型名 | → 模型 |
| 性能监控：事件列表 | 带模型的事件 | → 模型；附“查看日志”链接，跳到 `#/logs` |
| 性能监控：未启用 | 空状态 | `#/help`，并展示配置示例 |
| 硬件体检：容量 | “查看模型” | `#/models` |
| 硬件体检：体检条目 | 失败或警告的条目 | “查看日志”，跳到 `#/logs` |
| 硬件体检：测速结果 | 链接 | `#/performance`（仅在启用时） |
| Tailcat：请求表 | “在请求活动中查看” | `#/activity?src=tc:` |
| Tailcat：未启用 | 空状态 | `#/help` |
| 在线测试：模型选择器 | 选中模型旁的 ↗ 图标 | → 模型 |
| 设置 › 关于 | 版本号 | GitHub Release 页面（新窗口打开） |
| 侧边栏底部 | 版本号 | `#/settings?section=about` |

站内链接**一律**用 `<a href="/..." use:link>`，或者用带 `href` 的 `Button`。只有在执行完某个动作后才跳转时，才用 `push()`。外部链接一律加 `target="_blank" rel="noopener noreferrer"` 和 ↗ 图标。

### 5.6 命令面板（⌘K / Ctrl+K）

- 新建 `components/shell/CommandPalette.svelte`，基于 bits-ui 的 `Command`。
- **第一次打开时才 `import()`**，不计入首屏代码。
- 内容分三组：
  - **页面：** 来自路由注册表，遵守显示条件。
  - **模型：** 来自 `$models` 存储，不发任何请求。显示状态点，回车跳到模型详情。
  - **操作：** 切换主题模式、切换配置方案、暂停或恢复推理、全部卸载。危险操作要先弹确认框。
- 快捷键：
  - `⌘K` 或 `Ctrl+K` 打开。
  - 在列表页按 `/` 聚焦页面内的搜索框。
  - `Esc` 关闭。
  - 焦点在输入框内时不响应这些快捷键，并且要兼容输入法组合输入（复用 `lib/ime.ts`）。

---

## 6. 组件规范

新组件放在 `ui/src/components/kit/`。现有的 `lib/components/ui/*`（shadcn）只改 variant，不改用法。

| 组件 | 主要属性 | 规范 |
|---|---|---|
| `PageContainer` | `layout: RouteLayout` | 按 4.2 节设置宽度、内边距和间距；模板 C 占满高度 |
| `PageHeader` | `title`、`description?`、`icon?`、`back?: boolean`；snippet：`meta`、`actions`、`tabs` | 标题按 3.7 节；`actions` 在 `sm` 以下换行，并移到标题下方；`tabs` 用下划线样式，贴在头部底边。**没有卡片背景**，直接放在页面底色上 |
| `Panel` | `title?`、`description?`、`collapsible?`、`open?`（可绑定）、`flush?`（正文不加内边距，用于表格）；snippet：`actions`、`footer` | 用 `Card` 实现，头部 `px-4 py-3 border-b`，标题 14px/600；折叠箭头统一放在右侧；折叠状态用调用方传入的存储键持久化 |
| `StatCard` | `label`、`value`、`unit?`、`hint?`、`tone?`、`icon?`、`href?` 或 `onclick?` | `bg-card border rounded-xl p-4`；标签 12/500，数值 24/600，提示文字 12；有 `tone` 时左侧加 2px 色条；可点击时整张卡片都是热区，并有悬停边框 |
| `StatusBadge` | `tone: neutral\|brand\|success\|warning\|destructive\|info`、`dot?`、`size?: sm\|md` | `rounded-md px-2 h-6 text-xs`，背景 `bg-x/10`，文字 `text-x-fg`，边框 `border-x/20`；**所有手写的胶囊都改用它**；`Tag.svelte` 保留，作为 `tone=neutral` 的别名 |
| `StateDot` | `tone`、`pulse?` | 8px 圆点；只有 `pulse` 为 true 时才有动画 |
| `ModelStateBadge` | `model: Model` | 按 3.4 节的映射显示；加载中时显示百分比 |
| `EmptyState`（重写） | `icon?`、`title`、`description?`；snippet：`action` | 居中显示，图标 40px，用 `text-subtle-foreground`；**替换全部 4 处虚线框和各页面自己写的空卡片** |
| `ErrorState` | `message`、`onretry?` | destructive 色调，带“重试”按钮 |
| `Skeleton*` | `SkeletonStat`、`SkeletonRows(n)` | 第一次加载时使用，替代整页转圈；刷新时**不显示骨架屏**，保留旧数据，只在标题旁显示一个小转圈 |
| `InlineAlert` | `tone`、`title`、`description?`；snippet：`action` | 页面内的提示条，例如错误率告警、“GPU 监控已暂停” |
| `Toolbar` | snippet：`start`、`end` | `flex flex-wrap items-center gap-2`，`sm` 以下 `end` 换行 |
| `SearchInput` | `value`（可绑定）、`placeholder` | 带放大镜图标和清除按钮；客户端过滤，输入防抖 150ms |
| `KeyValueList` | `items: {label, value, mono?, copy?}[]`、`columns?: 1\|2` | `dl` 网格，标签 12 次要文字，值 14 |
| `CopyButton` | `text`、`label?` | 复制后图标变成 ✓（`text-success`），1.5 秒后还原，并播报 `aria-live="polite"`；替换所有手写的复制逻辑 |
| `CodeBlock` | `code`、`language?`、`masked?`、`wrap?`、`maxHeight?` | `bg-surface-sunken border rounded-lg font-mono text-xs`，右上角有复制按钮；`masked` 时多一个“显示”按钮 |
| `SegmentedControl`（重写） | `options`、`value`（可绑定）、`size?` | 用 bits-ui 的 `ToggleGroup` 实现（`type=single`），外层是 `bg-muted rounded-lg p-0.5`，选中项是 `bg-card shadow-xs`；具备 radiogroup 的语义 |
| `ConfirmDialog` | `title`、`description`、`confirmLabel`、`tone`、`onconfirm` | 用于全部卸载、暂停推理、重置界面偏好、取消进行中的请求 |
| `Toaster` 和 `stores/toast.ts` | `toast.success/error/info(msg, {action?})` | 显示在右下角，手机上显示在底部；最多同时 3 条，4 秒后消失，错误 6 秒；**所有用户触发的操作失败时都必须弹出提示**，删除只写 `console.error` 的做法 |
| `Breadcrumbs`、`BackButton` | – | 见 5.3、5.4 节 |
| `RelativeTime` | `ts` | 显示“3 分钟前”，悬停的 `title` 里显示绝对时间；订阅共享时钟（8.3 节） |

**shadcn 组件的调整**（`lib/components/ui/*`，只改 class）：

- **`Button`：** 尺寸 `default` 改为 `h-9`；`sm` 改为 `h-8`；移动端最小点击区域 36px。
  - `default` 变体悬停时用 `bg-primary-hover`。
  - `outline` 变体用 `border-border-strong bg-card`。
- **`Card`：** 默认改为 `rounded-xl border bg-card`；去掉默认的 `py-6` 和 `gap-6`，由 `Panel` 控制内边距。
- **`Tabs`：** 增加 `variant="underline"`，供 `PageHeader` 使用。选中项是 2px 的 `--primary` 下划线，未选中项是 `text-muted-foreground`。
- **`Table`：** 表头 `bg-muted/60 text-xs font-medium text-muted-foreground`，表头吸顶；行悬停用 `bg-accent/60`；数字列右对齐并加 `tabular-nums`。
- **`Input`、`Select`：** 高度 `h-9`，边框 `border-input`，聚焦时 `ring-2 ring-ring/40`，占位符用 `placeholder:text-placeholder`。

---

## 7. 页面规范

每个页面都写明以下内容：结构、操作、链接、数据。数据规则见第 8 节。

### 7.1 请求活动 `#/activity`（模板 A）

```
PageHeader: 请求活动 · “所有经过 llama-swap 的推理请求”
            meta: [● 3 个进行中] [当前筛选：模型=X ×]     actions: [筛选] [导出 ▾]
[InlineAlert warning/destructive：近 5 分钟错误率 7.2% · 2 个活跃告警   (仅查看失败请求)]
┌StatCard 请求数┐┌StatCard 错误率┐┌StatCard P50 生成速度┐┌StatCard P50 首字延迟┐   1/2/4 列
┌Panel 速度分布（可折叠）──────────┐┌Panel 诊断（可折叠）────────────────┐   xl 以上两列
│ TokenHistogram ×2               ││ 每个模型的速度表（模型名可点击）     │
└─────────────────────────────────┘│ 状态码分布 · 错误 Top 6（可点击）    │
                                   └─────────────────────────────────────┘
┌Panel 进行中的请求（有请求时展开；没有时收起为一行“当前没有进行中的请求”）┐
┌Panel 请求明细（flush）  Toolbar: [列设置] ───────────────────────────────┐
│ 表格（表头吸顶、行高 40）                                                │
│ 分页：共 N 条 · 每页 [25▾] · ‹ 1 2 3 › （手机上只显示“‹ 第 2/9 页 ›”）    │
└──────────────────────────────────────────────────────────────────────────┘
```

- 第四张统计卡片原来显示“输出 tokens”，改放进第三张卡片的提示文字里，或者保留为第五张卡片，在 `xl` 以上显示 5 列。具体由 WP7 按实际内容决定，但**一行最多 5 张卡片**。
- 第三张卡片（P50 生成速度）的提示文字除输入/缓存命中、Token 加权速度外，还有一行**并发解码**：最近 60 秒内各请求的输出 Token 合计 ÷ 它们实际解码时间的并集；并发请求会累加，空闲时间不计入分母，所以它和 P50/加权平均这种单路口径并列时能直接看出并发收益。
- **筛选：**
  - 桌面端在 Toolbar 下方展开一个筛选条（复用 `FilterDrawer` 的内容）。
  - `sm` 以下改为从右侧滑出的 `Sheet`。
  - 删除所有固定宽度（`w-[7.5rem]` 等），改为 `grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3`。
- 导出（CSV、JSON、表格截图）收进一个“导出”下拉菜单，原来手写的 `<a>` 按钮删除。
- **抓包对话框：**
  - 头部是“抓包 #id”、请求路径、`ModelStateBadge` 和模型链接。
  - 底部从左到右是 [筛选此模型]、[复制 cURL]（可选）、[关闭]。
  - 状态色改用令牌。
- 数据规则见 8.3 节的“请求活动”一条。

### 7.2 模型 `#/models`（模板 A）

```
PageHeader: 模型 · meta: [StatusBadge success 3 个就绪] [共 12 个]
            actions: [显示选项 ▾] [暂停推理] [全部卸载]   （手机上收进 ⋯ 菜单）
            tabs:    本地 12 | 节点 4 | 选择器 2 | 配置方案 3     ← 同步到 ?tab=
Toolbar: [🔍 搜索模型名或 ID  /]   [全部 | 就绪 | 未加载]
Panel（每个分类一个，或者不分组时只有一个） flush
  行: ● 模型名            [标签 标签]      端口 9001 · TTL 300s · 冷启动 3     [📌] [⋯] [加载/卸载]
      model-id（等宽，次要文字）                                               ▁▁▁ 加载进度条
```

- 行高 56px，整行点击进入详情页。操作按钮所在的区域阻止事件冒泡。
- `⋯` 菜单里有：查看请求、查看日志、在线测试、打开上游 ↗、重置熔断（仅在熔断或崩溃时显示）。
- 搜索和状态筛选**完全在客户端进行**，不发请求。搜索词同步到 `?q=`。
- 节点、选择器、配置方案这三个标签的样式和本地标签一致（`Panel` 加行）。
- 节点的刷新按钮放在 `Panel` 的 `actions` 里。
- 暂停推理、全部卸载要弹 `ConfirmDialog`。操作结果用提示消息反馈。

### 7.3 模型详情 `#/models/:id`（模板 B）

```
[← 返回]
Panel（实体头部）
  模型名  [ModelStateBadge 就绪]  [运行 2 小时 13 分]                    [在线测试] [加载/卸载] [⋯]
  model-id ⧉ · 别名 a ⧉ b ⧉
  描述……
  ▁▁▁▁▁▁▁▁▁▁ 加载进度条（加载中时显示）
tabs（下划线样式，同步到 ?tab=）: 请求活动 | 运行日志 | 详情
```

- `⋯` 菜单里有：固定/取消固定、重置熔断、打开上游 ↗。节点模型只显示“打开上游”（如果适用）。
- **请求活动标签：** 内容是 `ActivityTable`，标题右侧有“在请求活动中查看全部 →”。
- **运行日志标签：** 复用 7.4 节的 `LogPanel`，占满剩余高度（`min-h-[60vh]`）。
- **详情标签：** 用 `KeyValueList` 分两列展示：
  - 能力（标签）、上下文长度、端口、TTL、冷启动次数、崩溃次数和熔断状态。这些都是 `$models` 里已有的字段（`lib/types.ts` 中 `Model` 的 `context_length`、`port`、`ttl`、`cold_loads`、`last_load_ms`、`crashes_10m`、`breaker_until`、`start_error`、`last_tps`），不需要新增请求。
  - 描述、别名、所属节点或配置方案。
- **模型不存在：** 显示 `EmptyState`，标题为“未找到模型 {id}”，说明为“它可能已从配置中移除，或者这个链接已失效”。按钮为 [返回模型列表]（主按钮）和 [请求活动]。
- 从模型列表进入时，返回后应回到原来的标签、搜索条件和滚动位置。

### 7.4 运行日志 `#/logs`（模板 C）

```
PageHeader（紧凑）: 运行日志   [双栏 | 代理 | 上游 | HTTP]（SegmentedControl，同步到 ?view=）   [模型日志 ▾]
工作区: ResizablePanels（双栏）或单个 LogPanel，占满剩余高度
LogPanel:
  头部: 标题 · [🔍 过滤（正则）……] [自动换行] [字号 12/13/14] [复制] [下载] [清空]
  正文: <pre> bg-surface-sunken font-mono
        用户向上滚动后，右下角浮出“↓ 跳到最新（N 条新日志）”
```

- 过滤输入框在桌面端**常驻显示**，在 `sm` 以下点击图标才展开。
- 正则写错时，输入框标红（`aria-invalid`），并提示“正则表达式无效”。不再静默显示未过滤的内容。
- “清空”只清空本地显示，不影响服务端。清空后，新日志继续追加显示。
- 字号的存储键 `logPanel-*-fontSize` 迁移规则见附录 B。
- `ResizablePanels` 的拖动条要加 `role="separator"`，并支持键盘 ←/→ 调整宽度，每次 5%。

### 7.5 性能监控 `#/performance`（模板 A）

```
PageHeader: 性能监控 [StatusBadge warning 实验性 ↗#771]
            meta: 更新于 3 秒前    actions: [5 分钟 | 15 分钟 | 1 小时] [⏸ 暂停 / ▶ 实时]
统计行: GPU 平均利用率 · 显存占用 · CPU · 内存          （StatCard ×4）
Panel GPU（网格）   Panel CPU 热力图
Panel 内存 | Panel 负载 | Panel 网络                   xl 以上三列，lg 两列，更窄一列
Panel 进程与模型（模型名可点击）
Panel 历史趋势（指标、时长、系统，用 Toolbar；控件宽度自适应）
Panel 告警与事件（事件里的模型可点击，带“查看日志”链接）
```

- 所有颜色改用 3.5 节的令牌。手写的 `.gpu-grid` 保留网格逻辑，但颜色和圆角改用令牌。
- 未启用时，显示 `EmptyState`，说明“性能监控已关闭”，用 `CodeBlock` 展示相关配置（现有文案见 `Performance.svelte:440`：配置文件中设置了 `performance.disabled: true`），并附 [查看文档] 按钮。
- 数据规则见 8.3 节的“性能监控”一条。

### 7.6 硬件体检 `#/hardware`（模板 A）

```
PageHeader: 硬件体检   actions: [刷新] [性能测速]（测速期间按钮显示“测速中…”并禁用）
统计行: 推理容量 StatCard ×4（最后一张的提示文字里带“查看模型 →”）
Panel 体检（meta: ✓12 ⚠2 ✕1   actions: [重新体检]）
  每个检查项: [图标，按色调着色] 标题 · 说明 · （失败或警告时）[查看日志]
Panel 系统 | Panel 内存与操作系统   （KeyValueList，lg 以上两列）
Panel 加速器（每个 GPU 一个小卡片，网格 1/2/3 列）
Panel 摘要（CodeBlock，maxHeight 24rem，可复制）
```

- 删除 `min-h-112` 的 textarea，改用 `CodeBlock`，内容过长时在内部滚动。
- 数据规则见 8.3 节的“硬件体检”一条。

### 7.7 Tailcat 组网 `#/tailcat`（模板 A）

```
PageHeader: Tailcat 组网  meta: [StatusBadge success 已启用] 地址 100.x.x.x ⧉
Panel 接入（tabs: 连接令牌 | 节点配置）
  CodeBlock masked（显示 / 复制）
Panel 组网请求（ActivityTable，只看 src 以 tc: 开头的请求）   actions: [在请求活动中查看 →]
```

未启用时显示 `EmptyState`，并附 [查看文档] 按钮。

### 7.8 在线测试 `#/playground` 和帮助 `#/help`（模板 C）

这两个页面只调整外框，不重写各标签内部的交互逻辑：

- 外框去掉 `Card`，工作区直接放在页面底色上。各标签内部的输入区和输出区自己用 `Panel` 或 `surface-sunken` 区分。
- 标签栏改用 `SegmentedControl`（桌面端），手机上沿用顶栏的下拉框。当前标签同步到 `?tab=`，并且 `playground-selected-tab` 存储继续作为默认值。
- 支持 `?model=` 参数：初始化时，如果该模型存在于对应标签可选的模型里，就把它设为选中模型。这个逻辑加在 `lib/playgroundInterface.ts` 里。
- `ModelSelector` 选中模型后，旁边出现 ↗ 图标，点击跳到模型详情。
- 各个标签文件里的硬编码颜色，按附录 A 替换成令牌。
- 帮助页和在线测试保持一致的外框，`DocsInterface` 的内容不改。

### 7.9 设置 `#/settings`（模板 D）

各分组可以通过 `?section=` 定位：

1. **外观 `appearance`：**
   - 主题模式：`SegmentedControl`，选项为浅色、深色、跟随系统。
   - 强调色：8 个色块组成的网格，选中的色块外面加一圈 ring。
   - 经典主题：3 个卡片，每个卡片带一个小型预览。
2. **面板 `panel`：** 面板标题，用 `Input` 输入，失焦或回车时保存，规则沿用 `handleTitleChange`：去掉换行，最多 64 个字符。
3. **显示 `display`：**
   - 显示能力标签
   - 显示生成统计
   - 模型按分类分组（从模型页的下拉菜单复制过来，两边共用同一个存储）
   - 显示未列出的模型（同上）
4. **数据 `data`：** “重置界面偏好”。点击后弹 `ConfirmDialog`，确认后清除附录 B 中列出的所有界面偏好键（**不清除**在线测试的对话历史，因为它在 IndexedDB 里），然后刷新页面。
5. **关于 `about`：** `KeyValueList` 展示版本（可点击，跳到 Release 页）、Commit（可复制）、构建时间、事件流状态。

每一行的布局：`sm` 以上是 `grid grid-cols-[1fr_auto]`，左侧是标题和说明，右侧是控件；手机上上下堆叠。

---

## 8. 性能与网络规范

### 8.1 静态资源缓存（WP5，修改 `internal/server/ui.go`）

修改 `serveCompressedFile` 或 `serveUI`，在调用 `http.ServeContent` **之前**设置响应头：

| 资源 | 响应头 |
|---|---|
| `assets/*`（文件名含哈希） | `Cache-Control: public, max-age=31536000, immutable` |
| `index.html`（包括 SPA 回退时返回的 index.html） | `Cache-Control: no-cache`，并加 `ETag: "<内容 sha256 的前 16 位十六进制>-<br 或 id>"` |
| 根目录下的其他文件（favicon、manifest、png） | `Cache-Control: public, max-age=86400` |

- ETag 按“文件名加编码”计算一次，用 `sync.Map` 缓存。嵌入的文件系统不会变化，所以不需要失效逻辑。
- `http.ServeContent` 会自动处理 `If-None-Match` 并返回 304。
- 同一个 URL 的 br 版本和原始版本 ETag 必须不同，`Vary: Accept-Encoding` 保留。
- `main.ts` 里检测到旧代码块就刷新页面的逻辑不变。
- **测试：** 在 `internal/server/ui_test.go` 里新增：
  - `TestServer_ServeUI_AssetsImmutable`
  - `TestServer_ServeUI_IndexNoCacheETag`
  - `TestServer_ServeUI_IndexNotModified`：带 `If-None-Match` 请求时返回 304。
  - `TestServer_ServeUI_ETagDiffersByEncoding`
- **实施前后都用 `curl -sI` 验证**，把结果贴到 PR 描述里。

### 8.2 代码体积

1. **在线测试和帮助按需加载（WP3）。**
   - 删除 `App.svelte` 里 `onMount` 时预加载这两个页面的代码。
   - 改为：第一次进入 `/playground` 或 `/help` 时才 `import()`，之后一直挂载。
   - 鼠标悬停在侧边栏对应链接上时（`pointerenter`）提前 `import()`，这是用户已经表现出意图的预取，不算无谓请求。**不使用**空闲时预取。
   - `Playground.svelte:25` 和 `Help.svelte:14` 调用的 `refreshPlaygroundModels()`（来自 `lib/hooks/playground-models.svelte.ts`）会随之推迟，这是预期行为。
     - 但 `/v1/models` 不只在线测试在用：`ModelsDash.svelte:120` 也会调用 `fetchPlaygroundModels()`。实施时要确认这些调用方仍能拿到数据。
     - 需要 `playgroundModels` 的页面在 `onMount` 时调用 `fetchPlaygroundModels()`，这个函数本身已经做了去重。
2. **markdown 代码块瘦身（WP12）。** 目标：≤ 80KB br，现在是 146.8KB。
   - **KaTeX 按需加载。** `lib/markdown.ts` 先检测内容里有没有数学公式分隔符（`$`、`$$`、`\(`、`\[`），有的时候才动态 `import("rehype-katex")` 和 KaTeX 的 CSS。
     - 没有公式时，处理流程里不包含 `remarkMath` 和 `rehypeKatex`。
     - 因为处理流程要变成异步构建，所以要缓存两套处理器，一套带数学、一套不带。
   - **highlight.js 只同步注册常用语言：** bash、shell、json、yaml、python、javascript、typescript、go、rust、c、cpp、sql、xml、markdown、diff、plaintext。
     - 其余语言用 `import.meta.glob("/node_modules/highlight.js/es/languages/*.js")` 或等价的写法懒加载：遇到未注册的语言时，先输出纯文本，等语言加载完成后再高亮一次。
     - 需要先确认该路径在当前 highlight.js 版本下存在；如果不存在，就用 `lib/languages/*.js`。
   - 现有的 `markdown.test.ts` 必须全部通过；另外补充“包含公式”和“不包含公式”两种情况的测试。
3. **`html-to-image` 按需加载。** `lib/tableImage.ts` 改为在函数内部 `await import("html-to-image")`。只有导出截图时才加载，不再计入 ActivityTable 的代码块。
4. **CSS 瘦身。** 主题改造见 3.6 节。目标：`index.css` ≤ 12KB br。
5. **favicon。**
   - 对 `ui/public/favicon.svg`（38KB）做路径简化和精度压缩，目标 ≤ 4KB。
   - 如果做不到，就从 `index.html` 里删掉 `<link rel="icon" type="image/svg+xml">`，只保留 96px 的 png 和 ico。
6. **命令面板**在第一次打开时才 `import()`。
7. **体积报告脚本（WP0）。**
   - 新增 `ui/scripts/size-report.mjs` 和 npm script `size`。
   - 构建后，脚本读取 `../internal/server/ui_dist/index.html`，找出首屏需要的 JS 和 CSS（入口脚本、`modulepreload`、`stylesheet`），并按文件名前缀找到 `Activity-*`、`ActivityTable-*`、`Playground-*`、`markdown-*` 等路由代码块。
   - 输出原始大小和 `.br` 大小的表格，以及“首屏合计”和“在线测试增量”两个合计。
   - 设一个阈值：首屏超过 180KB br 时脚本退出码为 1。
   - 这个脚本不加进 `make test-ui`，但每个工作包都要在 PR 里贴出它的输出。

### 8.3 请求与刷新规则

**通用基础设施（WP4）：**

- **`stores/visibility.ts`：** 导出 `pageVisible: Readable<boolean>`，监听 `visibilitychange`。
- **`stores/clock.ts`：** 导出 `now1s: Readable<number>`，所有组件共用一个定时器。
  - **只在有订阅者并且页面可见时才计时**；隐藏时停止，恢复可见时立刻补发一次。
  - ModelDetail 的运行时长、`RelativeTime` 等都改用它，删除各自的 `setInterval`。
- **`lib/resource.ts`：** 一个很小的“先返回缓存再后台刷新”工具：

  ```ts
  createResource<T>(key: string, fetcher: (signal: AbortSignal) => Promise<T>, opts?: {
    staleMs?: number;        // 在这个时间内重新挂载不再请求，默认 0
    pollMs?: number;         // 轮询间隔，默认不轮询
    pauseWhenHidden?: boolean; // 默认 true
  }): Readable<{ data?: T; error?: Error; loading: boolean; refreshing: boolean }> & {
    refresh(force?: boolean): Promise<void>;
  }
  ```

  - 同一个 `key` 同一时间只允许一个请求，重复调用共享这个请求。
  - 缓存是模块级的，组件卸载后数据仍然保留。
  - 最后一个订阅者取消订阅时，取消正在进行的请求（`AbortController`）。
  - 轮询只在有订阅者并且页面可见时运行。
  - 页面隐藏期间如果错过了轮询或刷新，恢复可见时**只补一次**请求。
  - 必须有单元测试，覆盖：去重、`staleMs`、隐藏时暂停、恢复可见时补一次、取消订阅时取消请求。
- **`lib/sseRefresh.ts`：** 封装“收到 SSE 版本号变化后节流刷新”的模式，Activity、ModelActivityTab、Tailcat 现在各写了一份：

  ```ts
  onRevision(store: Readable<number>, fn: () => void, { throttleMs, enabled: Readable<boolean> })
  ```

  - 页面隐藏时只把状态标记为“有更新”，不调用 `fn`。恢复可见时调用一次。

**各页面的规则：**

| 页面或组件 | 现在 | 改为 |
|---|---|---|
| 请求活动：表格（第 1 页）和统计 | 每个 `activity` 事件，节流 1 秒，4 个接口一起请求 | 只请求 `activity` 和 `stats`，节流 **2 秒**，隐藏时暂停 |
| 请求活动：`inspect` | 同上 | 只在挂载、筛选变化，以及**诊断面板展开**时请求；由事件触发时最多 **15 秒**一次 |
| 请求活动：`alerts` | 同上 | 挂载时请求；之后每 **30 秒**一次（隐藏时暂停）；收到 `opsEventRevision` 时节流 5 秒 |
| 请求活动：翻到第 2 页及以后 | 不刷新（已有） | 保持不变，并在表头显示“有 N 条新请求 · 回到第一页” |
| 模型详情：请求活动标签 | 和请求活动页一样 | 用 `onRevision`，节流 2 秒，隐藏时暂停 |
| 模型详情：运行时长 | 自己的 1 秒定时器 | 改用 `now1s` |
| 模型详情：日志流 | 不会重连，不受可见性控制 | 断开后按指数退避重连（和 `logs.ts` 一致）；隐藏超过 60 秒就断开，恢复可见时重连（服务端会重放历史）；只有切到日志标签时才连接 |
| 运行日志页 | 一直保持连接 | 隐藏超过 60 秒就断开，恢复可见时重连；把新日志攒起来，每帧最多更新一次 DOM（`requestAnimationFrame`），不要每行都重绘 |
| 模型页：节点状态 | 每 10 秒一次（隐藏时跳过） | **只有在“节点”标签可见时**才每 10 秒一次；在其他标签不请求 |
| 模型页：`/v1/models` | 每次挂载都请求 | `createResource`，`staleMs` 设为 30 秒；模型列表的变化通过 SSE 推送 |
| 性能监控：实时数据 | 每 5 秒请求一次增量 | 不变 |
| 性能监控：`/api/environment` | 每 5 秒 | 每 **15 秒** |
| 性能监控：`/api/performance/series` | 每 5 秒，每次 24 小时完整数据 | 只在控件变化、挂载时请求，之后每 **5 分钟**一次；`createResource`，`staleMs` 5 分钟 |
| 性能监控：`alerts` 和 `events/history` | 每 5 秒，另外每个运维事件触发一次 | 挂载时请求；收到 `opsEventRevision` 时节流 5 秒；兜底每 60 秒一次 |
| 硬件体检：`hardware`、`benchmark`、`doctor` | 每次挂载都请求 | `createResource`，`staleMs` 5 分钟；“刷新”和“重新体检”按钮强制刷新 |
| Tailcat：请求表 | 由事件触发，节流 1 秒 | `onRevision`，节流 2 秒，隐藏时暂停 |
| 连接状态点 | 无限循环的 `animate-ping` | 静止；只在“正在连接”时 `animate-pulse` |
| 侧边栏 | 每个 `modelStatus` 事件都重绘整棵模型树 | 只显示计数和最多 5 个固定模型 |

**全局规则：**

- 所有 `fetch` 都要在组件卸载时取消（通过 `createResource`，或者手动用 `AbortController`）。
- 不要在 `$effect` 里写无条件的请求。依赖项必须明确；需要排除依赖时用 `untrack`。
- 刷新时保留旧数据，不清空也不闪烁。只有第一次加载时显示骨架屏。
- `/api/events` 这条 SSE 连接**不受**页面可见性影响。它是唯一的实时通道，数据量很小，而且断开后重连会清空状态（见 `stores/api.ts` 的 `onopen`）。

### 8.4 渲染性能

- 表格每页默认 25 条，最多 100 条。超过 100 行的列表必须分页或虚拟滚动。本方案里只有日志可能超过这个数量，而日志已经限制在 100KB 以内。
- LogPanel 的 `{@html ansiToHtml(...)}` 现在是整段重新渲染。改为按块追加：维护一个块数组，每块最多约 200 行，只渲染新增的块；内容超出上限时，从头部丢弃整块。**改动前后都要测量**：在 Chrome Performance 面板里，以每秒 50 行的速度写入，记录主线程耗时，并写进 PR 描述。
- `backdrop-blur` 只允许用在顶栏和浮层上，不要用在大面积的背景上。
- 图表（`TimeChart`、`TokenHistogram`、`CpuHeatmap`）在面板折叠或页面隐藏时不重新计算。

---

## 9. 可访问性、文案与细节

### 9.1 可访问性

- 文字和背景的对比度至少达到 AA：正文 4.5:1，大号文字和图标 3:1。**3.2 到 3.4 节的取值已经满足，替换颜色时不能降低对比度。**
- 焦点环用 `focus-visible:ring-2 ring-ring/50 ring-offset-2 ring-offset-background`，所有可交互元素都必须有，不能用 `outline-none` 去掉焦点样式而不提供替代。
- 所有功能都能用键盘完成。`SegmentedControl` 和 `Tabs` 支持方向键切换。对话框打开时焦点被限制在对话框内，关闭后焦点回到触发它的元素。
- 状态不能只靠颜色表达：状态点旁边要有文字，或者带 `aria-label`。
- 提示消息和复制反馈用 `aria-live="polite"` 播报。

### 9.2 状态完备

每个数据区域都要处理以下五种状态：

| 状态 | 表现 |
|---|---|
| 首次加载 | 骨架屏 |
| 有数据 | 正常显示 |
| 空 | `EmptyState`，写明原因和下一步可以做什么 |
| 出错 | `ErrorState`，带重试按钮 |
| 刷新中 | 保留旧数据，标题旁显示一个小转圈 |

**SSE 断开时**，依赖实时数据的面板在标题旁显示 `StatusBadge neutral`，文字为“数据可能已过期”。

### 9.3 文案与术语

**术语统一：**

| 术语 | 说明 |
|---|---|
| 模型 | |
| 节点 | 即 peer |
| 选择器 | |
| 配置方案 | 即 profile |
| 请求活动 | |
| 进行中的请求 | |
| 抓包 | 即 capture |
| 运行日志 | |
| 性能监控 | |
| 硬件体检 | |
| 在线测试 | 即 Playground |
| 帮助 | |
| 就绪 / 加载中 / 未加载 / 故障 | 模型状态 |

**格式：**

- 单位：`tok/s`、`ms`、`s`、`GB`。数字和单位之间加一个空格。大数字加千分位分隔符（`lib/format.ts`）。
- 时间：列表里用相对时间，`title` 里放绝对时间，格式为 `YYYY-MM-DD HH:mm:ss`。
- 按钮文案用“动词 + 宾语”，例如“卸载全部模型”“重新体检”。危险操作的确认框标题要写明后果，例如“卸载全部 3 个已就绪的模型？”。

---

## 10. 实施计划（工作包）

### 10.1 依赖顺序

```
WP0 准备与基线
 ├─ WP1 设计令牌与主题 ─┐
 ├─ WP4 数据层         ─┼─ WP2 组件库 ─ WP3 应用外壳与导航 ─┬─ WP6 模型页 + 模型详情
 └─ WP5 服务端缓存头（独立）                               ├─ WP7 请求活动（含 ActivityTable 和抓包对话框）
                                                         ├─ WP8 运行日志
                                                         ├─ WP9 性能监控
                                                         ├─ WP10 硬件体检、Tailcat、设置
                                                         └─ WP11 在线测试和帮助的外框
                                                                         └─ WP12 体积优化与总验收
```

- WP1、WP4、WP5 可以并行。
- WP6 到 WP11 可以并行，前提是**严格遵守 10.3 节的文件归属**。
- `ActivityTable` 只归 WP7。WP6（模型详情）和 WP10（Tailcat）只使用它，不修改它；如果需要新属性，先向 WP7 提出。

### 10.2 工作包说明

每个工作包的交付要求：

- 代码修改
- 测试
- PR 描述，包含：`npm run size` 的输出（WP0 之后）、浅色和深色两张截图（有界面变化时）、对应验收项的勾选

**WP0 准备与基线**

1. 确认当前工作区里尚未提交的 `ui/` 改动已经由用户提交或处理。**子代理不要自行提交、回退或覆盖这些改动。**
2. 新增 `ui/scripts/size-report.mjs` 和 npm script `"size": "node scripts/size-report.mjs"`（见 8.2 节第 7 条）。
3. 记录基线：
   - `make ui && cd ui && npm run size` 的输出
   - `curl -sI` 访问 `/ui/`、`/ui/assets/<任一 js>` 的响应头
   - 在 Chrome 里打开请求活动页 60 秒、并持续发送请求时的请求数
4. 把基线写进 PR 描述，或附在本文末尾。

**WP1 设计令牌与主题**

- 改动文件：`ui/src/index.css`、`ui/src/stores/theme.ts`、`ui/src/App.svelte` 中设置 `data-theme`/`data-accent` 的 `$effect`（**只改这一处**）、新增 `ui/src/lib/designTokens.test.ts`。
- 内容：
  - 实现第 3 节的全部令牌，以及 `@theme inline` 映射（新增 `--color-success-fg`、`--color-surface-sunken`、`--color-subtle-foreground`、`--color-placeholder`、`--color-border-strong`、`--color-primary-hover`、`--color-chart-6..8`、`--color-heat-0..4` 等）。
  - 改造强调色主题，经典主题使用派生令牌兜底，`--radius` 改为 `0.5rem`。
  - 在 `themes` 数组里加上 `kind` 和 `swatch` 字段。
- 关于令牌测试：此时其他文件里还有大量调色板颜色。测试先用一个“已知违规文件清单”（数组）跳过它们。之后每个页面工作包完成时，从清单里删掉自己负责的文件。WP12 结束时清单必须为空。
- 验收：
  - `make test-ui` 通过。
  - 11 个主题在浅色和深色下各截一张图，没有颜色缺失（例如透明背景、看不见的文字）。

**WP2 组件库**

- 改动文件：新增 `ui/src/components/kit/*`、`ui/src/stores/toast.ts`；修改 `ui/src/lib/components/ui/{button,card,tabs,table,input,select}/*` 的 class；重写 `ui/src/components/{EmptyState,SegmentedControl,Tag}.svelte`。
- 内容：实现第 6 节的全部组件。
- 验收：
  - 新增 `ui/src/routes/dev/Kit.svelte` 组件展示页，只在开发模式下注册，用 `import.meta.env.DEV` 判断，生产构建里不能出现。
  - `toast.ts`、`CopyButton` 的计时逻辑有单元测试。
  - `npm run check` 没有新增错误。

**WP3 应用外壳与导航**

- 改动文件：`ui/src/App.svelte`、`ui/src/components/AppSidebar.svelte`、`ui/src/components/ConnectionStatus.svelte`、`ui/src/stores/{route,sidebar}.ts`；新增 `ui/src/lib/{routes,urlState}.ts`、`ui/src/components/shell/*`（`Topbar`、`Breadcrumbs`、`BackButton`、`GlobalBanner`、`CommandPalette`、`Toaster` 挂载点）、`ui/src/routes/NotFound.svelte`。
- 内容：
  - 实现 4.1 节和第 5 节的全部内容。
  - 在线测试和帮助改为按需加载（8.2 节第 1 条）。
  - 实现滚动位置恢复、应用内路由栈，迁移侧边栏相关的存储（附录 B）。
- 验收：
  - 用浏览器实际操作（agent-browser 或手动），每个路由都满足 5.3 节的规则 1 到 8。
  - 直接打开 `#/models/不存在`、`#/xyz`、`#/help`（帮助关闭时）这几个地址，都能看到正确的页面或提示。
  - 浏览器后退和前进能恢复滚动位置。
  - 首屏不再请求 `Playground-*`、`markdown-*`。

**WP4 数据层**

- 改动文件：新增 `ui/src/stores/{visibility,clock}.ts`、`ui/src/lib/{resource,sseRefresh}.ts` 及它们的测试。
- 内容：实现 8.3 节的“通用基础设施”。**不修改任何页面**，页面接入由各页面工作包负责。
- 验收：单元测试覆盖 8.3 节列出的全部行为，测试里用 fake timers 和模拟的 `visibilitychange`。

**WP5 服务端缓存头**

- 改动文件：`internal/server/ui.go`、`internal/server/ui_test.go`；优化 `ui/public/favicon.svg`，必要时修改 `ui/index.html`。
- 内容：实现 8.1 节和 8.2 节第 5 条。
- 验收：
  - `gofmt -w`、`make test-dev` 通过。
  - `go test -v -run TestServer_ServeUI ./internal/server` 通过。
  - 在 PR 里贴出改动前后的 `curl -sI` 对比。

**WP6 模型页和模型详情**

- 改动文件：`ui/src/routes/{ModelsDash,ModelDetail}.svelte`、`ui/src/components/model/*`、`ui/src/components/ModelLoadButton.svelte`、`ui/src/stores/{modelDisplay,modelLogs}.ts`。
- 内容：实现 7.2、7.3 节，以及 5.5 节中来源是模型页和模型详情的链接。
- 数据：接入 `createResource`、`onRevision`、`now1s`；节点状态只在节点标签可见时轮询；模型日志流的重连和可见性控制。
- 验收：
  - 列表页的搜索、状态筛选、标签切换都同步到 URL。
  - 从列表进入详情后返回，标签、搜索和滚动位置都保持不变。
  - 模型日志流在页面隐藏 60 秒后断开，恢复可见时重连（在 DevTools 的 Network 面板里验证）。

**WP7 请求活动**

- 改动文件：`ui/src/routes/Activity.svelte`、`ui/src/components/{ActivityStats,ActivityTable,TokenHistogram,CaptureDialog}.svelte`、`ui/src/components/activity-table/*`、`ui/src/lib/{activityFilters,tableImage}.ts`。
- 内容：实现 7.1 节，以及 5.5 节中来源是请求活动、抓包对话框、进行中请求的链接；支持 `?model=&status=&src=` 参数；`html-to-image` 改为按需加载。
- 数据：按 8.3 节的表格拆分 4 个接口的刷新频率。
- 验收：
  - 用压测脚本（或者在线测试的“并发压测”标签）持续发送请求 60 秒，请求活动页的平均请求数 ≤ 1 次/秒。
  - 页面隐藏期间没有任何 `/api/metrics/*` 请求。
  - 恢复可见后只补发一轮请求。

**WP8 运行日志**

- 改动文件：`ui/src/routes/LogViewer.svelte`、`ui/src/components/{LogPanel,ResizablePanels}.svelte`、`ui/src/stores/logs.ts`。
- 内容：实现 7.4 节和 8.4 节中关于 LogPanel 的部分（按块追加渲染、每帧最多更新一次）。
- 验收：
  - 正则写错时有提示。
  - 向上滚动后出现“跳到最新”。
  - 下载的 `.txt` 文件内容和当前过滤后显示的内容一致。
  - PR 里附上改动前后主线程耗时的对比。

**WP9 性能监控**

- 改动文件：`ui/src/routes/Performance.svelte`、`ui/src/components/perf/*`。
- 内容：实现 7.5 节，按 8.3 节的表格重新安排轮询。
- 验收：
  - 在页面停留 5 分钟，统计到的请求数 ≤ 100（平均 ≤ 20 次/分钟）。
  - `/api/performance/series` 在这 5 分钟里最多请求 2 次（挂载时 1 次，加上可能的 1 次定时刷新）。

**WP10 硬件体检、Tailcat、设置**

- 改动文件：`ui/src/routes/{Hardware,Tailcat,Settings}.svelte`、`ui/src/stores/generationStats.ts`（如果需要）。
- 内容：实现 7.6、7.7、7.9 节；“重置界面偏好”使用附录 B 的键清单，这份清单放在 `ui/src/lib/uiPrefs.ts` 里，并附单元测试。
- 验收：
  - 进入硬件体检页后离开，5 分钟内再进入时不发请求。
  - 设置页的每个分组都能通过 `?section=` 定位。

**WP11 在线测试和帮助的外框**

- 改动文件：`ui/src/routes/{Playground,Help}.svelte`、`ui/src/components/playground/ModelSelector.svelte`、`ui/src/lib/playgroundInterface.ts`、`ui/src/stores/playground.ts`；其他 `components/playground/*` 文件**只做颜色替换**。
- 内容：实现 7.8 节。
- 验收：
  - 正在生成回复时切到其他页面再切回来，对话仍在继续（保持挂载）。
  - 打开 `#/playground?tab=chat&model=<id>` 时，该模型已被选中。

**WP12 体积优化与总验收**

- 改动文件：`ui/src/lib/markdown.ts` 及其测试；清理所有页面工作包留下的令牌违规。
- 内容：实现 8.2 节第 2 条；把令牌测试的违规清单清空；走一遍第 11 节的全部验收。
- 验收：第 2 节的量化指标全部达到，实测数据写进 PR 描述。

### 10.3 文件归属总表（防止并行冲突）

| 文件或目录 | 负责的工作包 |
|---|---|
| `ui/src/index.css`、`stores/theme.ts` | WP1 |
| `components/kit/**`、`lib/components/ui/**`、`components/{EmptyState,SegmentedControl,Tag}.svelte`、`stores/toast.ts` | WP2 |
| `App.svelte`（WP1 的那一处 `$effect` 除外）、`AppSidebar.svelte`、`ConnectionStatus.svelte`、`components/shell/**`、`lib/{routes,urlState}.ts`、`stores/{route,sidebar}.ts`、`routes/NotFound.svelte` | WP3 |
| `stores/{visibility,clock}.ts`、`lib/{resource,sseRefresh}.ts` | WP4 |
| `internal/server/ui*.go`、`ui/public/favicon.svg`、`ui/index.html` | WP5 |
| 10.2 节中各页面工作包列出的文件 | 对应的工作包 |
| `stores/api.ts` | **原则上不修改**。确实需要修改时，只允许新增导出、不允许改已有函数的签名，并在 PR 里说明 |

---

## 11. 验收清单

**视觉与交互：**

- [ ] 11 个主题在浅色和深色下都完整，没有透明背景或看不见的文字（22 张截图）。
- [ ] 令牌测试的违规清单为空，`.svelte` 文件里没有调色板颜色或十六进制颜色。
- [ ] 每个路由页面都使用 `PageContainer` 和四种模板之一，并且有 `PageHeader`。
- [ ] 在 375px、768px、1280px、1920px 四种宽度下，没有横向溢出（表格除外，表格在容器内部横向滚动）。
- [ ] 5.5 节交叉链接矩阵中的每一行都能点通。
- [ ] 每个页面都满足 5.3 节的规则 1 到 8。
- [ ] 所有用户触发的操作失败时都会弹出提示消息。

**性能与网络**（在生产构建下测量：`make ui`，然后用带 `embed_ui` 标签的二进制，或 `vite preview` 加代理）：

- [ ] `npm run size` 显示首屏 ≤ 180KB br，markdown 代码块 ≤ 80KB br，`index.css` ≤ 12KB br。
- [ ] 冷缓存打开 `#/activity` 时，Network 面板里没有 `Playground-*`、`markdown-*`、`Help-*` 请求。
- [ ] 热缓存刷新时，`assets/*` 全部来自缓存（memory 或 disk cache），`index.html` 返回 304。
- [ ] 请求活动页在持续有请求的 60 秒里，平均请求数 ≤ 1 次/秒；切到后台 60 秒，`/api/metrics/*` 请求为 0。
- [ ] 性能监控页 5 分钟内请求数 ≤ 100，`series` 请求 ≤ 2 次。
- [ ] 硬件体检页 5 分钟内再次进入时不发请求。
- [ ] 页面空闲（没有请求、没有在加载的模型）10 秒，用 Performance 面板录制，没有持续的重绘（不再有无限动画）。

**测试：**

- [ ] `make test-ui` 通过（vitest 和 svelte-check）。
- [ ] 改了 Go 的工作包：`make test-dev` 通过。
- [ ] 提交前 `make test-all` 通过。

---

## 附录 A：硬编码颜色替换对照表

| 现在的写法 | 替换为 |
|---|---|
| `text-emerald-*`、`text-green-*` | `text-success-fg`（文字）、`text-success`（图标和圆点） |
| `bg-emerald-500/10`、`bg-green-*/10` | `bg-success/10` |
| `text-amber-*`、`text-yellow-*` | `text-warning-fg` / `text-warning` |
| `bg-amber-500/10`、`border-amber-500/40` | `bg-warning/10`、`border-warning/30` |
| `text-rose-*`、`text-red-*` | `text-destructive`；用在浅底上的文字改为 `text-destructive-fg` |
| `text-sky-*`、`text-blue-*`、`bg-sky-500/10` | `text-info-fg`、`bg-info/10` |
| `bg-emerald-500`、`bg-amber-500`、`bg-rose-500`（状态点） | `StateDot tone=…` |
| `Performance.svelte` 里的 `--perf-1..3` | `--chart-1..3` |
| `CpuHeatmap.svelte` 里的 `--heat-lo/mid/hi` | `--heat-1` / `--heat-2` / `--heat-4`，或者按插值改为 5 档 |
| `Settings.svelte:18-30` 里的色块十六进制 | `themes[].swatch` |
| 手写的 `rounded-full bg-muted px-2 py-0.5` 胶囊 | `StatusBadge tone=neutral` |
| `bg-muted/35 border-border/60 rounded-xl border p-3.5` 统计块 | `StatCard` |
| 虚线框空状态 | `EmptyState` |

## 附录 B：localStorage 键的处理

| 键 | 处理方式 |
|---|---|
| `theme-mode`、`theme-name`、`app-title` | 保留，值不变 |
| `sidebar-open`、`sidebar-width` | 保留 |
| `models-menu-open`、`peers-menu-open`、`models-groups-collapsed` | **废弃**，因为侧边栏不再有模型树。WP3 在启动时调用一次 `localStorage.removeItem` 清掉，并从 `stores/sidebar.ts` 中删除 |
| 新增 `sidebar-recent-models` | 字符串数组，最多 5 个 |
| `models-dash-*`（显示未列出、分类分组、折叠的分组、能力标签、上次的标签） | 保留；上次的标签同时同步到 URL |
| `activity-*`、`model-detail-*`、`tailcat-activity-page-size` | 保留；URL 参数优先于存储的值 |
| `logviewer-view-mode`、`logviewer-panel-group`、`panel-size-*` | 保留；`?view=` 优先 |
| `logPanel-*-fontSize` | 保留键名；旧的取值 `xxs` 映射到 12px，`xs` 映射到 12px，`small` 映射到 13px，`normal` 映射到 14px，在 `LogPanel` 读取时转换 |
| `playground-selected-tab` 和各个在线测试标签的模型选择 | 保留；`?tab=`、`?model=` 优先 |
| `perf-window` | 保留 |
| `chunk-reload-at`（sessionStorage） | 保留，不在“重置界面偏好”的清除范围内 |

“重置界面偏好”要清除的完整清单放在 `ui/src/lib/uiPrefs.ts` 里：上表中所有标为“保留”的界面偏好键，加上 `logPanel-*`、`panel-size-*` 这类前缀匹配的键。它**不清除** IndexedDB 中的在线测试对话历史，也不清除 `chunk-reload-at`。

---

## 12. AI 创作台（rog-engines 扩展规范）

> 状态：草案，待评审
> 适用范围：`rog-engines/comfyui-openai-proxy/studio.html`（AI 创作台，由 `server.py` 在 `/upstream/image-gateway/` 提供，`/studio` 重定向到这里），`rog-engines/mineru-scripts/`（文档解析，Gradio，挂在 `/upstream/mineru/`），以及 `ui/` 里通往这两个应用的入口。
> 与前文的关系：本节是第 0–11 节的扩展。**令牌、组件、模板、文案、可访问性规则全部沿用前文**，这里只写 AI 创作台特有的部分和差异。前文与本节冲突时，以本节为准，但只限于本节的适用范围。

### 12.0 硬性约束

1. **技术栈不变。**
   - AI 创作台仍是一个单文件 HTML，里面是原生 CSS 和原生 JS。不引入构建工具、框架、CDN 或网络字体。
   - 图标用 lucide 的 SVG 路径做成内联 `<svg><symbol>` 雪碧图，放在 `<body>` 开头（lucide 是 ISC 许可，在注释里注明来源和版本）。只放用到的图标，不整包内联。
   - 文档解析仍由 Gradio 渲染，只通过主题变量、注入的 CSS 和 `gradio_upload.js` 调整外观，不重写 Gradio 的页面结构。
2. **接口不变。** `./api/*`、`./files/*`、`/v1/*`、`/oss/*` 的路径、参数和返回值都不改。前端只改调用时机和频率。
3. **功能全部保留**，见 12.1.3 的功能清单。每一项在改版后都必须能找到、能用。
4. **存储键保留：** `llama-swap-portal-theme`（与门户共用）、`studio-active-job-id`、`studio-param-meta`、`studio-upload-mode`，值的格式不变。
5. **AI 创作台和 `/ui/` 是两个独立页面**，跳转用整页导航，不嵌 iframe。两边同源，所以可以读同一份 localStorage（见 12.2.2）。
6. 界面文案为简体中文，术语见 12.9 节。

### 12.1 现状诊断

#### 12.1.1 视觉

| 问题 | 位置 |
|---|---|
| 自定义了一套与第 3 节无关的变量（`--bg`、`--surface`、`--accent-2`、`--purple` 等），色值和命名都和 `/ui/` 不一致 | `studio.html:9-64` |
| 页面背景用两层径向渐变光晕，侧边栏和顶栏用 `backdrop-filter: blur`，违反“克制”和 8.4 节“不在大面积背景上用模糊” | `studio.html:71-74`、`:98`、`:260` |
| Logo 是渐变色块加彩色阴影，品牌与 `/ui/` 不一致 | `studio.html:106-119` |
| 主按钮用双色渐变、彩色阴影、悬停上浮 1px；“精修”按钮单独用紫色，等于有两种强调色 | `studio.html:288-301` |
| 卡片圆角 16px 并带阴影，深色模式下也带阴影 | `studio.html:35`、`:363-369` |
| 分组标题全大写加宽字距，中文下没有意义 | `studio.html:123-131` |
| 字号低于 12px：11px、11.5px、10.5px 共十余处，另有 29 处内联 `style=""` | `studio.html:121/124/187/381/439/774/777/857/900` 等 |
| 功能、按钮、状态全部用 emoji 当图标（🎨🖼️🧹🎭⚡✨🛡️🌓🔍），不同系统显示不一致，也无法跟随主题着色 | `studio.html:812-855`、JS 中的按钮文案 |
| 状态徽标是 `rounded-full` 胶囊；批量选择时选中卡片用红色描边，把“选中”和“危险”混在一起 | `studio.html:306-327`、`:771/776` |
| 提示文字过长且带内部信息，例如“对应工作流 #459”“（原配）”“完全复刻 Qwen2.1 整合工作流” | `studio.html:846/907/956/2761` |

#### 12.1.2 交互与请求

| 问题 | 位置 |
|---|---|
| 采样引擎、上传方式这类“设置”和四个功能入口一起放在侧边栏里，导航和参数混在一起 | `studio.html:843-860` |
| 当前功能不在 URL 里，刷新后总回到图像编辑，无法分享“直接打开扩图” | `studio.html:1503-1506` 附近的模式切换 |
| 删除用 `window.confirm`，错误只有一个 `err-box`，操作成功没有反馈 | `studio.html:3044/3388`、`:1263` |
| 结果卡片和作品库卡片各自平铺“改图 / 扩图 / 移除 / 重绘 / 复用 / 下载原图 / 删除”6–7 个按钮，150px 宽的卡片放不下 | `studio.html:2613-2630`、`:3012-3046` |
| 引擎状态每 4.5 秒轮询一次，页面在后台也照样请求 | `studio.html:3427` |
| 任务进度每 1.2 秒轮询一次，页面在后台也照样请求 | `studio.html:2701` |
| 批量管理时，每勾选一张卡片都重建整个作品库网格（最多 120 张） | `studio.html:2994-2999` |
| 等待状态只有一个转圈和一句话，用户看不出卡在“上传”“排队”“加载模型”还是“生成” | `studio.html:2442-2458`、`:2673-2682` |
| 模型文件是否就绪（`hq_ready`、`pe_ready`、`loras_ready`）已经由 `/api/status` 返回，但界面上没有体现，缺文件时要等提交后才报错 | `server.py:1310-1321`、`studio.html:2727-2729` |
| 没有通往 llama-swap 控制台里 `comfyui_auto` 模型或日志的入口，生成失败时无从排查 | 全页 |

#### 12.1.3 必须保留的功能清单

- 四个功能：图像编辑、智能扩图、万物移除、局部重绘。切换功能时，各自的表单内容保留。
- 图像编辑：1–8 张参考图（`<image1>`…）、三个 LoRA 开关和强度、指令输入、示例指令、8 种输出尺寸、高级参数（负向提示词、步数、CFG、种子）。
- 智能扩图：原图上传和扩展范围实时预览、6 个预设、上下左右四个百分比滑块、补充描述、高级参数（采样长边、LoRA 强度、接缝外扩、边缘羽化、颜色还原、种子）。
- 万物移除和局部重绘：涂抹遮罩（笔刷大小、涂抹/橡皮、撤销、清空）、全屏精细涂抹（缩放、1:1、平移、空格/右键/中键拖动、`Ctrl+Z`、`Esc` 完成）；局部重绘另有可选参考图 `<image2>`；各自的高级参数。
- 提示词精修：“生成前自动精修”开关、“精修预览”和“还原”，显示上传进度。
- 采样质量：极速（9 步 Turbo）和最高画质（BF16 全步数）。
- 上传方式：无损压缩上传、原文件直传，以及每次上传后的压缩结果提示。
- 后台任务：提交后切走或锁屏不中断，回来自动恢复（`studio-active-job-id`，以及 `visibilitychange`、`focus`、`online` 时补查一次）。
- 结果：前后对比滑块、单图预览、大图、发送到四个功能、下载原图、显示种子和本次使用的精修提示词。
- 作品库：最新 120 张和总数、点击看大图、发送到四个功能、复用参数（`studio-param-meta`）、下载原图、单张删除、批量删除（全选当前、取消全选）。
- OSS：公网访问时缩略图和原图走 OSS，内网直连；徽标说明当前走哪条路。
- 快捷键：指令框内 `Ctrl+Enter` 生成。
- 侧边栏链接：总门户、完整控制台、ComfyUI 原生画布。

### 12.2 设计令牌落地

#### 12.2.1 变量

- `studio.html` 的 `:root` 和 `.dark` 改为**原样复制第 3.2–3.4 节的令牌**，变量名和值都与 `ui/src/index.css` 一致（例如 `--background`、`--card`、`--surface-sunken`、`--primary`、`--success-fg`）。
- 没有 Tailwind，所以透明度写法 `bg-x/10` 改用 `color-mix(in oklch, var(--x) 10%, transparent)`。在文件开头定义一组工具类，名字与 Tailwind 一致，方便日后迁移：`.bg-card`、`.bg-muted`、`.bg-surface-sunken`、`.text-muted-foreground`、`.text-subtle-foreground`、`.border`、`.border-strong`。
- 旧变量的替换：

| 现在 | 替换为 |
|---|---|
| `--bg` | `--background` |
| `--surface` | `--card` |
| `--surface-2` | 输入框和内嵌区域用 `--surface-sunken`；分组底色用 `--muted` |
| `--surface-hover` | `--accent` |
| `--text` / `--muted` | `--foreground` / `--muted-foreground`；时间、单位、说明用 `--subtle-foreground` |
| `--border` / `--border-strong` | 同名令牌（取值改为第 3 节） |
| `--accent` / `--accent-hover` | `--primary` / `--primary-hover` |
| `--accent-soft` | `color-mix(in oklch, var(--primary) 10%, transparent)` |
| `--green*`、`--amber*`、`--red*` | `--success`、`--warning`、`--destructive` 及对应的 `-fg` |
| `--accent-2`、`--purple*`、`--bg-glow-*`、`--dot-color`、`--shadow`、`--sidebar-bg` | **删除** |
| `--radius: 16px` | `--radius: 0.5rem`，圆角按 3.8 节：卡片 12px、按钮和输入框 8px、徽标 6px |

- 字体用第 3.7 节的系统字体栈，删除 `"Inter"`。数字加 `font-variant-numeric: tabular-nums`；文件名、种子、尺寸用等宽字体。
- 阴影、层级、动效、断点全部按 3.8 节。深色模式下不加阴影。

#### 12.2.2 主题

- **明暗模式：** 继续以 `llama-swap-portal-theme`（`light` / `dark`）为准，与门户保持同步。没有保存值时跟随 `prefers-color-scheme`。在 `<head>` 里的内联脚本中尽早设置 `.dark`，避免闪烁（现有做法，保留）。
- **强调色：** 读取 `/ui/` 写入的 `theme-name`。如果它是 3.6 节的 8 套强调色之一，就在 `<html>` 上设置 `data-accent`；`studio.html` 内置这 8 套强调色块（每块约 10 行，取值见 3.6 节的表）。如果是经典主题（`terminal`、`mc`、`solarized`）或者没有保存值，就用默认靛蓝。AI 创作台不实现经典主题。
- AI 创作台只读不写 `theme-name`，强调色只在“设置 › 外观”里修改。

#### 12.2.3 允许的硬编码颜色（白名单）

以下颜色和工作流的语义绑定，**不跟随主题**，每处都写注释说明原因：

| 位置 | 颜色 | 原因 |
|---|---|---|
| 万物移除的遮罩笔迹 | `rgb(34 197 94 / 95%)` | 工作流用绿色覆盖层表示要移除的区域，默认指令是“移除图像中的绿色区域”（`server.py:931`），用户看到的颜色要和工作流一致 |
| 局部重绘的遮罩笔迹 | `rgb(59 130 246 / 95%)` | 与移除区分；保留现值 |
| 灯箱遮罩、对比滑块的标签底 | `rgb(0 0 0 / 84%)`、`rgb(0 0 0 / 68%)` | 盖在任意图片上，必须在任何主题下都能看清 |
| 结果图和大图的留白底色 | 浅色和深色都用 `#0B0D12` | 看图需要统一的深色中性底，避免浅色底改变观感 |

12.10 节的令牌同步测试会把这几个值作为白名单。

### 12.3 布局

#### 12.3.1 外壳

AI 创作台使用与 4.1 节相同的外壳：240px 侧边栏加 56px 顶栏。侧边栏不可拖动，`md` 以下收起为抽屉。

```
┌────────────────┬────────────────────────────────────────────────────────────┐
│ ◆ AI 创作台     │ ≡  AI 创作台 / 智能扩图        ●引擎就绪  ☁ 公网·OSS  ⚙  ☾ │ ← 顶栏 56px
│                ├────────────────────────────────────────────────────────────┤
│ 创作            │ ┌参数栏 420px（内部滚动）──┐┌结果区（内部滚动）───────────────┐ │
│  ▣ 图像编辑     │ │                          ││ Panel 本次结果                   │ │
│  ▣ 智能扩图     │ │  表单分组……              ││                                  │ │
│  ▣ 万物移除     │ │                          ││ Panel 作品库                     │ │
│  ▣ 局部重绘     │ │                          ││                                  │ │
│ 文档            │ ├──────────────────────────┤│                                  │ │
│  ▣ 文档解析     │ │ [   开始生成  ⌘↵   ]     ││                                  │ │
│ ─────────────  │ └──────────────────────────┘└──────────────────────────────────┘ │
│  ⌂ 总门户       │                                                            │
│  ▦ 控制台       │                                                            │
│  ◇ ComfyUI   ↗ │                                                            │
└────────────────┴────────────────────────────────────────────────────────────┘
```

**侧边栏：**

- **品牌区：** 与 `/ui/` 相同的 llama-swap 图标（`../../favicon.ico` 或同一份 SVG），加文字“AI 创作台”。删除渐变色块“Q2.1”和副标题。
- **“创作”分组：** 四个功能，每项是 18px 图标加标题，标题下面一行 12px 的 `--subtle-foreground` 简介。选中态和 `/ui/` 侧边栏一致：背景 `--sidebar-accent`，文字 `--foreground`，字重 500。

  | 功能 | 图标（lucide） | 简介 |
  |---|---|---|
  | 图像编辑 | `wand-sparkles` | 多图融合、换装换脸 |
  | 智能扩图 | `expand` | 四向延展画面 |
  | 万物移除 | `eraser` | 涂抹即可擦除 |
  | 局部重绘 | `brush` | 只改涂抹区域 |

- **“文档”分组：** 文档解析，链接到 `../mineru/`，同一标签页打开。
- **底部：** 总门户（`../../`）、控制台（`../../ui/`）、ComfyUI 原生画布（`../../comfyui/`，新窗口打开，带 ↗）。
- **从侧边栏移走：** 采样引擎移到参数栏顶部（12.4.1），上传方式移到顶栏的“传输设置”浮层。
- **三段式结构（为功能增加预留）：** 侧边栏分为固定的品牌区、独立滚动的菜单区（`#sidebar-nav`）和固定的底部入口区。功能再多也只滚动中间一段，品牌和“总门户 / 控制台 / ComfyUI”始终可见。平板宽度（768–1023px，工作区已改为上下堆叠、整页滚动）时侧边栏吸附在视口高度（`position: sticky; height: 100dvh`），不随页面滚走。
- **分组可折叠：** 分组标题是按钮（带 `aria-expanded` 和 `aria-controls`），点击折叠该组并旋转 12px 的下箭头；折叠状态按组名存入 `studio-nav-groups`（JSON 对象，缺省全部展开，新增分组自动获得默认值）。菜单项标题和简介一律单行省略号截断，避免长名称把布局撑开。
- **抽屉（`md` 以下）：** 侧边栏是 `z-index: 40` 的固定抽屉，遮罩 `z-index: 30`，抽屉必须位于遮罩之上，否则整块会被涂灰且点击落在遮罩上（曾经的缺陷）。打开时锁住页面滚动（`body.drawer-open`），关闭时加 `inert` + `aria-hidden` 移出 Tab 序；宽度用 `min(264px, 100vw - 48px)`，高度 `100dvh` 并留出底部安全区；跨过 768px 断点时自动收起，避免遮罩留在宽屏上。

**顶栏：**

- 从左到右：侧边栏开关、面包屑“AI 创作台 / {当前功能}”（第一段点击回到图像编辑），右侧依次是全部功能、引擎状态、传输状态、传输设置、明暗切换。
- **全部功能菜单：** 顶栏右侧第一个按钮（`layout-grid` 图标 + “全部功能”，`md` 以下只留图标），快捷键 `⌘K` / `Ctrl+K`，再按一次关闭。点击后在按钮下方弹出面板（`role="dialog"`，`aria-label="全部功能"`，宽 600px，窄屏为视口宽减 24px），按“创作 / 文档 / 跳转”分组列出侧边栏里的全部目的地：每项是 18px 图标、标题和 12px 简介，当前功能标“当前”并高亮，会新标签页打开的项带 ↗。
  - **内容不手写：** 打开时从 `#sidebar-nav` 和 `.sidebar-footer` 读取（组名、标题、简介、图标、`href`、`data-mode`、`target`），所以在侧边栏加功能或加分组后，这里自动出现，不需要维护第二份列表。
  - **两列均衡：** 宽 520px 以上按条目数把分组分到两列（组不拆分）；窄屏单列并整块滚动。
  - **交互：** 打开时焦点落在“当前”项（没有则第一项）；↑/↓ 循环、`Home`/`End` 跳到首尾、`Enter` 直接进入、`Esc` 关闭并把焦点交还按钮、点击面板外关闭。创作类条目走 `switchMode`，其余按普通链接跳转。
- **删除** 顶栏里的“← 总门户”按钮（侧边栏已有）和那句很长的状态说明 `status-sub`（内容移到引擎状态浮层）。
- **引擎状态**是一个可点击的 `StatusBadge`（带圆点），映射见下表。点击后打开浮层，浮层里用 `KeyValueList` 显示：引擎状态、队列（运行中 / 等待中）、最高画质模型、提示词精修模型、5 个 LoRA 是否已安装，以及两个链接“在控制台查看”（`../../ui/#/models/comfyui_auto`）和“查看日志”（`../../ui/#/models/comfyui_auto?tab=logs`）。

  | `comfy_state` | 条件 | 色调 | 文案 |
  |---|---|---|---|
  | `ready` | `queue_running = 0` | success | 引擎就绪 |
  | `ready` | `queue_running > 0` | warning | 生成中 · 队列 {running + pending} |
  | `starting` | | warning | 引擎启动中 |
  | 其他 | | neutral | 空闲待命 |
  | 请求失败 | 连续 2 次 | destructive | 无法获取状态 |

  浮层里对“空闲待命”补一句说明：“不占显存；点击生成或精修时自动启动”。

- **传输状态**只在 `oss.enabled` 时显示：公网访问为 `StatusBadge info`“公网 · OSS”，内网访问为 `StatusBadge neutral`“内网直连”。`title` 里说明 bucket 和已同步张数（现有文案精简后保留）。
- **传输设置**是 `settings-2` 图标按钮（带 `aria-label` 和 tooltip），浮层内容：
  - 上传方式：`SegmentedControl`，选项“无损压缩”“原文件直传”，存储键 `studio-upload-mode` 不变。
  - 下面一行 12px 说明：“都保留原始分辨率，不做有损转换。无损压缩只对较大的 PNG / BMP 生效。”
  - 最近一次上传的压缩结果（现在写在 `opt-compress-hint` 里的那句），没有时不显示。

#### 12.3.2 工作区（模板 C 的变体）

- `lg` 及以上：两栏。左边参数栏固定 420px，右边结果区占满剩余宽度。两栏各自内部滚动，页面本身不滚动（4.2 节模板 C 的高度链）。
- 参数栏是一个 `Panel`：头部是当前功能名和一句话说明，正文是表单分组，**底部是吸底的操作区**（生成按钮和任务进度），不随表单滚动。
- `lg` 以下：上下堆叠，页面整体滚动（这是对模板 C 的唯一例外，因为窄屏放不下两个独立滚动区）。生成按钮改为吸附在视口底部的操作条，`z-index` 用顶栏那一层（20），并给页面底部留出同样高度的内边距。
- 结果区最大宽度 1280px，超宽屏时居中。作品库网格按容器宽度自适应列数，卡片最小宽度 160px。

### 12.4 页面结构

#### 12.4.1 参数栏

```
Panel 头部:   智能扩图                                     （标题 14/600）
              四向延展画面，光影自然衔接                     （说明 12，subtle）
─────────────────────────────────────────────────────────────
采样质量      [ 极速 · 9 步 | 最高画质 · BF16 ]             SegmentedControl，所有功能共用
─────────────────────────────────────────────────────────────
原图                                             [清除]
  Dropzone（空）或 扩展范围预览（已选图）
  原图 1024×768 → 扩展后约 1536×960                         （12，tabular-nums）
快捷预设      [四周 +25%] [左右 +35%] [上下 +35%] [16:9] [9:16] [1:1]   ChoiceChip
扩展范围      上 ──●──── 0%     下 ──●──── 0%
              左 ────●── 25%    右 ────●── 25%              SliderField，2 列
补充描述（可选）
  textarea   占位：例如：延展出日落海滩和椰子树
▸ 高级参数    采样长边 · LoRA 强度 · 接缝 · 种子           可折叠，默认收起
═════════════════════════════════════════════════════════════
[ InlineAlert destructive：错误信息 ……        (查看日志) ]   有错误时
[ JobProgress（任务进行中） ]
[            开始生成   Ctrl ↵            ]                  吸底，h-10，主按钮
```

- **分组规则：** 每个分组是“标签行 + 控件”。标签 12/500 `--muted-foreground`，右侧可以放次要操作（`Button size=sm variant=ghost`）或提示（12，`--subtle-foreground`）。分组之间 `gap-4`，用 1px `--border` 分割线分出“采样质量”“输入”“指令”“输出”“高级参数”这几大块。
- **采样质量**从侧边栏移到这里。`hq_ready` 中对应模型为 `false` 时，“最高画质”选项禁用，tooltip 写“未找到 BF16 模型文件”。
- **各功能的分组：**

  | 功能 | 分组（从上到下） |
  |---|---|
  | 图像编辑 | 采样质量、参考图（`1/8` 计数，清空）、LoRA、编辑指令（精修条、示例）、输出尺寸、高级参数 |
  | 智能扩图 | 采样质量、原图、快捷预设、扩展范围、补充描述、高级参数 |
  | 万物移除 | 采样质量、原图与涂抹（`MaskEditor`）、补充指令、高级参数 |
  | 局部重绘 | 采样质量、原图与涂抹（`MaskEditor`）、参考图（可选，`<image2>`）、重绘指令（精修条、示例）、高级参数 |

- **LoRA 分组：** 每行是“开关 + 名称 + 强度滑块 + 数值”。对应的 `loras_ready` 为 `false` 时，整行禁用并在名称旁显示 `StatusBadge warning`“未安装”。选择“换头”“换身”示例时自动打开对应 LoRA（现有行为）。
- **指令分组：**
  - `textarea` 最小 4 行，可拖动调整高度；占位符用 `--placeholder`。
  - 标签行右侧提示“Ctrl ↵ 生成”（macOS 显示“⌘ ↵”）。
  - **精修条**放在输入框下方：左边是开关“生成前自动精修提示词”，右边是 `Button variant=secondary size=sm`“精修预览”（`sparkles` 图标）和精修后出现的“还原”。**不再使用紫色**，精修进行中按钮显示转圈和“上传 37%”或“精修中…”。
  - `pe_ready` 为 `false` 时，开关和按钮都禁用，tooltip 写“未找到提示词精修模型”。
  - **示例指令**用 `ChoiceChip`（不保持选中），点击后替换输入框内容，并弹出提示消息“已填入示例：换装”，附“撤销”操作。
- **输出尺寸：** `ChoiceChip` 单选，文案改为“跟随原图”“1:1 · 1024”“3:4 · 896×1152”……，比例和像素之间用“ · ”分隔。
- **高级参数：** 用可折叠的分组，折叠时在标题后面用 12px 次要文字列出参数名。数字输入框 `h-9`，留空时占位符写“自动”或“随机”。展开状态按功能记在内存里，不持久化。
- **删除的内部信息：** “对应工作流 #459 / #428 / #437”等说明移到对应标签的 `title` 里；“（原配）”“（工作流原配）”改为“默认”。

#### 12.4.2 结果区：本次结果

```
Panel 本次结果      meta: [StatusBadge success 已完成] 耗时 38.2 s
  ┌────────────────────────────────────────────────┐
  │  CompareViewer（处理前 ◀ ┃ ▶ 生成后）              │  最大高度 min(70vh, 720px)
  └────────────────────────────────────────────────┘
  ComfyUI_00231_.png · seed 8812731   （mono 12，可复制）
                     [对比 / 单图] [放大] [发送到 ▾] [下载原图]
  InlineAlert info（可折叠）：本次使用的精修提示词 ……          [复制]
```

- **空状态：** `EmptyState`，图标 `image`，标题“当前功能还没有生成结果”，说明“上传图片、填好参数后点击开始生成”。
- **按功能保存：** 四个功能各自记住自己的上一次结果（结果节点、状态徽标、耗时）。切换侧栏功能时面板跟着切换：显示该功能自己的结果，没有就显示空状态；生成中的大号 `JobProgress` 只出现在提交任务的功能里。
- **清除：** 清空参考图 / 原图（`edit-clear-files`、`out-clear-file`、`rem-clear-file`、`inp-clear-file`）只清掉该功能的结果；在作品库里删除文件时，如果它是某个功能“本次结果”的文件，该功能的结果也一并清空。
- **在别的功能页完成：** 结果归档到提交它的功能（切回去才显示），并提示“「图像编辑」生成完成”；切回运行中的功能会立刻恢复大号进度条，不等下一次轮询。
- **进行中：** 结果框里显示 `JobProgress` 的大号版本（12.5 节），旧的结果保留到新结果出来再替换，不清空。
- **失败：** `ErrorState`，内容为服务端返回的错误，按钮“重试”（用同样的参数再提交一次）和“查看日志”（`../../ui/#/models/comfyui_auto?tab=logs`）。
- 多张结果时（接口返回多项）用 1 / `xl:2` 列网格，每张一个卡片。
- **发送到**是下拉菜单，四项是四个功能（当前功能也在其中，用于“在结果上继续改”）。选择后：切换到目标功能、把图片填入、参数栏滚回顶部、弹提示消息“已发送到 智能扩图”。

#### 12.4.3 结果区：作品库

```
Panel 作品库     meta: 最新 120 张 · 共 236 张        actions: [管理] [刷新]
  （管理模式）Toolbar: 已选 3 张   [全选当前] [取消选择]          [删除所选 (3)] [完成]
  网格: auto-fill, minmax(160px, 1fr), gap-3
  卡片:
    ┌──────────────┐
    │  缩略图 1:1    │  object-cover；悬停时底部浮出操作条
    │      [☐]     │  管理模式下左上角显示勾选框
    └──────────────┘
    ComfyUI_00231_.png（mono 12，单行截断，title 显示全名）
```

- **卡片操作**收进悬停时出现的操作条：`放大`、`发送到 ▾`、`复用参数`（只在有保存的参数时显示）、`下载原图`、`⋯`（菜单里只有“删除”）。触屏设备（`@media (hover: none)`）上操作条常驻显示。
- 点击缩略图打开 `Lightbox`；管理模式下点击改为勾选。
- **选中态**用 `--primary` 的 2px ring 和勾选框，不再用红色。只有“删除所选”按钮是 destructive。
- **删除确认**一律用 `ConfirmDialog`：
  - 单张：标题“从硬盘删除这张图片？”，说明写文件名和“删除后无法恢复”，确认按钮“删除”。
  - 批量：标题“从硬盘删除 3 张图片？”，其余同上。
  - 部分失败时弹错误提示消息，列出失败的文件数，详情放在消息的“查看详情”里。
- 加载状态按 9.2 节：首次加载显示 8 个骨架卡片；刷新时保留旧数据，标题旁显示小转圈；空状态 `EmptyState`“作品库是空的”；出错 `ErrorState` 带重试。

#### 12.4.4 全屏精细涂抹

- 结构不变：顶部工具栏、中间画布、底部提示。容器是对话框层（`z-index` 60），背景 `--background`。
- 工具栏用 `Toolbar`：
  - start：标题、`SegmentedControl`“涂抹 | 橡皮 | 拖动”（图标 `brush`、`eraser`、`hand`）、笔刷大小滑块和数值。
  - end：缩放组（`−`、百分比、`+`、“适应”、“1:1”）、“撤销”、“清空”、主按钮“完成”。
  - `sm` 以下：缩放组收进 `⋯` 菜单。
- 新增快捷键：`[` 和 `]` 调整笔刷大小，每次 4px；`B`、`E` 切换涂抹和橡皮。原有的空格、右键、中键拖动，`Ctrl+Z`、`Esc` 保留。
- 底部提示改为一行快捷键说明（`kbd` 样式：`bg-muted rounded-md px-1.5 font-mono text-xs`），删除长句。
- 关闭后焦点回到“全屏涂抹”按钮。

### 12.5 组件规范（AI 创作台专用）

第 6 节的组件在 AI 创作台里用同名 CSS 类实现，样式数值完全相同：`.panel`、`.btn[data-variant][data-size]`、`.badge[data-tone]`（即 `StatusBadge`）、`.segmented`、`.empty-state`、`.error-state`、`.inline-alert`、`.toolbar`、`.kv-list`、`.toast`、`.confirm-dialog`。下面是只有 AI 创作台用到的组件：

| 组件 | 用途 | 规范 |
|---|---|---|
| `ChoiceChip` | 尺寸、扩图预设、示例指令 | `h-8 px-3 rounded-md border text-sm`；选中时 `border-primary`、背景 `--primary` 10%、文字 `--primary`；作为单选组时具备 `radiogroup` 语义并支持方向键；只是“插入内容”时不保持选中 |
| `Dropzone` | 所有上传入口 | `rounded-xl border border-dashed border-border-strong bg-surface-sunken p-6`，居中显示 `upload` 图标（24px）、主文案 14/500、次文案 12 subtle；拖入时边框和背景改用 `--primary`；支持点击、拖放、粘贴（`Ctrl+V`）；`role="button"`、可聚焦、回车打开文件选择 |
| `ImageThumb` | 参考图缩略图 | 72px 方形，`rounded-lg border`，右上角 20px 圆形删除按钮（`aria-label="移除参考图 {n}"`）；左下角用 `StatusBadge neutral sm` 标 `image1`… |
| `SliderField` | 扩图范围、LoRA 强度、笔刷 | 标签在左，数值在右（tabular-nums，带单位），滑块占满宽度；`accent-color: var(--primary)`；轨道高 4px；支持方向键，`Shift` 加方向键为 5 倍步长 |
| `MaskEditor` | 移除、重绘的涂抹区 | 画布容器 `rounded-xl border bg-surface-sunken`；下方 `Toolbar`：笔刷 `SliderField`、涂抹/橡皮 `SegmentedControl`、撤销、清空、“全屏涂抹”（`maximize-2` 图标）；画布有 `aria-label` 说明当前功能 |
| `JobProgress` | 生成和精修的进度 | 见下表的阶段；横向 4 段步骤条，已完成段 `--success`，当前段 `--primary` 并显示百分比或转圈，未开始段 `--muted`；下方一行“已耗时 12.4 s”和说明“任务在服务器上运行，可以离开此页面”；有两种尺寸：吸底区用紧凑版（一行），结果框用大号版 |
| `CompareViewer` | 前后对比 | 拖动条宽 2px、白色，把手 32px 圆形；左右角标“处理前”“生成后”（`rgb(0 0 0 / 68%)` 底、白字 12px）；把手可聚焦，方向键每次移动 5%。裁剪用“`overflow: hidden` + 层宽百分比”实现，不用 `clip-path`（旧版移动端 Safari 不认未加前缀的属性，会让“处理前”整层盖住结果）；“处理前”图片按“生成后”图片的实际渲染框定位，任何尺寸下两层严格对齐。触摸设备（`pointer: coarse`）把拖动条加到 3px、把手加到 40px |
| `Lightbox` | 看大图 | 对话框层（`z-index` 60），遮罩见 12.2.3；右上角关闭按钮；`Esc`、点击遮罩关闭；打开作品库图片时支持 `←`/`→` 切换上一张、下一张 |

**任务阶段的映射：**

| 来源 | 步骤 | 文案 |
|---|---|---|
| 前端准备和上传 | 1 上传 | 正在上传 37%（12.4 / 33.0 MB） |
| `queued` | 2 排队 | 排队中，正在唤醒引擎 |
| `uploading`、`submitting` | 3 准备 | 正在加载模型 |
| `running` | 4 生成 | 正在生成 |
| `completed` | 全部完成 | 已完成 · 耗时 38.2 s |
| `error` | 当前步骤标红 | 生成失败 |

### 12.6 交互与导航

- **功能写进 URL：** 用 hash `#/edit`、`#/outpaint`、`#/remove`、`#/inpaint`，默认 `#/edit`。切换功能用 `history.replaceState`，不产生历史记录。未知的 hash 回落到图像编辑。`document.title` 为“{功能名} · AI 创作台”。
- **从 `/ui/` 和门户进入**时可以直接带功能，例如 `../upstream/image-gateway/#/remove`。
- **生成按钮的状态：**
  - 必填项不全时按钮仍可点击，点击后在对应分组下显示错误（例如“请至少上传 1 张参考图”），并把该分组滚动到可见位置、聚焦第一个控件。不再只在页面底部的 `err-box` 里显示。
  - 任务进行中按钮禁用，显示紧凑版 `JobProgress`。
- **快捷键：** 焦点在参数栏内任意位置时，`Ctrl+Enter`（macOS 上为 `⌘+Enter`）都能生成，不再限于指令框；要兼容输入法组合输入。
- **提示消息（Toast）** 按第 6 节的规则：发送到、复用参数、复制、删除、精修完成都要有反馈；所有失败都要弹错误提示，删除只写 `console` 的做法。
- **复用参数**会覆盖当前表单。弹出提示消息“已复用 ComfyUI_00231_.png 的参数”，并附“撤销”。
- **文档解析的入口**只是链接，不在 AI 创作台里保留状态。

#### 工作流选型与依赖检查

- 侧栏和「全部功能」按用户任务提供入口。同一任务的处理方式放在表单顶部，当前项使用 `aria-current="page"`。每种方式有独立的直达 URL、表单草稿和结果。文生图归并常规生图和 Kroma 双采，图像编辑归并多图编辑和 K2 指令编辑，局部处理归并涂抹重绘、按词重绘和涂抹移除，图像放大归并常规放大和高清修复。输出用途不同的功能保留独立入口。
- 每个面向用户的工作流都在 `workflow_guides.json` 中按实际 `mode` 提供说明。折叠标题显示一句适用场景，展开后列出优点、局限和必要的操作提示。同组方式各有一个「适合」和一个主要取舍，并提供直达链接。描述以当前创作台实际提供的功能和参数为准。
- 参考黑鹤001的 B 站视频时，记录核验过的标题和原片链接，具体操作优先链接到对应时间点。明确区分原工作流展示、创作台适配和本地测试。耗时、显存、质量等量化数据应标明测试条件，避免把演示个例写成保证。没有对应视频时可省略视频区。
- 每个可提交的工作流在工作区同一位置显示「检查依赖」。由用户点击触发，页面加载、切换功能和轮询状态均不自动执行。检查当前方案及接口支持的模型和开关，明确标注检查范围。切换功能或修改影响依赖的设置后清除旧结果。
- 服务端通过 `GET /api/workflow-dependencies/{mode}` 核对 ComfyUI 实际注册的节点和可枚举的模型。声明式工作流用对应变体的图和绑定，内置工作流用实际生成所用的构图逻辑，本地转换使用对应的本地处理依赖。检查可唤醒 ComfyUI 来读节点清单，不提交任务，不上传输入文件或提示词，不安装节点或模型。缺失项显示具体的节点或模型，连接失败与缺少依赖分开提示。通过检查表示清单中可以核对的依赖就绪，实际运行仍取决于输入、显存和模型兼容性。
- 文档解析是独立的 MinerU 入口，其服务依赖由 MinerU 管理。新增工作流验收需覆盖说明入口、直达链接、依赖通过和缺失状态，以及切换方案清除旧检查结果。

### 12.7 请求与刷新

| 请求 | 现在 | 改为 |
|---|---|---|
| `/api/status` | 每 4.5 秒，后台也请求 | 页面可见时每 **5 秒**；隐藏时停止；恢复可见时立即补一次；任务完成后立即刷新一次（现有） |
| `/api/jobs/{id}` | 每 1.2 秒，后台也请求 | 页面可见时每 **1.5 秒**；隐藏时停止（任务在服务端继续跑）；`visibilitychange`、`focus`、`online` 时补查一次（现有） |
| `/api/jobs`（找回进行中的任务） | 启动时一次 | 不变 |
| `/api/history?limit=120` | 启动、完成、删除、刷新时请求，每次重建整个网格 | 请求时机不变；渲染时按 `rel` 复用已有卡片节点，只增删变化的项；勾选只改该卡片的 class |
| 缩略图 | `loading="lazy"` | 保留，并加 `decoding="async"`；图片加载失败时回退到本地地址（现有 `attachImgFallback`） |

- 状态连续请求失败 2 次，顶栏的引擎状态显示 destructive“无法获取状态”，之后按 5 秒、10 秒、20 秒、30 秒退避，成功后恢复 5 秒。
- 页面里只允许有一个状态定时器和一个任务定时器，切换功能不新建定时器。

### 12.8 文档解析（MinerU）

文档解析的页面由 Gradio 生成（`combined_server.py` 里的 `build_gradio_app`），这里只统一外观和入口，不改页面结构和功能。

- **令牌注入：** 在 Gradio 页面上注入一份样式表，把 Gradio 的主题变量映射到第 3 节的令牌（令牌值同样原样复制），深色按 Gradio 的 `.dark` 类切换。具体注入方式（`Blocks` 的 `css`/`head`、主题对象或 `mount_gradio_app` 参数）由实施时按当前 Gradio 版本确定。

  | Gradio 变量 | 令牌 |
  |---|---|
  | `--body-background-fill` | `--background` |
  | `--background-fill-primary`、`--block-background-fill` | `--card` |
  | `--background-fill-secondary` | `--muted` |
  | `--input-background-fill` | `--surface-sunken` |
  | `--border-color-primary`、`--block-border-color` | `--border` |
  | `--input-border-color` | `--input` |
  | `--body-text-color` | `--foreground` |
  | `--body-text-color-subdued`、`--block-info-text-color` | `--muted-foreground` |
  | `--color-accent`、`--button-primary-background-fill`、`--slider-color` | `--primary` |
  | `--button-primary-background-fill-hover` | `--primary-hover` |
  | `--button-primary-text-color` | `--primary-foreground` |
  | `--block-radius` | 12px |
  | `--button-large-radius`、`--button-small-radius`、`--input-radius` | 8px |
  | `--block-shadow`、`--shadow-drop`、`--shadow-drop-lg` | `none` |
  | `--font`、`--font-mono` | 第 3.7 节的字体栈 |

- **明暗模式：** 注入一段脚本，读取 `llama-swap-portal-theme`，与门户和 AI 创作台保持一致。
- **顶栏：** 在 `gradio-app` 之前注入一个 56px 顶栏，与 AI 创作台一致：品牌、面包屑“AI 创作台 / 文档解析”、链接“AI 创作台”（`../image-gateway/`）、“总门户”（`../../`）、明暗切换。Gradio 原有的底部链接保留。
- **上传组件（`patches/gradio_upload.js`）：** 交互逻辑不变（真实字节进度、取消、重试、公网先传 OSS 再回退），只统一样式：
  - 空状态按 `Dropzone`。
  - 文件条：文件类型图标、文件名（主名和扩展名分开显示，现有做法）、大小（tabular-nums）。
  - 上传中：2px 进度条用 `--primary`，右侧显示百分比；完成后变为 `--success` 并淡出（现有的完成动画保留，时长 200ms）。
  - 失败：文字 `--destructive-fg`，带“重试”按钮。
  - 删除按钮是 `Button size=icon-sm variant=ghost`，带 `aria-label="移除文件"`。
- 体积约束：注入的样式和脚本合计不超过 12KB（未压缩）。

### 12.9 文案与术语

在 9.3 节的术语表上补充：

| 术语 | 说明 |
|---|---|
| AI 创作台 | 即 studio、image-gateway；原名“AI 创作工作台”“Qwen2.1 AI 创作工作台”，统一改为“AI 创作台”（与门户一致） |
| 文档解析 | 即 MinerU |
| 图像编辑 / 智能扩图 / 万物移除 / 局部重绘 | 四个功能 |
| 引擎 | 即 ComfyUI（模型 `comfyui_auto`）；状态为就绪 / 生成中 / 启动中 / 空闲待命 |
| 采样质量 | 极速 / 最高画质 |
| 参考图 | 上传的输入图，按顺序对应 `<image1>`、`<image2>`… |
| 涂抹、遮罩 | 用户画出的区域叫“涂抹区域”，界面上不出现“mask” |
| 提示词精修 | 即 PE |
| 本次结果 / 作品库 | 原“本次生成结果”“历史作品库” |
| 发送到 | 原“改图 / 扩图 / 移除 / 重绘”四个按钮 |
| 复用参数 | 原“复用” |

**文案规则：**

- 不再用 emoji 当图标或装饰。
- 状态说明一句话说清，不写实现细节。例如：
  - “后台托管执行，切出浏览器或锁屏不会断连；空闲 15 分钟自动释放显存” → 引擎浮层里的两行：“任务在服务器上运行，可以离开此页面”“空闲 15 分钟后自动释放显存”。
  - “完全复刻 Qwen2.1 整合工作流；点击精修或开始生成后按需唤醒” → “不占显存；点击生成或精修时自动启动”。
- 按钮用“动词 + 宾语”：“开始生成”“精修预览”“清空涂抹”“删除所选”。
- 尺寸写 `1344×768`（乘号 ×，不带空格）；比例写 `16:9`；文件大小写 `12.4 MB`。

### 12.10 与 llama-swap 主界面的衔接

- **侧边栏（补充 4.1 节）：** 在“工作台”分组末尾增加“AI 创作台”和“文档解析”两项。
  - 显示条件：`$models` 里分别存在 `image-gateway` 和 `mineru` 模型。
  - 链接分别为 `upstream/image-gateway/` 和 `upstream/mineru/`，经 `lib/apiPath.ts` 加前缀，同一标签页整页跳转。
  - 文字后面加 `arrow-up-right` 图标（14px，`--subtle-foreground`），表示会离开控制台。
- **注册方式：** 它们不是 hash 路由，不放进 `lib/routes.ts` 的路由表。新建 `lib/apps.ts`，导出 `{ id, title, href, icon, modelId, keywords }[]`，侧边栏和命令面板都从这里读取。
- **命令面板（补充 5.6 节）：** “页面”组下增加这两项；另外加“AI 创作台 › 图像编辑 / 智能扩图 / 万物移除 / 局部重绘”四项，直接打开对应的 hash。
- **交叉链接（补充 5.5 节）：** 下表的目标路径都相对站点根目录写，实际链接按所在页面换算（AI 创作台里是 `../../ui/…`，控制台里经 `lib/apiPath.ts` 加前缀）。

  | 来源 | 元素 | 目标 |
  |---|---|---|
  | 模型详情：`comfyui_auto`、`image-gateway` 头部 | “打开 AI 创作台”按钮 | `upstream/image-gateway/` |
  | 模型详情：`mineru` 头部 | “打开文档解析”按钮 | `upstream/mineru/` |
  | AI 创作台：引擎浮层 | 在控制台查看 / 查看日志 | `ui/#/models/comfyui_auto`、`ui/#/models/comfyui_auto?tab=logs` |
  | AI 创作台：生成失败 | 查看日志 | `ui/#/models/comfyui_auto?tab=logs` |
  | AI 创作台：侧边栏 | 文档解析、总门户、控制台、ComfyUI | 见 12.3.1 |
  | 文档解析：顶栏 | AI 创作台、总门户 | `upstream/image-gateway/`、`/` |

- **令牌同步测试：** `ui/src/lib/designTokens.test.ts` 增加一个用例 `TestDesignTokens_RogEnginesInSync`（vitest 的 `it` 名称），读取 `rog-engines/comfyui-openai-proxy/studio.html` 和文档解析注入的样式文件，解析其中的 `:root`、`.dark` 和 `[data-accent]` 块，逐个比对与 `index.css` 同名令牌的值。白名单只有 12.2.3 的几个值。

### 12.11 工作包

| 工作包 | 依赖 | 改动文件 | 内容 |
|---|---|---|---|
| **WP13 AI 创作台** | WP1（令牌取值定稿） | `rog-engines/comfyui-openai-proxy/studio.html` | 12.2–12.7 节全部内容。整个文件只归 WP13，CSS、HTML、JS 不拆给多个子代理 |
| **WP14 文档解析外观** | WP1 | `rog-engines/mineru-scripts/combined_server.py`（只加注入样式和脚本的代码）、`rog-engines/mineru-scripts/patches/gradio_upload.js`（只改样式相关部分）、新增 `rog-engines/mineru-scripts/patches/theme.css` | 12.8 节 |
| **WP15 主界面衔接** | WP3、WP13 | 新增 `ui/src/lib/apps.ts`；`AppSidebar.svelte`、`shell/CommandPalette.svelte`、`ModelDetail.svelte` 头部按钮；`lib/designTokens.test.ts` 新增用例 | 12.10 节。改 WP3、WP6 名下的文件时，只追加，不改已有逻辑；如果这些工作包还没合并，先与它们协调 |
| **WP16 门户** | WP1 | `internal/server/portal.html` | 12.12 节：令牌、命名、图标与主控制台对齐 |

- `server.py` 不在任何工作包的改动范围内：接口和页面输出都不改。
- `internal/server/portal.html` 原本不在任何工作包内；本次追加 WP16，按 12.12 节与主控制台对齐（令牌、命名、图标、交互），接口路径和页面功能不变。

**验收：**

- WP13：
  - 浅色、深色，加 8 套强调色中至少 2 套，在 375px、768px、1280px、1920px 下截图，没有横向溢出和看不清的文字。
  - 逐条走一遍 12.1.3 的功能清单，每一项都能用，附勾选结果。
  - 提交一个任务后切到后台 60 秒：DevTools 的 Network 面板里没有 `/api/status` 和 `/api/jobs/*` 请求；切回后各补一次，结果自动显示。
  - 直接打开 `#/remove`、`#/inpaint`、`#/xyz`，分别进入万物移除、局部重绘、图像编辑。
  - 文件里没有 emoji 图标、没有低于 12px 的字号；除 12.2.3 的白名单外，没有十六进制或 `rgba()` 颜色。
  - 键盘能完成：切换功能、上传（回车打开文件选择）、选尺寸、生成、打开和关闭大图、确认删除。
- WP14：浅色和深色下各截图一张，上传一个文件走完进度、完成、失败重试三种状态。
- WP15：`make test-ui` 通过（包括新的令牌同步用例）；侧边栏和命令面板里的入口只在对应模型存在时出现，点进去能到达正确的功能。
- WP16：`TestDesignTokens_PortalInSync` 通过；浅色/深色、两套强调色和一套经典主题下截图，375px、768px、1280px、1920px 无横向溢出；端点在控制台里可复制，页面在控制台切换主题后自动跟随。

### 12.12 门户（`/` 导航页）

`internal/server/portal.html` 是 llama-swap 根路径的导航页，与控制台、AI 创作台并列。它与主控制台对齐：

- **令牌：** 直接复制 `ui/src/index.css` 的 `:root`、`.dark`、8 套强调色和 3 套经典主题块，不新增颜色；`ui/src/lib/designTokens.test.ts` 的 `TestDesignTokens_PortalInSync` 逐个比对（含 `[data-theme]` 经典主题），漂移即失败。
- **跟随控制台主题：** `theme-mode` 决定明暗，`theme-name` 决定 `data-accent` / `data-theme`，存储键与控制台、AI 创作台一致；控制台在另一个标签页改主题时，门户通过 `storage` 事件实时跟上。门户顶栏只循环明暗三态（跟随系统 → 深色 → 浅色），强调色仍只在控制台的设置里改。
- **命名：** 与 12.9 术语表一致：AI 创作台、文档解析、在线测试、运行日志；控制台入口叫“进入控制台”。
- **视觉：** 页面背景 `--background`，卡片 `--card` + 1px `--border` + 12px 圆角，按钮 32px 高、8px 圆角，图标统一 18px lucide 线条（不使用 emoji），主按钮只用 `--primary` 实色，不再使用渐变。
- **保留的功能：** 版本徽标、SSE 连接状态、GPU / 内存遥测、运行中实例与单个 / 全部释放、7 个控制台入口、独立 Web 应用卡片（状态徽标、端点复制、打开网页）、按能力分组的接口卡片（页签筛选、搜索、模型名复制、音色浮层、看板详情）。
- **无 GPU 采样时：** 显示硬件探测到的加速器名称与显存容量，隐藏进度条并注明“该平台不提供实时显存采样”；完全没有 GPU 时整块隐藏，不留一排横杠。
- **响应式：** `md` 以下隐藏顶栏的四个应用快捷入口（下方卡片已有），搜索框占满一行；375 / 768 / 1280 / 1920 无横向溢出。
