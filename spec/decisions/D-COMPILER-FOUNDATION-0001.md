# Build the Proto language compiler from independently defined semantics

## Decision

The 0.4 compiler starts from its own language definition and lowers authored prototypes into host source that approaches the best handwritten component of each host. Target-independent passes written for Proto UI's own concepts do the analysis and remove what can be resolved at compile time. Each host language and framework is described as data, and backends print.

## Rationale

**Why a compiler at all.** The Adapter already runs any valid prototype in a host at run time, and it pays for that generality on every instance. A compiler earns its place only by removing that cost: no code for capabilities a component does not reach, host mechanisms instead of a parallel runtime, and source that fits the conventions a consuming project already follows. Output that still carries a general runtime is the Adapter built a second time.

**Why the contract states observable results.** Several criteria used to describe mechanisms: a write set, a queue for reentry, a rollback. Every backend implemented them literally, beside the framework. Hosts already batch updates, keep state and order callbacks, and the language is restricted enough to resolve a segment's working view at compile time. Stating the result leaves the compiler free to pick the cheapest faithful realization, and the guarantee itself does not move.

**Why shared passes.** The targets span two languages and two update models, and more hosts will follow. When each backend did its own analysis, the three in-flight TypeScript targets each carried a planner of about 420 lines and the Rust generator re-derived read and write sets in a 765-line checker. None had a place to eliminate semantics, so all four JavaScript targets converged on one store-and-queue runtime behind a framework shell. One analysis recorded in the IR serves every printer, including the Rust generator in another process.

**Why a host is data.** Selecting a realization for each reached capability is the only decision that depends on the target. Keeping it in a description makes the choice reviewable as native, translated or emulated, the vocabulary Adapter profiles already use, and makes a new host a description and a printer.

**Why instance identity is the host's.** A component that outlives its host instance needs retention machinery outside the framework. On 2026-11-30 the React output placed a marker element through a portal into a detached fragment to detect removal on older React DOM releases. A profile that declares a bounded degradation for such a version is honest and costs nothing at run time.

**What stays at run time on React, and why.** React hands state to a render only. The existing traces let a listener read a projection the moment an event arrives, and let a second action in the same tick continue from what the first published. `useState` alone cannot serve either read, so each instance keeps the published values in a record that an action writes together with React's state. Vue refs, element fields and GPUI entity fields are readable where they are written and need no such record. The record is the only residue of local state; a draft, a signal queue and a store are gone because the segment's order is settled at compile time.

**Why the action queue stays for now.** Whether a dispatch issued from a listener runs at once or waits changes what that dispatch returns and what the listener reads next. That answer has to be the same on every target and in the general lowering, so it is its own decision and not a side effect of moving state onto the host.

**What the gap looked like.** On 2026-11-30 the generated React Toggle was 6,953 bytes minified, with its state in an external store that React subscribed to. A handwritten component with the same handle and the same request and acceptance behavior was 735 bytes and imported only React.

**Why a new host prints from segments only.** The general store-and-queue lowering is the runtime this work removes. Copying it into each new host is how three in-flight targets came to about 2,700 lines apiece. A host without that lowering gets a printer over what the middle end settles and refuses the rest with its reason. Each extension of segment resolution then reaches every such host at once.

**What three more hosts showed.** On 2026-12-01 Vue 3, Vue 2.6 and Web Components printed the ledger from the segments React prints, and each replayed one 19-step trace in Chromium with the observations of both React lowerings. No analysis changed for them. Their printers are 267, 242 and 410 lines: a host table, a component shell and four terms for a field and a signal. The minified Toggle was 3,363 bytes on Vue 3, 3,269 on Vue 2 and 3,541 as a custom element, against 5,806 on React. About 1,800 bytes of each are the action queue and the input readers that every TypeScript host still carries.

**Why Vue 2 has a `handle`.** Vue 2.6 has the Options API only, where props, state, computed values and methods share the instance. A projection often carries the name of the prop it reports, such as `value`, and cannot be a second member of that name. Projections and public actions are therefore gathered in one computed `handle`, which reads like the handle of every other host.

**Why a custom element refuses a platform name.** An element's public members share one namespace with `HTMLElement`. A prop named `prefix` or `title` would replace the platform's member for every consumer, and renaming it would give one component a different surface on one host. Refusing leaves the name with the author. A projection may share its name with the input it reports, as `value` does on an input element.

**When a custom element retires.** The Adapter and compiled synchronous elements check the latest disconnection in a microtask. A connection before that checkpoint preserves the instance and its view. An element still disconnected at that checkpoint releases its actions, listeners and generated view. A later insertion creates a fresh instance on the same element. Member calls on the element address its current instance. Queued actions keep the lease that admitted them, and native listeners are removed with their owner.

**Why the description spells an event.** Vue 3 matches a camelCase event to a listener in either spelling. Vue 2 matches the name exactly and a DOM template lowercases the listener, so its convention is kebab-case. CustomEvent listeners match the event type exactly, so the Web Components target keeps the declared name to match the Adapter. The target description records each convention and the printer uses it.

**What the IR does not say yet.** A controlled prop and the signal that requests its change are two unrelated declarations in IR v5. Vue's `v-model` and the `model` option need the pair. A printer must not recover it from names, so the controlled-value entries of the realization table stay claims until the IR declares the pair.

**What two hosts outside the target set showed.** Four of the five targets print TypeScript, so on 2026-12-01 two probes printed the same ledger for Flutter in Dart and for Qt Quick in QML. Both replayed the shared trace exactly, from printers of 235 and 211 lines over unchanged analyses. A pull host and a push host read different facts from one analysis, and Dart's sound types removed run-time input validation. The probes are evidence for the shape of the middle end and add no target.

**Why public names need a rule of their own.** Four of seven hosts give a component a carrier that already has members: the Vue 2 instance, `HTMLElement`, Flutter's `State` and Qt's `Item`. The authored Toggle's `activate` is a `State` lifecycle method, and `state`, `enabled` and `update` belong to every `Item`. Each printer refuses such a name today. A reserved-name list in the description, or a handle object on every host that has a carrier, would settle it once.

**Why the probes print text.** EMISSION asks for the host's AST and its mature printer. Dart's and QML's tooling runs in their own languages, as Rust's does, so a delivery target needs a generator in the host language that reads the forms from the wire. A probe prints lines without layout and lets the host's formatter and analyzer accept or reject them, which is enough to test the forms and too little to ship.

**Why the language grows from the official library, in its dependency order.** On 2026-12-01 no official prototype was written in the 0.4 language, and a trial compile of the Base Toggle produced thousands of diagnostics. The protocol contracts already define slots, events, anatomy, hooks and accessibility; the 0.4 authoring contract covered only three scenarios. Defining those semantics again for the compiler would create a second specification, and `SOURCE-COMPATIBILITY` requires one source to mean the same on both paths. So each step maps an existing protocol contract to an authoring spelling, an IR construct and a realization per target, starting with what the Base Button and Toggle need.

**Why pointer events come first, without their facts.** The six pointer medium events map one to one onto DOM pointer events on every Web host, so connecting them needs no runtime support. They carry Base's transient hover and press states. Their facts (`pointerType`, `pointerButtons`) need an event payload in the IR, which keys need too, so both wait for that construct; until then a connected action takes no arguments, and a target that cannot connect pointer events refuses them, as `C-EVENT-TYPE-0003-G` asks. Press start, end and cancel wait for a press state machine per host. Preventing Space's default action waits for a decision: `EFFECTS` leaves the source form of an input-deadline response undefined.

**Why each registration stays its own connection.** `C-EVENT-0005` makes equal registrations distinct. A host that takes one handler per event, such as a React prop, runs every registered action in order and then reports every failure, as separate listeners would; Vue's listener arrays and a custom element's separate listeners do this natively.

**Why a Vue provider hands down a function.** Vue's `provide` and `inject` already find the nearest provider in the component tree, through a `Teleport` too, and its reactivity already follows whatever a function reads. A function that reads the provider's state therefore gives a consumer the current value and its updates with nothing between them. A provided ref would need a watcher to keep it current, and a store with subscriptions is the runtime this work removes. Vue answers a missing provider with `undefined`, where the contract requires an error, so one support function per Vue version raises it.

## Rejected Alternatives

**LLVM or MLIR as the middle end.** LLVM ends at machine code or WebAssembly and has no backend that emits TypeScript or Rust source, so recovering `useState` or `cx.notify()` from its IR would be decompilation; EMISSION already forbids destroying component HIR into low-level operations. The passes that matter reason about segments, publication, signals and host mechanisms, which LLVM does not model. Its general passes are small on an IR of about twenty node kinds with acyclic control flow and no aliasing. Generic low-level optimization already happens after the compiler, in bundlers and JavaScript engines and in rustc with LLVM for the GPUI output. LLVM would also add a large native dependency for everyone who runs the compiler and a process start that exceeds the per-component time budget. MLIR's multi-level dialects are the right idea and carry the same weight without source emission. The middle end therefore borrows their structure: a pass manager, analyses apart from transforms, verification after each pass, and small before-and-after IR tests. LLVM remains a sound choice for a future backend whose output is machine code or WebAssembly.

**Improving each backend by hand.** This repeats every analysis once per host and lets hosts drift apart. It is how the shared runtime shell spread to four targets.

**A shared runtime core linked into compiled output.** A core that implements transactions, tasks and Context once would make Adapter and compiled behavior agree by construction, and it would also ship the Adapter's generality inside every compiled component. The shared core belongs to the Adapter path. The two paths share the contract, the IR and the behavior traces.

**Keeping the previous compiler.** Its parser, type machinery, runtime templates and tests encoded implementation history instead of defined semantics, and four emitters had copied one runtime into string templates. Issue 1809 records that review.

## Guardrails

- A pass exists only if it names the runtime structure it removes and the comparison with a handwritten component shows the difference.
- The middle end does not optimize for speed in general. Inlining and folding serve output that reads as handwritten.
