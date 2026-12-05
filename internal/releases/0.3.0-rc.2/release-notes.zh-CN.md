# Proto UI 0.3.0-rc.2

全部 47 个公开 `@proto.ui/*` 包已在 npm `next` dist-tag 下以精确版本 `0.3.0-rc.2` 发布（`2026-12-05T14:57:47Z`，Git 标签 `v0.3.0-rc.2`，提交 `5150f6d869ba36884d98e4eaaac60cee7b5bd605`）。

## 自 RC.1 以来的变化

- **CLI 工作区。** `init` 将配置写入选定的工作区，再次运行时保留样式设置。`add` 可以从子应用识别 Yarn 工作区，在支持的 `node_modules` 布局下恢复已声明但缺失的包。
- **Base 菜单。** 在 Menubar 中，每次按键只触发一次子菜单进入操作。子菜单展开时，点击菜单外部会同时关闭子菜单和父菜单。原生 Chromium 测试覆盖按 Escape 将焦点还给子菜单触发项，以及 Dropdown Menu 的受控单选行为。
- **Web 无障碍。** 关系目标的 ID 改变时，无障碍模块会刷新直接引用。更新期间发生重入时，会保留较新的写入。`aria-labelledby` 等引用因此能跟随目标变化。
- **发行校验。** 暂存流程在发布前校验全套包。推进 dist-tag 前，发布工具按发行 BOM 逐一核对 tarball 的完整性。

## 包范围

公开范围包括 CLI、四套 Web 适配器、Base、Shadcn、Brutalist、Lucide 及其支撑包。编译器、应用层、Duostrap 和 Liquid Glass 仍为私有工作区包。[包清单](package-bom.json) · [生命周期处置](lifecycle-dispositions.json)

## 安装

```sh
npx @proto.ui/cli@0.3.0-rc.2 init
npx @proto.ui/cli@0.3.0-rc.2 add react shadcn-button
```
