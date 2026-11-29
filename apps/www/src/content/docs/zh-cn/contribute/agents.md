---
title: '贡献者 Agent'
description: 'coding agent 如何基于 AGENTS.md 与聚焦的工程 skill 参与 Proto UI 开发。'
---

Proto UI 为 coding agent 提供简洁、以工程原则为核心的入口。Agent 从 [AGENTS.md](https://github.com/Proto-UI/Proto-UI/blob/main/AGENTS.md) 出发，按需读取 `.agents/skills/` 下对应的领域 skill。

Skill 统一使用英文编写以便不同模型共享一致的技术指令，而 Agent 会使用贡献者当前的语言交流。

## 核心工程原则

- **定义优先（Definition-first）：** 修改实现或文档前先核对 `spec/**` 中适用实体及其生命周期（`active`、`draft`、`deprecated`、`removed`）。
- **薄编译器（Thin compiler）：** 通过编译期 IR 将共享定义降级为目标宿主代码，不在编译器中按组件名特判或引入第二套框架运行时。
- **彻底删除旧逻辑：** 重构或淘汰旧路径时连根删净，不为迎合旧测试保留兼容垫片。
- **测行为而非锁哈希：** 测试与 CI 校验真实行为契约、类型与构建产物，不靠静态文件 SHA-256 白名单锁死源码。
- **直白沟通：** Commit 与 PR 说明直接交代改了什么、为什么改、跑了哪些命令，不堆砌防御性免责公文。

## PR 与审查流程

- **仓库内部 PR：** 跑通聚焦本地检查、轻量 PR CI 与原生 DCO（`git commit -s`）后即可线性合入 `main`；重型全仓测试由定时 Nightly 周期承担。
- **外部 / fork PR：** 合并前必须完成独立审查（`APPROVED`）、来源/许可证核查与 DCO。
- **人工决策边界：** 真正未决的产品方向，以及发布 npm、打 tag、变更权限/密钥/ruleset 或安全披露等特权不可逆操作，必须停下来由人确认。

查看 [Skill 目录](/zh-cn/contribute/skills/)了解七个工程 skill，查看 [Agent 自动化](/zh-cn/contribute/automation/)了解 CI 与自动化边界。
