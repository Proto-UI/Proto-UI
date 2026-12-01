---
title: '试用 0.3.0-rc.1 候选版'
description: '在已有应用中安装精确版本的 Proto UI 0.3.0-rc.1'
---

Proto UI `0.3.0-rc.1` 已发布到 npm `next`。使用下方锁定版本的 CLI 命令即可复现这个候选版。通过 npm `latest` 安装稳定版的步骤见[快速开始](/zh-cn/start-here/quick-start/)。

在已安装 `react` 和 `react-dom` 的 React 应用根目录执行：

```sh
npx @proto.ui/cli@0.3.0-rc.1 --help
npx @proto.ui/cli@0.3.0-rc.1 init
npx @proto.ui/cli@0.3.0-rc.1 add react shadcn-button
```

CLI 会安装 `0.3.0-rc.1` 版本的 `@proto.ui/adapter-react` 和 `@proto.ui/prototypes-shadcn`。试用期间请保持应用中的 `@proto.ui/*` 依赖版本一致。

在应用入口导入一次生成的 `src/styles/proto-ui-style.css`，并从 `proto-ui/components/react` 导入 `ShadcnButton`。文件示例见[导入样式](/zh-cn/start-here/quick-start/#import-styles)和[导入组件](/zh-cn/start-here/quick-start/#add-component)。

在 Vue 3 或 Web Components 应用中，将添加命令里的 `react` 换成 `vue` 或 `wc`。Vue 2.6 应用使用 `vue2`，组件从生成的 `proto-ui/components/vue2` 入口导入。

[发行说明与产物](https://github.com/Proto-UI/Proto-UI/releases/tag/v0.3.0-rc.1)
