# 编译与官网性能基线

这里把 10,000× 当成待检验的假设。每项以同一工作负载的本次耗时为 1×，达到目标需要把耗时降到原来的 0.01%。这些样本落实了 [C-COMPILER-FOUNDATION-0001](../../spec/contracts/C-COMPILER-FOUNDATION-0001.yaml) 草案中区分冷启动、热编译、编辑和交付体积的要求。它们没有设定预算，也没有验证与手写宿主的等价性。

## 复验

在独立工作树根目录使用 Node 24、Corepack pnpm 10.32.1 和锁文件对应的工作区依赖。官网脚本会执行真实生成器并写入 `apps/www`，应从干净的源码和空的官网 `dist` 开始。准备 Playwright 对应的 Chromium 及共享库，也可用 `CHROME_PATH` 指向已有可执行文件。端口 4391 必须空闲。

```bash
set -euo pipefail
out=$(mktemp -d)
git rev-parse HEAD
hostname
node -v
corepack pnpm@10.32.1 check:compiler-gates
node --expose-gc packages/compiler/test/benchmark-compile.mjs 5 > "$out/compile.json"
node --expose-gc packages/compiler/test/benchmark-shared-output.mjs . --single 5 > "$out/parts.json"
node packages/runtime/test/benchmark-authoring.mjs .
node --test packages/compiler/test/{incremental-cache-invalidation,shared-derived-output}.node-test.mjs
status=0
ASTRO_TELEMETRY_DISABLED=1 NODE_OPTIONS=--max-old-space-size=16384 \
  node scripts/benchmark/website.mjs 5 2>&1 | tee "$out/site.log" || status=$?
node scripts/benchmark/speedup.mjs "$out/compile.json" "$out/parts.json" "$out/site.log"
test "$status" -eq 0
```

保留每个版本各自的 JSON 与日志，按工作负载比较。只复验部分工作负载时可单独把相应文件传给 `speedup.mjs`。`benchmark-shared-output.mjs <base> <candidate> 5` 仍支持交替次序比较。对比前核对入口、目标、输出内容和工具链。优化若改变生成代码，需要另验等价行为。样本在共享 CPU 上会波动，脚本不以耗时决定测试成败。

## 如何读倍率

对每个样本，总耗时为 T。假设把表中一个阶段的成本降到零，其余工作仍耗时 F，串行执行的条件上限是 T/F。汇总脚本取每对样本 T/F 的中位数 S，给出目标时间 `median(T)/10000` 和剩余倍数 `10000/S`。这个上限仅适用于固定其余阶段的模型。改变进程生命周期、缓存边界或并行度以后需要重测。没有候选优化版本时，所有耗时项目的实测起点都仍差 10,000×。

### Crater 样本

2026-12-30，源码基线 `ceabc3b274`，Crater `sg-jincy26-261229-8b0d5-default0-0`，Linux x86_64 6.6，Xeon E5-2650 @ 2.00 GHz，cgroup CPU 配额 8.01 核、内存约 32 GiB。Node 24.24.0，pnpm 10.32.1。各命令经 `/tmp/swarm-run.sh` 串行执行，排队、检出和依赖准备均在计时外。未清除操作系统页缓存。

### 编译

以下采用 `03e23285bb` 重建 `core` 后的五次中位数。未编辑 Badge 五次均命中，查询中位数为 35.99 ms。冷进程内单独的编译中位数为 614.58 ms。初测 `79554824fa` 用预置 `core` 得到 118.11 ms 的单组件新 Program 和 2,151.23 ms 的官方子集，两个版本的 React 摘要相同。

| 工作负载 | 当前 ms | 万倍目标 µs | 假定消除的阶段 | 条件上限 | 达到上限后还差 |
| --- | ---: | ---: | --- | ---: | ---: |
| 单组件冷进程 | 1,759.75 | 175.975 | 子进程内编译 | 1.54× | 6,508× |
| 单组件新 Program | 112.87 | 11.287 | React emit | 1.13× | 8,834× |
| 单组件共享 Program | 20.27 | 2.027 | React emit | 2.12× | 4,727× |
| 编辑 Toggle 后重编 | 99.57 | 9.957 | 缓存未命中后的全部工作 | 1.80× | 5,550× |
| 官方八部件新 Program | 2,081.16 | 208.116 | React emit | 1.15× | 8,669× |
| 深度 18 共享图新 Program | 130.97 | 13.097 | React emit | 1.11× | 9,036× |

`benchmark-compile.mjs` 使用 ControlledToggle → React。冷进程包含启动、导入、编译、输出摘要与退出。新 Program 和共享 Program 都在热进程中运行，只计至 React 源码生成。各自先预热一次，随后采五次，三个结果的摘要须一致。编辑样本从包含共享 helper 的双入口夹具开始，改写样式后才开始计时。每次重建 Program，分析闭包和配置并查询脚本内的 Map，未命中时继续生成。另查未改动的 Badge 并校验命中。它模拟缓存失效，不包含编辑器、文件监听和浏览器刷新。

`benchmark-shared-output.mjs` 的 `official` 用一个新 Program 合编八个部件至 React，含 Base Progress、Meter、Slider 的 root 和 Accordion heading，Shadcn Dropdown trigger、Card root 和 content，以及 Brutalist Toggle Group root。`shared18` 则是深度 18 的共享派生图。各预热一次，采五次，计时排除摘要、打包和显式 GC。八个部件只代表固定子集。

### 官网与 Previewer

| 工作负载 | 样本 ms | 万倍目标 ms | 假定消除的阶段 | 条件上限 | 达到上限后还差 |
| --- | ---: | ---: | --- | ---: | ---: |
| 样式与 token 生成 | 114,084.45 | 11.408 | token 生成 | 11.08× | 903× |
| 生成、官网构建与清理 | 638,813.52 | 63.881 | Astro 构建 | 5.60× | 1,787× |
| 生成与诊断（退出 1） | 359,900.50 | 35.990 | Astro 诊断 | 3.15× | 3,170× |

`website.mjs` 分别记录 CLI 构建与 init 样式提取、包与官网 token 合并和样式交付、`astro build`、sitemap 清理、`astro check` 的子进程墙钟时间。构建与诊断共用一份生成结果，各只执行一次。两条路径都计入生成成本，不能相加当作一次流水线。诊断在构建后运行，可能复用 Astro 缓存。测量不含 pnpm 外层启动、原生预览构建或部署。

在 `df8228be14` 上，样式初始化为 10,298.13 ms，生成 2,006 个 token 及其交付文件为 103,786.32 ms，文档 CSS 为 337,783 B。Astro 5.18.1 构建 718 页用时 524,728.72 ms，sitemap 清理为 88.35 ms。

`astro check` 运行 245,816.05 ms 后退出 1。4,780 个文件有 6 个 TS2339、0 个 warning 和 1,288 个 hint。`apps/www/test/docs/select-demo-layout.test.ts` 第 152、155、164、167 行访问 `materialStage`，`apps/www/test/docs/switch-compositions.test.ts` 第 38、42 行访问 `draggable`，对应类型缺少这些属性。两文件均在本次变更范围外。表中诊断行衡量发现这些错误的路径。汇总会保留失败状态，不能将它当作全绿检查的耗时。

**Previewer 暂无有效样本。** Chrome Headless Shell 145.0.7632.6 首轮等待挂载事件 30 秒超时。超时阈值不能充当冷加载耗时或下界，所以不计算倍率。保留同一构建后可用 `node scripts/benchmark/website.mjs 5 --preview-only` 复测。新脚本固定 1440 × 1200 视口，在捕获阶段记录首次事件，并核对实际 runtime。复测在共享锁排队超过 30 分钟，尚无可报告的结果。

生产预览使用回环地址 `/en/ui-libraries/base/button/`，同一 Chromium 进程内依次新建五个无历史缓存的 BrowserContext。按页面时间轴从导航起点计至 `demo-base-button` 首次发出 WC 的 `previewer:mounted`。保留 HTML 首字节之前的时间，假设后续全部免费。这是宽松的客户端优化上限，包含 HTML 传输等成本。此口径不覆盖浏览器启动、公网、首帧绘制或交互延时。

### 产物体积

`bytes` 是八个部件共用一个入口的 esbuild 0.25.12 ES2022 ESM 产物，保留打包器选中的支持代码，外置 React、React DOM 和 Vue。`standalone` 是各部件单独构建，累加会重复计入支持代码。gzip 使用级别 9。字节与耗时分开计算。即使把非空 JS 下限放宽到 1 B，gzip 流也至少需要 10 B 头、8 B 尾与 2 B DEFLATE 块。下表用 20 B 作为保守下限，不假设这么小的文件能实现相同行为。

| 宿主 | minified B | gzip B | 万倍后 gzip B | gzip 缩减上限 | 仍差 |
| --- | ---: | ---: | ---: | ---: | ---: |
| React | 96,148 | 31,207 | 3.12 | 1,560.35× | 6.41× |
| Vue 3 | 100,682 | 30,017 | 3.00 | 1,500.85× | 6.66× |
| Vue 2 | 102,083 | 29,866 | 2.99 | 1,493.30× | 6.70× |
| Web Components | 114,764 | 34,858 | 3.49 | 1,742.90× | 5.74× |

裸 JS 的万倍目标只有 9.61–11.48 B。仅凭非空约束得出的形式上限等于各行 minified 字节数倍，无法说明保留行为可达的最小体积。四个 gzip 目标都小于空流的格式开销。压缩比也不能换算为执行加速比。

### #3537 的边界

本次 `03e23285bb` 的 `benchmark-authoring.mjs` 在已挂载的深度 18 图上测得 render 为 11.81 µs/op、bump 加提交为 55.37 µs/op，各取七批中位数，不包含 DOM。

[#3537](https://github.com/Proto-UI/Proto-UI/pull/3537) 报告的深度 18 已挂载内存渲染从 56,293 到 6.17 µs，约 9,124×，距其旧基线的 10,000× 还差 1.10×。同图 bump 至提交从 52,239 到 36.59 µs，约 1,428×，还差 7.00×。这些数据来自历史对照，不能把历史分母与本机样本拼接。重复读取共享子图会放大路径数，消除重复求值在这里格外有效。该 PR 的普通八部件 React 计时先从 3,312 到 3,440 ms，后一次从 3,421 到 2,947 ms，区间重叠，方向也发生反转。没有普通组件、全库、官网或一般运行时达到万倍的证据。
