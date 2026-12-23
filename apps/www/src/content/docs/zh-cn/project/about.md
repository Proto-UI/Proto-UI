---
title: '项目介绍'
description: 'Proto UI 作为开源项目的定位、属性与当前阶段'
---

# Proto UI

## Proto UI 是什么？

Proto UI 是一个面向多种运行环境的组件交互协议。它尝试将组件行为定义为一种可以被不同 Runtime 翻译和实现的中立形式。

## 项目信息

- 仓库地址：https://github.com/Proto-UI/Proto-UI
- 开源协议：MIT
- 维护者：Proto UI Team

## 项目范围

Proto UI 关注的是 UI 组件交互语义的定义、表达与跨宿主翻译。  
它既包括原型本身，也包括将原型映射到不同 Runtime 与宿主能力的适配层设计。

Proto UI 不预设唯一的渲染实现方式，但会为适配器生态提供必要的约束、参考与指导。

## 当前阶段

v0 项目阶段；当前开发线为 `0.4.0-alpha.0`

当前主线聚焦于 `0.4.0-alpha.0`（[`V-PROTO-UI-0016`](https://github.com/Proto-UI/Proto-UI/blob/main/spec/versions/V-PROTO-UI-0016.yaml)）的 0.4 authoring API 与静态编译器（覆盖 Web Components、React、Vue 3、Vue 2.6、GPUI 与 Flutter）；前一个稳定快照为 [Proto UI 0.3.0](https://github.com/Proto-UI/Proto-UI/releases/tag/v0.3.0)。Proto UI 仍在持续稳定核心交互语义并完善目标覆盖，部分 API 与实现细节在后续迭代中仍可能变化。Package 可用性不会覆盖单个 spec entity 的 active 或 draft 生命周期状态。
