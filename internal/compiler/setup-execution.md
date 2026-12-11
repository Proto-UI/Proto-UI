# Setup execution

On 2026-12-10 the owner decided that the compiler runs `setup` with a recording `def` instead of reading it statically. This page records why, what runs and in what order it lands.

## Why

`setup` is ordinary TypeScript that runs once per instance. The producer instead pattern-matched it with four AST walkers, each with its own subset of the language and its own environment. Whatever a walker did not recognise was skipped or given a default.

That is fail-open. An independent audit compiled twelve sources with no diagnostic and wrong behaviour:

- a registration under `if`, `&&`, `for` or `try` was dropped;
- a handle picked by a conditional lost its `expose` or `onCreated`;
- `view.el(TAG)` with `const TAG = 'button'` printed `div`.

Running `setup` leaves one answer to what it declares, and JavaScript gives that answer. The walkers' disagreements are root causes A and B in the [review rules](review-rules.md).

## What runs

1. The frontend's source gate runs first, so source-invalid input never executes.
2. A transform tags each function expression and declaration with an id and a lazy capture of the bindings it closes over. It tags each call site with an id too. The checker still sees the original nodes.
3. The tagged modules of the entry's source closure run in `node:vm`. `@proto.ui/core/authoring` resolves to the recording runtime; any other import outside the closure fails.
4. The recording `def` returns a handle for each declaration and records each call with its call-site node. Type arguments, spans and diagnostic locations come from that node.

Behaviour bodies and the renderer are still lowered from their AST, because their reads depend on run-time state. Their environment is the captured values:

- a handle becomes its IR id;
- data becomes a literal;
- a function becomes its tagged declaration and its own captures, keyed by the function object.

Two closures of one declaration are two objects, so they lower separately. That clears `R1-cache-keyed-by-declaration` by construction.

## What the recorder owns

There is no executable authoring runtime yet, so the recorder defines these rules and the differential test checks them:

- A hook installs once per name, and exposed keys follow the runtime's rejections.
- A throw from the authoring surface's own rejection is source-invalid. Any other throw in `setup` is `PUI_COMPILER_MISSING` at the throwing call site.
- `Date`, `Math.random`, timers and host globals throw inside the sandbox. A value that changes per run never freezes into compiled output.
- A behaviour that captures a `let` is a diagnostic. The capture is read when the body lowers, after `setup` ends.
- Execution has a time limit.

The sandbox is not a security boundary. It runs the author's own source, as a build configuration does.

The test oracle (`test/fixtures/reference-authoring.mjs`) stays a separate implementation. If the recorder and the oracle shared code, the differential test would check `setup` against itself.

## Order

Each slice removes more than it adds and passes the gates in the review rules. Its acceptance corpus is the audit's twelve cases, the differential test's debt rows and the probe comparison, with no produced output changing to a different produced output.

1. **Setup registration.** Execute `setup` and build registrations from the records. Delete the setup walker's argument readers (`resolveHandle`, `evalSetupBody` and the literal-only option reads). Amend criterion `C-COMPILER-AUTHORING-0001-ENTRY`, which today says the compiler does not execute `setup`, and `authoring-surface.md` in the same change.
2. **Body environment.** Lower behaviour bodies and the renderer against captured values. Delete `evalStatic`'s declaration reads, the producer's `resolveConstExpr` reads and `isContextParam`. The frontend keeps `resolveConstExpr`: its source gate runs before `setup` does.
3. **Fail closed.** Whatever statement or value lowering cannot read is `PUI_COMPILER_MISSING`.

Slice 1 landed in #2507. Its differential rows for a `this` parameter, a hook passed through a helper parameter and two closures of one helper now match the reference run, and the `R1` and `R2` baselines fell with it.

The fix order's step 0, a fail-closed pass over the old walker, is superseded by slice 1. The 0.4 compiler has no released users, so that pass would protect nobody before slice 1 deletes it.

## Evidence

A scratch spike ran this on one source with a recording `def`. It recorded:

- the `onCreated` under `if (FLAG)` and the `expose.state` under `FLAG &&`;
- `useFlag(def, 'on')` with its `'on'`;
- `tagged('a')` and `tagged('b')` as two distinct closures;
- the renderer's capture of `TAG = 'button'`.

Every record mapped back to its call-site node with its type arguments.
