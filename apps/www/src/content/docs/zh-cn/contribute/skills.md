---
title: 'Agent skill 目录'
description: '.agents/skills/ 下的七个面向工程领域的轻量 skill。'
---

Proto UI 将 Agent 工程指南精简为 `.agents/skills/` 下的七个轻量领域 skill，按需直接阅读即可，无需额外的路由脚本或 handoff schema。

| Skill | 适用范围 |
| --- | --- |
| `pui-spec` | 编写或修订 `spec/**` 实体（Contract、Prototype、Module、Adapter profile、Decision、Host Capability、Test、Version、Knowledge） |
| `pui-module` | 实现或重构 `packages/core`、`packages/runtime`、`packages/modules` 与 Host Capability |
| `pui-adapter` | 实现或更新 `packages/adapters/*` 与 `native/gpui` 宿主翻译层 |
| `pui-prototype` | 实现或维护 `packages/prototypes/*` 中的 Base 及设计语言家族原型、CLI 注册、样式预设与 Demo |
| `pui-test` | 编写与运行聚焦单测、conformance、浏览器回归与文档测试 |
| `pui-review` | 独立审查 PR diff 的语义一致性、架构边界、测试质量与 DCO/来源归属 |
| `pui-release-prep` | 准备与彩排全局精确版本发布、BOM 清单与 `V-*` 实体 |

仓库级工程原则与本地快速校验命令见 [AGENTS.md](https://github.com/Proto-UI/Proto-UI/blob/main/AGENTS.md)。
