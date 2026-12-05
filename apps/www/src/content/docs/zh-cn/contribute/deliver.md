---
title: '交付一个改动'
description: '让一个聚焦的改动顺利完成实现、验证、审阅与发布。'
---

## 修改前

从当前 `main` 创建短期分支。检查受影响的 spec 实体、实现、测试、导出、CLI 和公开文档。

如果改动涉及新的语义身份、公共 API、Host Capability 或生命周期变化，请将尚未稳定的保证保持在 `draft`，并在涉及未决产品方向前先明确选择。

## 完成一个聚焦改动

在拥有对应行为的层补充测试，实现最小完整行为。当 spec 实体、测试、导出、Demo 和公开文档表达同一个改动时，在同一 PR 内保持同步。

先运行聚焦本地检查，再按影响范围补充类型、文档、打包或一致性检查，并在 PR 说明中列出运行过的命令。

提交使用 `git commit -s`（DCO）。外部 PR 需披露第三方来源和实质性 AI 辅助，说明改了什么、为什么改，并关联对应 Issue 或 spec 实体。

## 验收与回归

自动检查验证确定性行为、类型与构建产物，Review 检查范围、语义与架构边界。回归修复应从复现预期契约失败的测试开始。

仓库内部 PR 在本地检查、PR CI 与 DCO 通过后线性合入；外部 / fork PR 需经独立批准后合并。

## 发布

发布准备形成可审阅的仓库状态（manifest、BOM、release notes 与演练校验）。npm 发布、tag 创建与稳定生命周期激活由维护者在 `main` 上人工执行。

精确命令和提交要求见 [CONTRIBUTING.md](https://github.com/Proto-UI/Proto-UI/blob/main/CONTRIBUTING.md)。
