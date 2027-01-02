# Compiler review rules

Read this before changing `packages/compiler`. A compiler diagnostic is preferable to successful emission with different behavior. Review binding identity, source phases and observable outcomes. Execute generated behavior to establish correctness.

## Scope & Limits

The [foundation contract](../../spec/contracts/C-COMPILER-FOUNDATION-0001.yaml) owns semantics. These rules describe review obligations and current implementation gaps. Earlier static-setup defects are historical evidence, not a description of today's recorder. The architecture counter remains a bounded source-shape check; its rules and baselines are unchanged by this document.

## Current architecture

| Stage | Current implementation |
| --- | --- |
| Setup | Reached author modules and setup execute with a recording definition; actual closure captures retain identity |
| Runtime functions | Initializers, derivations, actions and renderers are statically lowered in their declared phases |
| Middle end | Checked passes expand helpers, lower controlled inputs and realize commits before collecting host facts |
| Output | Target descriptions select host mechanisms; printers consume shared facts; all six targets emit through native ASTs with zero CodeWriter or string-reparse bridges |

The remaining static readers must agree about what a binding holds, which body a call runs and how its arguments bind. Executing setup removed the old registration walker; it did not eliminate every runtime-function lowering gap.

## How a change is checked

| Gate | Evidence |
| --- | --- |
| `architecture.node-test.mjs` | Counts the prohibited source shapes below. Counts must equal their checked-in baseline; removing debt lowers that baseline in the same diff |
| `differential.node-test.mjs` | Executes authored setup against an independent test surface and compares first renders with generated React |
| `reference-lowering.node-test.mjs` | Independently executes a bounded semantic-HIR slice without production lowering or scheduling |
| Real host consumers | Exercise emitted code, host types, publication, input and lifetime behavior |
| Goldens | Record emitted source and rejection changes across the complete source inventory |

A differential row marked `debt` records an unresolved outcome. A repair removes that mark only when the behavior passes. A silent-wrong-output fix includes a discriminating case that fails before the repair and passes afterward.

Tests share their helpers in `packages/compiler/test/fixtures`. [`loadGenerated`](../../packages/compiler/test/fixtures/load-generated.mjs) runs generated TypeScript for every Web target. Import a helper from there instead of copying it into a test file.

`pnpm check:compiler-gates` runs the local architecture and differential gates. The pre-commit hook invokes them for compiler and review-rule changes; missing or stale imported packages are built first. Additional focused host tests follow the affected behavior. Timing depends on whether those dependencies already exist.

## R1: read a value through its binding, never choose it by its type

The checker describes possible values; it does not choose the value a program supplies. Setup recording supplies actual captured values. Static behavior and renderer lowering must preserve those bindings. Types describe value domains and do not select a helper body, parameter role or captured value.

Context methods, including task awaits, require the actual authoring context binding or a tracked alias. The binding check also applies to objects with a compatible type or a method named `await`.

| Rule | Forbids | Why |
| --- | --- | --- |
| `R1-checker-picks-body` | `getResolvedSignature` choosing a body | A signature can identify a union member, base declaration or bodiless overload instead of the actual callee |
| `R1-type-name-picks-role` | Picking a context or renderer by a type name | A same-named user type or annotation does not create a capability |
| `R1-second-value-reader` | `resolveConstExpr` beside a separate value reader | Readers with different environments disagree on aliases, factories and declarations |
| `R1-raw-parameter-position` | Binding with `fn.parameters[i]` or positional `paramsOf(...).forEach((p, i)` argument indexing | A `this` parameter consumes no argument; defaults, rest and omitted arguments need one binding rule; `paramsOf` index-callback loops indexing `args[i]`/`args.slice(i)` bypass a bare `.parameters[` count |
| `R1-cache-keyed-by-declaration` | Caching helpers only by declaration | Two closures of one declaration can retain different values |

`R1-raw-parameter-position` also counts paramsOf index-callback loops (forEach with a parameter index) alongside parameter subscripts, so positional binding cannot evade the gate through a paramsOf alias.

Current documented baseline at C58 F-07 closure (ratchets only downward toward zero; producer.ts and frontend.ts stay at zero):

- `src/producer/static-eval.ts` holds 1 counted occurrence: the `evalStatic` helper-parameter fold loop indexing `args` by position. Converge it to the shared binding rule when static parameter evaluation is next touched.

## R2: an unreadable value produces a diagnostic

Using an unknown value must report `PUI_COMPILER_MISSING` at the relevant source. Falling back to another interpretation, dropping a binding or returning an empty result can turn an unsupported program into a different successful program.

| Rule | Forbids | Why |
| --- | --- | --- |
| `R2-binding-dropped` | Deleting a parameter binding because it is not a handle | Static values and defaults would disappear before the helper executes |

The counter sees only some shapes. Review every fallback after a failed read and every empty result treated as successful absence.

### Historical setup failures and current handling

| Earlier failure | Current mechanism |
| --- | --- |
| Registrations under `if`, `&&`, loops or `try` disappeared | Setup executes once in the recording environment; reached registrations are recorded |
| Conditional handles lost their registrations | The recorder passes the actual selected handle and its identity |
| A constant element tag became `div` | The producer resolves supported tags and diagnoses unsupported or dynamic tags |
| Two factory calls shared one capture environment | Separate recorded function values retain separate environments |

The recording environment has bounded execution and explicit authoring operations. Unimplemented behavior-body or renderer constructs still require diagnostics. The [setup tests](../../packages/compiler/test/setup-run.node-test.mjs) and [fail-closed tests](../../packages/compiler/test/producer-fail-closed.node-test.mjs) cover these boundaries.

## R3: produced IR is valid IR

The producer validates the complete component before returning `produced`. If the shared validator rejects malformed IR, callers receive `unavailable` with a `proto/checked-ir` diagnostic, the source location and the validator's binding path. This records a compiler gap and leaves source validity unchanged. Unexpected exceptions propagate.

| Rule | Requires | Current gap |
| --- | --- | --- |
| `R3-produce-validates` | Validate production output before returning it | One shared validation call covers the root and nested components |

The [producer tests](../../packages/compiler/test/producer-fail-closed.node-test.mjs) exercise a missing required argument and its explicit counterpart. Omitted or explicitly undefined arguments can use scalar literal defaults. Initializers that need the callee's parameter environment receive a diagnostic. Target emission still validates direct IR input and every middle-end rewrite.

### Preserve evaluation and control flow

- Synchronous helper arguments are values at the call site. Expansion captures a state read before the helper can write that state.
- A helper return resumes its caller; a failure ends the enclosing segment without publication.
- Branch-local bindings stay inside their scope. Every referenced value has a checked type.
- A switch must implement fallthrough and break, or decline the unsupported form. Filtering out break statements does not implement switch semantics.

The shared helper and segment passes implement the first two rules. Switch lowering assembles each selected case with its fallthrough tail and stops at a top-level break or return. Tagged defaults cover the remaining variants; a missing default continues after the switch. Conditional and labeled breaks diagnose unsupported source. The [source switch regression](../../packages/compiler/test/source-switch.node-test.mjs) executes generated React against the same body as ordinary JavaScript.

Operand evaluation remains observable even when its result is known. Token construction retains argument evaluation. Static switch cases and anatomy names accept literals or previously evaluated locals; inline computations that cannot preserve evaluation at those boundaries receive a diagnostic.

## R4: printers print the selected realization

The middle end owns reachability, reads and writes, effects, publication, observers, task continuations and ownership facts. A printer consumes those results. If a new output path needs a missing fact, add it to the shared analysis with a real consumer and a behavioral test.

| Rule | Forbids | Why |
| --- | --- | --- |
| `R4-printer-derives-facts` | Searching behavior bodies with `walkStmts`, `stmtHas` or `stmtTerminates` to rederive facts | Independent analyses can select different transaction or lifecycle behavior |
| `R4-emit-reparses-source` | Calling `ts.createSourceFile` inside `src/emit/` or `src/hosts/` | Language backends build AST nodes directly and hosts bind IR facts instead of re-parsing source strings |
| `R4-host-ts-program` | Calling `ts.createProgram` or `ts.createCompilerHost` inside `src/hosts/` | Hosts bind analysed IR; TypeScript programs and compiler hosts belong to the frontend and non-host support modules |
| `R4-codewriter-retired` | Referencing `code-writer` or constructing `CodeWriter` in compiler source | Legacy text-concatenation emitters are permanently retired |

Review also catches semantic decisions outside those counted searches: rebuilding dependency sets, choosing staged writes and classifying effects inside a printer.

### Shared operations and remaining target gaps

| Operation | Current boundary |
| --- | --- |
| Action and task publication | Shared explicit commits publish fields before captured effects on all six target paths |
| Observer reentry | Publication reserves observers before actions subsequently requested by effects |
| Unknown capability operations | Admission and emission must diagnose unsupported operations, never emit an empty placeholder |
| Unicode search folding | Setup and Web apply NFKD, remove every Unicode Mark and lowercase independently of locale; GPUI and Flutter do the same |

The former GPUI lowercase-only folding is replaced by the full rule; the former Flutter emit-before-write behavior is replaced by shared commits.

## R5: native capability evidence is not a successful rejection

`R5-target-support-debt` ratchets the actual compiler source/test debt for inline target rosters and missing-support message assertions. Derive target cohorts from `PROTO_TARGETS` (the `WEB_TARGETS` and `NATIVE_TARGETS` exports share that roster) and use the selected `TargetCapabilities` realization where a specific capability determines admission.

Do not increase the checked-in baseline. The check is intentionally a bounded AST shape check, not a capability coverage matrix.

A valid portable feature needs positive execution on every supported target.

If a target remains unimplemented, report that target as incomplete (an explicit skipped, tracked feature case), never as a passed throw assertion. Test a rejection contract separately with the existing structured diagnostic fields `code`, `category`, `capabilityKey` and an actual `trackingRef` for known gaps. A target being deliberately rejected is not evidence of implementation.

Reuse the browser test fixture's `withChromium` for Web execution; it does not stand in for a native SDK.

## Edge catalogue

For a changed reader, binder or call path, exercise the applicable forms below. Each case states whether its source matches, is explicitly declined or remains debt.

- **Closures:** two factory calls producing helpers with different captures.
- **Parameters:** `this`, rest, known spread arrays, defaults, missing arguments and destructuring.
- **Callees:** tables, conditionals, unions, instance methods, overloads and function-valued parameters.
- **Names:** destructured constants, function declarations, export assignments and authoring-like user type names.
- **Statements:** branches, early return, nested declarations, reassignment and switches with fallthrough or break.
- **Actions:** a helper whose first write changes the state used to compute its argument.
- **Constants:** tags, roles and state keys captured through bindings.
- **Callbacks:** factory calls, object members, conditionals and function declarations.
- **Views:** nested SVG helpers, runtime geometry choices and omitted options or children.
- **Targets:** Unicode folding, emit-before-set, negative remainder, clock boundaries, typed returns and owner retirement.

## Remaining repair order

Prefer removing incorrect interpretation, sharing an existing implementation or declining an unsupported slice. Add compiler abstractions only when those choices cannot preserve the required behavior. Follow the current [measurement and simplification policy](slim-90-plan.md); source-byte counts do not replace behavior or artifact measurements.

1. Close remaining silent semantic differences with executable cases.
2. Consolidate runtime-function readers and parameter binding around actual captured values.
3. Move any remaining target-side semantic analysis into checked passes with concrete consumers.
4. Extend target AST construction, independent reference coverage and equivalent handwritten-host measurements.

Setup execution landed in #2507 and supersedes repairs to the deleted setup walker. The [setup execution decision](setup-execution.md) remains the historical design context; current implementation and completion boundaries are described in the [middle-end guide](middle-end.md).
