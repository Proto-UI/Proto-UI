---
title: '参考'
description: '按需查阅的内容：作者 API、Adapter 兼容性，以及别的问题该去哪里查。'
---

`Reference` 是文档站的查阅层：带着一个具体问题来，查到就走，不必顺读整章。

## 这里有什么

| 你想确认 | 去哪里 |
| --- | --- |
| 作者 API 有哪些入口，各自在哪个阶段可用 | [Prototype API](/zh-cn/reference/prototype-api/) |
| 某个官方 Adapter 已经审计了哪些 Module 与能力 | [兼容性](/zh-cn/reference/compatibility/) |

## 别的问题去哪里查

| 你想确认 | 去哪里 |
| --- | --- |
| 某个组件的 props、事件和用法 | [UI Libraries](/zh-cn/ui-libraries/base/) 里对应的组件页 |
| 一条行为到底怎样规定 | [Specifications](/zh-cn/specifications/introduction/)，以及仓库里的 [spec catalog](https://github.com/Proto-UI/Proto-UI/blob/main/spec/README.md) |
| 编译器支持哪些目标和命令 | [Compiler 指南](/zh-cn/build/compiler-guide/#现在走到哪) |
| 接一个宿主要回答哪些问题 | [Adapter 指南](/zh-cn/build/adapter-guide/) |
| 现在发布了什么，接下来做什么 | [项目状态](/zh-cn/project/status/)与[路线图](/zh-cn/project/roadmap/) |

## 怎样读一条参考

参考页是 spec 实体和源码的投影。两者不一致时，以适用的实体为准，页面是要修的那一方。

实体带着生命周期：`active` 是当前的保证，`draft` 是已经编目的方向。一个 API 已经可以调用，不代表它背后的实体已经是 `active`。
