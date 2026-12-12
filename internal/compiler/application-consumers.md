# Application scenarios for the new compiler

This is an implementation and acceptance projection of [C-COMPILER-FOUNDATION-0001](../../spec/contracts/C-COMPILER-FOUNDATION-0001.yaml). Application adoption requires the application's common source, actual host build and independent interaction traces. Compiler fixtures establish the bounded capabilities they execute; they do not establish application acceptance.

Prioritize a shared feature on React and GPUI before adding another native target. Its application state and workflows stay in shared source; host bindings implement platform operations.

## Scope & Limits

This planning projection follows [the compiler foundation](../../spec/contracts/C-COMPILER-FOUNDATION-0001.yaml) and [application-layer decision](../../spec/decisions/D-APP-LAYER-0001.yaml). Scenarios below do not assert consumer adoption or fresh execution. Generated files, host builds, runtime traces and packages each need their own evidence.

| Consumer | Useful independent scenarios | Target |
| --- | --- | --- |
| [Shenko](https://github.com/cyjin-yl/shenko) | Status props update rendered text and appearance; controlled selections remain requests until their owner accepts; conversation children retain identity; nested Context follows logical ancestry; owned tasks cannot update retired views. | React |
| [Verdant](https://github.com/OpenGreendam/verdant) | Typed state, continuous gesture previews, final commits and native text/selection/scroll; cleanup ends stale input and tasks. | GPUI |

Neither row is recorded as accepted by this compiler work. The [Shenko source intake](consumers/shenko-intake.md) remains an unmigrated input record. No application version pin or application source is changed by the compiler's library inventory and cost commands.

Verdant’s typed pressed/selected state drives appearance without another interaction owner. Continuous gesture previews and final commits preserve their declared action boundaries. Text, selection and scroll remain native host operations; cleanup ends stale input and async work.

## Existing shared workflow

The Context/owned-async Tabs source already has [React consumer tests](../../packages/compiler/test/tabs-source-react.node-test.mjs) and [GPUI consumer tests](../../packages/compiler/test/consumers/gpui/tests/tabs_source/mod.rs). It combines controlled selection, Context, child panels, host loading and task ownership. Use it as the first application-tooling input instead of introducing a second implementation of those behaviors.

Run its compile units through the app manifest and the host build/run commands. Record source generation and actual host execution separately; the existing test files identify the path to validate, not a new native run.

## Shared feature acceptance

A list/detail/edit feature is the next language and application acceptance unit. It uses one authored source on React and GPUI, with a real host loader and saver behind typed externs.

| Interaction | Shared responsibility | Host responsibility |
| --- | --- | --- |
| Select, add or remove a row | Typed data, stable identity and selected item | Native view and input delivery |
| Open details, edit and return | Screen composition, navigation and editing state | Window and platform presentation |
| Load, save and retry | Validation, task order, commit and recovery policy | Declared network/storage operation |
| Leave during a pending request | Owner lifetime, cancellation and stale-result handling | Operation cancellation and resource release |
| Build, run and package | Manifest and ordered host commands | Toolchain, resources and deployment artifacts |

General typed collections and shared row/page construction remain compiler work. Start with the feature's concrete requirements and reuse existing types, structured statements and task analyses before extending them. A whole feature implemented inside each target's extern bindings leaves shared-source acceptance unmet.

Validation changes one rule or save workflow in shared source and observes both consumers. Exercise input, state, effect order, failure and cleanup against independent expected traces. The Web and native applications must build and execute their generated code; packaging is a separate host-tool check.

## Reproducible host cost baseline

The checked-in [handwritten React Toggle](../../packages/compiler/test/benchmarks/handwritten-toggle.tsx.in) implements the public interface of the [authored fixed-instance Toggle](examples/controlled-toggle.proto.ts.txt). It uses React's state, insertion effects, imperative handle and Activity lifetime. Its action queue, accepted inputs and immutable event delivery are independent of compiler support. The [shared consumer](../../packages/compiler/test/benchmarks/toggle-client.tsx.in) is type-checked against the generated public props and handle.

The [cost test](../../packages/compiler/test/handwritten-cost.node-test.mjs) checks each implementation against explicit expected results before comparing them. The trace covers:

- Trusted native clicks, controlled requests and accepted owner updates, one-time default initialization, disability and fixed-mode input rejection.
- Committed state in callbacks, immutable requests, queued reentry and completion, callback replacement and effect failure without rollback.
- Activity hide/reveal and terminal removal that disposes a pending action and saved public handle.

Both component artifacts use the same production esbuild configuration with React and React DOM external. Retained compiler support remains inside the generated artifact and is reported separately from the component source. Measurements include minified, gzip and Brotli bytes.

The real Chromium consumer uses production React and measures seven warmed samples of 40 keyed mounts and 400 individually flushed actions. The appearance callback counts host renders; it does not count compositor paints or allocations. Timings are reported rather than used as brittle pass/fail thresholds.

The measured React 19.2.6 / Chromium 158 run produces the following retained artifacts; the test rebuilds both entries rather than using these values as fixed expectations. Both implementations perform one host render per measured mount and per individually flushed activation.

| Implementation | Minified bytes | gzip bytes | Brotli bytes | Retained support bytes |
| --- | --: | --: | --: | --: |
| Generated Toggle | 3,848 | 1,701 | 1,502 | 2,442 |
| Independent handwritten Toggle | 2,399 | 1,138 | 972 | 0 |

The generated artifact has measurable additional retained cost. Runtime samples vary between runs and are kept in the JSON report; these short samples do not establish a speed ranking. Equivalent behavior and equal host render counts do not establish equal allocations or whole-application cost.

```sh
PUI_CHROMIUM_EXECUTABLE=/path/to/chromium \
  PUI_COMPILER_COST_REPORT=/tmp/proto-toggle-cost.json \
  node --test packages/compiler/test/handwritten-cost.node-test.mjs
```

The compiler reports fresh-Program and shared-Program timing separately. Process-cold and edit-incremental compilation, allocation counts, whole-library costs and equivalent GPUI host costs remain unmeasured by this baseline. This is one authored Toggle scenario, not full Base Toggle acceptance or a zero-overhead result for arbitrary components. The historical handwritten 735-byte constant is no longer used as measurement evidence.

## Migration and retained targets

Start from the behavior the application needs and independent component definitions. Migrate its relevant `.proto.ts` declarations and callbacks into the new language, then compile and execute an ordinary application consumer. Track unsupported language or backend work directly; do not rewrite application behavior merely to fit a compiler special case.

The foundation PR performs no application pin update or author-API migration. It removes obsolete compiler-specific producer instructions and inventories. Their historical content remains in [the preceding repository revision](https://github.com/Proto-UI/Proto-UI/tree/67fd94f58372cf35fa929f24ef731416b5817e31/internal/compiler), without asserting that those instructions still work or constrain the new implementation. Vue 2, Vue 3 and Web Components remain required final targets even though these two applications motivate the first delivery paths.
