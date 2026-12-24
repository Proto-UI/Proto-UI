# Package identity and version policy

Single reference for explicit workspace package identity fields (`status`, `release`, `role`, `protoUi.versionPolicy`, and `protoUi.publicRationale`) and their gate in `scripts/ci/package-hygiene.mjs`. Release-train rules stay owned by [versioning policy](versioning-policy.md); release tier membership stays owned by [launch package policy](launch-package-policy.md) and [launch-package-governance.json](launch-package-governance.json).

## Commands

```sh
corepack pnpm@10.32.1 -s check:package-hygiene
corepack pnpm@10.32.1 -s check:release-version
node scripts/ci/package-hygiene.mjs --json "$TMPDIR/package-hygiene.json"
```

## Scope and required fields

Two explicit scopes are checked; identity is never guessed from `version`, `exports`, directory name, or release script membership:

- Library rules run on the 60 library packages under `packages/` (60 manifests: 47 public, 13 private).
- Workspace identity and version policy rules run on `workspaceProjects`: all 63 workspace projects (root manifest, two `apps/` manifests, and 60 library manifests).

| Field | Rule |
| --- | --- |
| `private` | Explicit boolean, never omitted. |
| `status` | One of six values: public, private, experimental, generated, fixture-only, deprecated. |
| `release` | Boolean npm release intent; must equal `versionPolicy.publish`. |
| `role` | Non-empty functional role string (at least 3 chars). |
| `protoUi.versionPolicy.policy` | One of four policies: lockstep-public, private-unversioned, private-fixed, app-local. |
| `protoUi.versionPolicy.reason` | Specific reason (at least 16 chars) for version presence or absence and publish intent. |
| `protoUi.publicRationale` | Required on public packages: one-sentence existence reason (at least 24 chars). |

### Cross-field invariants

- Public manifests must use lockstep public version policy and equal root `VERSION`; private manifests must not use public status or release.
- Experimental and fixture-only statuses must be private and non-released.
- Status experimental also marks the package experimental for the dependency boundary rule that forbids stable public packages from depending on experimental packages.
- Unversioned policy requires omitting `version`; pinned private and app-local policies require a valid semver string on a private manifest.

## Non-silent version reporting

Public release entity and `VERSION` consistency is checked by `check:release-version`. Workspace versions that differ from `VERSION` or omit `version` are reported explicitly by `check:package-hygiene`:

- Every such package is listed in JSON output `versionExceptions` with name, version (or null), policy, publish flag, and reason.
- CLI prints each one on stdout as a `[version-exception]` line. Currently 16 packages appear there (4 spec packages at `0.1.0`, 1 alpha module at `0.3.0-alpha.1`, 2 apps at `0.0.1`, and 9 packages without `version`).
- Exceptions with matching policy and publish=false pass visibly; any version contradicting its declared policy is a `status-release-consistency` violation and exits 1.

### Non-lockstep version policy roster

| Package | Declared version | Reason |
| --- | --- | --- |
| `@proto.ui/adapter-gpui-peer` | `None` | Draft native GPUI peer adapter not published to npm; intentionally omits version and is outside the public train |
| `@proto.ui/app` | `None` | Draft application layer package deferred to the 0.4 train; consumed only inside workspace and intentionally unversioned |
| `@proto.ui/compiler` | `None` | Draft 0.4 compiler is workspace-internal, unpublished, and intentionally carries no version per product boundaries policy |
| `@proto.ui/compositions-chatui` | `None` | Unpublished draft chat composition package outside public release commitment; intentionally carries no version field |
| `@proto.ui/host-protocol` | `None` | Internal host-peer protocol envelope library consumed only by private GPUI peer adapter; version omitted because never published |
| `@proto.ui/module-material-contact` | `0.3.0-alpha.1` | Unpublished experimental alpha module pinned at 0.3.0-alpha.1 for internal evaluation; explicitly never published to npm and outside 0.4 lockstep |
| `@proto.ui/prototypes-duostrap` | `None` | Private unpublished prototype family outside 0.3 launch commitment; intentionally omits version and is excluded from npm release |
| `@proto.ui/prototypes-liquid-glass` | `None` | Draft liquid-glass prototype family marked private draft source in product boundaries; unpublished and intentionally unversioned |
| `@proto.ui/spec-engine` | `0.1.0` | Still-used internal spec tooling package pinned at legacy 0.1.0 and never published to npm; workspace consumers use it directly |
| `@proto.ui/spec-fixtures` | `0.1.0` | Fixture-only internal spec test fixture package pinned at legacy 0.1.0, never published, and excluded from npm release |
| `@proto.ui/spec-graph` | `0.1.0` | Still-used internal spec dependency graph tool pinned at legacy 0.1.0 and never published to npm; outside lockstep release |
| `@proto.ui/spec-schema` | `0.1.0` | Still-used internal spec schema package pinned at legacy 0.1.0 and never published to npm; depended on by spec engine and graph |
| `@proto.ui/web-conformance` | `None` | Internal browser conformance test harness package not published to npm; version intentionally omitted |
| `apps-workspace` | `0.0.1` | Private application version 0.0.1 is app-local metadata only and is never published to npm |
| `apps-www` | `0.0.1` | Private application version 0.0.1 is app-local metadata only and is never published to npm |
| `proto-ui` | `None` | Workspace root orchestrator is never published; release version lives in VERSION and public lockstep manifests |

## Section 14 public package review

All 47 public packages were reviewed individually:

- **Version and release**: all 47 share exact `VERSION` lockstep and have release and publish set to true; none uses an autonomous version.
- **Docs**: all 47 have a README and a governance tier. Site docs references are counted in the table below.
- **Consumers**: `Prod consumers` counts other workspace manifests declaring the package in dependencies, peerDependencies, or optionalDependencies (dev-only and self edges excluded). External npm consumers also install launch packages directly.
- **Reduction outcome**: 0 forced merges or demotions in this PR. The plan goal is a clear one-sentence reason per public package, not forced count reduction; privatizing a package declared in another public manifest breaks the published dependency graph.
- **Future consolidation candidates**: single-consumer dependency-directed modules listed below could be inlined into their consumer only via a dedicated public-subpath retirement proposal.

### Future inline candidates (single workspace consumer)

| Package                                | Workspace consumer  |
| -------------------------------------- | ------------------- |
| `@proto.ui/module-state-accessibility` | `@proto.ui/runtime` |
| `@proto.ui/module-state-interaction`   | `@proto.ui/runtime` |

### Full public package review matrix

| Package | Tier | Role | Prod consumers | Site docs refs | Existence rationale |
| --- | --- | --- | --- | --- | --- |
| `@proto.ui/adapter-base` | non-launch | `adapter-foundation` | 5 | 4 | Base runtime adapter foundation shared by framework adapters; published as an explicit peer-layer dependency for custom adapter authors. |
| `@proto.ui/adapter-react` | launch | `runtime-adapter` | 1 | 28 | Official React 18/19 runtime adapter installed directly by React consumers to mount Proto UI prototypes as React components. |
| `@proto.ui/adapter-vue` | launch | `runtime-adapter` | 1 | 12 | Official Vue 3 runtime adapter installed directly by Vue 3 applications for component mounting and reactive props/events. |
| `@proto.ui/adapter-vue2` | launch | `runtime-adapter` | 1 | 12 | Officially supported Vue 2.6 runtime adapter kept as an independent install target for Vue 2 consumers and compatibility verification. |
| `@proto.ui/adapter-web-component` | launch | `runtime-adapter` | 1 | 26 | Official Web Components runtime adapter for framework-agnostic custom element consumers and standalone browser embedding. |
| `@proto.ui/cli` | launch | `cli-toolchain` | 0 | 85 | End-user command-line entry for scaffolding, theme/style generation, and prototype tooling installed standalone via npm. |
| `@proto.ui/core` | non-launch | `authoring-and-protocol-core` | 51 | 30 | Shared authoring facade, protocol types, and runtime core imported by every prototype library and external adapter author. |
| `@proto.ui/hooks` | non-launch | `prototype-hooks` | 5 | 2 | Shared prototype hook factories imported by prototype libraries and external composition authors building compound components. |
| `@proto.ui/module-a11y` | dep-directed | `prototype-module` | 9 | 0 | Accessibility semantics and ARIA projection module consumed by adapters and prototype authors requiring standalone a11y rules. |
| `@proto.ui/module-anatomy` | dep-directed | `prototype-module` | 17 | 0 | Compound part anatomy registry and ownership rules shared by prototypes and adapters without pulling sibling modules. |
| `@proto.ui/module-as-trigger` | dep-directed | `prototype-module` | 7 | 0 | Trigger element polymorphism and as-prop forwarding contract used by compound trigger parts and adapter element resolution. |
| `@proto.ui/module-axis-input` | dep-directed | `prototype-module` | 7 | 0 | Directional and axis input semantics module consumed by keyboard/pointer adapters and slider-like prototypes. |
| `@proto.ui/module-base` | dep-directed | `prototype-module` | 36 | 2 | Foundational module assembly primitives depended on by all domain modules and runtime composition roots. |
| `@proto.ui/module-boundary` | dep-directed | `prototype-module` | 6 | 0 | Error and capability boundary semantics module used by runtime and adapters to isolate part failures explicitly. |
| `@proto.ui/module-collection` | dep-directed | `prototype-module` | 2 | 0 | Collection focus and item ordering primitives shared by menu, listbox, tabs, and selection prototypes. |
| `@proto.ui/module-context` | dep-directed | `prototype-module` | 9 | 0 | Prototype context provision and consumption rules used by compound component scopes and host adapters. |
| `@proto.ui/module-control-label` | dep-directed | `prototype-module` | 7 | 0 | Accessible control labeling and label association rules shared by form control prototypes and adapters. |
| `@proto.ui/module-event` | dep-directed | `prototype-module` | 11 | 0 | Event direction and handler binding protocol module used by authoring, runtime, and host adapters. |
| `@proto.ui/module-expose-event` | dep-directed | `prototype-module` | 7 | 0 | Expose event channel contract used by prototypes that publish semantic events to host consumers. |
| `@proto.ui/module-expose-state-web` | dep-directed | `prototype-module` | 6 | 0 | Web-specific expose state binding adapter helpers shared by React, Vue, Vue2, and Web Component targets. |
| `@proto.ui/module-expose-state` | dep-directed | `prototype-module` | 8 | 0 | Expose state channel contract shared by controlled prototypes and adapters exposing state facts. |
| `@proto.ui/module-expose` | dep-directed | `prototype-module` | 5 | 0 | Unified expose surface contract module for component state and method exposure across hosts. |
| `@proto.ui/module-feedback` | dep-directed | `prototype-module` | 11 | 0 | Feedback and announcement semantics module used by status, toast, and live-region capable prototypes. |
| `@proto.ui/module-focus` | dep-directed | `prototype-module` | 8 | 0 | Focus scope and focus intent management module used by overlays, menus, and keyboard navigation prototypes. |
| `@proto.ui/module-hit-participation` | dep-directed | `prototype-module` | 5 | 0 | Hit testing and pointer-event participation rules for overlay, tooltip, and material surfaces. |
| `@proto.ui/module-image-view` | dep-directed | `prototype-module` | 7 | 0 | Image presentation and fallback semantics module shared by avatar and image prototypes across adapters. |
| `@proto.ui/module-native-link` | dep-directed | `prototype-module` | 6 | 0 | Native link activation and modifier-click semantics module used by link prototypes and native host bridges. |
| `@proto.ui/module-overlay` | dep-directed | `prototype-module` | 7 | 0 | Overlay layering, portal, and dismiss behavior module shared by dialog, menu, popover, and tooltip prototypes. |
| `@proto.ui/module-positioning` | dep-directed | `prototype-module` | 9 | 0 | Floating anchor positioning contract module consumed by floating prototypes and adapter positioning hosts. |
| `@proto.ui/module-presence` | dep-directed | `prototype-module` | 3 | 0 | Mount/unmount presence and exit transition lifecycle module used by overlays and disclosure prototypes. |
| `@proto.ui/module-props` | dep-directed | `prototype-module` | 6 | 0 | Prop normalization and forwarding boundary module shared by runtime and adapters. |
| `@proto.ui/module-rule-expose-state-web` | dep-directed | `prototype-module` | 5 | 0 | Rule-driven web exposed-state projection module shared by rule-based web adapters. |
| `@proto.ui/module-rule-meta` | dep-directed | `prototype-module` | 7 | 0 | Rule metadata and dependency inspection helpers used by rule-aware runtime and compiler consumers. |
| `@proto.ui/module-rule` | dep-directed | `prototype-module` | 3 | 0 | Declarative rule evaluation primitives consumed by rule-driven state and style projection modules. |
| `@proto.ui/module-scroll` | dep-directed | `prototype-module` | 6 | 0 | Scroll lock and scroll container coordination module used by modal overlays and scroll-area prototypes. |
| `@proto.ui/module-state-accessibility` | dep-directed | `prototype-module` | 1 | 0 | State-to-accessibility projection module connecting state cells to a11y rules for the runtime. |
| `@proto.ui/module-state-interaction` | dep-directed | `prototype-module` | 1 | 0 | State-to-interaction wiring module connecting state cells to interaction handlers in the runtime. |
| `@proto.ui/module-state` | dep-directed | `prototype-module` | 11 | 0 | Owned and derived state cell primitives forming the base state module for interaction and exposure modules. |
| `@proto.ui/module-table-structure` | dep-directed | `prototype-module` | 3 | 0 | Table grid and row/column structure semantics module used by table prototypes and table hooks. |
| `@proto.ui/module-test-sys` | dep-directed | `prototype-module` | 2 | 0 | Test system module hooks consumed by runtime and Web Component adapter testing infrastructure. |
| `@proto.ui/module-text-control` | dep-directed | `prototype-module` | 8 | 0 | Text input value and selection semantics module shared by input, textarea, and number-field prototypes. |
| `@proto.ui/prototypes-base` | launch | `prototype-family` | 5 | 72 | Canonical Base prototype family entry installed directly by consumers as the reference unstyled component library. |
| `@proto.ui/prototypes-brutalist` | launch | `prototype-family` | 1 | 94 | Brutalist styled prototype family published independently so applications can adopt its visual style without other families. |
| `@proto.ui/prototypes-lucide` | launch | `prototype-family` | 1 | 4 | Lucide icon prototype library published independently for tree-shakeable icon subpath imports and icon metadata consumers. |
| `@proto.ui/prototypes-shadcn` | launch | `prototype-family` | 1 | 96 | Shadcn styled prototype family published independently as the primary styled component distribution for CLI scaffolding. |
| `@proto.ui/runtime` | dep-directed | `runtime-engine` | 6 | 2 | Prototype runtime engine executing state, context, task, and lifecycle semantics shared across adapters and native targets. |
| `@proto.ui/types` | non-launch | `shared-public-types` | 30 | 0 | Dependency-light public TypeScript type contracts consumed by external TypeScript consumers and every adapter without runtime coupling. |
