# Compiler review rules

Read this before writing or reviewing any change under `packages/compiler`. The compiler's worst failure is silent wrong output: source that compiles but renders or behaves differently from the runtime. A loud `PUI_COMPILER_MISSING` is acceptable; a quiet wrong answer is not. Every rule below comes from a class of silent wrong output that the compiler has actually shipped.

The back half of the compiler has a compiler's shape: component IR, the [middle end](middle-end.md), then one printer per target. The producer in front of it statically evaluates authoring TypeScript. Most defects found so far are drift between several independent answers to three questions: what a name holds, which body a call runs, and what a parameter binds to. The rules exist to leave one answer to each.

## How a change is checked

- `packages/compiler/test/architecture.node-test.mjs` counts the shapes these rules forbid. Each count is known debt and must equal its baseline. A change that adds an occurrence fails. A change that removes one lowers the baseline in the same diff, so the debt only falls. The slim-budget workflow runs it on every compiler PR.
- Goldens prove a change kept output byte-identical. They do not reach the edges below, and every silent wrong case so far had identical goldens. A change to how the producer reads, binds or calls is also compared against the runtime on the edge cases in [the edge catalogue](#edge-catalogue).
- `packages/compiler/test/differential.node-test.mjs` runs each case twice: as plain JavaScript on a reference reading of the authoring surface, and compiled to React. The first renders must match, or the compiler must decline. A change to how the producer reads, binds or calls adds a row for its edge.
- A differential row marked `debt` pins a finding's wrong outcome, so the fix flips the row and removes the mark.
- A fix for silent wrong output lands with a test row that fails on `main` and passes on the change.
- These gates take about a second and run locally before CI: the pre-commit hook runs them on any commit that touches `packages/compiler` or this file, and `pnpm check:compiler-gates` runs them by hand.

## R1: read a value through its declaration, never choose it by its type

The checker's type describes every value a name might hold; the program runs one. The compiler reads what a name holds through its declaration, the way `evalStatic` and `symVal` do. Types only lower data types to IR types. A type never picks which body a call runs, which role a parameter plays, or which value a name holds.

| Rule | Forbids | Why |
| --- | --- | --- |
| `R1-checker-picks-body` | `getResolvedSignature` choosing a body | It picks the first member of a union or a conditional, the declared base method of a subclass, or a bodiless overload. |
| `R1-type-name-picks-role` | Picking a context or renderer parameter by type name (`isContextParam`, `symbol?.name`) | A user type with the same name rebinds the argument, and an annotation can hide the real role. |
| `R1-second-value-reader` | `resolveConstExpr` beside `evalStatic` | It follows only `const` initializers and ignores the static environment, so a function declaration, factory call or table entry reads differently. |
| `R1-raw-parameter-position` | `fn.parameters[i]` | A `this` parameter takes no argument; arguments bind through `paramsOf` and one shared binder. |
| `R1-cache-keyed-by-declaration` | Caching a lowered helper by its declaration | Two closures of one declaration hold different values; the key is the declaration and its environment. |

## R2: a read the compiler cannot make is a diagnostic

When a read cannot be made, the value is unknown, and using an unknown value is `PUI_COMPILER_MISSING` at the place it is used. A fallback that tries another reader, drops a binding or returns an empty result turns "unknown" into a different answer. That is how most silent wrong output entered.

| Rule | Forbids | Why |
| --- | --- | --- |
| `R2-binding-dropped` | Deleting a parameter's binding because its value is not a handle | Static arguments and defaults then never reach the helper body, and the parameter reads as something else. |

The same rule covers fallbacks the counter cannot see. Review rejects a `??` or `||` after a failed read that substitutes another reading, and an empty result that callers treat as "not this kind".

## R3: produced IR is valid IR

`produceComponentIR` reports `produced` only for IR that `validateComponent` accepts. An analysis diagnostic stops production. A defect that surfaces only when a printer or the validator runs at emit time is a producer defect.

| Rule | Requires | Why |
| --- | --- | --- |
| `R3-produce-validates` | The producer validates what it returns (goal: one call) | A helper with a default parameter produced IR that failed validation at emit time with an argument-count mismatch. |

## R4: printers print

Analysis and decisions belong in the middle end, considered for all six targets at once. A printer reads `LoweredUnit` facts and prints them. When a printer needs a fact the middle end lacks, the middle end gains it and every target reads the same answer.

| Rule | Forbids | Why |
| --- | --- | --- |
| `R4-printer-derives-facts` | A printer searching behavior bodies for facts (`walkStmts`, `stmtHas`) | Each printer then decides semantics its own way. Vue already reaches a different final state when one action calls another. |

The counter sees only body searches. Review also rejects a printer that rebuilds a middle-end set, such as the behaviors behind the view or which writes need staging, or classifies effects itself.

## Edge catalogue

A change to how the producer reads, binds or calls is checked against the runtime on each form below that it touches. Each one compiled to silently wrong output at some point.

- **Closures:** one helper declaration closed over two different values, for example a hook factory called twice.
- **Parameters:** a `this` parameter, a rest parameter, a spread of a known array, a default, a missing argument, a destructured parameter.
- **Callees:** a callee picked at run time from a table, a conditional, a union-typed value, an instance method, an overload, or a parameter annotated as a plain function type.
- **Names:** a destructured `const`, a function declaration, an export assignment, a user type named like an authoring type.
- **Statements:** a helper body with an `if`, an early `return`, a nested function declaration, or a reassignment.
- **Callbacks:** a `provide` or `subscribeParts` callback written as a factory call, an object member, a conditional or a function declaration.
- **Views:** a render helper that returns `svg.root` inside SVG, a geometry picked by a run-time key, and options or children left out.

## Debt and fix order

Each fix removes one duplicate and routes its callers through the survivor, with a failing-on-`main` test row and no budget growth.

1. One binder: extract the call binding from `evalStatic` and use it for render, text and setup helpers. Key the helper cache by closure. This clears `R1-raw-parameter-position`, `R1-cache-keyed-by-declaration` and `R2-binding-dropped`.
2. One reader: delete `resolveConstExpr` from the producer, the checker body fallback and `isContextParam`. Unreadable reads become diagnostics. This clears `R1-second-value-reader`, `R1-checker-picks-body` and `R1-type-name-picks-role` in the producer.
3. Validate at the end of production and stop on analysis diagnostics. This meets `R3-produce-validates`.
4. Move the purity lint onto lowered IR, which clears the frontend's `R1-checker-picks-body`.
5. The middle end owns transaction joins, effect classes, view dependencies and staging. This clears `R4-printer-derives-facts`.
