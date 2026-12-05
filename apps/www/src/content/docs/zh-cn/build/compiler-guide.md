---
title: 'Compiler 指南'
desp: '0.4 Proto 语言编译器怎么写：流水线、写 pass 与接宿主的方法，以及已经踩过的坑'
description: '0.4 Proto 语言编译器怎么写：流水线、写 pass 与接宿主的方法，以及已经踩过的坑'
---

Adapter 已经能在运行时执行任何合法的 Prototype。编译器存在的理由只有一个：去掉这份通用性的开销，让产物像目标宿主里最好的手写组件。产物里如果还带着一套通用运行时，那只是把 Adapter 又造了一遍。

私有 **0.4** 编译器把仓库里的 Badge、受控 Toggle 和带异步任务的 Tabs 编译成 React（TypeScript）与 GPUI（Rust）组件。Vue 3、Vue 2.6 与 Web Components 能编译同步动作片段。两个 Vue 目标也能编译并运行作者版 Transition 的有归属定时器。开发入口见 [Compiler 基础文档](https://github.com/Proto-UI/Proto-UI/blob/main/internal/compiler/README.md)。

现有应用继续使用 [Runtime](/zh-cn/build/runtime-architecture/) 与 [Adapter](/zh-cn/build/adapter-guide/)。新编译器不是 0.3 发布的验收条件。

## 产物的标准

产物向宿主里最好的手写组件逼近。这是合同 `C-COMPILER-FOUNDATION-0001` 里的 NATIVE 准则：

- 没有到达的能力，不付任何代码和依赖。
- 到达的能力，保留体积、每次交互的分配和宿主更新次数都不高于惯用的手写实现。
- 状态、批处理、派生、Context、生命周期、事件、组合与取消，宿主已经提供的就直接用。支持代码只承载宿主确实没有的部分，并逐项登记为 translated 或 emulated，写明理由。
- 源码读起来像手写：结构化的控制流，语义化的名字。

这条准则只约束语义怎样实现，从不放宽语义。2026-11-30 第一次对照时，生成的 React Toggle 压缩后是 6,953 字节，等价的手写组件是 735 字节。差距不在某一行代码里：每个后端都把事务、队列和回滚照字面实现了一遍，放在框架旁边。

## 流水线

```text
作者源码 → 前端 / producer → 语义 IR      声明 + 行为 CFG
                               │  中端：IR → IR 的 pass，每个 pass 之后重新校验
                               ▼
                          实现形式         结构化的函数体、已定序的片段、事实表
                               │  选择：读目标描述
                               ▼
                          打印器           React / Vue / Web Components（TS AST），GPUI（Rust syn）
```

三条不变式撑住这个形状：

- **后端只打印。** 打印器需要的每一个事实都由 pass 算好、记在数据里。GPUI 的生成器在另一个进程、另一种语言里运行，留在某个 TypeScript 对象里的事实到不了它那里。
- **目标是数据加打印器。** 接一个宿主，是写它的描述和它的打印器，不是把分析再推导一遍。
- **领域构造保持声明。** 受控值、规则、hook 以自己的身份到达选择阶段。pass 不从降低后的代码里把它们猜回来。

执行原型源码、嵌入动态 JavaScript VM、在运行时解释 Proto IR、包装现有 Runtime / Adapter，都不算编译成功的兜底。组件名和源码路径不得决定专用的降低逻辑。

## 写一个 pass

每个 pass 都是一个熟悉的优化在 Proto UI 里的说法。动手之前先回答四个问题：

1. **它删掉哪个运行时结构？** 草稿、信号队列、回滚协议、多余的订阅。说不出来的 pass 不属于这里；通用的提速留给打包器、JavaScript 引擎和 rustc。
2. **它依赖 IR 的哪条性质？** 现有的重写都依赖"值是全函数、没有效果"。哪天值可以失败，这些 pass 必须先学会保留求值。
3. **结果变了吗？** pass 可以改变结果怎样产生，不能改变结果。合同里通路级的轨迹就是期望。
4. **谁读它的产出？** 分析只算一次，每个宿主读自己的模型需要的那部分事实。

工程上的规矩只有几条。IR 进、IR 出。流水线在每个改动了 IR 的 pass 之后重新校验，失败时报出 pass 的名字。分析和变换分开。每个 pass 配一个改写前后的小测试。

### 一个例子：把事务变成编译期事实

合同规定了一个片段让别人看到什么：它的写入一起出现，然后是它的效果；失败时什么都不出现。照字面实现需要草稿、效果队列和回滚。`resolveSegment` 在编译期决定这些事各自发生在哪里：

1. 被调用的辅助动作并入调用者的片段。
2. 从片段里移除只有失败路径才会经过的写入和效果。
3. 后面还有写入、失败或其他效果的效果，在原位读取参数，等到路径出口再交付。失败时一个也不交付。
4. 后续仍可能失败，或效果组需要先准备参数时，写入暂存在工作副本中。

片段末尾连续发出多个信号时，`post-commit` 让打印器先从工作状态准备全部参数，再发布字段，最后按原顺序交付信号。Vue 2.6、Vue 3 和 Web Components 已支持这条路径。两个 Vue 目标还按原顺序交付动作中的任务启动和取消效果。超出支持形状的片段会给出降低诊断。

## 接一个宿主

1. **把宿主写成数据。** 语言是一条轴：内存模型、空值、失败、和类型、异步、命名、类型系统。框架是另一条轴：拉还是推，状态、批处理、派生和生命周期各用什么，输入、事件、命令式访问、环境值、组合与样式的惯例。每项能力标 native、translated 或 emulated，不是 native 的写明理由。
2. **按宿主的惯例定表面。** 输入、事件、命令式访问各用什么，查这个宿主的文档和它自己的组件怎么做，把理由记进决策说明。同一宿主的 Adapter 与编译目标要呈现同一个表面。
3. **写打印器。** 一张宿主表、一个组件外壳，再加四个词：读一个字段、发布它、写入是否通知宿主、送出一个信号。分析、结构化、片段定序、值和语句的打印都是共享的。
4. **回放同一条轨迹。** `packages/compiler/test/fixtures/ledger-trace.json` 写明 19 步操作和每一步必须观察到的结果。每个宿主回放它，逐项相等。
5. **没覆盖的就拒绝，并说出原因。** 新宿主不带第二套通用降低。片段定序每扩展一次，所有这样的宿主一起变宽。
6. **让宿主的工具说话。** 产物交给宿主自己的 formatter 和 analyzer 接受或拒绝。

Vue 3、Vue 2.6 和 Web Components 的打印器目前是 291、286 和 475 行。目标集合之外，Flutter（Dart）和 Qt Quick（QML）各做了一个探针，打印器是 235 和 211 行，分析一行没改。探针只验证这套形式能不能承载别的语言和更新模型，还不是可以选择的编译目标。

## 已经踩过的坑

| 坑 | 表现 | 现在的做法 |
| --- | --- | --- |
| 把机制写进合同 | 合同写"写集、重入队列、回滚"，每个后端就在框架旁边照字面实现一遍 | 合同只写可观察的结果，实现选最便宜的忠实做法 |
| 每个后端自己做分析 | 四个 JavaScript 目标收敛成同一套 store 加队列的运行时，外面套一层框架壳 | 分析放进共享 pass，后端只打印 |
| 在后端手改输出 | 一个宿主变好了，别的宿主不动，同样的分析还得各写一遍 | 改进写成 pass，对每个宿主生效 |
| 两个实现一致地错 | 只做差分测试时，优化版和参考版可以错在同一处 | 轨迹单独写明期望，每个宿主都对它 |
| 静默回退 | 结构化失败时悄悄退回块形式，输出变差却没人知道 | 测试守住"不挂起的行为都能结构化"，被拒的片段带原因 |
| 重构时输出漂移 | 改共享层时顺手改了产物 | 重构期间逐字节对比所有 fixture 的输出 |
| 公开名撞上宿主载体 | `prefix` 是每个元素的成员，`activate` 是 Flutter `State` 的生命周期方法，`state`、`enabled`、`update` 属于每个 Qt `Item` | 目前逐宿主拒绝并报 `host-name`；长期方案是描述里的保留名表，或在每个有载体的宿主上用独立的句柄对象 |
| 受控值其实是三个声明 | 输入、实际值、变更请求在 IR 里互不相关，Vue 的 `v-model` 和 QML 的单一属性都映射不出来 | 在 IR 里把这一组声明成一个构造，不从名字反推 |
| 事件名怎么拼是宿主事实 | Vue 2 按名字精确匹配，DOM 模板里的监听器会被转成小写。Web Components 的 `CustomEvent` 保留声明的事件名 | 拼写写在目标描述里，打印器读它 |
| 状态什么时候读得到 | React 只把 state 交给 render，监听器和同一 tick 里的第二个动作读到的还是旧值 | React 多留一份已发布值的记录；能就地读到状态的宿主不需要 |
| 移动时的断开通知 | 同步移动自定义元素也会触发断开通知 | Adapter 和生成的同步组件在微任务检查点保留已重连的实例，回收仍断开的实例。之后再插入会启动新的实例 |
| 没有批处理的宿主 | Qt Quick 每次属性写入都立刻通知绑定，一次提交的两次写入之间处理器可以插进来 | 尚未决定：用单一记录属性，或授权一项有界降级 |
| 视图是 Web 词汇 | 标签和 class token 对 Flutter、Qt、GPUI 没有意义 | 标签在编译期映射成宿主部件，token 由应用提供的主题来解释 |
| 引擎不等于语言 | Qt 6.12 的 QML 引擎里，`return` 进入的 `finally` 中执行过 `try`/`catch` 后会提前结束 | 共享支持代码避开这种形状；同一种语言换一个引擎也要回放轨迹 |
| 重复校验 | TypeScript 的类型在运行时消失，产物逐项校验输入；Dart 的类型是可靠的，不需要 | 校验是按宿主做的决定，不属于语义 |
| 按速度估算内联 | 没有速度模型，却按调用次数决定内联，十七个节点的辅助函数被复制 | 内联是阅读规则：不超过六个值节点。提速留给下游工具 |
| 把打印器的进度写进宿主描述 | 描述里混进"这个打印器已经能吃什么" | 描述只放宿主事实，打印器调用中端时自己声明要哪些形式 |

## 现在走到哪

| 目标 | 状态 |
| --- | --- |
| React | Badge、Toggle、Tabs 在 Chromium 里运行；动作全部同步的组件直接用 React 自己的 state，其余保留通用降低 |
| GPUI | 同一份源码和 IR，原生绘制、指针输入和文件加载器 |
| Vue 3 | 部分：同步片段，`defineComponent` 加 render 函数 |
| Vue 2.6 | 部分：同步片段，Options API |
| Web Components | 部分：同步片段，自定义元素类，不带任何框架 |
| Flutter、Qt Quick | 探针：账本组件回放同一条轨迹，CLI 还不能选择它们 |

异步 Tabs 为每个目标显式绑定 `authoring.load-tab`：React 使用本机回环 HTTP 加载器，GPUI 读取本地文件。消费方测试覆盖带 `key` 的子组件保留、恢复执行后读取 Context、业务错误、取消与请求被取代。

Vue 3 和 Vue 2.6 通过原生 mounted hook 按注册顺序执行同步创建动作，每个动作提交后才执行下一个。当前的任务降低支持有类型的等待和状态发布。Vue 3 和 Vue 2.6 用各自的 `provide` 和 `inject` 打印 Context。React 宿主状态用 React 自己的 `createContext` 打印 Context，消费方的动作在 React 渲染前就能读到提供方最后发布的值。Web Components 通过社区的 `context-request` 事件协议传递 Context。任务每次恢复时都会重新读取 Context，和读取状态一样。Web Components 在自定义元素中打印同样的片段、创建动作和自有任务，并用子组件自己的构造器创建每个带 key 的子组件。官方可移植原型库仍须在五个目标上实现。应用专属 extern 可以只声明部分目标，缺少绑定时会给出诊断。

```sh
node packages/compiler/src/cli-entry.mjs --status
node packages/compiler/src/cli-entry.mjs compile internal/compiler/examples/readonly-badge.proto.ts.txt --target react --name AuthoringBadge --out AuthoringBadge.ts
node packages/compiler/src/cli-entry.mjs compile internal/compiler/examples/readonly-badge.proto.ts.txt --target web-components --name AuthoringBadge --out AuthoringBadge.element.ts
node packages/compiler/src/cli-entry.mjs compile internal/compiler/examples/controlled-toggle.proto.ts.txt --target gpui --name ControlledToggle --out controlled_toggle.rs
node packages/compiler/src/cli-entry.mjs lint path/to/component.proto.ts --target react --json
```

`--target` 接受 `react`、`gpui`、`vue3`、`vue2` 和 `web-components`。`compile` 默认从输入文件所在目录向上查找最近的 `tsconfig.json`，也可以用 `--project <path>` 指定。`lint` 报告里 `analysisComplete` 仍为 `false`；发现确定的违规时 `sourceValid` 为 `false`，否则为 `null`。退出码 `1` 表示源码无效，`2` 表示分析未完成或目标不可用。

## 书写与执行

Proto 使用合法的 TypeScript 语法及其编译器基础设施，独立定义可移植的值、阶段、所有权与效果规则。通过 TypeScript 类型检查并不等于符合 Proto 规范。schema、初始化、响应计算、动作与生命周期明确分区。现有 `.proto.ts` 通过计划中的 0.4 工作项迁移，不会被静默赋予新语义。

响应依赖在编译期确定。无法精确证明时，编译器可安全扩大纯计算的依赖集合；无法建模的程序必须诊断拒绝。依赖扩大不能导致额外事件、请求或其他效果。

动作内的读取立即看见自己的写入，派生值也遵守这一规则。同步片段在动作边界发布状态，每个 `await` 结束当前片段，恢复执行时进入新片段。失败只丢弃当前尚未发布的写入与尚未执行的排队效果，已提交的状态与已发生的外部效果不承诺撤销。

异步任务具有所有者、取消与过期结果规则。Context 的值和 provider 身份均可响应。只有显式公开的状态与动作成为宿主 API；类型化、只读的状态投影让宿主自行组合外观。

## 以什么为准

新编译器不承担旧解析器、API、生成代码或测试的兼容义务。行为由 spec catalog 定义：

- [C-COMPILER-FOUNDATION-0001](https://github.com/Proto-UI/Proto-UI/blob/main/spec/contracts/C-COMPILER-FOUNDATION-0001.yaml)：语言与执行合同。
- [D-COMPILER-FOUNDATION-0001](https://github.com/Proto-UI/Proto-UI/blob/main/spec/decisions/D-COMPILER-FOUNDATION-0001.yaml)：架构与工程决策，[决策说明](https://github.com/Proto-UI/Proto-UI/blob/main/spec/decisions/D-COMPILER-FOUNDATION-0001.md)记录每个选择的理由。
- [T-COMPILER-FOUNDATION-0001](https://github.com/Proto-UI/Proto-UI/blob/main/spec/tests/T-COMPILER-FOUNDATION-0001.yaml)：必须观察的语义场景与尚缺的实现证据。

这些实体处于 draft：实现与验证尚未完成，方向已经确定。pass 清单、目标描述和探针的结论见[中端](https://github.com/Proto-UI/Proto-UI/blob/main/internal/compiler/middle-end.md)与[宿主探针](https://github.com/Proto-UI/Proto-UI/blob/main/internal/compiler/host-probes.md)。

## 已有编译器消费方如何迁移

旧的私有编译器已经退役。退役改动以 [`67fd94f58372cf35fa929f24ef731416b5817e31`](https://github.com/Proto-UI/Proto-UI/tree/67fd94f58372cf35fa929f24ef731416b5817e31) 为直接基线，该版本仍保留旧编译器。依赖旧编译器构建的应用，应在完成迁移前保留自己已经验证过的较早 pin。

将依赖 pin 升过这一边界后，旧的 `compileFile`、`writeCompilation`、`formatCompilerDiagnostics` 等导出会消失，已有的导入可能在调用编译器函数之前就失败。应用可以把受影响的组件迁到现有 Runtime / Adapter 路径，也可以等待所需的新编译能力。编译器不会自动回退到 Adapter，也不会把旧源码静默解释为新语言。
