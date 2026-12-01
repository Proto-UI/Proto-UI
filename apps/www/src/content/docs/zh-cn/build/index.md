---
title: '构建'
desp: '写原型、接宿主、做编译器用的是同一套方法：先定义，再翻译，最后拿证据'
description: '写原型、接宿主、做编译器用的是同一套方法：先定义，再翻译，最后拿证据'
---

这一章写给动手构建 Proto UI 的人：写原型的、写 Module 的、接宿主的、做编译器的。这几件事看起来不同，用的是同一套方法，踩的也是同一类坑。

项目为什么这样设计在 [Whitepaper](/zh-cn/whitepaper/0-preface/)，语义怎样裁决在 [Specifications](/zh-cn/specifications/introduction/)，第一次上手在 [Start Here](/zh-cn/start-here/what-you-saw/)。这里只讲怎么做。

## 四种工作

| 你在做什么 | 你拥有什么 | 你不拥有什么 | 从哪里读起 |
| --- | --- | --- | --- |
| 写原型 | 一个组件怎样交互：状态、事件、公开表面和结构 | 宿主怎样渲染和调度 | [原型专题](/zh-cn/build/prototypes/) |
| 写 Module 或能力 | 一段语义，以及它向宿主要的有界服务 | 具体宿主怎样兑现这项服务 | [模块与扩展架构](/zh-cn/build/module-extension-architecture/)、[Host Caps](/zh-cn/build/host-caps/) |
| 写 Adapter | 把宿主的输入、生命周期和能力接进 Runtime | 语义。Adapter 不解释原型 | [Adapter 指南](/zh-cn/build/adapter-guide/)、[Runtime 架构](/zh-cn/build/runtime-architecture/) |
| 写编译器 | 在运行之前把同一次翻译做完，产物逼近手写 | 语义，也不带通用运行时 | [Compiler 指南](/zh-cn/build/compiler-guide/) |

分不清一件事归谁时，问一句：换一个宿主，这件事还成立吗？成立的归原型或 Module，不成立的归翻译层。

## 同一套方法

### 先定义，再实现

行为写在 spec 实体里：`C-*` 契约、`P-*` 原型、`T-*` 测试。代码和测试是证据。实现和定义不一致时，那是要修的漂移，不是默认生效的新规则。证据怎样分层见[契约与测试](/zh-cn/build/contracts-and-tests/)。

### 只承诺别人能看到的结果

合同写"别人能观察到什么"，不写"用什么机制做到"。编译器的合同曾经写着写集、重入队列和回滚，于是每个后端都在框架旁边照字面实现了一遍，产物是手写组件的将近十倍。改成只写结果之后，实现才有余地去用宿主已有的机制。

### 宿主是事实，不是特例

把宿主的差异当作数据写下来：它拉还是推，状态什么时候读得到，事件怎么拼，谁决定一个组件的寿命。差异落在翻译层。原型里出现"如果是 Vue"时，说明有一件事放错了层。

### 翻译要诚实

每项能力怎样兑现，是 native、translated 还是 emulated。结果是 faithful、经过授权的有界降级，还是 unsupported。做不到就拒绝并说出原因，这比生成一个看起来能跑的东西可靠。这四个问题不能互相替代，见白皮书[第五章](/zh-cn/whitepaper/5-translation-layer/)。

### 在最早可靠的边界报告

编译期能确定的，在生成产物之前说。创建实例时才知道的，在 setup 时说。宿主表面建立之后才知道的，在事实确定的那一刻说。不要让使用者在运行中碰到一个无声的空操作。

### 先探针，再承诺

接一个新宿主之前，先拿一两个组件和一条完整的交互轨迹试出问题清单。探针不发布、不进兼容性表，它最值钱的产出是"发现了什么"。Flutter 和 Qt Quick 的探针就找出了公开名、受控值和批处理这三类问题，那时它们还没有一行正式实现。

### 证据要写明期望

同一条轨迹，每个宿主都回放，期望单独写出来。两份实现互相对比不算证据，它们可以错在同一处。证据绑定到具体的义务、profile 和宿主版本：React 的测试不能替 Qt 作证。

### 旧逻辑删干净

重构或退役时把旧路径删完，不为了让旧测试保持绿色而留兼容垫片。中间状态可以是红的，顺着错误走到新结构。

## 反复出现的五类坑

同一类问题会在写原型、写 Adapter 和写编译器时各出现一次，只是样子不同。

| 一类坑 | 写原型时 | 写 Adapter 时 | 写编译器时 |
| --- | --- | --- | --- |
| 名字 | 公开名用了宿主自己的词 | 宿主字段吞掉同名的 Props | 公开名撞上宿主载体，编译被拒绝 |
| 寿命 | 以为卸载就是销毁 | 把断开或 effect 重放当成销毁 | 编译出的组件与 Adapter 的回收规则不一致 |
| 时机 | 以为改了 State，template 就会重新渲染 | `commit()` 之后没有 `done()` | 宿主的状态只在渲染里读得到 |
| 词汇 | 把 DOM 结构或框架私有行为写进原型 | 把一个 Web 宿主的做法当成跨宿主的做法 | 标签和 class token 对非 DOM 宿主没有意义 |
| 证据 | 只在一个宿主上试过 | fake host 通过就当宿主通过 | 两个实现一致地错 |

每一行的细节和现在的做法分别在[原型的跨宿主避坑](/zh-cn/build/prototypes/portability/)、[Adapter 指南](/zh-cn/build/adapter-guide/#已经踩过的坑)和 [Compiler 指南](/zh-cn/build/compiler-guide/#已经踩过的坑)里。

## 从哪里开始

- 想知道原型该不该写、怎么写、怎么拆：[原型专题](/zh-cn/build/prototypes/)。
- 想让 Proto UI 进入一个新宿主：先读 [Adapter 指南](/zh-cn/build/adapter-guide/)里的六个问题，再决定做探针。
- 想改进编译产物：从 [Compiler 指南](/zh-cn/build/compiler-guide/)里"写一个 pass"的四个问题开始。
- 想知道一条结论凭什么成立：[契约与测试](/zh-cn/build/contracts-and-tests/)。

零散的实现记录先留在仓库的 `internal/records/`。判断稳定之后，再提升为这里的工程文、规范或契约。
