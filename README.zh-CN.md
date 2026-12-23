# Proto UI

**Proto UI 是一份与框架无关的组件交互协议，也是一套把同一个原型投射到不同宿主的工具链。**

Proto UI 的“原型（Prototype）”描述组件的身份与交互语义，Adapter 再把这份协议翻译为 React、Vue、Web Components，以及未来更多平台中的具体组件。目标是让交互逻辑变得明确、可测试、可复用，并能跨生态迁移。

中文 | [English](README.md)

> **当前状态：** Proto UI 是一个 v0 项目，当前处于 **`0.4.0-alpha.0`** 开发线（见 [V-PROTO-UI-0016](spec/versions/V-PROTO-UI-0016.yaml)；前一个稳定版快照为 `0.3.0`，见 [V-PROTO-UI-0012](spec/versions/V-PROTO-UI-0012.yaml)）。0.4 API 与编译器目标仍在持续演进；用于生产环境前，请先评估当前边界。

## 核心思路

组件实现在不同框架中会发生变化，但它所表达的交互主体应当保持可识别。Proto UI 将这两个层次拆开：

```text
Prototype protocol -> Adapter -> Host component instance
```

Prototype 负责可移植行为和语义身份，Adapter 负责将它翻译到具体宿主。应用仍然使用原生框架的方式组合和消费最终组件。

因此，Proto UI 并不是要再发明一个应用框架，而是希望与现有技术栈协作。

[0.4 编译器](internal/compiler/README.md)支持将共享 0.4 原型直接编译为目标代码：

```text
Prototype protocol -> Compiler -> Host component code
```

Web 目标既可以通过 `@proto.ui/cli@0.3.0` 生成 Adapter 封装，也可通过 `@proto.ui/compiler` 静态编译；GPUI（Rust）与 Flutter（Dart）则直接由 `@proto.ui/compiler` 从 `.proto.ts` 编译为原生源码。

## 快速上手

下方可执行 CLI 命令使用 npm 已发布的 `0.3.0` 版本，并按精确版本安装匹配的 `0.3.0` Adapter 与 Prototype package（下文源码与编译器示例对应 `0.4.0-alpha.0` 工作区预发布线）。

```sh
npx @proto.ui/cli@0.3.0 --help
npx @proto.ui/cli@0.3.0 init
npx @proto.ui/cli@0.3.0 add react shadcn-button
```

如需在工作区中直接编译到原生目标（GPUI / Flutter）：

```sh
node packages/compiler/src/cli-entry.mjs compile packages/prototypes/shadcn/src/button/button.proto.ts --target gpui --name ShadcnButton --out shadcn_button.rs
node packages/compiler/src/cli-entry.mjs compile packages/prototypes/shadcn/src/button/button.proto.ts --target flutter --name ShadcnButton --out shadcn_button.dart
```

请在已有应用项目中执行 `init` 和 `add`。CLI 会创建本地 `proto-ui/` workspace，安装版本完全一致的官方 package，生成样式预设和宿主专用的 component facade。

完整的生成路径、样式引入、带类型组件使用、多宿主方式和当前限制见[快速开始](https://proto-ui.com/zh-cn/start-here/quick-start/)。前一个稳定版的包范围见 [0.3.0 发行说明](internal/releases/0.3.0/release-notes.zh-CN.md)。

## 已发布的稳定版基线

- 面向 **React**、**Vue** 和 **Web Components** 的官方 Adapter。
- 用于表达可复用交互协议的 Base prototype library。
- 在 Base 协议之上叠加设计语言表面的 Shadcn 衍生 prototype library。
- 拥有自身设计语言投影和已记录发行范围的 [Brutalist prototype library](packages/prototypes/brutalist/README.md)。
- 支持按图标路径引入的 Lucide 衍生 icon prototype library。
- 用于初始化、精确版本安装、样式生成和宿主组件 facade 的 CLI。
- 经过机器校验的 spec catalog，将 Knowledge、Decision、Contract、Prototype、Module、Host Capability、conformance case 与可执行测试路径连接起来。

## 当前边界

- v0 API、生成结构与协议细节仍可能在后续版本中继续演进。
- 当前 CLI 会安装官方 Prototype package 并生成本地 component facade；暂时还不会把 styled prototype 源码写入应用项目供直接编辑。
- Shadcn 兼容是明确目标，但尚不完整；当前模型有意不提供 Radix 风格的 `asChild`。
- 稳定版 Adapter 架构带有 Runtime。编译器重建属于 0.4 scope，不作为 0.3 交付的新增阻塞项。
- 文档、真实项目试用证据、SSR 覆盖、可访问性验证和 bundle 分析仍在补充。
- 当前大部分 catalog 实体仍为 `draft`；进入 catalog 不等于已经成为稳定公共保证。

Proto UI 当前更适合实验、可控接入、组件系统研究，以及能够评估 v0 兼容性边界的团队。

## 项目真理之源与文档

Proto UI 以 [`spec/**`](spec/) 下的版本化实体作为机器治理的真理之源。实体生命周期必须参与判断：`active` 表示当前稳定保证，`draft` 表示已经编目但仍在推进中的定义。

旧的 [`internal/contracts/**`](internal/contracts/) 文档正在由对应 spec 实体逐步承接。它们仍可用于解释和补充尚未完全编目的领域，但不能覆盖适用的 spec 实体。短期方向和日常工程历史放在 [`internal/records/**`](internal/records/)，并且始终是非规范记录。

面向贡献者与 Agent 的入口：

- [Agent 仓库指引](AGENTS.md)
- [Spec catalog 指引](spec/README.md)
- 自动生成的项目理解：运行 `corepack pnpm@10.32.1 spec:docs:agent`，再按 [AGENTS.md](AGENTS.md) 说明阅读被 Git 忽略的本地文件
- [贡献指南](CONTRIBUTING.md)
- [文档治理与职责](internal/governance/documentation-policy.md)
- [发布准备入口](RELEASE_CHECKLIST.md)

## 仓库导航

- [`spec/`](spec/)：机器治理的项目实体。
- [`packages/spec/`](packages/spec/)：schema、校验、快照与关系图工具。
- [`packages/core/`](packages/core/)：核心协议语法与基础原语。
- [`packages/runtime/`](packages/runtime/)：Adapter 阶段的 runtime 与编排。
- [`packages/modules/`](packages/modules/)：可复用语义 Module。
- [`packages/adapters/`](packages/adapters/)：React、Vue 3、Vue 2、Web Component 及共享 Adapter 实现。
- [`packages/prototypes/`](packages/prototypes/)：Base、Shadcn、Brutalist 与 Lucide library，以及单独标记的实验家族。
- [`packages/compiler/`](packages/compiler/README.md)：0.4 源码编译器前端、IR 与目标后端；设计说明见 [`internal/compiler/`](internal/compiler/README.md)。
- [`packages/app/`](internal/app/README.md)：`pui` 应用层工具链，负责多目标构建、watch 与项目脚手架。
- [`packages/cli/`](packages/cli/)：项目初始化、facade 生成与样式工具。
- [`apps/www/`](apps/www/)：公开文档与 Demo。
- [`apps/workspace/`](apps/workspace/)：内部 spec workspace UI。
- [`internal/governance/`](internal/governance/)：发布与 package 治理。
- [`internal/releases/`](internal/releases/)：release note、BOM 与发行证据。

## 本地开发

请使用当前 CI 基线 Node.js 24，并通过 Corepack 使用 `package.json` 中声明的 pnpm 版本；该版本已与 lockfile 和 CI 对齐。

```sh
corepack pnpm@10.32.1 install --frozen-lockfile
corepack pnpm@10.32.1 docs:dev
```

常用仓库检查：

```sh
corepack pnpm@10.32.1 check:types
corepack pnpm@10.32.1 test
```

## 近期方向

仓库开发遵循 [0.3 交付计划](internal/governance/release-0.3-plan.md)和[保留原始来源的交付清单](internal/governance/release-0.3-list.md)。承诺家族为 Base、Shadcn、Brutalist 与 Lucide，以及交付它们所需的官网、CLI 和共享实现。其他家族保持 WIP / Experimental；日期、依赖和验收边界以该计划为准。

稳定版 `0.3.0` 已在 [active `V-PROTO-UI-0012`](spec/versions/V-PROTO-UI-0012.yaml) 下发布，全部 47 个公开包已上线 npm `latest`。编译器重建与原生宿主开发在各自记录的 0.4 范围和证据边界下继续推进。

[`internal/records/**`](internal/records/) 下的相关日期记录解释工程历史与未完成工作。发行承诺来自受治理的计划，稳定保证来自适用的 spec 实体与发布证据。

## 谁可能会感兴趣

- 组件库与设计系统作者
- 关注交互质量的前端工程师
- HCI 从业者和研究人员
- Adapter、Compiler 与跨平台工具作者
- 希望探索基础 UI 架构的贡献者

## 贡献与讨论

- **官网：** [proto-ui.com](https://proto-ui.com)
- **GitHub Issues：** [Proto-UI/Proto-UI](https://github.com/Proto-UI/Proto-UI/issues)
- **贡献指南：** [CONTRIBUTING.md](CONTRIBUTING.md)
- **Discord：** [加入社区](https://discord.gg/MrWQd7h34R)
- **X：** [@Proto_UI](https://x.com/Proto_UI)
- **Bluesky：** [@proto-ui.com](https://bsky.app/profile/proto-ui.com)
- **邮箱：** guangliang2018@foxmail.com

欢迎参与协议、测试、Adapter、Prototype library、文档和消费证据建设。使用 coding agent 参与开发时请从 [AGENTS.md](AGENTS.md) 开始。

## License

MIT
