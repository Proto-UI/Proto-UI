# Proto UI

[English](README.md) | 中文

## 介绍

Proto UI 是一套与框架无关的组件原型模型、源码编译器与运行时适配器（Adapter）集合，用于把同一份交互定义投射到不同的宿主生态中。

_原型（Prototype）_ 声明组件的语义身份、属性（props）、状态、事件与视图规则。目前存在两条执行路径：

```text
Prototype -> Runtime Adapter -> Host component instance
Prototype -> Compiler -> Native host source
```

Proto UI 与你现有的技术栈协作，而不是再发明一个应用框架。当前有两条不可混淆的发行线：

- **0.3 运行时 / Adapter 线（稳定版）：** 已通过 npm `latest` 发布 `0.3.0`（见 [V-PROTO-UI-0012](spec/versions/V-PROTO-UI-0012.yaml)）。47 个公开的 `@proto.ui` package 共享这一精确版本，通过运行时 Adapter 在 React、Vue 3、Vue 2.6 与 Web Components 上运行原型。
- **0.4 编译器线（alpha / 草案）：** 尚未发布到 npm 的工作区开发线（工作区 `package.json` 与根目录 `VERSION` 文件中的清单版本为 `0.4.0-alpha.0`）。其编译器前端为 `partial` 且 `analysisComplete: false`，契约与宿主 ABI 仍在演进。

编译器目标层级以 `packages/compiler/src/index.ts` 中的 `COMPILER_STATUS` 为准（可通过 [CLI 示例](#cli-示例) 中的 `--status` 查看）：

| 编译器目标 | 宿主语言 | `COMPILER_STATUS.targets` 层级 | 当前含义 |
| --- | --- | --- | --- |
| `react` | TypeScript（`.ts`） | `partial`（官方目标，锁定 ABI） | 六个官方编译器目标之一。 |
| `vue3` | TypeScript（`.ts`） | `partial`（官方目标，锁定 ABI） | Vue 3 组合式 API 输出；官方目标。 |
| `vue2` | TypeScript（`.ts`） | `partial`（官方目标，锁定 ABI） | Vue 2.6 选项式 API 输出；官方目标。 |
| `web-components` | TypeScript（`.ts`） | `partial`（官方目标，锁定 ABI） | Custom Elements v1 输出；官方目标。 |
| `gpui` | Rust（`.rs`） | `partial`（官方目标，锁定 ABI） | 具有锁定宿主 ABI 的官方编译器目标，但不属于 0.3 运行时承诺范围。 |
| `flutter` | Dart（`.dart`） | `probe`（官方目标，验收前阶段） | 维护者裁定确定的第六个官方目标；`probe` 是验收前阶段标签而非实验层级。尚未通过验收；缺失能力会失败关闭。 |

`partial` 表示该目标属于官方层级且公开宿主 ABI 已锁定，而超出当前部分实现范围的功能切片会以诊断拒绝，直到实现补全。根据维护者裁定（2026-12-22 制定、2026-12-24 细化），`PROTO_TARGETS` 中全部六个目标均为官方目标：Flutter 是第六个官方目标，`probe` 是其验收前阶段标签（不计入已通过验收），而 Qt/C++（`qt-cpp`）是位于 `PROTO_TARGETS` 之外的非正式扩展探针。关于已发布的 0.3 运行时界面与开发中的 0.4 编译器界面之间的受治理边界，请阅读 [产品边界说明](docs/product-boundaries.md)。协议语义与规范实体位于 [spec 目录](spec/README.md)：`active` 表示当前稳定保证，`draft` 表示仍在推进中的工作。

## 30 秒安装

根目录 `package.json` `engines` 要求：**Node.js `24.x`** 与 **pnpm `>=10.32.1 <11`**（通过 Corepack 提供根 `packageManager` 声明的 `pnpm@10.32.1`）。

下方可运行的 npm CLI 命令使用 npm 已发布的 `0.3.0` 版本包。请在已有应用中安装版本完全匹配的 `0.3.0` Adapter 与 prototype package（以下命令中的每个 `@proto.ui` package 均为 `private: false`，且包含在 `0.3.0` 发行 BOM 中）：

```sh
# React（peer 依赖：react >=18.2.0 <20）
pnpm add @proto.ui/adapter-react@0.3.0 @proto.ui/prototypes-shadcn@0.3.0 react react-dom

# Vue 3（peer 依赖：vue >=3.4.0 <4）
pnpm add @proto.ui/adapter-vue@0.3.0 @proto.ui/prototypes-shadcn@0.3.0 vue

# Vue 2.6（peer 依赖：vue >=2.6.0 <2.7）
pnpm add @proto.ui/adapter-vue2@0.3.0 @proto.ui/prototypes-shadcn@0.3.0 vue@2.6.14

# Web Components（原生 Custom Elements v1，无框架 peer 依赖）
pnpm add @proto.ui/adapter-web-component@0.3.0 @proto.ui/prototypes-shadcn@0.3.0
```

如果使用 npm 而非 pnpm，请将相同的 package 名称与精确的 `0.3.0` 版本传给 `npm install`（例如 `npm install @proto.ui/adapter-react@0.3.0 @proto.ui/prototypes-shadcn@0.3.0 react react-dom`）。来自 npm 的所有 `@proto.ui` package 应保持同一精确版本 `0.3.0`。

如需项目脚手架、样式预设与组件 facade 生成，请在已有应用目录中运行已发布的 `@proto.ui/cli`（`proto-ui` 可执行文件）：

```sh
npx @proto.ui/cli@0.3.0 init
npx @proto.ui/cli@0.3.0 add react shadcn-button
```

`add` 的宿主参数接受 `react`、`vue`、`vue2` 或 `wc`（例如 `npx @proto.ui/cli@0.3.0 add wc shadcn-button`）。生成的宿主入口位于 `proto-ui/components/`，样式位于 `src/styles/`。完整的脚手架用法见官网[快速开始](https://proto-ui.com/zh-cn/start-here/quick-start/)。

以下 package **未**在 npm 发布：

- `@proto.ui/compiler` 在清单中标记为 `private: true`，且没有 `version` 或 `bin` 字段；其导出指向 TypeScript `./src/*.ts` 源码，因此需要在仓库检出中运行。
- `@proto.ui/adapter-gpui-peer`、`@proto.ui/prototypes-duostrap` 与 `@proto.ui/prototypes-liquid-glass` 同样是 `private: true` 的私有或草案 package。

如需在本地工作区源码上运行本 README 中的示例与编译器命令，请在仓库根目录安装工作区依赖（Node.js `24.x`）：

```sh
corepack pnpm@10.32.1 install --frozen-lockfile
```

## React 示例

下面的示例使用 `@proto.ui/adapter-react` 直接适配 Shadcn Button 原型，与 CLI 生成 `proto-ui/components/react` facade 时使用的 Adapter 模式一致。在已通过 CLI 脚手架初始化的应用中，也可以直接从 `proto-ui/components/react` 导入生成的 `ShadcnButton` facade。

```tsx
import * as React from 'react';
import { createPortal } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { createReactAdapter } from '@proto.ui/adapter-react';
import { shadcnButton } from '@proto.ui/prototypes-shadcn/button';

const adapt = createReactAdapter({ ...React, createPortal });
export const ShadcnButton = adapt(shadcnButton);

export function App() {
  return (
    <ShadcnButton variant="outline" onClick={() => console.log('button pressed')}>
      Proto UI
    </ShadcnButton>
  );
}

const host = document.getElementById('root');
if (host) {
  createRoot(host).render(<App />);
}
```

说明：

- `createReactAdapter` 接收 React 运行时对象以及来自 `react-dom` 的 `createPortal`（与 `packages/cli` 中的 facade 发射逻辑一致）。
- 组件输入遵循 `ShadcnButtonProps`（`variant`、`size`、`disabled`、`styleProfile` 等），暴露的信号映射为 `onClick` 等回调属性；`children` 与 `className` 属于 Adapter 宿主属性，而不是通用的 HTML 属性透传。
- 在本仓库检出中，根目录 `tsconfig.json` 的 `paths` 会把 `@proto.ui/*` 导入解析到本地 `packages/*/src` 源码以进行类型检查；npm 上发布的 `0.3.0` package 自带构建后的 `dist` 入口供运行时消费。

## Vue 示例

在 Vue 3 中，`createVueAdapter` 接收 Vue 命名空间对象。下面的片段使用纯 TypeScript（`defineComponent` 与 `h`），无需 SFC 构建步骤即可书写；在 `.vue` 单文件组件中，你可以在 `<script setup lang="ts">` 里导入同一个 `ShadcnButton` 绑定。

```ts
import * as Vue from 'vue';
import { createApp, defineComponent, h } from 'vue';
import { createVueAdapter } from '@proto.ui/adapter-vue';
import { shadcnButton } from '@proto.ui/prototypes-shadcn/button';

const adapt = createVueAdapter(Vue);
export const ShadcnButton = adapt(shadcnButton);

export const App = defineComponent({
  name: 'DemoApp',
  setup() {
    return () =>
      h(
        ShadcnButton,
        {
          variant: 'outline',
          onClick: () => console.log('button pressed'),
        },
        { default: () => 'Proto UI' }
      );
  },
});

const host = document.getElementById('app');
if (host) {
  createApp(App).mount(host);
}
```

说明：

- `@proto.ui/adapter-vue` 面向 Vue 3（`vue` peer 版本范围 `>=3.4.0 <4`）。对于 Vue 2.6，请使用 `@proto.ui/adapter-vue2`（`createVue2Adapter`，`vue` peer 版本范围 `>=2.6.0 <2.7`），它同样是正式发布的 Adapter，也是官方编译器目标（`vue2`）。
- 执行 `npx @proto.ui/cli@0.3.0 add vue shadcn-button` 后，CLI 会写入现成的 Vue facade，可直接在 SFC 中导入 `ShadcnButton`。

## Web Components 示例

`AdaptToWebComponent` 会把一个原型转换为自定义元素类，并默认注册其标签名（`register: true`、`registerAs`）。标签名必须是合法的 kebab-case。

```ts
import { AdaptToWebComponent } from '@proto.ui/adapter-web-component';
import { shadcnButton } from '@proto.ui/prototypes-shadcn/button';

export const ShadcnButtonElement = AdaptToWebComponent(shadcnButton, {
  registerAs: 'proto-ui-shadcn-button',
});

const button = document.createElement('proto-ui-shadcn-button');
button.textContent = 'Proto UI';
document.body.append(button);
```

只需导入该模块一次（副作用即注册 `<proto-ui-shadcn-button>`），也可以直接在 HTML 中使用该元素：

```html
<proto-ui-shadcn-button variant="outline">Proto UI</proto-ui-shadcn-button>
```

说明：

- Web Components Adapter 没有框架 peer 依赖；它继承原生 `HTMLElement` 并派发 `CustomEvent` 信号。
- 如果希望使用 CLI 脚手架项目，`npx @proto.ui/cli@0.3.0 add wc shadcn-button` 会写入 `proto-ui/components/wc` 入口，注册宿主标签并导出对应的元素类。

## CLI 示例

`@proto.ui/compiler` 没有发布 npm 可执行二进制（`private: true`，`packages/compiler/package.json` 中没有 `bin` 字段），但其仓库 CLI 入口 [packages/compiler/src/cli-entry.mjs](packages/compiler/src/cli-entry.mjs) 可以直接用 Node.js 24 运行。其用法横幅中名称为 `proto-compiler`，子命令包括 `compile`、`lint`、`--status` 与 `--help`。

下面的自包含脚本在仓库检出中执行（先运行 `corepack pnpm@10.32.1 install`）。传入 `--import tsx` 后，编译器通过根目录 `tsconfig.json` 的 `paths` 解析工作区 `@proto.ui/*` 源码，无需预先构建各 package 的 `dist` 目录。所有生成产物都会写入当前目录下的 `dist/`：

```sh
cat > button.proto.ts <<'EOF'
import { definePrototype, tw } from '@proto.ui/core/authoring';

export default definePrototype({
  name: 'demo-button',
  setup(def) {
    const props = def.props.define({
      label: { type: 'string', default: 'Press' },
      disabled: { type: 'boolean', default: false },
    });
    return (r) => r.el('button', { style: tw('px-3 py-1') }, [r.get(props.label)]);
  },
});
EOF
mkdir -p dist
node --import tsx packages/compiler/src/cli-entry.mjs --status
node --import tsx packages/compiler/src/cli-entry.mjs compile button.proto.ts --target react --name DemoButton --out dist/DemoButton.react.ts
node --import tsx packages/compiler/src/cli-entry.mjs compile button.proto.ts --target web-components --name DemoButton --out dist/DemoButton.wc.ts
node --import tsx packages/compiler/src/cli-entry.mjs compile button.proto.ts --target gpui --name DemoButton --out dist/DemoButton.rs
# 第六个官方目标的验收前阶段（`probe` 阶段标签，非实验层级）：
node --import tsx packages/compiler/src/cli-entry.mjs compile button.proto.ts --target flutter --name DemoButton --out dist/DemoButton.dart
```

说明：

- `--status` 以 JSON 输出 `COMPILER_STATUS`。`compile <file> --target <target>` 在未指定 `--out` 时写入标准输出，指定 `--out` 时先暂存再原子替换目标文件。`--out` 的父目录必须已存在（因此先执行 `mkdir -p dist`）。
- 退出码含义：`0` 表示成功，`1` 表示源码或 IR 无效，`2` 表示缺少后端支持或存在未绑定 extern，`64` 表示 CLI 用法或项目配置错误。
- 在构建好公开工作区依赖 package 之后，也可以直接运行不带 `--import tsx` 的 `node packages/compiler/src/cli-entry.mjs ...`，与 [packages/compiler/README.md](packages/compiler/README.md) 和[产品边界说明](docs/product-boundaries.md)一致。
- 已发布到 npm 的脚手架命令（`init`、`add`）请使用安装章节中的 `@proto.ui/cli@0.3.0`。仓库中还有一个私有应用层 CLI `pui`（`@proto.ui/app`），用于多目标清单构建，同样未发布到 npm。

## 已支持

以下状态标签依据实际清单与 0.3 发行 BOM；规范性的边界规则见[产品边界说明](docs/product-boundaries.md)。

### 原型库

| 库 | Package | 清单 / npm 状态 | 说明 |
| --- | --- | --- | --- |
| Base | `@proto.ui/prototypes-base` | `private: false`；已发布 `0.3.0` | 核心可复用交互协议；0.3 承诺家族。[Package README](packages/prototypes/base/README.md) |
| Shadcn | `@proto.ui/prototypes-shadcn` | `private: false`；已发布 `0.3.0` | 在 Base 之上的 Shadcn 衍生设计语言层；0.3 承诺家族。[Package README](packages/prototypes/shadcn/README.md) |
| Brutalist | `@proto.ui/prototypes-brutalist` | `private: false`；已发布 `0.3.0` | 新粗野主义（Neo-Brutalist）设计语言投射；0.3 承诺家族。[Package README](packages/prototypes/brutalist/README.md) |
| Lucide | `@proto.ui/prototypes-lucide` | `private: false`；已发布 `0.3.0` | 基于 Lucide 的图标原型，支持按图标路径引入；0.3 承诺家族。[Package README](packages/prototypes/lucide/README.md) |
| Duostrap | `@proto.ui/prototypes-duostrap` | `private: true`；未发布 | 0.3 承诺范围之外的拟物风格草案原型源码。[Package README](packages/prototypes/duostrap/README.md) |
| Liquid Glass | `@proto.ui/prototypes-liquid-glass` | `private: true`；未发布 | 0.3 承诺范围之外的材质草案原型源码。[Package README](packages/prototypes/liquid-glass/README.md) |

### 宿主、Adapter 与工具

- **已发布的运行时 Adapter（`0.3.0`）：** React（`@proto.ui/adapter-react`）、Vue 3（`@proto.ui/adapter-vue`）、Vue 2.6（`@proto.ui/adapter-vue2`）与 Web Components（`@proto.ui/adapter-web-component`）。这四者在运行时线与 0.4 编译器目标列表（`react`、`vue3`、`vue2`、`web-components`）中均为官方支持。
- **已发布的 CLI（`0.3.0`）：** `@proto.ui/cli`（`proto-ui` 可执行文件），提供 `init`、`add`、样式预设与宿主 facade 生成。其工作区清单携带未发布的草案线版本，而 npm `latest` 提供 `0.3.0`。
- **0.4 编译器（私有）：** 六个官方目标包括 `react`、`vue3`、`vue2`、`web-components`、`gpui`（均为 `partial` 层级）以及处于验收前阶段（`probe` 阶段标签，非实验层级）的 `flutter`。尽管 `@proto.ui/adapter-gpui-peer` 为 `private: true` 且不在 0.3 运行时承诺内，GPUI 仍拥有锁定的编译器宿主 ABI（`gpui` 目标）。
- **共享基础设施：** `@proto.ui/core`、`@proto.ui/runtime`、`@proto.ui/types`、`@proto.ui/hooks`、`@proto.ui/adapter-base` 以及 `packages/modules/` 下的语义模块为运行时 Adapter 提供支撑。

## 限制

- **两条发行线不可混用：** npm `latest` 是 `0.3.0`；工作区的 `0.4` 编译器 package 属于未发布的草案 / alpha 开发线。`@proto.ui/compiler` 为私有 package，清单中无版本号，导出的是 TypeScript 源码而非构建后的 `dist` 文件，因此目前不支持从 npm 独立安装编译器。
- **语言与目标覆盖均为部分实现：** `COMPILER_STATUS.implementation` 为 `partial`，`frontend.analysisComplete` 为 `false`。六个官方编译器目标中五个为 `partial`、第六个（`flutter`）处于验收前阶段（`probe` 阶段标签）：超出已实现表面的切片会带定位诊断地失败关闭（`backend-missing` / `host-lowering` / `source-invalid`）。旧编译器发射器已退役（`legacyImplementation: 'retired'`），不会静默回退到旧发射器。
- **GPUI 构建工具链与代码生成分离：** 生成 `.rs` 只需要 Node；编译这些 Rust 代码则需要 Rust 工具链与 GPUI crate（Rust edition 2021、`gpui` crate，见[编译器版本兼容与迁移](packages/compiler/docs/compatibility-and-migration.md)中的工具链矩阵）。GPUI 不属于已发布的 0.3 Web Adapter 承诺范围。
- **验收前与扩展探针均不等于已通过验收：** `flutter`（`--target flutter`）是处于验收前（`probe`）阶段的第六个官方目标，Qt Widgets C++（`qt-cpp`）则是位于 `PROTO_TARGETS` 之外的非正式扩展探针。验收前与扩展探针产物均不计入已通过验收，缺失能力会给出诊断而非近似实现。
- **未构建工作区的 `dist` 导出：** 大多数运行时与原型 package 的 `exports` 指向 `./dist/*.js`（以及 `.d.ts` 类型），在全新检出中未构建 package 之前这些文件并不存在。对源码进行类型检查可通过根目录 `tsconfig.json` 的 `paths` 完成；运行 npm 消费方则使用自带构建后 `dist` 文件的 `0.3.0` package。
- **CLI facade 模式：** `@proto.ui/cli` 的 `init`/`add` 会安装官方原型 package 并写入本地组件 facade 与样式预设；它不会把带样式的原型源码写入你的应用供直接编辑，`proto-ui/` 下的生成文件由 CLI 管理。Shadcn 兼容是明确目标但尚不完整，模型有意不提供 Radix 风格的 `asChild`。
- **证据仍在扩充：** SSR 覆盖、真实项目试用证据、可访问性验证与包体积分析仍在补充中，spec 目录中的大多数实体仍为 `draft` 而非 `active`。

## Package 导航

下表由 `scripts/docs/generate-readme-package-table.mjs` 根据工作区 `package.json` 清单生成（通过 [pnpm-workspace.yaml](pnpm-workspace.yaml) 枚举）；请勿手工修改标记之间的数量或表格行。状态列的 `public` 与 `private` 严格来自各清单的 `private` 字段；版本列中的 `—` 表示 `package.json` 未声明 `version` 字段。表中的版本号均为工作区清单版本而非 npm `latest` 标签（`apps-www` 是文档网站应用，不是发布到 npm 的库）。按职责划分的目录地图见 [packages/README.md](packages/README.md)。

<!-- BEGIN GENERATED PACKAGE TABLE -->

工作区 package 总数：**62**（枚举自 [pnpm-workspace.yaml](pnpm-workspace.yaml)；运行 `node scripts/docs/generate-readme-package-table.mjs` 重新生成）。

| Package | 版本 | 简介 | 状态 |
| --- | --- | --- | --- |
| [`@proto.ui/adapter-base`](packages/adapters/base) | `0.4.0-alpha.0` | Base package for building Proto UI adapters. | public |
| [`@proto.ui/adapter-gpui-peer`](packages/adapters/gpui-peer) | — | Private TypeScript runtime peer for the GPUI host Adapter direction: runs RuntimeSession semantics and speaks the host protocol. | private |
| [`@proto.ui/adapter-react`](packages/adapters/react) | `0.4.0-alpha.0` | Translates Proto UI prototypes into React component functions for Proto UI adapters. | public |
| [`@proto.ui/adapter-vue`](packages/adapters/vue) | `0.4.0-alpha.0` | Translates Proto UI prototypes into Vue component functions for Proto UI adapters. | public |
| [`@proto.ui/adapter-vue2`](packages/adapters/vue2) | `0.4.0-alpha.0` | Vue 2.6 component options for official Web Adapters. | public |
| [`@proto.ui/adapter-web-component`](packages/adapters/web-component) | `0.4.0-alpha.0` | Translates Proto UI prototypes into Web Components component functions for Proto UI adapters. | public |
| [`@proto.ui/app`](packages/app) | — | Proto UI application layer: one manifest, build and watch for every compiler target. | private |
| [`@proto.ui/cli`](packages/cli) | `0.4.0-alpha.0` | Proto UI command line tooling for initialization, component facade generation, and style presets. | public |
| [`@proto.ui/compiler`](packages/compiler) | — | Proto language compiler and typed native-source targets. | private |
| [`@proto.ui/compositions-chatui`](packages/compositions/chatui) | — | Private structural compositions for Agent Harness ChatUI dogfood. | private |
| [`@proto.ui/core`](packages/core) | `0.4.0-alpha.0` | Proto UI core syntax and protocol primitives. | public |
| [`@proto.ui/hooks`](packages/hooks) | `0.4.0-alpha.0` | Proto UI built-in author-facing hooks powered by the runtime bridge. | public |
| [`@proto.ui/host-protocol`](packages/host-protocol) | — | Data-only protocol model types for the GPUI host direction (private). | private |
| [`@proto.ui/module-a11y`](packages/modules/a11y) | `0.4.0-alpha.0` | Proto UI module that records accessibility semantic object IR. | public |
| [`@proto.ui/module-anatomy`](packages/modules/anatomy) | `0.4.0-alpha.0` | Proto UI module that provides anatomy capability for adapters. | public |
| [`@proto.ui/module-as-trigger`](packages/modules/as-trigger) | `0.4.0-alpha.0` | Proto UI module that provides as-trigger capability for adapters. | public |
| [`@proto.ui/module-axis-input`](packages/modules/axis-input) | `0.4.0-alpha.0` | Experimental normalized axis input for host-mediated controls. | public |
| [`@proto.ui/module-base`](packages/modules/base) | `0.4.0-alpha.0` | Base package for building Proto UI modules. | public |
| [`@proto.ui/module-boundary`](packages/modules/boundary) | `0.4.0-alpha.0` | Proto UI module that provides interaction-boundary capability. | public |
| [`@proto.ui/module-collection`](packages/modules/collection) | `0.4.0-alpha.0` | Proto UI module that projects explicit ordered collection item sets. | public |
| [`@proto.ui/module-context`](packages/modules/context) | `0.4.0-alpha.0` | Proto UI module that provides context capability for adapters. | public |
| [`@proto.ui/module-control-label`](packages/modules/control-label) | `0.4.0-alpha.0` | Proto UI explicit independent control-label association protocol. | public |
| [`@proto.ui/module-event`](packages/modules/event) | `0.4.0-alpha.0` | Proto UI module that provides event capability for adapters. | public |
| [`@proto.ui/module-expose`](packages/modules/expose) | `0.4.0-alpha.0` | Proto UI module that provides expose capability for adapters. | public |
| [`@proto.ui/module-expose-event`](packages/modules/expose-event) | `0.4.0-alpha.0` | Proto UI module that provides outward signal expose capability for adapters. | public |
| [`@proto.ui/module-expose-state`](packages/modules/expose-state) | `0.4.0-alpha.0` | Proto UI module that provides state expose capability for adapters. | public |
| [`@proto.ui/module-expose-state-web`](packages/modules/expose-state-web) | `0.4.0-alpha.0` | Proto UI module that provides web state expose capability for adapters. | public |
| [`@proto.ui/module-feedback`](packages/modules/feedback) | `0.4.0-alpha.0` | Proto UI module that provides feedback capability for adapters. | public |
| [`@proto.ui/module-focus`](packages/modules/focus) | `0.4.0-alpha.0` | Proto UI module that provides focus capability for adapters. | public |
| [`@proto.ui/module-hit-participation`](packages/modules/hit-participation) | `0.4.0-alpha.0` | Proto UI module that provides hit-participation capability. | public |
| [`@proto.ui/module-image-view`](packages/modules/image-view) | `0.4.0-alpha.0` | Proto UI portable image-view host protocol. | public |
| [`@proto.ui/module-material-contact`](packages/modules/material-contact) | `0.3.0-alpha.1` | Unregistered experimental material contact association; fake-host evidence only. | private |
| [`@proto.ui/module-native-link`](packages/modules/native-link) | `0.4.0-alpha.0` | Proto UI portable native-link host protocol. | public |
| [`@proto.ui/module-overlay`](packages/modules/overlay) | `0.4.0-alpha.0` | Proto UI module that provides overlay capability for adapters. | public |
| [`@proto.ui/module-positioning`](packages/modules/positioning) | `0.4.0-alpha.0` | Proto UI module for host-mediated anchored positioning. | public |
| [`@proto.ui/module-presence`](packages/modules/presence) | `0.4.0-alpha.0` | Proto UI module that provides structural presence governance for adapters. | public |
| [`@proto.ui/module-props`](packages/modules/props) | `0.4.0-alpha.0` | Proto UI module that provides props capability for adapters. | public |
| [`@proto.ui/module-rule`](packages/modules/rule) | `0.4.0-alpha.0` | Proto UI module that provides rule capability for adapters. | public |
| [`@proto.ui/module-rule-expose-state-web`](packages/modules/rule-expose-state-web) | `0.4.0-alpha.0` | Proto UI module that provides rule-based web state expose capability for adapters. | public |
| [`@proto.ui/module-rule-meta`](packages/modules/rule-meta) | `0.4.0-alpha.0` | Proto UI module that provides rule metadata capability for adapters. | public |
| [`@proto.ui/module-scroll`](packages/modules/scroll) | `0.4.0-alpha.0` | Proto UI module that provides host-mediated scroll capability for adapters. | public |
| [`@proto.ui/module-state`](packages/modules/state) | `0.4.0-alpha.0` | Proto UI module that provides state capability for adapters. | public |
| [`@proto.ui/module-state-accessibility`](packages/modules/state-accessibility) | `0.4.0-alpha.0` | Proto UI module that provides state accessibility capability for adapters. | public |
| [`@proto.ui/module-state-interaction`](packages/modules/state-interaction) | `0.4.0-alpha.0` | Proto UI module that provides state interaction capability for adapters. | public |
| [`@proto.ui/module-table-structure`](packages/modules/table-structure) | `0.4.0-alpha.0` | Proto UI module that provides passive table structure capability for adapters. | public |
| [`@proto.ui/module-test-sys`](packages/modules/test-sys) | `0.4.0-alpha.0` | Proto UI module that provides test system capability for adapters. | public |
| [`@proto.ui/module-text-control`](packages/modules/text-control) | `0.4.0-alpha.0` | Proto UI portable single-line and multiline text-control host protocol. | public |
| [`@proto.ui/prototypes-base`](packages/prototypes/base) | `0.4.0-alpha.0` | Base Proto UI prototype library for reusable interaction prototypes. | public |
| [`@proto.ui/prototypes-brutalist`](packages/prototypes/brutalist) | `0.4.0-alpha.0` | Neo-Brutalist Proto UI prototype library with package and CLI family imports. | public |
| [`@proto.ui/prototypes-duostrap`](packages/prototypes/duostrap) | — | Draft Duostrap prototype projection source (Bootstrap-inspired); not published (private). | private |
| [`@proto.ui/prototypes-liquid-glass`](packages/prototypes/liquid-glass) | — | Draft Liquid Glass prototype projection source; not published (private). | private |
| [`@proto.ui/prototypes-lucide`](packages/prototypes/lucide) | `0.4.0-alpha.0` | Lucide-based Proto UI icon prototype library and svg render helpers. | public |
| [`@proto.ui/prototypes-shadcn`](packages/prototypes/shadcn) | `0.4.0-alpha.0` | shadcn-style Proto UI prototype library for adapter-driven components. | public |
| [`@proto.ui/runtime`](packages/runtime) | `0.4.0-alpha.0` | Proto UI runtime that executes prototypes under the Proto UI contracts. | public |
| [`@proto.ui/spec-engine`](packages/spec/engine) | `0.1.0` | Snapshot and diff engine for Proto UI semantic spec records. | private |
| [`@proto.ui/spec-fixtures`](packages/spec/fixtures) | `0.1.0` | Shared semantic test fixtures for Proto UI spec contracts. | private |
| [`@proto.ui/spec-graph`](packages/spec/graph) | `0.1.0` | Graph projection utilities for Proto UI semantic spec records. | private |
| [`@proto.ui/spec-schema`](packages/spec/schema) | `0.1.0` | Structured schema definitions for Proto UI semantic spec records. | private |
| [`@proto.ui/types`](packages/types) | `0.4.0-alpha.0` | Shared type definitions for Proto UI packages. | public |
| [`@proto.ui/web-conformance`](packages/web-conformance) | — | Proto UI workspace package. | private |
| [`apps-workspace`](apps/workspace) | `0.0.1` | Proto UI workspace package. | private |
| [`apps-www`](apps/www) | `0.0.1` | Proto UI workspace package. | private |

<!-- END GENERATED PACKAGE TABLE -->

## 贡献

欢迎为协议、编译器目标、Adapter、原型库、文档与消费方测试做出贡献。请先阅读 [CONTRIBUTING.md](CONTRIBUTING.md)；使用 coding agent 参与时请同时阅读 [AGENTS.md](AGENTS.md)。

仓库初始化与重点检查命令（定义于根目录 `package.json` 脚本；使用 Node.js `24.x` 与 Corepack）：

```sh
corepack pnpm@10.32.1 install --frozen-lockfile
corepack pnpm@10.32.1 check:types:workspace
corepack pnpm@10.32.1 test:public-docs
```

`check:types:workspace` 执行 `tsc -p tsconfig.workspace.json --noEmit`；更完整的 `corepack pnpm@10.32.1 check:types` 还会生成网站样式并检查网站工程。`test:public-docs` 会运行公开文档单元测试与网站文档检查（包括根 README 契约测试）。

在新增、移除或重命名工作区 package，或修改 package 描述、版本、`private` 标记后，请运行下面的命令重新生成两个根 README 中的 package 表格，而不是手工编辑：

```sh
node scripts/docs/generate-readme-package-table.mjs
node scripts/docs/generate-readme-package-table.mjs --check
```

第一条命令只重写 `README.md` 与 `README.zh-CN.md` 中标记包围的表格区块；第二条命令在不写文件的前提下校验它们是否已同步。规范性契约位于 [`spec/`](spec/README.md) 目录，贡献者文档与仓库治理规则见[文档治理策略](internal/governance/documentation-policy.md)。

许可证：[MIT](LICENSE)。
