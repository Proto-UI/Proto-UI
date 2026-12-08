---
title: '路线图'
description: 'Proto UI 当前所处阶段，以及 v0 到 v1 的主要演进方向'
---

# 路线图

Proto UI 当前处于 v0 阶段，**0.3** release line 已随 [Proto UI 0.3.0](https://github.com/Proto-UI/Proto-UI/releases/tag/v0.3.0) 完成稳定发布（继 2026 年 8 月 13 日的 [Proto UI 0.2.0](https://github.com/Proto-UI/Proto-UI/releases/tag/v0.2.0) 之后）。[0.3 交付计划](https://github.com/Proto-UI/Proto-UI/blob/main/internal/governance/release-0.3-plan.md)记录了 0.3 线的范围与验收阶段；后续计划不豁免未完成的验收条件，也不代表已经发布。

工作区版本由 [`VERSION`](https://github.com/Proto-UI/Proto-UI/blob/main/VERSION) 和对应[版本实体](https://github.com/Proto-UI/Proto-UI/tree/main/spec/versions)标识，开发计划与发布状态分开记录。旧的私有编译器已经退役。[0.4 编译器](https://github.com/Proto-UI/Proto-UI/blob/main/internal/compiler/README.md)生成的 Badge、Toggle 和 Tabs 用例已在 React 和 GPUI 宿主中运行。Vue 2、Vue 3 和 Web Components 的后端已部分实现，可生成同步 action segment。0.3 交付继续使用 Adapter。

这一阶段的重点不是尽快扩张功能表面，而是先完成协议层的基础闭环：让核心信息通路、执行语义与跨宿主翻译关系具备稳定、可验证的基础。

## 当前阶段：v0

v0 是 Proto UI 从概念走向可验证实现的阶段。

在这个阶段，Proto UI 主要围绕以下目标推进：

- 收敛组件原型的基础表达方式
- 稳定原型、适配器与运行时之间的核心语义
- 通过契约测试验证不同实现之间的一致性
- 在多个宿主环境中验证 Prototype 的落地能力
- 为基础原型库与适配器生态建立可依赖的参考基线

v0 的意义，不在于提供一个已经完备的 UI 框架，而在于确认 Proto UI 这套协议模型能够成立、能够落地，并具备继续扩展的基础。

## 下一阶段：v1

在 v1 阶段，Proto UI 将从“协议可验证”进一步走向“稳定可依赖”。

相比 v0，v1 的重点将包括：

- 为原型语法提供明确的稳定性与向后兼容承诺
- 将 Compiler 发展为更主要的执行路径
- 将 Proto UI 的落地目标从 Web 扩展到更广泛的平台
- 继续沉淀官方原型库、适配器与相关工具链
- 让协议语义、生成能力与生态协作方式形成更完整的闭环

如果说 v0 主要回答的是“Proto UI 是否成立”，那么 v1 更关注“Proto UI 如何稳定地走向更广泛的实践”。

## 当前阶段不承诺的内容

在 v0 阶段，Proto UI 还不承诺以下内容：

- 工业级别的向后兼容保证
- 完整的性能优化
- 成熟完备的适配器生态
- 已覆盖所有目标平台的稳定实现

这些能力并不是不重要，而是需要建立在协议语义已经收敛、基础约束已经明确的前提之上。

## 总结

Proto UI 的演进路径，不是先追求功能堆叠，再回头整理基础。

相反，它会先把协议层语义、适配关系与实现边界收敛清楚，再逐步扩展稳定性、生成能力与生态规模。

v0 关注“这套模型能否成立并落地”。  
v1 关注“这套模型如何稳定地扩展并长期存在”。
