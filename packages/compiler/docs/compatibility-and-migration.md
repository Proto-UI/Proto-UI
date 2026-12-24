# Compiler Version Compatibility and Migration

This document specifies the supported authoring API, emitted host ABI, toolchain version matrix, fail-closed rejection rules, and 0.3-to-0.4 migration path for `@proto.ui/compiler`. Existing `v0.3` prototypes continue running unchanged on `v0.3` runtime Adapters (`@proto.ui/core` and `@proto.ui/adapter-*`), while the private `0.4` compiler consumes `@proto.ui/core/authoring` and emits native host source without silent semantic drift.

## Scope & Limits

- **Release boundary**: `v0.3` is the official published Proto UI runtime and Adapter release train; `@proto.ui/compiler` (`"private": true`) implements the `0.4` closed-world compiler contract (`COMPILER_STATUS.implementation === 'partial'`, `frontend.analysisComplete === false`).
- **Normative authority**: [C-COMPILER-FOUNDATION-0001](../../../spec/contracts/C-COMPILER-FOUNDATION-0001.yaml), [C-COMPILER-AUTHORING-0001](../../../spec/contracts/C-COMPILER-AUTHORING-0001.yaml), and [C-COMPILER-LINT-0001](../../../spec/contracts/C-COMPILER-LINT-0001.yaml) govern compiler semantics; this page documents the implemented compatibility surface and migration boundary.
- **Official targets vs. extension probe**: React, Vue 3, Vue 2, Web Components, GPUI, and Flutter are the six official compiler targets per maintainer decision. Flutter is the sixth official target and has not yet passed acceptance; its `COMPILER_STATUS.targets.flutter === 'probe'` value is the pre-acceptance stage label, not an experimental or non-official tier. Qt Widgets C++ (`qt-cpp`) is the non-official extension probe outside `PROTO_TARGETS` and never substitutes for an official target. Pre-acceptance status never counts as passed acceptance.

## Version Envelopes

Language, rule set, compiler, analysis report, and IR versions evolve independently so host additions never redefine source semantics silently.

| Surface | Version / Value | Source of Truth | Change Policy |
| --- | --- | --- | --- |
| Official runtime & Adapter train | `v0.3` | Published `@proto.ui/core` & `@proto.ui/adapter-*` | Preserved for legacy 0.3 prototypes alongside 0.4 authoring |
| Compiler language version | `0.4` | `COMPILER_STATUS.frontend.languageVersion` | Breaking language narrowing requires migration notes |
| Lint rule set version | `0.4.0` | `ProtoAnalysis.ruleSetVersion` | Versioned independently from host target coverage |
| Compiler version | `0.4.0` | `ProtoAnalysis.compilerVersion` | Tracks frontend/producer/middle-end contract |
| Analysis report schema | `1` | `ProtoAnalysis.schemaVersion` | Additive fields only within schema `1` |
| Structured HIR envelope | `6` | `ComponentIR.version` (`src/ir.ts`) | `validateComponent` rejects any `version !== 6` with `ir-shape` |
| Legacy compiler emitters | `retired` | `COMPILER_STATUS.legacyImplementation` | Permanently removed; zero fallback paths |

## Supported Authoring API Boundary (`@proto.ui/core/authoring`)

Portable `.proto.ts` modules compile under a closed-world TypeScript program (`noLib: true`) backed by `packages/compiler/prelude/proto.d.ts` and `packages/compiler/prelude/authoring.d.ts`. Parity with `@proto.ui/core/authoring` is enforced by `packages/compiler/test/authoring-contract-parity.node-test.mjs`.

### Portable Surface

- **14 portable value exports**: `tw`, `equals`, `text`, `createContextKey`, `createAnatomyFamily`, `declareExtern`, `delay`, `asFocusScope`, `asFocusable`, `asAccessible`, `asTrigger`, `asControlLabel`, `defineAsHook`, `definePrototype`.
- **3 host-only exports** (valid in host bootstrap code, rejected inside portable `.proto.ts`): `bindAuthoring`, `bindTaskExtern`, `InputRejection`.
- **`Definition` namespaces**: `view`, `native`, `anatomy`, `props`, `state`, `expose`, `event`, `lifecycle`, `context`, `meta`.
- **`Definition` methods**: `rule`, `observe`, `derive`, `action`, `task`.
- **Portable view nodes**: HTML elements (`span`, `i`, `section`, `div`, `button`, plus `native-control` exclusively via `renderer.nativeControl()`), SVG geometry (`svg`, `g`, `path`, `circle`, `rect`, `line`, `polyline`, `ellipse`, `polygon`), `renderer.slot()`, and `renderer.child()`.

### Explicit Rejection Boundaries

The compiler rejects invalid or legacy source fail-closed with located diagnostics instead of guessing defaults or dropping declarations:

- Importing `@proto.ui/core` 0.3 runtime APIs inside closed-world `.proto.ts` source.
- Ambient host globals (`window`, `document`, `globalThis`, `console`, `setTimeout`, `Math.random`).
- Persistent mutable `let` captures written across actions, tasks, or callbacks (`proto/persistent-capture-state`).
- Reference equality `===` on records, lists, `Option`, `Presence`, or `Result` (`proto/composite-value-semantics`; use `equals`).
- Implicit coercions and non-boolean conditions (`proto/explicit-bool-condition`, `proto/no-implicit-coercion`).
- `null` or `undefined` as business values (express absence with `Option<T>` or `Presence<T>`).
- Dynamic or unsupported element tags, unknown prop schemas, forged handles, unknown lifecycle hooks (such as `onMounted`), or extra option keys asserted through `as any`.

## Emitted ABI Guarantees (6 Official Targets)

`TARGET_DESCRIPTIONS` (`packages/compiler/src/target-description.ts`) covers all six `PROTO_TARGETS`. ABI stability guarantees apply to official targets per their acceptance state: the five official targets labeled `partial` lock the emitted ABI contracts below, and breaking changes to their exported names, prop/event conventions, or handle signatures fail `packages/compiler/test/c59-version-compat-migration.node-test.mjs`. Flutter's Dart ABI is specified below but has not yet been accepted end-to-end.

| Target | Status | Language & Ext | Publication | Events | Ownership | Public Host ABI Contract |
| --- | --- | --- | --- | --- | --- | --- |
| `react` | Official (`partial`) | `typescript` (`.ts`) | `deferred` | `listener-props` | `managed` | Exports `<Name>Props`, `<Name>Handle` (when exposed), and `<Name>` (`forwardRef` when handle exists, else function); signals map to `on<CamelName>`; actions return `ActionDispatch<T>`. |
| `vue3` | Official (`partial`) | `typescript` (`.ts`) | `synchronous` | `emit` | `managed` | Exports `defineComponent({ name, props, emits, setup })`; camelCase signals plus `update:<prop>` for controlled pairs; public state/actions exported via `expose(...)`. |
| `vue2` | Official (`partial`) | `typescript` (`.ts`) | `synchronous` | `emit` | `managed` | Exports `Vue.extend({ name, props, data, render, computed })`; kebab-case `$emit` events; private closure state isolated on a hidden `Symbol` (`data()` returns `{}`); frozen `handle` computed property. |
| `web-components` | Official (`partial`) | `typescript` (`.ts`) | `deferred` | `dom-events` | `managed` | Exports `class <Name> extends HTMLElement` with `connectedCallback`/`disconnectedCallback`, typed property getters/setters, readonly state getters, action methods, and `CustomEvent` signal dispatch. |
| `gpui` | Official (`partial`) | `rust` (`.rs`) | `deferred` | `native-callbacks` | `move` | Exports `<Name>Props` (`new`, `Default` when defaulted), `<Name>Projection`, `<Name>Signal` + `EventEmitter`, `<Name>Actions<'a, 'app>` + `actions(...)`, `new` / `new_in_scope`, and `set_props`. |
| `flutter` | Official (pre-acceptance, `probe`) | `dart` (`.dart`) | `deferred` | `listener-props` | `managed` | Sixth official target (Dart widget emitter); not yet passed acceptance and ABI not yet accepted end-to-end; unsupported capabilities diagnose fail-closed. |

Qt Widgets C++ (`qt-cpp`) is outside `PROTO_TARGETS` and is not part of this official-target table; it is the non-official extension probe.

### Target-Specific ABI Boundaries

- **React `minimumReact` floor**: `--minimum-react <major.minor>` accepts `18.3` or higher. Releases below `19.2` (the default when omitted) bind `@proto.ui/compiler/support/react/earlier`; `19.2` and newer bind `@proto.ui/compiler/support/react/retained`. Versions below `18.3` throw `RangeError`; malformed version strings throw `TypeError`.
- **Vue 2 single-model limit**: Vue 2 allows at most one controlled pair per component and rejects additional controlled pairs with `host-lowering`.
- **Web Components member safety**: Public props, projections, and actions cannot collide with `HTMLElement` members, lifecycle callbacks (`connectedCallback`, `disconnectedCallback`, `attributeChangedCallback`, `adoptedCallback`, `connectedMoveCallback`, `constructor`), or reserved host properties (`host-name`).
- **CLI exit codes and atomic writes**: `proto-compiler compile` exits `0` on success, `1` on invalid source (`source-invalid`), invalid IR (`invalid-ir`) or internal/filesystem failure (`internal`), `2` on missing compiler/backend capability (`compiler-missing`, `backend-missing`), unbound externs (`extern-unbound`) or runtime host unavailability (`host-unavailable`), and `64` on CLI usage or project configuration errors (`configuration`). CLI usage (`PUI_CLI_USAGE`) and project configuration (`PUI_PROJECT_ERROR`) diagnostics use category `configuration`, never `source-invalid`; unexpected IO/internal failures use category `internal` (`PUI_COMPILE_ERROR`), never `compiler-missing`. `--out` stages all requested outputs, including the optional sourcemap, before replacing existing files and restores the prior set if a replacement fails; failed compilations never leave a partially updated output set, and overwriting any file in `sourceClosure` is rejected.

| Diagnostic category | Severity | `proto-compiler compile` exit | App `FailureKind` / `exitStatus` | Meaning |
| --- | --- | --- | --- | --- |
| `source-invalid` | `error` | `1` | `compile` / `1` | Author source violates the Proto language. |
| `invalid-ir` | `error` | `1` | `compile` / `1` | IR validator structural/shape rejection (`ComponentIRDiagnostic` category, distinct from author source errors). |
| `compiler-missing` | `info` | `2` | `unavailable` / `2` | Compiler implementation capability gap; informational capability debt that still blocks compilation. |
| `backend-missing` | `info` | `2` | `unavailable` / `2` | Target backend implementation gap; informational capability debt that still blocks compilation. |
| `extern-unbound` | `info` | `2` | `unavailable` / `2` | Extern lacks a binding for the selected target; blocks compilation without blaming source syntax. |
| `host-limit` | `warning` | `0` | none / `0` | The target compiles without a fact that its host cannot express (`host-unexpressed`). |
| `host-unavailable` | `info` | `2` | `unavailable` / `2` | Runtime host-unavailable observation; retains its runtime category and never reclassifies valid source as `source-invalid`. |
| `configuration` | `error` | `64` | `configuration` / `64` | CLI usage or project/tsconfig configuration error (`PUI_CLI_USAGE`, `PUI_PROJECT_ERROR`, or app `project` code). |
| `internal` | `error` | `1` | `compile` / `1` | Filesystem/IO or unexpected internal failure (`PUI_COMPILE_ERROR` in `compile` JSON envelopes, `internal` in app diagnostics). |

`ComponentIRDiagnostic` target-lowering JSON envelopes (`compile --json` and app `UnitDiagnostic`) carry `ruleId: 'proto/target-lowering'`, `criterion: ['C-COMPILER-FOUNDATION-0001-LANGUAGE', 'C-COMPILER-FOUNDATION-0001-DIAGNOSTICS']`, `severity` from the table above, and `callChain` when bindings are present. Missing-capability `compiler-missing` and `backend-missing` envelopes additionally carry a stable `capabilityKey` (`target/<target>/<code>` unless attached explicitly) and an explicit `trackingRef` (`null` when no upstream tracking item is attached yet).

## Supported Host, SDK, and Toolchain Version Matrix

Locked workspace versions are verified by `packages/compiler/test/c55-cross-os-matrix.node-test.mjs` and `packages/compiler/test/c59-version-compat-migration.node-test.mjs`.

The C55 reporter [`scripts/ci/compiler-matrix-report.mjs`](../../../scripts/ci/compiler-matrix-report.mjs) keeps its existing cross-OS matrix `OFFICIAL_TARGETS` and `PROBE_TARGETS` buckets for historical matrix accounting. Its C55 matrix cells and denominator are unchanged: Flutter's pre-acceptance cells remain in `PROBE_TARGETS` alongside `qt-cpp` and never count as passed official C55 cells, even though Flutter is an official compiler target.

| Host / Toolchain | Supported Range / Pin | Locked Workspace Reference | Notes |
| --- | --- | --- | --- |
| Node.js | `>=24` | `packages/compiler/package.json` (`engines.node`) | Required for compiler CLI, frontend, and Node test suites |
| TypeScript | `5.9.3` | `packages/compiler/package.json` (`dependencies.typescript`) | Powers `createProtoProgram`, checker, and TS AST emitter |
| React / React DOM | `^18.3.0 \|\| ^19.0.0` | `peerDependencies`; dev locked `19.2.6` + previous `18.3.x` | Use `--minimum-react 19.2` to omit 18.3–19.1 shims |
| Vue 3 | `3.5.31` | `packages/compiler/package.json` (`devDependencies.vue`) | Composition API `defineComponent` target |
| Vue 2 | `2.6.14` | `packages/compiler/package.json` (`devDependencies.vue2`) | Options API `Vue.extend` target |
| Web Components | Custom Elements v1 DOM | Standard `HTMLElement` + `CustomEvent` + `MutationObserver` | Native element lifecycle without framework runtime |
| Rust / GPUI | Rust `1.100` or later, edition `2021`, `gpui` `0.3.0` | `packages/compiler/support/gpui/Cargo.toml` (`0.4.0`), `rust-toolchain.toml` | Emitting `.rs` needs only Node; compiling needs Rust and the `gpui` crate from crates.io |
| Flutter | Official sixth target, pre-acceptance (`probe`) | Optional Flutter SDK verification (`PUI_FLUTTER`) | Not yet passed acceptance; pre-acceptance cells tracked in C55 `PROBE_TARGETS` and never counted as passed official C55 cells |
| Qt Widgets C++ (`qt-cpp`) | Non-official extension probe | Optional Qt SDK verification lanes | Outside `PROTO_TARGETS`; tracked separately in C55 `PROBE_TARGETS` |

## Deprecation and Fail-Closed Policy

1. **No legacy emitter fallback**: Legacy compiler emitters are `retired`. Any component reaching an unsupported capability on a target throws `ComponentIRDiagnostic` (`backend-missing` / `host-lowering`) instead of falling back to an older emitter.
2. **Strict IR envelope rejection**: `validateComponent` requires `ComponentIR.version === 6` and exact structural shapes. Unknown or older IR versions fail closed with `ComponentIRDiagnostic` (`code: 'ir-shape'`, `category: 'invalid-ir'`).
3. **Zero silent semantic drift**: Rule-set tightenings never silently coerce values or drop declarations. Historical draft rule migrations (`draft.2` and `draft.3`) are cataloged in [source-compatibility-and-lint.md](../../../internal/compiler/source-compatibility-and-lint.md).
4. **Coexistence during incremental migration**: Applications can keep unmigrated `v0.3` prototypes running through `v0.3` Adapters while migrating components to `@proto.ui/core/authoring` module by module.

## Migrating a 0.3 Prototype Project to 0.4 Authoring

Migrated 0.4 prototypes execute on **both** existing runtime Adapters (`@proto.ui/adapter-react`, etc.) and the 0.4 compiler targets from one shared source file.

### API Mapping (0.3 `@proto.ui/core` -> 0.4 `@proto.ui/core/authoring`)

| Concern | 0.3 Prototype (`@proto.ui/core`) | 0.4 Authoring (`@proto.ui/core/authoring`) |
| --- | --- | --- |
| Entry imports | `import { definePrototype, tw } from '@proto.ui/core'` + `@proto.ui/hooks` | `import { definePrototype, tw, asAccessible, ... } from '@proto.ui/core/authoring'` |
| Props & defaults | `def.props.define({ x: { type: 'boolean', empty: 'fallback' } })` + `def.props.setDefaults({ x: false })` | `const props = def.props.define({ x: { type: 'boolean', default: false } })` (use `optional: true` for `Presence<T>`) |
| State declarations | `def.state.bool('on', false)`, `def.state.numberDiscrete('n', 0)`, `def.state.enum(...)` | `def.state.define<boolean>('on', { initialize: (read) => ... })` (add `constraints` for bounded numbers) |
| Derived values | Ad-hoc helper reads inside callbacks | `def.derive('label', (read) => ...)` |
| Style rules | `def.rule({ when: (w) => w.state(on).eq(true), intent: (i) => i.feedback.style.use(tw('bg-primary')) })` | `def.rule({ when: (read) => read.get(on), style: tw('bg-primary') })` |
| Event & state writes | `def.event.on('press.commit', (run) => { on.set(!on.get()); run.expose.emit('change', ...); })` | `const toggle = def.action('toggle', (run) => { run.set(on, !run.get(on)); run.emit(change, ...); }); def.event.on('press.commit', toggle);` |
| Prop / state watching | `def.props.watch(['active'], cb)` and `s.watch(cb)` | `def.observe(props.active, syncAction)` and `def.observe(s, syncAction)` |
| Exposed surface | `def.expose.state`, `def.expose.event('e', { payload: 'json' })`, `def.expose.method` | `def.expose.state`, `const e = def.expose.event<T>('e')`, `def.expose.action`, `def.expose.controlled` |
| Context | `def.context.provide(KEY, init)` + `run.context.update` + `def.context.subscribe` | `createContextKey<T>(name)` + `def.context.provide(KEY, (read) => ...)` + `def.context.consume` / `consumeOptional` |
| Persistent `let` flags | `let controlled = false` mutated in `props.watch` | Check `run.get(props.active).kind === 'present'` or store in `def.state.define` |

### Before and After Example

**Before (0.3 `@proto.ui/core`)**:

```ts
import { definePrototype, tw } from '@proto.ui/core';

export const LegacyToggle = definePrototype({
  name: 'legacy-toggle',
  setup(def) {
    def.props.define({
      active: { type: 'boolean', empty: 'fallback' },
      defaultActive: { type: 'boolean', empty: 'fallback' },
      disabled: { type: 'boolean', empty: 'fallback' },
    });
    def.props.setDefaults({ defaultActive: false, disabled: false });
    const active = def.state.bool('active', false);
    const disabled = def.state.bool('disabled', false);
    def.expose.state('active', active);
    def.expose.state('disabled', disabled);
    def.expose.event('activeChange', { payload: 'json' });
    def.lifecycle.onCreated((run) => {
      const p = run.props.get();
      active.set(run.props.isProvided('active') ? Boolean(p.active) : Boolean(p.defaultActive));
      disabled.set(Boolean(p.disabled));
    });
    def.props.watch(['active', 'disabled'], (run) => {
      const p = run.props.get();
      if (run.props.isProvided('active')) active.set(Boolean(p.active));
      disabled.set(Boolean(p.disabled));
    });
    def.rule({
      when: (w) => w.state(active).eq(true),
      intent: (i) => i.feedback.style.use(tw('bg-primary')),
    });
    def.rule({
      when: (w) => w.state(active).eq(false),
      intent: (i) => i.feedback.style.use(tw('bg-muted')),
    });
    def.rule({
      when: (w) => w.state(disabled).eq(true),
      intent: (i) => i.feedback.style.use(tw('opacity-50')),
    });
    def.event.on('press.commit', (run) => {
      if (disabled.get()) return;
      const next = !active.get();
      if (!run.props.isProvided('active')) active.set(next);
      run.expose.emit('activeChange', { active: next });
    });
    return (r) => r.slot();
  },
});
```

**After (0.4 `@proto.ui/core/authoring`)**:

```ts
import { definePrototype, tw } from '@proto.ui/core/authoring';

export const MigratedToggle = definePrototype({
  name: 'migrated-toggle',
  setup(def) {
    const props = def.props.define({
      active: { type: 'boolean', optional: true },
      defaultActive: { type: 'boolean', default: false },
      disabled: { type: 'boolean', default: false },
    });
    const active = def.state.define<boolean>('active', {
      initialize: (read) => {
        const controlled = read.get(props.active);
        return controlled.kind === 'present' ? controlled.value : read.get(props.defaultActive);
      },
    });
    const disabled = def.state.define<boolean>('disabled', {
      initialize: (read) => read.get(props.disabled),
    });
    const activeChange = def.expose.event<{ active: boolean }>('activeChange');
    def.expose.state('active', active);
    def.expose.state('disabled', disabled);
    def.observe(
      props.active,
      def.action('syncActive', (run) => {
        const controlled = run.get(props.active);
        if (controlled.kind === 'present') run.set(active, controlled.value);
      })
    );
    def.observe(
      props.disabled,
      def.action('syncDisabled', (run) => {
        run.set(disabled, run.get(props.disabled));
      })
    );
    def.rule({ when: (read) => read.get(active), style: tw('bg-primary') });
    def.rule({ when: (read) => !read.get(active), style: tw('bg-muted') });
    def.rule({ when: (read) => read.get(disabled), style: tw('opacity-50') });
    def.event.on(
      'press.commit',
      def.action('toggle', (run) => {
        if (run.get(disabled)) return;
        const next = !run.get(active);
        if (run.get(props.active).kind === 'omitted') run.set(active, next);
        run.emit(activeChange, { active: next });
      })
    );
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
```

### Migration Verification Checklist

1. Run `lint` on each migrated `.proto.ts` entry and confirm zero `source-invalid` diagnostics:
   ```sh
   node packages/compiler/src/cli-entry.mjs lint path/to/component.proto.ts --target react --json
   ```
2. Compile the migrated component across all required official targets (add `--sourcemap` when verifying source mapping, and `--minimum-react 19.2` if targeting React 19.2+ only):
   ```sh
   node packages/compiler/src/cli-entry.mjs compile path/to/component.proto.ts --target react --out dist/Component.react.ts
   node packages/compiler/src/cli-entry.mjs compile path/to/component.proto.ts --target vue3 --out dist/Component.vue3.ts
   node packages/compiler/src/cli-entry.mjs compile path/to/component.proto.ts --target vue2 --out dist/Component.vue2.ts
   node packages/compiler/src/cli-entry.mjs compile path/to/component.proto.ts --target web-components --out dist/Component.wc.ts
   node packages/compiler/src/cli-entry.mjs compile path/to/component.proto.ts --target gpui --out dist/component.rs
   ```
3. Execute identical interaction traces (initial defaults, interactive updates, controlled vs. uncontrolled transitions, disabled guards, style rule tokens, and emitted payloads) against the original 0.3 prototype on the Adapter, the migrated 0.4 prototype on the Adapter, and each compiled target output.
4. Confirm compiler compatibility and ABI gates stay green:
   ```sh
   node --test packages/compiler/test/c59-version-compat-migration.node-test.mjs
   ```

### External On-Disk Fixture and ABI Content Digests

`packages/compiler/test/fixtures/c59-external-03-project/` is a multi-file `v0.3` consumer project stored on disk. Its manifest sets `"private": true` and depends on `@proto.ui/core` version `0.3.0`, the release version recorded in `packages/core/package.json` at commit `b56093e9f9924fe3d39cd66205a8b4615b0361fe`.

The fixture contains four component files (`toggle.proto.ts`, `counter.proto.ts`, `theme-badge.proto.ts`, `theme-panel.proto.ts`), a context module `theme-context.ts`, and a consumer barrel `src/index.ts`. Tests copy the fixture with `cpSync` into a fresh `mkdtempSync` directory under `os.tmpdir()` and remove it in `t.after`.

#### External migration and behavior parity

The test first bundles the unmigrated `src/index.ts` barrel from disk with esbuild `entryPoints` and runs the legacy 0.3 React Adapter baseline twice to confirm determinism. The baseline has 8 snapshots: `activeChange` payloads drive counter `disabled`, `countChange` payloads drive panel `tone` context, and the sequence also covers defaults, controlled presses, disabled guards, exposed state reads, and style tokens.

The repository CLI provides `compile` and `lint` commands and ships no built-in migration codemod. Migration in the test is a finite, per-symbol source rewrite applied to disk files and written back to the same paths:

- Component imports switch from `@proto.ui/core` to `@proto.ui/core/authoring`, and the test verifies migrated disk files contain the authoring import and no bare core import.
- Prop declarations move `props.setDefaults` values into `default` entries and non-defaulted 0.3 fields into `optional: true` schemas.
- 0.3 state and lifecycle/watch setup bodies are replaced by their verified 0.4 `def.state.define`, `def.observe`, `def.expose.event`, and `def.action` equivalents from the bounded rule table.
- The context module is rewritten to `createContextKey<string>` on `@proto.ui/core/authoring` with the same key string, and export names, prototype `name` strings, and declared prop key sets are checked equal before and after.

Migrated disk files are recompiled through `createProtoProgram`, `analyzeProtoProgram`, and `produceComponentIR` with `status === 'produced'` and empty diagnostics, including re-exports from `src/index.ts`. The migrated source runs on the 0.4 React Adapter and compiles to React, Vue 3, Vue 2, and Web Components. Emitted files are written to disk, checked with `typecheckNativeModule`, and executed via `loadGenerated`. Every migrated execution must produce a trace deeply equal to the legacy 0.3 baseline.

#### ABI content manifest and sha256 digests

`expected-abi-lock.json` stores `schema`, `canonicalization`, `manifestExpectation`, a human-readable `abi` manifest, and `digests`. The `manifestExpectation` object holds package name, version, and core dependency range; those version facts are checked against `package.json` separately from content hashing.

The `abi` manifest combines consumer contract, shared IR ABI per component, and per-target host ABI modules:

- Consumer contract: `packageName`, `private`, sorted `dependencyNames`, and sorted `entryExports` read from disk `package.json` and `src/index.ts` AST.
- IR props: name, normalized type string (with `data:` references resolved structurally), `optional` from `Presence` types, decoded `default` value plus `hasDefault`, enum `options`, and numeric `constraints`.
- IR surface: event `payloadType` entries, exposed `state` and `actions` types, `context` keys/provides/consumes by context debug name, and `controlledPairs` resolved to names.
- IR view and anatomy: view `rootKind`, `rootTag`, `slotCount`, and `slotPaths`, plus `anatomy` family role/cardinality/state/action tables and `anatomyCapabilities` (empty arrays for components with no anatomy family).

Target host ABI modules are extracted from emitted `.ts` files written to and read back from disk, using TypeScript AST plus `ts.createProgram` typechecker exports:

- React: exported symbols and categories, `Props`/`Projection`/`Handle` members (local type aliases and indexed access types expanded), listener props `on*`, and default expressions from `Object.hasOwn` conditionals.
- Vue 3: `props` entries with inner `PropType<T>` type and `default` expression, `emits` entries with parameter payload types, and `$expose` getters and methods.
- Vue 2: `props` entries, `$emit` kebab-case event names with typechecker-resolved payload types, and the frozen `handle` getters.
- Web Components: `upgradeProperties` input list and setter value types, `<Name>Events` `CustomEvent<T>` payload types, and `<Name>Handle` exposed members.

Canonical serialization sorts object keys lexicographically at every depth, omits `undefined` and function values, emits compact JSON, and computes the SHA-256 hex digest of its UTF-8 bytes. The `digests` fields are:

- `ir`: SHA-256 of canonical `{ consumer, components }` for the IR ABI manifest.
- `perTargetIrSource`: the same IR hash computed independently from the IR produced along each target pipeline. All four values equal `ir`, proving identical source ABI content feeding all four targets.
- `perTarget`: SHA-256 of canonical `{ consumer, target, modules }` per target host ABI. The four host digests differ from each other and are each locked in `expected-abi-lock.json`.
- `components`: per-component `ir` and per-target digests, allowing fine-grained change localization.
- `overall`: SHA-256 of canonical `{ ir, perTarget }` digest summary, binding IR and all four host ABIs together.

Content digests stay independent of version strings: `abi` contains no `version` key or version value. Changing only `package.json` `version` leaves `abi` and all digests identical while the separate manifest version check observes the edit. Changing `label` from `string` to `number` or `defaultActive` default from `false` to `true` on disk compiles cleanly yet changes the IR and target digests and fails lock comparison.

Located-error controls write invalid `.proto.ts` files into the temporary external directory and analyze the whole disk project. Ambient-global diagnostics from `analyzeProtoProgram` carry `location.file`, `line`, `column`, and `length` whose `realpathSync` matches the real temp file and whose span slices the exact offending token on disk. The unauthorized lifecycle hook case is likewise rejected and located on the real temp file by the producer.

#### Native support-crate build fingerprint boundary (C44)

ABI content digests bind IR semantics and emitted host source contracts rather than native support-crate build outputs. The minimum support-crate build fingerprint (Cargo build fingerprint and native crate build identity) belongs to unchecked C44 native acceptance and is outside this slice. Native Cargo/Rust and Flutter SDK runs likewise stay in C44 and CI native lanes.

See also [Compiler README](../README.md), [Authoring surface](../../../internal/compiler/authoring-surface.md), and [0.3 prototype compiler gap map](../../../internal/compiler/prototype-03-gap-map.md).
