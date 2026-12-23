# The 0.4 authoring input

The [authoring contract](../../spec/contracts/C-COMPILER-AUTHORING-0001.yaml) chooses the API spellings below for the already accepted [foundation semantics](../../spec/contracts/C-COMPILER-FOUNDATION-0001.yaml). Its [independent cases](../../spec/tests/T-COMPILER-AUTHORING-0001.yaml) define observable expectations. This page explains those choices and the complete example sources; it does not add a language rule.

## Scope & Limits

**Implementation status:**

- The shared TypeScript Program reads all three versioned inputs from disk. Compiler-owned typed intrinsic declarations bind `@proto.ui/core/authoring` for source lowering.
- `@proto.ui/core/authoring` exports runtime `equals` for structural equality parity with compiled targets; the remaining 0.4 authoring runtime exports, Adapter execution and common-source consumer migration remain open.
- The readonly Badge, controlled Toggle and both async Tabs exports have run as ordinary React and native Rust GPUI components. Both hosts recorded the same checked IR and source closure for each selected export.

The `.proto.ts.txt` files contain complete TypeScript examples outside the ordinary workspace build. The source producer resolves imports, runs the reached modules and setup with a recording `def`, and lowers the recorded declarations. Lint analyzes sources without running them.

Static frontend status remains `partial` with `analysisComplete: false`. A program-specific lint report may finish its implemented checks and report `analysisComplete: true`; it has not run production or target emission. Source validity is `false` for a proven violation, `true` when those checks complete without one, and `null` when unresolved.

The Tabs example covers selection and loading. The full anatomy, keyboard, activation, focus, controlled-selection, accessibility and indicator protocol remains separate work. Its explicit loader is a scenario dependency, not a new platform-extern blocker for ordinary official prototypes.

Registered-consumer migration and Adapter conformance require source manifests, verified transformation and independent execution.

### How the producer runs setup

The producer runs setup to record the declarations it reaches through branches, loops, helpers and early returns. Runtime functions retain their declared phases and are lowered from source; they are not sampled at build time to infer runtime branches.

- The producer tags each call with its site, each function with its declaration and captures, and each object literal with its node.
- It runs the tagged modules in a separate `node:vm` context with a two-second limit. What reads the clock, randomness, locale or collector throws. Only modules in the source graph and the authoring library load.
- Each `def` method lowers its call at the site the run records. Behaviors, actions and renderers are lowered from source with explicit captured values and a separate environment for each closure. The bridge creates no literal or function AST stand-ins.
- Setup equality imports Core's recursive comparison through `@proto.ui/core/value-equality`. The recorder classifies records and handles by identity. Scalars retain exact language equality, including `NaN` and signed zero.
- Call tagging keeps the receiver, even through parentheses and type assertions, and reads the member before the arguments. Calls through `super`, private members and optional chains keep their native references; an authoring call that cannot be tagged is compiler-missing.

The context keeps runs deterministic and bounded; it is not a security boundary. A run that throws or times out is compiler-missing. These rules keep what the compiler reads equal to what the runtime reads:

- **Observed data must stay unchanged.** A lowered function cannot read a binding written anywhere. The run snapshots literals, rechecks reachable data at capture, and again after setup and its promise jobs. A change declines even if setup restores the value or catches the refusal. Nothing is frozen.
- **Setup reaches only its own realm.** Handles, `def`, the library, errors and primitive methods are the run's. As at runtime, a trait such as `asFocusable()` returns one facade per component, and `tw(...)` an open `{ kind: 'tw', tokens }`.
- **The compiler runs author code only inside the run.** Getters, setters, `accessor` fields, `Proxy` and string code refuse, as the compiler reads data at other times than the runtime. Only module records keep TypeScript's re-export getters. Of a thrown value it reads a data `message`.
- **A refusal stays one.** Each refusal above, a `declare`-only name, a missing global, `globalThis` itself and an import-cycle read refuse where read, even if author code catches the error. Promise jobs run after each call; a `def` call from one comes after setup, which the runtime rejects, so it declines.

An optional call such as `hook?.()` records no site, so it is compiler-missing. `console` exists and does nothing. Each call ends by handling the promises it made, so a rejection setup leaves unhandled stays its own, as at runtime. Functions keep inferred names. A method reading `super` or a function under a computed key runs as written, unlowered.

## Author-facing operations

The entry remains `definePrototype({ name, setup(def) })`. Existing `@proto.ui/core` consumers retain their historical API until a verified common-source migration is ready. Legal helpers remain ordinary authored functions; the compiler resolves and analyzes their bodies instead of requiring every declaration to appear directly inside one setup body.

Setup calls the actual function value selected by JavaScript evaluation, including imports, helpers, methods and factory arguments. Its branches and loops register only the declarations they reach. A type assertion cannot select a different implementation or manufacture authoring provenance.

Behaviour and renderer helpers still use static lowering after setup. That path must resolve the actual helper body and its captures; a type-picked signature is not an implementation. Unresolved helpers, recursive render helpers and unknown values where a literal is required remain compiler-missing. The following folding rules describe that remaining static path, not setup execution.

Folding a call binds its arguments as the runtime does:

- a `this` parameter takes none, a rest parameter takes the rest, and a spread of a known array expands;
- a default replaces a missing or `undefined` argument, and runs again on every call, with any allocation in it;
- under a default, an argument whose type admits `undefined` leaves the parameter unknown;
- each call binds its parameters afresh, so an unknown parameter never reads a value from another call.

A folded object keeps runtime order: a later entry wins. A computed key folds when its expression does, an enum member included. An entry the compiler cannot read, such as a spread of an unknown value, an accessor or a computed key that does not fold, hides the entries before it; a spread of `null`, `undefined` or `void 0` adds nothing.

A record or tagged literal lowered for the runtime reads its fields the same way, and an entry it cannot read is compiler-missing.

Authoring options fold the same way, as the runtime builds them: a declaration's `name` and `setup`, prop schemas, `state.define`, `task` and `declareExtern` options, anatomy family roles, focus and label options, capability options, render options (`el` and `child` options, SVG attributes), rule options and event responses.

- An option that an entry the compiler cannot read may set is compiler-missing, and so is a `__proto__:` entry, which sets the prototype.
- Each function option retains its own closure captures. Two calls to one factory can produce different environments; lowering cannot flatten those environments into one parameter map.
- A missing or empty prototype or hook name is source-invalid (`PUI_STATIC_NAME`), as at runtime. A name the compiler cannot fold is compiler-missing.
- An extern's or anatomy family's options are read where its call runs, so a factory reads its own arguments, and a factory called twice declares two.
- A capability's mode, policy and option keys are checked against its declared schema. Text control reads `lineMode`; other mode-bearing capabilities read `mode`. Unknown keys and forged callbacks diagnose instead of disappearing.
- A capability's inputs and callback lower from the values recorded at the call. A handle that setup already made retains its identity, including through helper-built records. A callback must be a recorded action handle.
- Render options lower from captured values or their actual source expression and scope. Unknown `el` and `child` keys diagnose. A tag must resolve to an implemented portable tag from `HTML_TAGS`; dynamic or unsupported tags report compiler-missing rather than becoming `div`. Children currently require an array literal or `undefined`.
- Behavior and renderer helpers resolve to an actual body and captured environment; a `this` parameter takes no argument. A callee selected only at runtime is compiler-missing unless an explicit lowering handles it. A renderer operation requires the bound renderer capability, not merely a method with the same name.
- A renderer, render helper or geometry case body may hold only const, function and type declarations and its return. Any other statement, such as an `if` or an assignment, is compiler-missing. A helper that returns text may branch.
- An object a setup const holds, or a setup or hook returns, reads its handles the same way: a later entry wins, a spread of such an object merges its handles, and a method holds none. A spread of `null`, `undefined` or `void 0` adds nothing.
- Any other spread in a handle object, or a computed key that does not fold, hides the handles before it, so reading one is compiler-missing. A spread call runs as setup code.

Unknown prop schema kinds, lifecycle methods and expose/context operations are diagnosed even when TypeScript assertions suppress static checking. `onCreated` and `onUnmounted` keep distinct registrations. `onMounted` has no supported spelling and never aliases unmount. The [fail-closed source cases](../../packages/compiler/test/producer-fail-closed.node-test.mjs) exercise these boundaries.

| Author operation | Meaning in this input design | Governing foundation criteria |
| --- | --- | --- |
| `def.props.define(schema)` | Declare typed readonly handles; fields select a default or explicit optional presence | `VALUES`, `RESULTS`, `PHASES` |
| `def.state.define<T>(name, { initialize(read) })` | Declare an owned state location and an initializer that runs once per logical instance | `PHASES`, `LIFETIME` |
| `def.derive(name, read => value)` | Pure readonly computation with dependencies from actual reads, including helpers | `DEPENDENCIES`, `TRANSACTIONS` |
| `read.get(handle)` / `renderer.get(handle)` | Read a typed value from the appropriate consistent view | `VALUES`, `DEPENDENCIES` |
| `def.action(name, (run, ...args) => body)` | Declare an action and its concrete argument/outcome types | `PHASES`, `TRANSACTIONS`, `PUBLIC` |
| `run.get(handle)` / `run.set(state, value)` | Read the current segment, including its pending writes, or stage an owned write | `TRANSACTIONS`, `CAPTURES` |
| `def.expose.state(name, handle)` / `def.expose.action(name, action)` | Publish readonly projections and declared actions under semantic names, non-empty and unique as at runtime; a named hook installs once. A name the compiler cannot know, or a repeat it cannot show the runtime reaches, is compiler-missing | `PUBLIC`, `CONTROLLED`, `STYLE` |
| `def.expose.event<Payload>(name)` / `run.emit(event, payload)` | Declare a typed event and publish it only after successful segment completion | `CONTROLLED`, `FAILURE`, `EFFECTS`, `REENTRY` |
| `def.expose.controlled(prop, event)` | Pair an optional controlled prop with the declared event that requests its next value | `CONTROLLED`, `PUBLIC`, `IR` |
| `def.event.on(eventName, action)` / `def.lifecycle.onCreated(action)` | Explicitly connect owned input or creation to an action. The compiler lowers `press.commit` on a button root and the six `pointer.*` medium events on any root; the [library coverage](library-coverage.md) lists the rest | `PHASES`, `REENTRY`, `LIFETIME` |
| `return renderer => renderer.el(...)` | Declare pure portable view structure and dynamic values | `IR`, `DEPENDENCIES`, `EMISSION` |
| `renderer.child(prototype, { key, props })` | Declare a real typed child invocation with logical key identity | `IR`, `LIFETIME`, `PUBLIC` |
| `tw(...)` selected through pure helpers | Produce style tokens without a second interaction-state owner | `STYLE`, `DEPENDENCIES` |
| `equals(left, right)` from `@proto.ui/core/authoring` | Explicit structural equality for records, lists, `Option`, `Presence` and `Result` (IEEE numeric comparison, handle identity) | `VALUES`, `EQUALITY` |
| `createContextKey<T>(name)` | Declare nominal typed key identity; a shared module key is one legal pattern | `CONTEXT` |
| `def.context.provide(key, read => value)` / `def.context.consume(key)` | Declare a pure provider projection and a required logical subscription | `CONTEXT`, `LIFETIME` |
| `def.task(name, { policy }, async (task, ...args) => body)` | Declare a task owned by the instance, with `latest`, `parallel` or `serial` policy | `ASYNC`, `CAPTURES`, `LIFETIME` |
| `run.start(task, ...args)` / `run.cancel(task)` | Stage explicit task scheduling/cancellation on successful commit | `ASYNC`, `FAILURE`, `EFFECTS` |
| `task.get(handle)` / `task.set(state, value)` | Access the currently executing task segment without exposing a retained writable transaction view | `ASYNC`, `TRANSACTIONS` |
| `await task.await(extern, ...args)` | Example form for an owned async operation with a post-commit host call and typed result | `ASYNC`, `EFFECTS`, `EXTERNS` |
| `declareExtern<Arguments, Result>({...})` | Declare an atomic typed boundary with effect, owner lifetime and target set; actual bindings are still required | `EXTERNS`, `COMPLETE` |

Every legal `await` commits and resumes in a fresh scheduled segment, even for an already-ready value. `task.await` is the examples' explicit operation form; it is not a new ban on other valid owned await expressions. The task capability follows the current segment internally; it never exposes a writable transaction reference that can be held across suspension.

- `Presence<T>` is `omitted` or `present(value)`, separate from a business `Option<T>`, which is `none` or `some(value)`. `null` and `undefined` are not Proto values.
- `Result<T, E>` is the typed `ok(value)` / `err(error)` result. Discriminated records carry `kind` and either `value` or `error`; a handled error is data.
- Explicit cancellation, latest supersession and owner termination are distinct scheduler outcomes, not fabricated business failures or successes.
- `==` and `!=` are valid between two operands of one scalar type, where they mean `===` and `!==`. Between operands whose types can differ they are source-invalid.

A part with a style rule or an accessible role returns the element that carries it, such as `renderer.el('div', {}, [renderer.slot()])`. React and Vue diagnose a rule or role on a bare `renderer.slot()`, because they have no element to put it on. A part that only passes content through may return the slot.

- Compiled React and Vue draw that element as the component's root. A compiled custom element holds it as a child.
- The runtime Adapters always draw one host root and put the rules on it. A returned `div` or `span` without style, `disabled` or `tabIndex` stands for that host root, whatever it contains, so flex, grid and gap rules reach the children. Any other root is drawn inside the host root. The host tag comes from the Adapter's `rootTag` option, `div` by default. [Bridge test](../../packages/compiler/test/wave0a-6b-core-04.node-test.mjs) · [Card layout in Chromium](../../packages/compiler/test/root-layout-hosts.node-test.mjs)

The table is not a complete implementation inventory. The foundation also requires checked integers, Unicode scalar operations, typed conversion failure, all effect classes, real view-commit acknowledgements and the remaining independent traces. A frontend can report those missing capabilities without inventing source restrictions. Neither `as` nor `==` is rejected just for its spelling; actual types, origins and defined operations govern admission.

## Complete input 1: readonly Badge

[readonly-badge.proto.ts.txt](examples/readonly-badge.proto.ts.txt) contains the whole prototype and its `badgeStyle` helper. Its motivating consumer is Shenko's transport badge: the caller already owns the transport decision and provides label/tone. This example keeps that responsibility outside the prototype.

| Existing author intent | 0.4 input | Independent observation |
| --- | --- | --- |
| Read caller label and tone | Readonly prop handles | New input updates both public projections and the view |
| Request a render after label changes | Automatic dependency from `renderer.get(props.label)` | Updating the input updates the generated view without an author `watch` or `update` |
| Choose appearance from tone | Pure `badgeStyle` helper and derived style handle | Known tone adds its token; unknown tone retains the common token |
| Keep transport logic in the caller | No transport task, timer or network access | Pure recomputation produces no effects |

The Badge consumers exercise one mounted generated component:

- Chromium observes the DOM label, computed color, nested dot width and public `label` and `tone`.
- The headless GPUI host observes those projections and the painted label, chip and nested dot.
- Both cover `Offline`/`offline`, `Connected`/`online` and an unknown tone retaining common appearance. Separate backend controls take checked IR directly.

See the [React consumer](../../packages/compiler/test/react-target.node-test.mjs) and [GPUI consumer](../../packages/compiler/test/gpui-target.node-test.mjs).

Renaming or extracting a reached helper must preserve behavior.

## Complete input 2: controlled Toggle

[controlled-toggle.proto.ts.txt](examples/controlled-toggle.proto.ts.txt) contains an active-value owner, typed change requests, a disabled guard, a public action and a view. It is a complete controlled-value scenario, not the full Base Toggle definition: focus, accessible semantics, transient pointer/press state, labels and the full semantic-event host path remain governed work.

The `active` prop declares `optional: true, controlMode: 'fixed-instance'`.

- Initial presence selects controlled or uncontrolled mode. Controlled values may change; changing presence within one logical instance is rejected by that input schema.
- A new instance/key may select a different mode. Other defined transition policies remain possible; fixed-instance mode is this example’s schema, not a language-wide ban.

| Input and action | Actual projection | Request |
| --- | --- | --- |
| Create with present `active: false`, then activate | Remains `false` | `activeChange({ active: true })` |
| Activate again while the owner delays | Still `false` | Another request for `true` |
| Owner rejects the request | Still `false` | No invented acceptance |
| Owner publishes `active: true` | Becomes `true` | Publication is distinct from the earlier request |
| Create with `active` omitted and `defaultActive: true`, then activate | Commits `false` | Request for `false` |
| Activate while disabled | Unchanged | None |

The local initializer executes once. Changing `defaultActive`, hiding or physically remounting that same instance does not reset it. The action's derived reads use its current transaction view, public emission occurs after successful publication, and implicit callbacks queue rather than reentering a partially completed action. Owned input connections and captured handles retire on terminal disposal.

The source producer follows the narrowed `Presence<boolean>` from `run.get(props.active)` and retains named event fields in checked IR. For `--name ControlledToggle`:

- React reads `handle.active` and `handle.disabled`, receiving `{ readonly active: boolean }` through `onActiveChange`.
- Rust selects controlled mode with `active: Some(false)` and local mode with `active: None`.
- Rust reads `projection().active()` and matches `ControlledToggleSignal::activeChange(payload)` to read `payload.active`.

The [React cases](../../packages/compiler/test/controlled-source-react.node-test.mjs) and [GPUI cases](../../packages/compiler/test/consumers/gpui/tests/controlled_source/mod.rs) cover typed requests, input validation, retained instances and queued owner acceptance.

## Complete input 3: Context and owned async Tabs

[context-owned-async-tabs.proto.ts.txt](examples/context-owned-async-tabs.proto.ts.txt) contains a nominal Context key, a typed atomic loader declaration, a pure label helper, an async panel and its owner prototype. The owner exposes `value` and `select`; the panel exposes its discriminated `panel` state, its readonly `label`, and `reload`/`cancel` actions.

The created panel explicitly starts loading through `def.lifecycle.onCreated(reload)`. An ordinary Context change only invalidates its pure readers; this example does **not** automatically start another load. A consuming application can invoke the declared `reload` action when it wants that behavior. No renderer or derivation starts a task as a side effect of recomputation.

| Trace | Required observation |
| --- | --- |
| Create at `alpha`; loader result is already ready | `loading(alpha)` commits before a fresh segment handles that result; a host may coalesce painting, but the logical commit boundary remains |
| Start at `alpha`, select `beta` while pending, do not reload | The task remains eligible; captured `requested` is `alpha`, fresh Context read is `beta`, and the authored guard publishes `stale(alpha, beta)` |
| Explicitly invoke `reload` while an older load is pending | `latest` starts the new invocation and withdraws the old invocation's future submission eligibility |
| Loader returns typed `err` | The task handles it and commits the `failed` projection; no automatic rollback is invented |
| Invoke `cancel` | The action commits its explicit `cancelled` projection and cancels owned invocations; no fake loader success/error is generated |
| Replace the nearest provider with an equal-valued provider | Release the old subscription and resolve the new identity; do not cancel solely because Context changed |
| Reorder or temporarily detach the stable keyed panel | Retain the logical instance and owned task while recomputing applicable logical Context/host binding |
| Remove the panel or end its owner | Withdraw submission eligibility and cancel cancellable external work; uncancellable late results cannot write to an old or replacement instance |

The example's visible `cancelled` value is written by the explicit cancel action. Disposal does not write another value into a dead component. Scheduler evidence separately distinguishes completion, explicit cancellation, supersession and owner termination. The task's local `requested` value crosses suspension; its writable transaction view does not.

The synchronous Context fixture exercises nominal provider identity, required reads and stable keyed composition in React and GPUI.

Both original Tabs exports exercise tagged state, creation-triggered tasks, fresh post-await reads and the typed loader binding. React uses a loopback fetch; GPUI reads files. Each independently observes the outcomes above, and both emitters locate missing registration at the reached await.

[React consumer](../../packages/compiler/test/tabs-source-react.node-test.mjs) · [GPUI consumer](../../packages/compiler/test/consumers/gpui/tests/tabs_source/mod.rs)

## Migration and executable completion

Implement the authoring exports and their Adapter path together with the shared frontend; keep the old API intact in its historical scope until an actual common-source migration is ready. Then record the same entrypoints, resolution configuration and per-file source digests for Adapter and compiler. Host bindings may differ by target; authored component and helper bytes do not.

Upstream owns delivering and verifying official and registered-consumer migrations. When a general autofix is not safe, finish the concrete migration and establish verified tooling and preconditions.

The [source/lint projection](source-compatibility-and-lint.md) covers undetermined source, missing implementation, safe migration and the full inventory. The [implementation sequence](atomic-lowering-completion.md) maps all 29 criteria into M1–M3 and the remaining three targets.

Badge, controlled Toggle and the selected async Tabs scenario have source-bound React/GPUI observations. Other primitives, Vue 2, Vue 3, Web Components and common-source Adapter execution still require implementation and consumer evidence.
