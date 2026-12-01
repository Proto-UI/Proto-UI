---
title: 'Adapter 指南'
description: '怎样判断、起步并验证一个 Adapter：它负责什么、动手前要回答的六个问题、最小验证计划，以及已经踩过的坑。'
---

Adapter 在目标宿主的运行时里执行 Prototype。它不解释语义：语义属于 Runtime 与 Module，Adapter 把宿主的输入、生命周期和能力接进来，再把结果投射出去。

这一页讲方法：一个新 Adapter 从哪里开始，动手前必须回答什么，怎样证明它是对的。官方 Adapter 目前有四个：[React](https://github.com/Proto-UI/Proto-UI/tree/main/packages/adapters/react)、[Vue 3](https://github.com/Proto-UI/Proto-UI/tree/main/packages/adapters/vue)、[Vue 2.6](https://github.com/Proto-UI/Proto-UI/tree/main/packages/adapters/vue2) 与 [Web Components](https://github.com/Proto-UI/Proto-UI/tree/main/packages/adapters/web-component)。它们共用的骨架在 `@proto.ui/adapter-base` 里，还不是稳定的公开 SPI；新宿主能否成为官方 profile 是一项受治理的决定。

## 前置阅读

先读 [Runtime 架构](/zh-cn/build/runtime-architecture/)理解 `RuntimeSession` 与两条生命周期轴，读 [Host Caps](/zh-cn/build/host-caps/)理解能力怎样接线，再读[兼容性](/zh-cn/reference/compatibility/)看四个官方 profile 已经审计到哪里。

## Adapter 负责什么

`RuntimeHost` 是 Adapter 交给 Runtime 的全部接口，职责有意保持很小：

| 成员 | 职责 |
| --- | --- |
| `getRawProps()` | 给出当前的原始 Props 快照 |
| `commit(children, signal)` | 把模板提交到宿主，并在宿主提交完成后调用 `signal.done()` |
| `schedule(task)` | 决定生命周期工作在什么时机运行 |
| `onRuntimeReady(wiring)` | 在 `created` 回调之前挂接宿主能力 |
| `onUnmountBegin()` | 让事件和观察器失效，但不销毁 Module |

四个官方 Adapter 都建在同一组构件上：`createAdapterHost` 包住 `createRuntimeSession`，`createViewEpochOwner` 提供 `initialize`、`attachView`、`detachView` 与 `dispose`，`createCapsWiring().use(module, entries)` 把能力按所属 Module 挂上去。读一个现成的入口最快：`createReactAdapter`、`createVueAdapter`、`createVue2Adapter` 与 `AdaptToWebComponent`。

渲染什么、何时更新、状态归谁，都不由 Adapter 决定。一个 Adapter 如果需要理解某个 Prototype 才能工作，说明语义漏到了翻译层。

## 动手前先回答六个问题

### 1. 五个表面各落在宿主的哪个惯例上

Prototype 向外只有五个表面。每一个都要查宿主的文档和它自己的组件怎么做，再把选择和理由写下来。

| 表面 | React | Vue 3 | Vue 2.6 | Web Components |
| --- | --- | --- | --- | --- |
| 输入 | 组件 props | props 与 attrs | 声明的 props 与 `$attrs` | attribute，或 `setElementProps` 直接推送 |
| 事件 | `onXxx` 回调 prop | `emit` | `$emit`，同时调用 `onXxx` | 同名 `CustomEvent` |
| 公开状态与方法 | ref 上的 `getExposes()` | `expose` 出的 `getExposes()` | 实例方法 `getExposes()` | 元素上的 `getExposes()` |
| Context | `createContext` 传递逻辑 owner | `provide` / `inject` | `provide` / `inject` | 逻辑实例树 |
| 样式 | `data-pui-style` 属性 | 同左 | 同左 | 同左 |

同一个宿主的 Adapter 和编译目标要给应用同一个表面，应用才能在两者之间切换而不改代码。

### 2. 实例和视图各由哪个宿主信号决定

Proto UI 把实例寿命和视图寿命分成两条轴：卸载不等于销毁，实例在 detached 期间保留状态。宿主通常只给一组信号，哪一个是"视图离开"、哪一个才是"实例结束"，必须逐个宿主判断。

| 宿主 | 视图挂接与撤销 | 实例结束 | 要专门处理的情形 |
| --- | --- | --- | --- |
| React | layout effect 及其清理 | 清理后延迟一个微任务 | 严格模式会重放 effect：重放里的 `retain()` 取消这次销毁 |
| Vue 3 | `onMounted`、`onDeactivated`、`onActivated` | `onBeforeUnmount` | keep-alive：停用只撤销视图 |
| Vue 2.6 | `mounted`、`deactivated`、`activated` | `beforeDestroy` | 同上 |
| Web Components | `connectedCallback`、`disconnectedCallback` | 断开后过一个微任务仍未重连 | DOM 移动会先断开再连接；跨文档走 `adoptedCallback` |

### 3. 宿主的提交在哪一刻完成

渲染与提交归 Runtime 所有，Adapter 只报告"宿主这边提交完了"。只有 `done()` 之后，Runtime 才派发 `mounted` / `updated` 并为当前 epoch 打开事件。

| 宿主 | 何时调用 `done()` |
| --- | --- |
| React | 触发一次渲染，在随后的 layout effect 里 |
| Vue 3 | 改动响应式数据，在刷新之后的 `nextTick` 里 |
| Vue 2.6 | `$forceUpdate`，在 `$nextTick` 里 |
| Web Components | 直接修补 DOM，随后同步调用 |

### 4. 每项 Host Capability 怎样兑现

逐项写出是 native、translated 还是 emulated。不能忠实兑现的能力不要提供：Module 会通过 `caps.has(...)` 发现它缺席并给出诊断，这比一个看起来能用的假实现可靠。

Profile 里的 `provides.hostCaps` 只在证据经过评审后才登记。没有出现在 `supports` 或 `omits` 里的条目是尚未编目，既不代表支持也不代表不支持。

### 5. 公开名会不会撞上宿主

宿主的载体自己就有成员，而 Prototype 的作者并不知道它们。这是跨宿主最常见的一类意外，见下面的坑表。

### 6. 凭什么说它是对的

证据要绑定到具体的义务、profile 和宿主版本范围。React 的测试不能替 Qt 作证。

## 探针与正式 Adapter

先做探针，再谈准入。两者交付的东西不一样：

| | 探针 | 正式 Adapter |
| --- | --- | --- |
| 回答的问题 | 这个宿主接不接得住，卡在哪里 | 哪些义务已经忠实兑现 |
| 范围 | 一两个 Prototype，一条完整的交互轨迹 | 一组完整的 Module 与 Host Capability |
| 可以省略 | 打包、文档、CLI、全部能力 | 不能省略已声明范围内的任何义务 |
| 产出 | 宿主能力清单、发现的问题、待决定的事项 | 评审过的 `A-*` profile、可执行的生命周期职责、一致性证据、官网 Demo |
| 承诺 | 没有。不发布，不进兼容性表 | 写进 profile 的每一条都是保证 |

探针最值钱的产出是那张"发现了什么"的表。编译器给 Flutter 和 Qt Quick 做的两个探针就是这样用的：让同一个组件回放同一条轨迹，然后把宿主暴露出来的问题逐条记下，见[宿主探针](https://github.com/Proto-UI/Proto-UI/blob/main/internal/compiler/host-probes.md)。

## 最小验证计划

从能观察到该结论的最低层开始，逐层往上：

1. **Fake host。** 用 Runtime 测试里的最小 host 证明顺序与阶段守卫。它证明不了 DOM 事件路由、框架生命周期或目标投射。
2. **一个单体 Prototype。** 输入进得去，事件出得来，公开状态读得到，宿主更新后界面跟着变。
3. **生命周期。** 撤销视图再挂回，状态还在；销毁是终态，之后不再派发回调和事件。再跑一遍这个宿主特有的情形：React 严格模式、Vue keep-alive、DOM 移动。
4. **提交。** `mounted` 与 `updated` 只在宿主提交完成后派发，旧 epoch 的异步完成推不动新视图。
5. **共享一致性夹具。** `packages/adapters/base/test/fixtures/` 里的每个 `*-conformance.ts` 接受一个 `mount` 函数。四个 Adapter 跑的是同一份断言，只有挂载方式不同。
6. **一个复合 Prototype。** Context 跨部件传递，owner 的视图不在时作用域仍然保留。
7. **Demo。** 直接消费公开包导出，不加页面私有状态。

```sh
corepack pnpm@10.32.1 vitest run packages/adapters/react/test/context.integration.test.ts
corepack pnpm@10.32.1 vitest run packages/adapters/react/test/lifecycle-strict-replay.test.ts
corepack pnpm@10.32.1 vitest run packages/adapters/vue/test/lifecycle-keep-alive.test.ts
corepack pnpm@10.32.1 vitest run packages/adapters/web-component/test/reconnect-move.test.ts
```

跨 Adapter 的完整交互在 `packages/web-conformance/test/*.journey.test.ts` 里，同一条 journey 对每个 Web Adapter 各跑一遍。

## 已经踩过的坑

| 坑 | 表现 | 现在的做法 |
| --- | --- | --- |
| 把卸载当成销毁 | 每次卸载都销毁 Module，组件一隐藏就丢状态 | 视图按 epoch 撤销和重挂，实例只在宿主真正结束它时销毁 |
| 把断开当成销毁 | 自定义元素被移动时会先断开再连接 | 断开后等一个微任务，重新连上就保留实例 |
| 严格模式重放 | React 重放 effect，清理看起来像卸载 | 销毁延迟一个微任务，重放可以取消它 |
| `commit()` 之后没有 `done()` | 这个 epoch 永远完不成，`mounted` 不来，事件不开 | 每条提交路径都以 `done()` 结束，包括空提交 |
| 把一个宿主的调度选择写进 Core | 某个 Web Adapter 的时机变成了"跨宿主保证" | 调度留在 `schedule` 里，Core 只说顺序 |
| 宿主字段吞掉同名 Props | React Adapter 默认去掉 `children`、`className`、`style`，Vue 去掉 `class`、`style`。Prototype 里同名的 Props 收不到值，也没有提示 | 与宿主保留名相撞至少要有诊断。编译器的做法是在编译期拒绝并报 `host-name` |
| 公开名撞上载体 | 自定义元素、Vue 2 实例都自带成员，公开方法直接挂上去会盖掉它们 | 公开状态与方法收在 `getExposes()` 后面，载体上只留极少数入口 |
| 事件名各拼各的 | React 用 `onXxx`，Vue 2 两种都发，Web Components 用原名 | 拼写按宿主惯例定一次并记录，不留给每个 Prototype |
| 把缺席的能力当成支持 | 能力没接线，调用变成无声的空操作 | 缺席要能被 Module 看见并诊断 |
| 从包依赖推断支持 | Adapter 依赖了某个 Module 包，就被当成支持它 | 只有 profile 里评审过的关系算数 |
| 用 Prototype 特判修补差异 | 某个 Prototype 里出现"如果是 Vue" | 差异修在 Adapter 或能力层，Prototype 保持宿主中立 |
| Fake host 通过就算通过 | 顺序是对的，真实 DOM 事件却没有路由到 | 在能观察该结论的最低层验证，跨翻译的结论另加真实宿主证据 |
| Adapter 与编译目标各走各的 | 公开状态在 Adapter 里是 `getExposes()`，在编译产物里是句柄上的直接成员；自定义元素的回收规则也不同 | 同一宿主只定一个表面。目前的差异是待收敛的漂移，不是两种合法做法 |

## 能推进什么，什么需要决定

有界的 parity 修复随时可以做，只要 Issue 写清适用的 `C-*`、`M-*`、`HC-*`、`A-*` 与 `T-*` 实体、profile 与宿主版本范围、跨 Adapter 不得改变的行为，以及要补的证据。

新 Adapter 走这条路：

1. 做探针，整理宿主能力清单和发现的问题；
2. 给出诚实的 support 与 omission 候选，以及生命周期和目标的所有权；
3. 准入、所有权、公共保证或兼容性这类现有规则还没有回答的选择，交给维护者决定；
4. 决定之后进入正式实现：`A-*` profile、可执行的生命周期职责、一致性证据和 Demo 在同一组 PR 里交付。

证据怎样分层见[契约与测试](/zh-cn/build/contracts-and-tests/)，从哪里选任务见[参与贡献](/zh-cn/contribute/)。
