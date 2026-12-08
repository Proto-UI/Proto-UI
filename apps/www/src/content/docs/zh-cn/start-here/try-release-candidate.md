---
title: '已归档：0.3.0-rc.1 候选版'
description: 'Proto UI 0.3.0-rc.1 历史预发布归档（已被 0.3.0 稳定版取代）'
---

**已归档指南：**Proto UI `0.3.0-rc.1` 是 0.3 线的历史预发布版本，现已被 npm `latest` 上的稳定版 [Proto UI 0.3.0](https://github.com/Proto-UI/Proto-UI/releases/tag/v0.3.0) 取代。当前稳定版安装步骤见[快速开始](/zh-cn/start-here/quick-start/)。

如需在已有 React 应用中复现历史 `0.3.0-rc.1` 候选版，可执行：

```sh
npx @proto.ui/cli@0.3.0-rc.1 --help
npx @proto.ui/cli@0.3.0-rc.1 init
npx @proto.ui/cli@0.3.0-rc.1 add react shadcn-button
```

CLI 会安装 `0.3.0-rc.1` 版本的 `@proto.ui/adapter-react` 和 `@proto.ui/prototypes-shadcn`。请保持应用中的 `@proto.ui/*` 依赖精确对齐到同一版本。

在应用入口导入一次生成的 `src/styles/proto-ui-style.css`，并从 `proto-ui/components/react` 导入 `ShadcnButton`。文件示例见[导入样式](/zh-cn/start-here/quick-start/#import-styles)和[导入组件](/zh-cn/start-here/quick-start/#add-component)。

在 Vue 3 或 Web Components 应用中，将添加命令里的 `react` 换成 `vue` 或 `wc`。Vue 2.6 应用使用 `vue2`，组件从生成的 `proto-ui/components/vue2` 入口导入。

[历史发行说明与产物](https://github.com/Proto-UI/Proto-UI/releases/tag/v0.3.0-rc.1)
