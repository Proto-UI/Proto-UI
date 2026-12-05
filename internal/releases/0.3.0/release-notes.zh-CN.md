# Proto UI 0.3.0

> Draft release notes（发行说明草案）。本版本尚未发布。候选版本将全部 47 个公开 `@proto.ui/*` 包统一为 `0.3.0`，目标 npm 渠道为 `latest`。已发布的预发行版为 `next` 上的 `0.3.0-rc.2`。

## 0.3 的主要变化

- **搜索。** RC.1 为 Autocomplete 增加了结果分组和多行补全目标，为 Combobox 增加了多选标签，并为 Command 提供了受控的 `activeValue`。
- **菜单。** RC.1 为 Dropdown Menu、Menubar 和 Context Menu 增加了复选项、单选组和嵌套子菜单。RC.2 修复了 Menubar 一次按键重复进入子菜单的问题，并让菜单外的一次按下操作关闭整组菜单。
- **Web 无障碍。** 从 RC.2 起，目标 ID 变化时，`aria-labelledby` 等引用会同步更新。发生重入更新时，最新写入的关联仍然生效。稳定版候选还从 `@proto.ui/module-control-label` 的包入口导出了 `bindControlLabel` 和类型 `ControlLabelBinding`。
- **CLI 工作区。** `init` 将配置写入选定的工作区，重复运行会保留样式设置。`add` 能从子应用识别 Yarn 工作区，并在支持的 `node_modules` 布局下补装已声明但缺失的依赖。
- **发行校验。** 暂存阶段校验整套包，提升 dist-tag 前逐包对照 BOM 核验 tarball 完整性。RC.2 之后，离线检查 tarball 的 npm 子进程增加了超时限制，并修复了退出时可能卡住的问题。

## 包与规范范围

候选包集包括 Base、Shadcn、Brutalist 和 Lucide 四个原型家族，CLI，React、Vue 3、Vue 2.6 和 Web Component 适配器，以及相应的支撑包。文档网站提供这些家族的安装说明与预览。编译器、应用层、Duostrap 和 Liquid Glass 继续作为私有工作区包维护。[包清单](package-bom.json)

目录保留各实体经评审确定的生命周期。`0.3.0` 的 1,273 个草案实体均有处置记录。发行计划继续跟踪原生交互和辅助技术验收所需的证据。[生命周期处置](lifecycle-dispositions.json) · [0.3 发行计划](../../governance/release-0.3-plan.md)

## 发布状态

全部 47 个包身份均通过 npm 公开注册表就绪检查。稳定发布前仍须单独核验各包的私有 Trusted Publisher 配置，在已评审的候选提交上通过完整演练，并从 `main` 执行受保护的发布流程。

待 npm 包与 `latest` 标签、Git 标签、GitHub Release 和不可变快照均经核验后，版本实体才可从 `draft` 转为 `active`。[稳定版实体](../../../spec/versions/V-PROTO-UI-0012.yaml) · [已发布的 RC.2](../0.3.0-rc.2/release-notes.zh-CN.md)
