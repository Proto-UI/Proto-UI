# Proto UI

English | [中文](README.zh-CN.md)

## Introduction

Proto UI is a framework-independent component prototype model, a source compiler, and a set of runtime adapters for projecting the same interaction definition into different host ecosystems.

A _prototype_ declares a component's semantic identity, props, state, events, and view rules. Two execution surfaces exist today:

```text
Prototype -> Runtime Adapter -> Host component instance
Prototype -> Compiler -> Native host source
```

Proto UI works with the host stack you already use rather than introducing another application framework. Two release trains coexist, and they must not be conflated:

- **0.3 runtime/Adapter train (stable):** published on npm under `latest` at `0.3.0` ([V-PROTO-UI-0012](spec/versions/V-PROTO-UI-0012.yaml)). Forty-seven public `@proto.ui` packages share that exact version and run prototypes through runtime adapters on React, Vue 3, Vue 2.6, and Web Components.
- **0.4 compiler train (alpha/draft):** an unpublished workspace development line (manifest version `0.4.0-alpha.0` in workspace `package.json` files and the root `VERSION` file). Its compiler frontend is `partial` with `analysisComplete: false`, and its contracts and host ABIs are still evolving.

Compiler target tiers follow `COMPILER_STATUS` in `packages/compiler/src/index.ts` (inspectable with `--status` in the [CLI example](#cli-example)):

| Compiler target | Host language | `COMPILER_STATUS.targets` tier | Meaning today |
| --- | --- | --- | --- |
| `react` | TypeScript (`.ts`) | `partial` (official, locked ABI) | One of the six official compiler targets. |
| `vue3` | TypeScript (`.ts`) | `partial` (official, locked ABI) | Vue 3 Composition API output; official target. |
| `vue2` | TypeScript (`.ts`) | `partial` (official, locked ABI) | Vue 2.6 Options API output; official target. |
| `web-components` | TypeScript (`.ts`) | `partial` (official, locked ABI) | Custom Elements v1 output; official target. |
| `gpui` | Rust (`.rs`) | `partial` (official, locked ABI) | Official compiler target with locked host ABI, but outside the 0.3 runtime commitment. |
| `flutter` | Dart (`.dart`) | `probe` (official, pre-acceptance) | Sixth official target per maintainer decision; `probe` is the pre-acceptance stage label, not an experimental tier. Not yet passed acceptance; missing capabilities fail closed. |

`partial` means the target tier is official and its public host ABI is pinned, while feature slices outside that partial surface reject with diagnostics until complete. All six targets in `PROTO_TARGETS` are official per the maintainer decision (2026-12-22, refined 2026-12-24): Flutter is the sixth official target and `probe` is its pre-acceptance stage label (never counted as passed acceptance), whereas Qt/C++ (`qt-cpp`) is the non-official extension probe outside `PROTO_TARGETS`. For the governed distinction between the published 0.3 runtime surface and the in-development 0.4 compiler surface, read [Product boundaries](docs/product-boundaries.md). Protocol semantics and normative entities live in the [spec catalog](spec/README.md), where `active` marks a current stable guarantee and `draft` marks work in progress.

## 30-second install

Requirements from root `package.json` `engines`: **Node.js `24.x`** and **pnpm `>=10.32.1 <11`** (Corepack provides `pnpm@10.32.1` from the root `packageManager` field).

The runnable npm CLI commands below use the published `0.3.0` npm packages. Install matching `0.3.0` adapter and prototype packages into an existing application (every `@proto.ui` package in these commands has `private: false` and is in the `0.3.0` release BOM):

```sh
# React (peer dependency: react >=18.2.0 <20)
pnpm add @proto.ui/adapter-react@0.3.0 @proto.ui/prototypes-shadcn@0.3.0 react react-dom

# Vue 3 (peer dependency: vue >=3.4.0 <4)
pnpm add @proto.ui/adapter-vue@0.3.0 @proto.ui/prototypes-shadcn@0.3.0 vue

# Vue 2.6 (peer dependency: vue >=2.6.0 <2.7)
pnpm add @proto.ui/adapter-vue2@0.3.0 @proto.ui/prototypes-shadcn@0.3.0 vue@2.6.14

# Web Components (native Custom Elements v1, no framework peer dependency)
pnpm add @proto.ui/adapter-web-component@0.3.0 @proto.ui/prototypes-shadcn@0.3.0
```

Using npm instead of pnpm? Pass the same package names and exact `0.3.0` versions to `npm install` (for example, `npm install @proto.ui/adapter-react@0.3.0 @proto.ui/prototypes-shadcn@0.3.0 react react-dom`). Keep all `@proto.ui` packages from npm on the same exact `0.3.0` version.

For project scaffolding, style presets, and generated component facades, run the published `@proto.ui/cli` (`proto-ui` binary) in an existing application directory:

```sh
npx @proto.ui/cli@0.3.0 init
npx @proto.ui/cli@0.3.0 add react shadcn-button
```

The `add` host selector accepts `react`, `vue`, `vue2`, or `wc` (for example, `npx @proto.ui/cli@0.3.0 add wc shadcn-button`). Generated host entries live under `proto-ui/components/`, styles under `src/styles/`. See the website [Quick Start](https://proto-ui.com/en/start-here/quick-start/) for full scaffolded usage.

Some packages are **not** published on npm:

- `@proto.ui/compiler` is `private: true` in its manifest and has no `version` or `bin` field; its exports point to TypeScript `./src/*.ts` files, so run it from a repository checkout.
- `@proto.ui/adapter-gpui-peer`, `@proto.ui/prototypes-duostrap`, and `@proto.ui/prototypes-liquid-glass` are also `private: true` draft/private packages.

To run the source examples and compiler commands in this README against workspace code, install workspace dependencies from a checkout root (Node.js `24.x`):

```sh
corepack pnpm@10.32.1 install --frozen-lockfile
```

## React example

The example below adapts the Shadcn Button prototype with `@proto.ui/adapter-react`, following the same adapter pattern the CLI uses when it generates `proto-ui/components/react` facades. In a CLI-scaffolded application you can instead import the generated `ShadcnButton` facade from `proto-ui/components/react`.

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

Notes:

- `createReactAdapter` takes the React runtime plus `createPortal` from `react-dom` (mirroring the facade emitter in `packages/cli`).
- Button inputs follow `ShadcnButtonProps` (`variant`, `size`, `disabled`, `styleProfile`, etc.) and exposed signals map to handler props such as `onClick`. `children` and `className` are adapter host props, not a general HTML attribute passthrough.
- In this checkout, root `tsconfig.json` `paths` resolves `@proto.ui/*` imports to local `packages/*/src` source for type checking; published `0.3.0` npm packages ship built `dist` entry points for runtime use.

## Vue example

For Vue 3, `createVueAdapter` takes the Vue namespace object. The snippet below uses plain TypeScript (`defineComponent` and `h`) so it runs without an SFC build step; in a `.vue` Single-File Component you can import the same `ShadcnButton` binding in `<script setup lang="ts">`.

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

Notes:

- `@proto.ui/adapter-vue` targets Vue 3 (`vue` peer range `>=3.4.0 <4`). For Vue 2.6 use `@proto.ui/adapter-vue2` (`createVue2Adapter`, `vue` peer range `>=2.6.0 <2.7`), which is also an official published adapter and official compiler target (`vue2`).
- With `npx @proto.ui/cli@0.3.0 add vue shadcn-button`, the CLI writes a ready-made Vue facade that exports `ShadcnButton` for direct import in SFCs.

## Web Components example

`AdaptToWebComponent` turns a prototype into a custom element class and registers its tag name by default (`register: true`, `registerAs`). The tag name must be valid kebab-case.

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

After importing the module once (side effect registers `<proto-ui-shadcn-button>`), the element can also be used directly in HTML:

```html
<proto-ui-shadcn-button variant="outline">Proto UI</proto-ui-shadcn-button>
```

Notes:

- The Web Components adapter has no framework peer dependency; it extends native `HTMLElement` and dispatches `CustomEvent` signals.
- If a CLI-scaffolded project is preferred, `npx @proto.ui/cli@0.3.0 add wc shadcn-button` writes a `proto-ui/components/wc` entry that registers the host tags and exports their element classes.

## CLI example

`@proto.ui/compiler` does not publish an npm binary (`private: true`, no `bin` field in `packages/compiler/package.json`), but its repository CLI entry point [packages/compiler/src/cli-entry.mjs](packages/compiler/src/cli-entry.mjs) is directly runnable with Node.js 24. Its usage banner calls it `proto-compiler` with subcommands `compile`, `lint`, `--status`, and `--help`.

The self-contained script below runs from a repository checkout after `corepack pnpm@10.32.1 install`. Passing `--import tsx` lets the compiler resolve workspace `@proto.ui/*` source through root `tsconfig.json` `paths` without prebuilding package `dist` directories. It writes all generated artifacts under `dist/` in the current directory:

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
# Sixth official target at pre-acceptance stage (probe stage label, not an experimental tier):
node --import tsx packages/compiler/src/cli-entry.mjs compile button.proto.ts --target flutter --name DemoButton --out dist/DemoButton.dart
```

Notes:

- `--status` prints `COMPILER_STATUS` as JSON. `compile <file> --target <target>` writes to stdout when `--out` is omitted, or stages `--out` atomically on success. `--out` parent directories must already exist (hence `mkdir -p dist`).
- Exit codes are `0` on success, `1` for invalid source or IR, `2` for missing backend support or unbound externs, and `64` for CLI usage or project configuration errors.
- Once public workspace dependency packages have been built, plain `node packages/compiler/src/cli-entry.mjs ...` (without `--import tsx`) also runs, matching [packages/compiler/README.md](packages/compiler/README.md) and [Product boundaries](docs/product-boundaries.md).
- For published npm scaffolding (`init`, `add`), use `@proto.ui/cli@0.3.0` shown in the install section. A separate private application-layer CLI, `pui` (`@proto.ui/app`), lives in this repository for multi-target manifest builds and is not published to npm.

## Supported

Status labels below reflect actual manifests and the 0.3 release BOM; see [Product boundaries](docs/product-boundaries.md) for the canonical boundary rules.

### Prototype libraries

| Library | Package | Manifest / npm status | Notes |
| --- | --- | --- | --- |
| Base | `@proto.ui/prototypes-base` | `private: false`; published at `0.3.0` | Core reusable interaction protocols; committed 0.3 family. [Package README](packages/prototypes/base/README.md) |
| Shadcn | `@proto.ui/prototypes-shadcn` | `private: false`; published at `0.3.0` | Shadcn-derived design-language layer over Base; committed 0.3 family. [Package README](packages/prototypes/shadcn/README.md) |
| Brutalist | `@proto.ui/prototypes-brutalist` | `private: false`; published at `0.3.0` | Neo-Brutalist design-language projection; committed 0.3 family. [Package README](packages/prototypes/brutalist/README.md) |
| Lucide | `@proto.ui/prototypes-lucide` | `private: false`; published at `0.3.0` | Lucide-derived icon prototypes with per-icon paths; committed 0.3 family. [Package README](packages/prototypes/lucide/README.md) |
| Duostrap | `@proto.ui/prototypes-duostrap` | `private: true`; not published | Draft skeuomorphic prototype source outside the 0.3 commitment. [Package README](packages/prototypes/duostrap/README.md) |
| Liquid Glass | `@proto.ui/prototypes-liquid-glass` | `private: true`; not published | Draft material prototype source outside the 0.3 commitment. [Package README](packages/prototypes/liquid-glass/README.md) |

### Hosts, adapters, and tools

- **Published runtime adapters (`0.3.0`):** React (`@proto.ui/adapter-react`), Vue 3 (`@proto.ui/adapter-vue`), Vue 2.6 (`@proto.ui/adapter-vue2`), and Web Components (`@proto.ui/adapter-web-component`). All four are official in both the runtime train and the 0.4 compiler target list (`react`, `vue3`, `vue2`, `web-components`).
- **Published CLI (`0.3.0`):** `@proto.ui/cli` (`proto-ui` bin) for `init`, `add`, style presets, and host facades. Its workspace manifest carries the unpublished draft train version while npm `latest` serves `0.3.0`.
- **0.4 compiler (`private`):** six official targets: `react`, `vue3`, `vue2`, `web-components`, `gpui` at `partial` tier plus `flutter` at pre-acceptance (`probe` stage label, not an experimental tier). GPUI has a locked compiler host ABI (`gpui` target) even though `@proto.ui/adapter-gpui-peer` is `private: true` and outside the 0.3 runtime commitment.
- **Shared infrastructure:** `@proto.ui/core`, `@proto.ui/runtime`, `@proto.ui/types`, `@proto.ui/hooks`, `@proto.ui/adapter-base`, and semantic modules under `packages/modules/` back the runtime adapters.

## Limitations

- **Two trains are not interchangeable:** npm `latest` is `0.3.0`; workspace `0.4` compiler packages are an unpublished draft/alpha train. `@proto.ui/compiler` is private, unversioned in its manifest, and exports TypeScript source rather than built `dist` files, so there is no supported standalone npm install of the compiler today.
- **Partial language and target coverage:** `COMPILER_STATUS.implementation` is `partial` and `frontend.analysisComplete` is `false`. Five official compiler targets are `partial` and the sixth (`flutter`) is pre-acceptance (`probe` stage label): slices outside the implemented surface fail closed with located diagnostics (`backend-missing` / `host-lowering` / `source-invalid`). Legacy compiler emitters are `retired` (`legacyImplementation: 'retired'`), so there is no silent fallback to older emitters.
- **GPUI build toolchain is split from emission:** emitting `.rs` needs only Node; compiling needs Rust + GPUI crate (Rust edition 2021, `gpui` crate, per the toolchain matrix in [Compiler version compatibility and migration](packages/compiler/docs/compatibility-and-migration.md)). GPUI support is not part of the published 0.3 Web Adapter commitment.
- **Pre-acceptance and extension probes never count as passed acceptance:** `flutter` (`--target flutter`) is the sixth official target at its pre-acceptance (`probe`) stage, while Qt Widgets C++ (`qt-cpp`) is the non-official extension probe outside `PROTO_TARGETS`. Neither pre-acceptance nor extension probe outputs count as passed acceptance, and missing capabilities diagnose rather than approximate.
- **Unbuilt workspace `dist` exports:** most runtime and prototype workspace manifests map package `exports` to `./dist/*.js` (and `.d.ts` types), which do not exist in a fresh checkout until packages are built. Type checking against source works through root `tsconfig.json` `paths`; running published npm consumers uses `0.3.0` packages that include built `dist` files.
- **CLI facade model:** `@proto.ui/cli` `init`/`add` installs official prototype packages and writes local component facades and style presets; it does not vendor styled prototype source into your application for direct editing, and generated files under `proto-ui/` are CLI-managed. Shadcn compatibility is intentional but incomplete, and Radix-style `asChild` is deliberately not part of the model.
- **Evidence still expanding:** SSR coverage, real-project trial evidence, accessibility validation, and bundle analysis are still being expanded, and most entities in the spec catalog are `draft` rather than `active`.

## Package navigation

The table below is generated from workspace `package.json` manifests (enumerated via [pnpm-workspace.yaml](pnpm-workspace.yaml)) by `scripts/docs/generate-readme-package-table.mjs`; do not edit counts or rows between the markers by hand. Status labels `public` and `private` come strictly from each manifest's `private` field, and `—` in the version column means `package.json` declares no `version` field. Workspace versions below are manifest values, not npm `latest` tags (`apps-www` is the documentation website application, not a published npm library). For a responsibility-oriented directory map, see [packages/README.md](packages/README.md).

<!-- BEGIN GENERATED PACKAGE TABLE -->

Total workspace packages: **62** (enumerated from [pnpm-workspace.yaml](pnpm-workspace.yaml); regenerate with `node scripts/docs/generate-readme-package-table.mjs`).

| Package | Version | Description | Status |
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

## Contributing

Contributions to protocols, compiler targets, adapters, prototype libraries, documentation, and consumer tests are welcome. Start with [CONTRIBUTING.md](CONTRIBUTING.md) and, when working with coding agents, [AGENTS.md](AGENTS.md).

Repository setup and focused checks (defined in root `package.json` scripts; use Node.js `24.x` and Corepack):

```sh
corepack pnpm@10.32.1 install --frozen-lockfile
corepack pnpm@10.32.1 check:types:workspace
corepack pnpm@10.32.1 test:public-docs
```

`check:types:workspace` runs `tsc -p tsconfig.workspace.json --noEmit`; the broader `corepack pnpm@10.32.1 check:types` also generates website styles and checks the website project. `test:public-docs` runs the public-docs unit tests and website docs checks, including the root README contract test.

After adding, removing, or renaming a workspace package or changing package descriptions, versions, or `private` flags, regenerate the package table block in both root READMEs instead of editing it manually:

```sh
node scripts/docs/generate-readme-package-table.mjs
node scripts/docs/generate-readme-package-table.mjs --check
```

The first command rewrites only the marked package-table blocks in `README.md` and `README.zh-CN.md`; the second verifies they are in sync without writing files. Repository normative contracts live under [`spec/`](spec/README.md), and documentation/governance rules for contributors are summarized in the [documentation policy](internal/governance/documentation-policy.md).

License: [MIT](LICENSE).
