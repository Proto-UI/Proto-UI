# Application scenarios for the new compiler

Start with the same async Tabs recording in React and GPUI. Then exercise Shenko’s conversation view and Verdant’s editor in their own applications.

## Scope & Limits

The [compiler foundation](../../spec/contracts/C-COMPILER-FOUNDATION-0001.yaml) and [application decision](../../spec/decisions/D-APP-LAYER-0001.yaml) distinguish component replay, toolchain execution and adoption. The [Compiler 99 ledger](https://github.com/Proto-UI/Proto-UI/issues/2519) records three results with different scopes.

- **C43, Shenko.** [The React build at 24a48b07](https://github.com/cyjin-yl/shenko/blob/24a48b0768941d181134b6dbe734baaa5f9d7131/docs/evidence/proto-ui-mainline-6cb7add2-20261222.md) used the 0.3 Adapter. The evidence records `compiler.status` as `not_used`. The [source intake](consumers/shenko-intake.md) covers an earlier revision.
- **C44, Verdant.** [The GPUI pin at c541604c](https://github.com/OpenGreendam/verdant/blob/c541604c717ba62a1555b9d0f948c79a4173e614/frontend/proto-ui-04/compiler.pin.json) lists 12 generated units. The application invokes the compiler directly. [Native input checks](https://github.com/Proto-UI/Proto-UI/issues/2519#issuecomment-8102129608) cover X11 and Wayland.
- **C45, application tooling.** [The toolchain suite](../../packages/compiler/test/c45-app-toolchain.node-test.mjs) exercises the manifest and host commands in test projects. To establish application adoption of the 0.4 manifest, build and run each application's generated units and check its feature trace on a pinned revision.

## Existing shared workflow

The [replay test](../../packages/compiler/test/gpui-react-longitudinal-differential.node-test.mjs) compiles the [same authored panel](examples/context-owned-async-tabs.proto.ts.txt) for React in Chromium and a GPUI test app. The [recording](../../packages/compiler/test/fixtures/tabs-replay.json) supplies ordered inputs. Each row pairs a checkpoint name with an operation. Release indices start at zero and refer to request issue order. Keep all expected observations in the independent test oracle.

From a frozen workspace install, use Node 24, Chromium and the pinned Rust toolchain. Run the compiler gates first to build workspace dependencies. Set `CARGO_TARGET_DIR` to a task-local absolute directory to reuse Cargo builds.

```sh
corepack pnpm@10.32.1 check:compiler-gates
PUI_CHROMIUM_EXECUTABLE=/path/to/chromium node --test packages/compiler/test/gpui-react-longitudinal-differential.node-test.mjs
PROTO_UI_REQUIRE_RUST_TOOLS=1 node --test --test-concurrency=1 packages/compiler/test/c45-app-toolchain.node-test.mjs
```

| Input | Observation to compare on both hosts |
| --- | --- |
| Mount, then change provider during the first load | The loader sees committed loading. No second request starts. Completion shows stale content with the captured and current keys. |
| Reload, then load a missing document | Check the ready text and a typed failure with the correct selection. |
| Reload twice, release the newest request first | The older transport returns, but the latest panel and label survive. |
| Cancel with and without transport cancellation | Observe a closed request in one case and an actual late result in the other. Both panels stay cancelled. |
| Replace the owner with a new panel, then finish the old request | The old owner is gone. Its late result cannot replace the new panel's document. |

Compare each host with the oracle at every checkpoint, including loader order, state at issue, withdrawal and result. Inverting both post-await guards must expose the same first mismatch on the stale completion. The [React consumer](../../packages/compiler/test/tabs-source-react.node-test.mjs) and [GPUI consumer](../../packages/compiler/test/consumers/gpui/tests/tabs_source/mod.rs) also test host-specific identity and lifetime. The replay reads projections. Review physical input and paint separately.

## Current compiler-fixture boundary

Use the following scenarios for the next application runs. Keep platform operations in typed bindings and shared interaction policy in authored code.

| Application flow | Behavioral check | Design and accessibility review |
| --- | --- | --- |
| Shenko, change connection state | Exercise the transport badge and message bubble through the Adapter and generated React where their contracts overlap. Check omitted props, label updates and message identity. | Convey status without color. At a narrow width, check long Chinese labels, wrapping and visible keyboard focus. |
| Shenko, switch conversations during a load | Reject one selection request, then accept another. Release the old result last. Check the current provider, message order and reading position. | Navigate by keyboard. Preserve the reading anchor while paused and offer a named jump to the latest message. |
| Verdant, drag a control | Check continuous preview, one final commit using the release sample and one undo. Press Escape before release in the same update and expect zero commits. | Keep the editor’s compact layout. Distinguish keyboard focus, selection and preview while keeping the active value legible. |
| Verdant, replace the editing owner | Release an old drag or finish an old export after replacement. Check capture ownership, current document and undo history. | Verify native text selection, scroll position and focus return in light and dark appearances. |

Review each flow at its actual content density. Keep useful platform conventions, choose typography, spacing and imagery for the application, and explain intentional differences from references.

## Shared feature acceptance

Use the list, detail and edit fixture to change one shared validation or cancellation rule. Leave host bindings fixed and check that both generated consumers honor the edit. Record generation, host build, execution and packaging separately.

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

The real Chromium consumer uses production React and measures seven warmed samples of 40 keyed mounts, 200 prop updates where the fixture has mutable inputs, and 400 individually flushed actions. It also reports one forced-GC retained-heap delta after 60 Toggle mount/unmount cycles.

The appearance callback counts host renders; it does not count compositor paints or allocations. Timings are reported rather than used as brittle pass/fail thresholds; the retained-heap sample is a bounded leverage check, not an allocation profile.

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

The compiler reports fresh-Program and shared-Program timing separately. Process-cold and edit-incremental compilation, allocation counts, whole-library costs and equivalent GPUI host costs remain unmeasured by this baseline; the task workload reports task publication/commit cost rather than a separate prop-update sample.

This is one authored Toggle scenario, not full Base Toggle acceptance or a zero-overhead result for arbitrary components. The historical handwritten 735-byte constant is no longer used as measurement evidence.

## Migration and retained targets

Start from the behavior the application needs and independent component definitions. Migrate its relevant `.proto.ts` declarations and callbacks into the new language, then compile and execute an ordinary application consumer. Track unsupported language or backend work directly; do not rewrite application behavior merely to fit a compiler special case.

Keep Vue 2, Vue 3, Web Components and Flutter in the target matrix. The initial React and GPUI workflow covers only the consumers it executes.
