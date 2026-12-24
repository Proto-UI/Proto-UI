# C59 External 0.3 Consumer Project Fixture

This directory is a real multi-file `v0.3` Proto UI consumer project stored on disk. The C59 migration and ABI digest tests copy the whole directory into a fresh temporary directory (`mkdtempSync` under `os.tmpdir()`) and operate on disk file paths throughout; the fixture in the repository is never modified by tests.

## Legacy dependency provenance

`package.json` declares `"private": true` and `"@proto.ui/core": "0.3.0"`. `0.3.0` is the real published Proto UI release version of `@proto.ui/core`:

- Set by release commit `b56093e9f9924fe3d39cd66205a8b4615b0361fe` (`chore(release): prepare Proto UI 0.3.0`, 2026-12-05), which set `packages/core/package.json` `"version"` to `0.3.0` for the stable release train.
- Still `"0.3.0"` immediately before commit `1efc26c571ff63e8633e8028b5733e85ad61560d` (`chore(release): prepare Proto UI 0.4.0-alpha.0`, 2026-12-23) bumped it to `0.4.0-alpha.0`.

## Project structure

- `src/theme-context.ts`: declares the shared context key `EXTERNAL_THEME_TONE_KEY` (`'external-theme-tone'`).
- `src/toggle.proto.ts`: `ExternalToggle` with presence `active`, defaulted `defaultActive` and `disabled`, `active`/`disabled` exposed state, `activeChange` payload event, style rules, and slot view.
- `src/counter.proto.ts`: `ExternalCounter` with defaulted `step` (`1`) and `disabled` (`false`), optional `label`, `count`/`disabled` exposed state, `countChange` payload event, numeric and disabled rules, and slot view.
- `src/theme-panel.proto.ts` and `src/theme-badge.proto.ts`: `ExternalThemePanel` provides `tone` (`'neutral'` or `'accent'`) via context to `ExternalThemeBadge` (0.3 wires slot child plus context updates; migrated 0.4 uses `r.child` plus `def.context.provide`/`consume`).
- `src/index.ts`: external consumer barrel exporting all four components and the context key.

## How tests migrate and verify it

1. Copy this directory to a temp dir with `cpSync` and clean up in `t.after`.
2. Bundle unmigrated `src/index.ts` from disk via an on-disk bootstrap using esbuild `entryPoints` and run the legacy React Adapter baseline trace twice to confirm determinism.
3. Rewrite `.proto.ts` and `theme-context.ts` files on disk with the AST-driven bounded codemod in the test (repository CLI exposes `compile` and `lint`, with no codemod command). Tests read migrated files back from disk and assert they import `@proto.ui/core/authoring` and no longer import bare `@proto.ui/core`.
4. Recompile migrated disk files with `createProtoProgram`, `analyzeProtoProgram`, and `produceComponentIR` (`status === 'produced'`, zero diagnostics), emit React, Vue 3, Vue 2, and Web Components, write emitted `.ts` files to disk, run `typecheckNativeModule`, and compare full interaction traces against the 0.3 baseline on migrated React Adapter and all four Web targets.

The 8-step baseline trace exercises cross-component data flow: `activeChange` payloads drive counter `disabled`, `countChange` payloads drive panel `tone` context, and the sequence also covers defaults, controlled and uncontrolled presses, disabled guards, exposed state reads, and style tokens. Migrated files are also compiled through `src/index.ts` barrel re-exports.

## AST-driven bounded migration codemod

The codemod parses each disk file with `ts.createSourceFile` and builds a semantic model from real AST nodes before rendering bounded 0.4 structure skeletons. It is not keyed by component export name; component family shape is selected by AST features (context `subscribe` vs `provide`, numeric vs boolean state kinds). Semantic literals and identifiers come from the input AST:

- **Props schema and defaults**: from `def.props.define` and `def.props.setDefaults` `ObjectLiteralExpression` nodes it reads prop names, the `type` string literal (`boolean` / `number` / `string` / `enum`), `options` array literal source text, and default AST expressions from `default` or `setDefaults` entries. Props without a default expression become `optional: true`; props with a default emit `default: <input AST text>`.
- **State declarations and initializers**: from `const <var> = def.state.bool|numberDiscrete|string(name, init)` AST it reads local variable name, TS type kind, state name literal, and initial literal (`0`, `'neutral'`, `false`). If `def.lifecycle.onCreated` calls `<state>.set(...)` on that state, the initializer skeleton is driven by that `.set` argument AST: a `isProvided(...) ? ... : ...` ternary yields the controlled-presence initializer with prop names extracted from `isProvided` and branch property accesses, and a direct prop read yields `read.get(props.<prop>)`; otherwise `initialize` returns the input initial literal.
- **Prop watches**: from `def.props.watch` callback AST statements it extracts watched state variable names and prop names (from `isProvided` literals or `run.props.get().<prop>` / snapshot property accesses) and emits `def.observe(props.<prop>, def.action(...))` guarded or unguarded sync actions.
- **Rules**: from each `def.rule({ when, intent })` AST it extracts the `w.state(<id>).<op>(<arg>)` comparison (`stateVar`, operator `eq`/`neq`/`gte`/`lte`/`gt`/`lt`, and threshold/literal argument text) and the `tw('<token>')` string literal token. Output rules emit `when: (read) => ...` with `read.get(<stateVar>)` and `style: tw(<input token literal>)`.
- **Expose and events**: `def.expose.state` names and handle identifiers come from call argument AST; `def.expose.event` event names come from argument AST literals, and their generic payload record types (`{ active: boolean }`, `{ count: number }`) are derived from `run.expose.emit` payload field names and AST-inferred field types (literals, boolean negation, state `.get()` types, or local `const next = ...` initializers). The `press.commit` event type literal, handler guard state, local `const` expressions, `isProvided` prop name, `.set` targets, and emitted payload AST are translated statement by statement.
- **Context and module links**: `createContextKey` key string literal and value member type come from AST call and type arguments; context `subscribe`/`provide` key identifiers, provided object field name, and consumed state variable names come from call/callback AST; context import specifiers come from `ImportDeclaration` AST. For a context provider, the child component export name and `./<sibling>` specifier are resolved by scanning sibling `.proto.ts` files on disk and matching the context consumer's context key identifier.

Only idiomatic 0.4 wiring skeletons are fixed (for example `def.state.define` initializer shape, `def.observe` action wrapper, `Presence` `'present'`/`'omitted'` branches, and host wrapper tags for slot or text rendering). Export names, prototype `name` strings, and declared prop key sets are checked equal before and after writing disk files.

### Bounded input scope and explicit rejection rules

Every target component and context module is parsed, validated, and rendered in memory before the first write. If any module falls outside the bounded scope, migration throws an `AssertionError` (`bounded codemod explicit rejection`) and leaves every project source file byte-identical on disk. Unmodeled calls or statements are never skipped silently.

Supported `props.watch` inputs:

- Block or concise arrow bodies. A concise body is one direct `<state>.set(<propPassthrough>)` call.
- Pure local snapshot aliases (`const p = run.props.get()`), which have no side effects and are subsumed by direct `run.get(props.<prop>)` reads.
- Unguarded `<state>.set(...)` where the argument is a direct read of a declared prop (or its `Boolean` / `Number` wrapper for matching prop types) and listed in the watch prop array.
- Single-statement `if (isProvided('<p>'))` guards without `else`, whose `then` performs one `<state>.set(...)` reading that same prop `<p>` and lists `<p>` in the watch prop array.

Context-only branches and default press branch:

- `context.provide`: one provide key with a single-field initial value equal to the matching declared prop default; no local state, expose, rule, or event registrations.
- In a `context.provide` component, `onCreated` and `props.watch` run only `run.context.update` to that same key and field from that prop (plus pure prop snapshot aliases), subsumed by reactive `def.context.provide`.
- `context.subscribe`: binds one local state variable via one unconditional `<state>.set(next.<field>)` callback and exposes only that state handle. `onCreated` runs only optional initial context reads of that state.
- In a `context.subscribe` component, combining with `props.watch`, `expose.event`, `event.on`, `provide`, or extra local states is outside scope and rejected explicitly.
- Default component branch: requires one `def.event.on('press.commit', ...)` and at least one `def.expose.event` handle; extra listeners such as `focus.commit` are rejected explicitly.
- `press.commit` bodies support `return`, `const` bindings, `.set`, `run.expose.emit`, and simple `if` guards without `else`. `else` branches are rejected explicitly.

All out-of-scope constructs throw before any write: unmodeled `def.*` methods, duplicate registration calls, provide and subscribe together, non-object or spread prop specs, undeclared `setDefaults` keys, multiple `createContextKey` exports, duplicate `onCreated` writes to one state, non-passthrough `props.watch` transforms, or a press handler without `expose.event`.

## ABI content lock and canonical sha256 algorithm

`expected-abi-lock.json` stores `schema`, `canonicalization`, `manifestExpectation`, a human-readable `abi` manifest, and `digests`. The `manifestExpectation` object holds package name, version (`0.3.0`), and core dependency range (`0.3.0`); those version facts are checked against `package.json` separately from content hashing.

The `abi` manifest combines consumer contract, shared IR ABI per component, and per-target host ABI modules:

- Consumer contract: `packageName`, `private`, sorted `dependencyNames`, and sorted `entryExports` read from disk `package.json` and `src/index.ts` AST.
- IR props: name, normalized type string (with `data:` references resolved structurally so type-table indices never leak into digests), `optional` from `Presence` types, decoded `default` value plus `hasDefault`, enum `options`, and numeric `constraints`.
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

## Negative controls and version independence

The suite verifies four independent controls on temporary disk copies:

1. **ABI semantic tamper**: changing migrated `label` from `type: 'string'` to `type: 'number'` or `defaultActive` default from `false` to `true` on disk compiles cleanly yet changes IR and target digests and fails lock comparison, while unrelated component per-component digests remain unchanged.
2. **Version string independence**: changing only `package.json` `version` leaves `abi` and every content digest byte-identical (lock comparison still passes), while the separate manifest version check observes the new version string. `abi` is verified to contain no `version` key or version value anywhere.
3. **Source-driven migration perturbation (pre-migration input edit)**: the test mutates original 0.3 fixture files on disk **before** migration: `counter.proto.ts` `setDefaults` `step` `1` to `3`, rule `gte(1)` threshold `1` to `5`, and `tw('text-primary')` to `tw('text-emerald-600')`, plus `toggle.proto.ts` `defaultActive` default `false` to `true`. After running the codemod it asserts the written 0.4 disk files contain `default: 3`, `>= 5`, `text-emerald-600` (and no `text-primary` or `>= 1` template values) and `defaultActive` `default: true`; all components compile `produced` with zero diagnostics; recomputed `digests.ir` and `overall` differ from the original lock and IR `step.default` is `3`; and compiled React runtime checks show omitted `step` adds `3` per press, `text-emerald-600` stays off at count `3` and turns on at count `6` (threshold `5`) while `text-primary` never appears, and omitted `defaultActive` initializes `active` to `true`.
4. **Located error diagnostics on real disk files**: invalid `.proto.ts` files (ambient `window`/`setTimeout` globals and unauthorized `onMounted` hook) are written into the temporary external directory. `analyzeProtoProgram` ambient diagnostics and producer hook diagnostics carry `location.file` paths whose `realpathSync` equals the real temp files, with line/column/length spans slicing the exact offending tokens on disk.

## Native support-crate build fingerprint boundary (C44)

ABI content digests bind IR semantics and emitted host source contracts rather than native support-crate build outputs. The minimum support-crate build fingerprint (Cargo build fingerprint and native crate build identity) belongs to unchecked C44 native acceptance and is outside this slice. Native Cargo/Rust and Flutter SDK runs likewise stay in C44 and CI native lanes.
