# Proto compiler

The private 0.4 compiler records authored setup, lowers behavior into checked IR, and emits native host source. React, GPUI, Vue 3, Vue 2 and Web Components are partial delivery targets. Flutter is the sixth official target and remains in pre-acceptance.

## Current implementation

| Layer | Implementation |
| --- | --- |
| Frontend | TypeScript Program, checker, source closure and Proto diagnostics in `src/frontend.ts` |
| Producer | Executes reached modules and setup with a recording authoring API; statically lowers runtime functions |
| Middle end | Checked pass plan for domains, action expansion, controlled inputs, explicit commits and host selection |
| Verification | Checks semantic IR and each rewritten form before a target prints |
| Emitters | TypeScript, Rust and Dart syntax trees with host-specific bindings |
| Support | Reached host primitives for input boundaries, logical lifetime, reentry, Context and owned tasks |

The [foundation contract](../../spec/contracts/C-COMPILER-FOUNDATION-0001.yaml) and [authoring contract](../../spec/contracts/C-COMPILER-AUTHORING-0001.yaml) own the accepted direction. They remain draft while complete implementation and conformance are outstanding. [Compatibility and migration](docs/compatibility-and-migration.md) · [Current middle end](../../internal/compiler/middle-end.md) · [Simplification plan](../../internal/compiler/slim-90-plan.md)

The [review rules](../../internal/compiler/review-rules.md) keep shared decisions in checked passes and guard native emitters against code concatenation and reparsing. The [async Tabs replay](../../internal/compiler/application-consumers.md#existing-shared-workflow) exercises generated React, Vue 2, Vue 3, Web Components, GPUI and Flutter consumers with the same inputs and independent expectations.

## Compile an author source

Use Node.js 24 with workspace dependencies and the compiler's public dependency packages built. The CLI writes source to stdout by default; `--out` replaces the destination only after successful emission.

```sh
node packages/compiler/src/cli-entry.mjs compile internal/compiler/examples/readonly-badge.proto.ts.txt --target react --name AuthoringBadge
node packages/compiler/src/cli-entry.mjs compile internal/compiler/examples/readonly-badge.proto.ts.txt --target gpui --name AuthoringBadge
node packages/compiler/src/cli-entry.mjs compile internal/compiler/examples/controlled-toggle.proto.ts.txt --target vue3 --name ControlledToggle
node packages/compiler/src/cli-entry.mjs --status
```

Source production uses the same controlled TypeScript Program as lint:

```ts
import { createProtoProgram } from '@proto.ui/compiler/frontend';
import { produceComponentIR } from '@proto.ui/compiler/producer';
import { emitReact } from '@proto.ui/compiler/targets/react';

const program = createProtoProgram({ rootNames: ['component.proto.ts'] });
const result = produceComponentIR(program, {
  fileName: 'component.proto.ts',
  exportName: 'default',
  publicName: 'Panel',
});
if (result.status === 'produced') {
  const source = emitReact(result.component);
}
```

`produceComponentIR` returns `sourceClosure` and either a component or located diagnostics. Each emitter validates and lowers that component before printing. Source spans use UTF-16 offsets; CLI locations use one-based lines and columns.

`createProtoProgram` resolves the nearest `tsconfig.json`, imports, reexports and project `paths`. Supply `currentDirectory`, `project` or `sourceOverrides` when needed. The controlled `@proto.ui/core/authoring` prelude is selected only when a project mapping does not already match. An unresolved explicit mapping remains an error in the source closure.

## Compile checked IR in a browser

`@proto.ui/compiler/browser` accepts a `ComponentIR` produced by the source compiler and runs the same checked middle end and native target printers in a browser. Its entry and selected printer load on demand; importing the entry does not load the six printers. It requires no Node filesystem, path, VM or crypto polyfill.

```ts
import type { ComponentIR, ProtoTarget } from '@proto.ui/compiler/browser';

async function compilePreview(component: ComponentIR, target: ProtoTarget) {
  const { compileComponent } = await import('@proto.ui/compiler/browser');
  const { code, warnings } = await compileComponent({ component, target });
  return { code, warnings };
}
```

The request's optional `options` accepts an extern binding document, `minimumReact`, `trustedHostTypes`, shared declarations and shared pure functions. The result retains accepted host limitations in `warnings`; invalid IR and unsupported operations throw the same located `ComponentIRDiagnostic` as native compilation. Display warnings alongside the generated code.

This entry emits native source for React, Vue 3, Vue 2, Web Components, GPUI and Flutter. It does not execute generated Rust or Dart, or evaluate TypeScript author modules. Source-to-IR production still uses the Node frontend and its bounded setup realm. [The browser regression](test/browser.node-test.mjs) builds a browser bundle, checks lazy target requests and compares all six outputs with the Node path in Chromium without Node globals.

## Persistent compile cache

`compile` accepts `--cache-dir <dir>` (or `PROTO_COMPILER_CACHE_DIR`); `--cache-dir` wins when both are set. The cache is opt-in so temporary-directory tests and one-off compilations do not create state. A warm invocation validates the recorded observations and writes the cached output without constructing a TypeScript Program, importing the producer/emitter or loading `typescript`.

`entry/compile-cache.ts` stores two content-addressed records:

- A manifest per compilation request records every loaded source and declaration file with its SHA-256 digest and real path, configuration and extends files, resolution probes (including missing files and directories) and resolved symlink targets. A lookup re-reads and re-hashes these observations; any content, config, path or probe change invalidates the entry.
- An artifact keyed by the complete request identity (cwd, entry, project, target, export/public name, host options, bindings path and digest, sourcemap, JSON mode, output basename, compiler options, source overrides) plus the source-closure digest stores the emitted code, warnings, source map and origins, or complete unavailable diagnostics. Incomplete closures and transient resource-limit failures such as setup timeouts are never cached.

The compiler fingerprint covers `src/`, `prelude/`, `package.json`, the Node version, the TypeScript package identity and resolved executable dependencies such as `@proto.ui/core`; `PROTO_COMPILER_CACHE_FINGERPRINT` overrides it for tests or cache-busting. Cache I/O or validation failures degrade to a normal rebuild. `CompileCache` and `normalizeCompileRequest` are also exported from the entry module for programmatic callers.

```sh
node packages/compiler/src/cli-entry.mjs compile internal/compiler/examples/readonly-badge.proto.ts.txt --target react --cache-dir .proto-cache
node packages/compiler/test/benchmark-incremental-cache.mjs 24 5 3
```

## Setup and runtime functions

Reached modules and setup run in a bounded `node:vm` context with the recording `def` API. The recorder retains declarations, handle identity and actual closure values. Captured numbers preserve NaN, infinities and signed zero; separate factory calls keep separate environments. Shared equality comes through the declared `@proto.ui/core/value-equality` package entry.

Actions, initializers, derivations and renderers remain statically lowered in their declared phases. Render-region expressions use their actual source and parameter scope; the producer does not fabricate function AST nodes or convert runtime captures back into literal AST nodes.

Unknown declarations do not become defaults. Unsupported or dynamic element tags diagnose instead of becoming `div`. Unknown option keys, prop schemas, lifecycle methods and forged handles diagnose even through `as any`. Renderer operations require the actual renderer capability; a same-named method on another object is not enough.

The current portable element set is declared by `HTML_TAGS` in `src/ir.ts`. `native-control` is created by `renderer.nativeControl()`, not passed to `renderer.el`. Missing support is reported without redefining the complete language as the current subset. See [authoring boundaries](../../internal/compiler/authoring-surface.md).

## Middle-end contract

`analyzeComponent(ir, target)` from `@proto.ui/compiler/middle` validates input IR and every rewrite boundary. It returns a `LoweredUnit` containing realized IR, the target description, the executed pass trace, reached externs and per-component facts. The pass manager verifies prerequisites before running and validates IR after each rewrite. Language, source extension, publication, event and ownership choices have actual compiler and application-output consumers.

Setup records typed focus and preference handles. The shared `lowerDomains` pass creates their storage, constant defaults and host publishing actions. The producer does not synthesize those actions; they receive the same segment realization as authored actions.

Ordinary synchronous helper calls share their caller's segment. All such helpers expand by the same rule, including helpers longer than eight statements and helpers with early returns. Each expression occurrence is copied before last-use analysis, so Rust ownership cannot depend on shared JavaScript object identity.

Explicit commits list the fields to publish and effects to invoke afterward. Effect arguments are evaluated at their original position. A failed segment has no commit. Tasks use the same explicit commit form at await and return boundaries. `TaskPlan` carries suspension, live locals, segment storage and static publication selection; target schedulers own cancellation and lifetime mechanisms.

Each task segment publishes only its declared fields and evaluates the affected observers. Publication reserves observer order; execution follows all current effects and precedes actions later requested by those effects. An empty segment does not sample observers for a later segment's writes. Generated task metadata uses separate names from authored state, including names such as `$publication` and `$deliver`; the [task field regression](test/task-publication-fields.node-test.mjs) checks all four Web hosts.

The general target paths still import runtime support. Current mechanisms include retained inputs, ownership checks, reentry dispatch, Context and task scheduling. Source-level simplification alone does not establish a zero-overhead component or the foundation's complete native-emission criterion.

All four Web targets and the Flutter probe use native state and local button events when the middle end proves `BodyAnalysis.localOnly`: boolean/number state without public handles, props, capabilities, effects, Context, tasks or lifecycle work. These paths import no compiler support. The [local Web regression](test/local-only-web.node-test.mjs) executes generated components in Chromium, including batched clicks, signed zero, NaN, disabled input and retained or ended lifetimes.

Public Web actions return `ActionDispatch<T>` for their declared result type. A committed result carries `value`; a queued result exposes `completion: Promise<ActionResult<T>>`. A post-commit delivery failure retains the captured value and its errors. A failed or disposed action has no successful value. The [typed result regression](test/public-action-values-web.node-test.mjs) checks real host behavior and consumer TypeScript types.

## Target entry points and limits

| Entry | Output and boundary |
| --- | --- |
| `emitReact` | TypeScript React components; general path uses retained instance and task support |
| `emitVue3` | TypeScript `defineComponent`; shared commit semantics and Vue publication cells |
| `emitVue2` | TypeScript Options API for Vue 2.6; shared commits and publication cells |
| `emitWebComponents` | TypeScript custom elements; native properties, element lifecycle and shared commits |
| `emitGpui` | Rust GPUI source; no generator executable is launched |
| `emitFlutter` | Dart widget output in pre-acceptance. Unsupported reached semantics produce diagnostics. |

These functions are exported from `@proto.ui/compiler/targets/<target>`. `ComponentIR` is available from `@proto.ui/compiler/ir`; `validateComponent` and `ComponentIRDiagnostic` are exported from `/targets/validate`.

`CAPABILITY_REGISTRY` defines portable capability kinds and declaration keys. Each target in `TARGET_DESCRIPTIONS` declares the native, translated or emulated mechanism it uses for every supported kind and explains each unsupported kind. The registry exposes the supported bindings by target. The middle end checks every supplied option before printing. Unknown portable keys report invalid IR. A valid declaration outside a host's slice reports a located backend-missing diagnostic.

GPUI implements committed observers, dynamic controlled inputs and mounted view epochs. Root input covers `press.commit`, nullary keys and pointer down/up/move/enter/leave; window-global pointer down/move/up also runs on the pinned SDK. Mouse callbacks supply known device facts, while incomplete chord state remains unknown. Global keys, complete keyboard payloads, pointer cancel, press start/end/cancel and Unicode `text.fold` still diagnose. [Native consumers](test/consumers/gpui/tests/native.rs)

Flutter consumes shared commits and suspension plans. Real SDK consumers cover outcomes, observers, focus, current Context after await and task policies. View-owned work ends on sustained native detach or presence removal; same-frame moves and Offstage retain the epoch. Instance-owned work survives view detach. Global pointer down/move/up/cancel is scoped by native view ID and unbinds immediately on detach. Captured pointer axes lower to `ProtoAxis`, including directional activation, travel handles and press suppression; directional axes on both axes or with element activation diagnose. [Flutter consumer](test/flutter-segments.node-test.mjs)

Flutter remains a probe. Global keys, keyboard payloads, input-deadline responses, text-edit feedback, positioning and Unicode search folding still diagnose. The registry retains the other host capability boundaries.

### Multi-part sharing

`planMultiPartSharing` from `@proto.ui/compiler/multi-part` plans shared output for a set of compiled parts of one target (for example, the parts of a Card). Context declarations used by at least `minUsers` (default 2) parts move to a shared declaration module and each part receives `shared` context-key imports. On React, Vue 3, Vue 2 and Web Components, pure functions that meet the structural purity check (`pureFunctionShape` in `src/shared-functions.ts`) and have the same fingerprint across parts are emitted once into a `shared-pure-*.ts` module; each part receives `sharedFunctions` imports instead of redeclaring them. `compileUnits` in `packages/app/src/compile.ts` applies this plan to a batch of project units and returns shared modules separately from per-unit results. Single-unit emission is unchanged.

### Extern bindings

Reached externs require a binding for the selected target. Pass `--bindings host-bindings.json` or the target emitter's `bindings` option. The binding document is selected and checked by `selectExternBindings` from `/targets/extern-bindings`.

```json
{
  "react": { "authoring.load-tab": { "module": "./tabs-loader", "export": "loadTab" } },
  "gpui": { "authoring.load-tab": { "path": "crate::tabs_loader::load_panel_tab" } }
}
```

```sh
node packages/compiler/src/cli-entry.mjs compile internal/compiler/examples/context-owned-async-tabs.proto.ts.txt --export AsyncTabPanel --target react --bindings host-bindings.json
```

An unbound reached extern reports `extern-unbound` with its source and binding chain. A declared target list is not an implementation of that extern.

### Host options

The Web targets write style tokens as the class of an element, for a project with Tailwind. `{ styleTokens: 'attribute' }` writes them to `data-pui-style` instead, for the style sheet that the Proto UI CLI generates. The caller's own classes then win over the tokens, as with the Adapters. A custom element that draws its root as a child takes the classes for that root in `surfaceClass`.

A public action keeps the literal defaults of its parameters: `(run, reason = 'method')` becomes `open(reason?: string)`. GPUI has no optional arguments, so a caller there passes the value. A default that is not a literal reports `producer/parameter-default`.

A Vue part behind a portal puts the caller's class, style and attributes on the element it draws, not on the placeholder. On Vue 2 pass a style as an object or a list; a style string does not reach a portalled part.

TypeScript targets validate external inputs by default. `--trusted-host-types` or `{ trustedHostTypes: true }` omits selected scalar and callback checks when the host guarantees the emitted types. Unicode validation, immutable composite boundaries and controlled-mode constraints have their own requirements.

React supports a minimum-host option: `--minimum-react 19.2` or `{ minimumReact: '19.2' }`. Earlier supported React versions use the retained-instance compatibility hooks from `/support/react/earlier`. This changes hook bindings, not Proto transaction semantics.

Generated GPUI modules import the shared support crate in `support/gpui`. Non-unit public actions return `ValueOutcome<T>` with a typed queued `ValueReceipt<T>`; unit actions retain `ActionOutcome`. The consuming application owns its Cargo manifest, style resolver and extern functions. Emitting the Rust string needs no Rust toolchain.

Compiling it needs Rust 1.100 or later, because GPUI supports only the latest stable Rust. Cargo refuses an older one and names the version it needs. Add GPUI and its platform backend at the release that the support crate uses, and always upgrade the two together:

```sh
cargo add gpui@=0.3.0 gpui_platform@=0.3.0
```

In GPUI 0.3, `App::open_window` returns a `Task`. The app has to keep, await or `detach()` it, because a dropped task opens no window.

No `[patch]` section is needed to build. GPUI's README lists forks that fix faults in its platform dependencies. Cargo reads `[patch]` only in the root manifest of the application, so an application that meets one of those faults adds the entry itself. Two of them concern any Linux app:

- `calloop`: many idle callbacks can delay input and drawing.
- `khronos-egl`: some EGL drivers cause a panic instead of an error.

Style tokens keep their timing on native targets. On GPUI, an element whose tokens name a transition calls `transition` of the support crate, which moves opacity, colors, shadows and pixel insets from what is on screen to the new style; other elements get no code for it. GPUI has no transform, so a resolver draws `translate-` tokens as insets. On Flutter, `TokenTheme.animated` gives the theme the duration and curve for its implicitly animated widgets. Both change at once under reduced motion.

GPUI cannot read what is painted below an element, so an application states the background that glass shows. Wrap the content in `glass::scene(source, element)` of the support crate: it paints a colour or an opaque image below `element`, and every part inside that asks for `liquid-glass` shows the [measured glass](../../internal/models/liquid-glass/README.md) of that source. Content between the scene and the part does not show in the glass, and a deferred overlay outside the scene has no source.

The application also states what GPUI cannot report, with `glass::Preferences { .. }.state(cx)`: transparency, contrast, forced colours and the scheme of its theme. It must state the scheme. Transparency and contrast default to unknown, and because GPUI cannot report them, unknown ones do not refuse glass: the part shows glass and `glass_report()` sets `transparency_unknown` or `contrast_unknown`. Stated reduced transparency, more contrast or forced colours still keep the opaque background.

A part that cannot be glass keeps its opaque background. `glass_report()` of the component names the reason, or the source that it shows and what it holds back:

- Glass with a tint is refused, because its colours are not measured yet.
- Small glass keeps the scheme of the theme and does not turn.
- A pressed part stays as at rest.

The compiler refuses `adaptive-blur`, and the sources `behind-window` and `owned-scene`, at the line that asks for them. A part computes a new picture only when its place, size or source changes.

An unoptimized build draws glass many times slower. An application can optimize the support crate alone in its own manifest:

```toml
[profile.dev.package.proto-ui-gpui-support]
opt-level = 3
```

Flutter consumers place both `support/flutter/proto_support.dart` and `support/flutter/proto_async.dart` beside generated Dart modules that import support. The latter contains typed dispatch and owned-task primitives. Components proven local-only import neither file. A component that finds items by typed letters or writes a date also imports `support/flutter/proto_text.dart`, one that writes or reads numbers in a format `support/flutter/proto_number.dart`, one with an overlay `support/flutter/proto_overlay.dart`, and one that scrolls both ways `support/flutter/proto_scroll.dart`.

Dates and formatted numbers are written in English. An application with other languages sets `protoDateFormat` and `protoNumberFormat` on Flutter, or calls `set_date_writer` and `set_number_writer` on GPUI, once, before the first part is shown.

Glass at rest on Flutter is in four more files of `support/flutter`, which an application adds only when it draws glass. `proto_glass.dart` and `proto_optics.dart` go beside the others, `proto_glass.frag` and `proto_optics.glsl` into `shaders/`, and the application names the shader in its own manifest:

```yaml
flutter:
  shaders:
    - shaders/proto_glass.frag
```

- `ProtoGlass` draws the [measured glass](../../internal/models/liquid-glass/README.md) from what is painted behind it, in one shader pass over the engine's blur. A scroll or a moving ancestor causes no build and no paint of the part.
- It needs Impeller. With Skia and in browsers it paints the opaque `fallback`, and `onRefusal` names the reason.
- Flutter does not report whether the user asks for less transparency. The application states it with `ProtoGlassPreferences`; `reducedTransparency: true` gives the fallback, and so does high contrast. While a preference is unknown the part shows glass, and `onNotice` names what is unknown.
- Parts that do not overlap can share one copy of the backdrop below a `BackdropGroup`. The application adds the group, because only it knows what overlaps.
- No ancestor may clip the shadow, or save a layer with `Clip.antiAliasWithSaveLayer`.
- Small glass keeps the scheme of the theme and averages its backdrop once per part, sharing that mean across tint shade, small colour and shadow. Every glass subtracts the system's corner sink from the circular depth, so a capsule keeps the outline of the system. Lens shapes that melt together and perspective are not drawn.
- The Flutter compiler lowers a `material` slot with an `in-app-backdrop` source on an element root to `ProtoGlass` and adds `import 'proto_glass.dart';` beside `proto_support.dart`. All variants are admitted, with `tint: 'style-fill'` on regular glass and press deformation. Tinted candidates pass `tint: fill` and pressed-phase candidates pass `pressed`.
- The `lens` of a held control has its measures on the screen, so it follows the scale of the part. It reads the live backdrop and never shares a copy, because it may lie over other glass. `labels` is a warning: Flutter paints them after the lens.
- With `fade`, `ProtoGlassFade` keeps the style over the glass and lets it go on a spring. The tokens for place and size then lie around the glass, all others inside it.
- The generated widget asks `TokenTheme.surface` for a `TokenSurface` (`fill`, `radius`, theme-stated `scheme`, and `contentTokens` without the background fill). The inner `TokenStyle` receives `contentTokens` so the content keeps its foreground above the glass, and `fallback` receives `fill` for opaque fallback painting.
- Lowering refuses with `host-lowering` for `adaptive-blur`, `style-fill` tint on another variant than regular, `follows-glass` content, `behind-window`, `owned-scene`, non-element roots and `material` callbacks. At runtime the widget returns the plain styled `TokenStyle` with all tokens whenever `TokenTheme.surface` or its `fill` is missing, or when candidate conditions do not match exactly one rule.

### Native style records

A native target asks its host what a style token means. `@proto.ui/compiler/native-style` answers this from the CSS of the token vocabulary and the values of a theme:

- `lowerNativeStyles(tokens, { rule, themes })` gives one table for the light and one for the dark scheme. A record holds resolved longhands: lengths as pixels plus a fraction, colors as ARGB, shadows as data. `rejected` names each token without a native form and the reason.
- `stylesFor('gpui' | 'flutter', styles)` also rejects what that target cannot draw. `DRAWN` lists the longhands and the values that `proto_style.dart` and `style.rs` draw, and everything else is a reason, for example `absolute` or `overflow-hidden` on Flutter, a rotation on GPUI or `calc(100% - 4px)` on either. Extend the list together with the renderer.
- A record keeps its position in the cascade, and both interpreters let the greater one win, whatever the order of the tokens.
- `nativeStyleDiagnostics(component, styles, target)` gives a located `style-token` diagnostic for each rejected token of a component. It also refuses `pointer-events-none` on a root that has listeners, unless the rule applies only while the part is disabled. For Flutter it refuses the flow styles (`flex`, gap, alignment) of an element that holds elements of the component, because generated code gives them a fixed column or row. It refuses `hidden` on a root that receives input, because the listeners stay. The content of a slot is laid out by the caller.

`support/flutter/proto_style.dart` reads the table as JSON and is a complete `TokenTheme`. It moves the longhands that a `transition-*` token names from one style to the next in the declared time. `support/gpui/src/style.rs` reads the constant that `printGpuiStyles` prints. Records exist for the `dark` variant only. Other variants and CSS custom properties that a component sets at run time are rejected.

## Lint and editor-facing analysis

```sh
node packages/compiler/src/cli-entry.mjs lint path/to/component.proto.ts --target react --json
```

Lint uses source analysis without executing setup or producing host output. Its report includes source/configuration hashes, diagnostics and target fields. `analysisComplete` and `sourceValid` reflect the implemented frontend checks; a target marked compilable in this report has not yet passed producer and emitter checks. Use `compile` for the selected export and host binding configuration.

Static `COMPILER_STATUS.frontend` remains `partial` with `analysisComplete: false`. A complete analysis of one program does not establish complete language or target coverage.

`sourceClosure.digest` binds source bytes, dependency resolution and configuration probes. `analysisConfigurationHash` also includes selected analysis configuration. These identities help compare input snapshots; they do not replace behavioral conformance evidence.

The `compile` exit codes are 0 for successful emission, 1 for invalid source/IR or a compilation error, 2 for unavailable source/target support or an unbound extern, and 64 for invalid invocation. The package root and `/browser` expose `COMPILER_STATUS` metadata. The [browser entry](#compile-checked-ir-in-a-browser) also compiles checked IR.

## Verification

Start with discriminating semantic and source checks:

```sh
node --test packages/compiler/test/producer-fail-closed.node-test.mjs
node --test packages/compiler/test/setup-run.node-test.mjs packages/compiler/test/setup-equals.node-test.mjs
node --test packages/compiler/test/middle-end.node-test.mjs
node --test packages/compiler/test/gpui-segments.node-test.mjs
node --test packages/compiler/test/flutter-target.node-test.mjs packages/compiler/test/flutter-segments.node-test.mjs
node --test packages/compiler/test/slim-budget.node-test.mjs
```

The established consumer suites cover source-to-host execution and require their actual browser/native environments. `PUI_CHROMIUM_EXECUTABLE` selects Chromium; `PUI_FLUTTER` enables optional Flutter SDK checks. A skipped SDK test is not native acceptance.

The source inventory reports bytes and file count without ceilings. Compiler source follows normal formatting. Generated artifact size and runtime costs need equivalent handwritten host baselines; they are separate from the number of characters in compiler source.
