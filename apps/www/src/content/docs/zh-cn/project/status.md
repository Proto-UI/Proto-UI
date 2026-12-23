---
title: '当前状态'
description: 'Proto UI 当前阶段的能力边界、适用范围与预期管理'
---

# 当前状态

Proto UI 当前处于 **v0** 阶段的 **`0.4.0-alpha.0`** 预览线（`V-PROTO-UI-0016`，面向 0.4 authoring API 与 `@proto.ui/compiler`）；同一应用内的全部公开 `@proto.ui/*` 依赖需保持版本一致。请按[快速开始](/zh-cn/start-here/quick-start/)接入。

包版本与规范实体生命周期分别判断：单项语义保证以 spec 实体的 `active`、`draft`、`deprecated` 或 `removed` 状态为准。前一个已发布的稳定快照是 [Proto UI 0.3.0](https://github.com/Proto-UI/Proto-UI/releases/tag/v0.3.0)（`V-PROTO-UI-0012`，发行资产见 [0.3.0 发行说明](https://github.com/Proto-UI/Proto-UI/blob/main/internal/releases/0.3.0/release-notes.zh-CN.md) 与 [package BOM](https://github.com/Proto-UI/Proto-UI/blob/v0.3.0/internal/releases/0.3.0/package-bom.json)）。

工作区版本由 [`VERSION`](https://github.com/Proto-UI/Proto-UI/blob/main/VERSION) 与 [V-PROTO-UI-0016](https://github.com/Proto-UI/Proto-UI/blob/main/spec/versions/V-PROTO-UI-0016.yaml) 定义。`@proto.ui/compiler` 在 `0.4.0-alpha.0` 中已支持六个编译目标：Web Components、React、Vue 3、Vue 2.6、GPUI（Rust）与 Flutter（Dart），并正持续把官方原型库迁移到 0.4 authoring 写法；详见 [Compiler 指南](/zh-cn/build/compiler-guide/)。

旧的私有编译器已经退役（基线 [`67fd94f58372cf35fa929f24ef731416b5817e31`](https://github.com/Proto-UI/Proto-UI/tree/67fd94f58372cf35fa929f24ef731416b5817e31)），迁移方式见[退役与迁移说明](/zh-cn/build/compiler-guide/#已有编译器消费方如何迁移)。

## 目前正在建设什么？

Proto UI 当前主要围绕以下几个方向推进：

- 收敛组件原型的基础表达方式
- 建立原型、适配器与宿主之间清晰的翻译关系
- 通过契约测试验证不同实现之间的语义一致性
- 补充基础原型库、适配器参考实现与文档体系

## 目前已经到了什么程度？

Proto UI 已经具备一套成型中的原型表达方式，并且正在多个 Web Runtime 中持续验证其翻译与实现路径。

在当前阶段，Proto UI 更适合被理解为：

- 一套正在收敛中的组件交互协议
- 一个围绕原型与适配器展开的早期开源项目
- 一套强调语义一致性与可验证性的基础体系

## 目前还不应该把它当成什么？

在 v0 阶段，Proto UI 还不应被理解为：

- 一个已经完备的生产级 UI 框架
- 一个已经拥有成熟生态与丰富组件储备的现成方案
- 一个已经对所有宿主都准备充分的通用平台

如果你的目标是立即获得一套成熟、稳定、开箱即用的完整解决方案，那么 Proto UI 当前大概率还不适合直接承担这个角色。

## 哪些内容仍在变化中？

在当前阶段，Proto UI 仍有不少部分会继续调整，包括但不限于：

- 部分 API 的命名、组织方式与细节形态
- 适配器生态的覆盖范围与最佳实践
- 原型库的储备情况与示例完整度
- 面向使用者与贡献者的文档结构

这并不意味着 Proto UI 缺乏方向，而是意味着它仍处于基础能力的收敛阶段。

## 现在适合谁关注 Proto UI？

当前阶段的 Proto UI 更适合以下读者与参与者关注：

- 对组件抽象、交互协议或适配层设计感兴趣的开发者
- 希望参与早期原型库、适配器或文档建设的贡献者
- 愿意在语义、约束与实现边界仍在收敛时参与验证与讨论的人
