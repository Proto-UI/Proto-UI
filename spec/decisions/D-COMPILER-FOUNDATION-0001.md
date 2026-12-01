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

## Rejected Alternatives

**LLVM or MLIR as the middle end.** LLVM ends at machine code or WebAssembly and has no backend that emits TypeScript or Rust source, so recovering `useState` or `cx.notify()` from its IR would be decompilation; EMISSION already forbids destroying component HIR into low-level operations. The passes that matter reason about segments, publication, signals and host mechanisms, which LLVM does not model. Its general passes are small on an IR of about twenty node kinds with acyclic control flow and no aliasing. Generic low-level optimization already happens after the compiler, in bundlers and JavaScript engines and in rustc with LLVM for the GPUI output. LLVM would also add a large native dependency for everyone who runs the compiler and a process start that exceeds the per-component time budget. MLIR's multi-level dialects are the right idea and carry the same weight without source emission. The middle end therefore borrows their structure: a pass manager, analyses apart from transforms, verification after each pass, and small before-and-after IR tests. LLVM remains a sound choice for a future backend whose output is machine code or WebAssembly.

**Improving each backend by hand.** This repeats every analysis once per host and lets hosts drift apart. It is how the shared runtime shell spread to four targets.

**A shared runtime core linked into compiled output.** A core that implements transactions, tasks and Context once would make Adapter and compiled behavior agree by construction, and it would also ship the Adapter's generality inside every compiled component. The shared core belongs to the Adapter path. The two paths share the contract, the IR and the behavior traces.

**Keeping the previous compiler.** Its parser, type machinery, runtime templates and tests encoded implementation history instead of defined semantics, and four emitters had copied one runtime into string templates. Issue 1809 records that review.

## Guardrails

- A pass exists only if it names the runtime structure it removes and the comparison with a handwritten component shows the difference.
- The middle end does not optimize for speed in general. Inlining and folding serve output that reads as handwritten.
