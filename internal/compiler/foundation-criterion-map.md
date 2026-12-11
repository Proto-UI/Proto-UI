# Compiler foundation criterion map

This map assigns all 29 accepted foundation criteria to the implementation sequence. Each row retains its complete five-target destination.

## Scope & Limits

The [foundation contract](../../spec/contracts/C-COMPILER-FOUNDATION-0001.yaml) owns semantics and remains draft while implementation and conformance are incomplete. M1, M2 and M3 are engineering increments described in the [implementation sequence](atomic-lowering-completion.md), not independent completion guarantees.

## Criterion responsibilities

All suffixes below refer to `C-COMPILER-FOUNDATION-0001-<suffix>`. The table assigns the starting work and the completion extension; it does not split or weaken the normative criterion. The final target column applies to each row: Vue 2, Vue 3 and Web Components repeat the applicable native consumer and source-compatibility checks with their own real host bindings.

| Criterion | M1 starting requirement | M2 / M3 completion extension | Remaining three targets |
| --- | --- | --- | --- |
| `LANGUAGE` | Real TS bindings/types, recorded setup declarations and captures, lowered behavior bodies | M2/M3 analyze all added phases and reached operations | Same language and binding invariance |
| `VALUES` | binary64, bool conditions, explicit conversion, checked integer boundaries, immutable values | Carry the same domains through composition and async/host boundaries | Same typed values and failure behavior |
| `EQUALITY` | Distinguish numeric equality from reactive sameness, including NaN and signed zero; compare declared composites/handles correctly | Preserve semantics through Context and task invalidation | No host-address or native-operator shortcuts |
| `TEXT` | Well-formed String, scalar traversal and explicit text/encoding boundaries | M3 complete reached host conversion and typed error paths | Native UTF-8/UTF-16 boundaries preserve the same text rules |
| `RESULTS` | Distinguish optional input presence and business Option; handle Result as data | M2 failure propagation; M3 typed async/host results | Same typed outcomes without generic JS exceptions |
| `PHASES` | Declarations, instance initialization, pure derivation, action and owned connections | M2 composition/lifetime phases; M3 task/effect boundaries | Same valid source and phase diagnostics |
| `IR` | Typed component HIR, CFG, closures and target AST for the first inputs | M2 Context/topology; M3 state machines and all effect classes | Reuse verified IR rather than rescan author text |
| `COMPLETE` | Fully lower every reached operation in the delivered slice | M2/M3 close the full first-target operation inventory | Complete lowering for each selected target; no fallback |
| `CAPTURES` | Typed environments, per-instance identity and current-view reads; mutable data outliving a segment is declared state | M2 persistent-capture diagnostics and declared-state rollback cases; M3 retained async environments | No hidden JSON, copied source or foreign VM |
| `DEPENDENCIES` | Automatic props/state/helper dependencies and pure cycle diagnostics | M2 reactive Context/topology; M3 fresh post-await reads | Same invalidation and observed results |
| `CONTROLLED` | Actual/request split, delayed/rejected input and fixed-instance schema | M2 separately declared transition policies and composition | Owner acceptance remains authoritative |
| `TRANSACTIONS` | Pending writes, read-own-writes, derived current view and atomic publication | M2 multi-instance/domain cases; M3 every-await segmentation | Same publication order and isolation |
| `FAILURE` | Needed abort/discard behavior for first actions and staged effects | M2 handled/unhandled and post-commit failure; M3 resumed-segment failure | No fake rollback of earlier external effects |
| `REENTRY` | Queue callbacks triggered by first action publication; ordinary helpers stay synchronous | M2 nested/domain ordering; M3 input-deadline separation | Same observable commit order |
| `ASYNC` | Preserve ownership/effect slots in IR and report absent support honestly | M3 owned tasks, every await, all three policies and cancellation are required first-delivery work | Repeat ready/pending/task-policy traces |
| `EFFECTS` | Classify local writes and queued public requests; preserve their commit order | M2 composition order; M3 observation, command and deadline host paths | Real target event deadlines and bound host operations |
| `VIEW-COMMIT` | Keep state commit distinct from render; never claim false view completion | M3 generation/revision acknowledgements, supersession and availability | Real framework/host acknowledgements per target |
| `CONTEXT` | Retain typed Context operations and missing analysis in the full inventory | M2 nominal keys/logical providers/portals; M3 post-await provider reads | Same logical ancestry independent of physical mount |
| `LIFETIME` | Instance initialization, captured-handle ownership and terminal connection cleanup | M2 keyed topology and distinct hide/detach/move/dispose; M3 task/wait retirement | Native lifecycle implements the same logical identity |
| `EXTERNS` | Typed boundary metadata and honest missing-binding diagnostics | M3 real reached atomic bindings, outcomes and target checks | Each required target has a real implementation |
| `PUBLIC` | Typed readonly projections, actions and controlled requests | M2 component composition; M3 typed async results and failures | Ordinary typed host interfaces |
| `STYLE` | Pure reactive appearance reads the component's own interaction projections | Extend reached host appearance while preserving semantic ownership | No second interaction owner or private-state polling |
| `EMISSION` | Real React and GPUI ASTs, mature printers and ordinary imports | M2/M3 extend native emission to all reached semantics | Vue 2, Vue 3 and Web Components use real native source paths |
| `SUPPORT` | Only reached real module/crate primitives; no shipped IR/setup interpreter | M2 transaction/Context support; M3 task/resource support with attributable cost | Share bounded support without dumping it into each component |
| `DIAGNOSTICS` | Shared frontend, stable IDs, actual spans/call chains and three result dimensions | Expand semantic analysis and all missing/invalid/extern/host distinctions | Target facts identify the selected profile |
| `CONFORMANCE` | Independent readonly/controlled traces for both targets and Adapter | M2 composition traces; M3 complete accepted foundation trace suite | Each backend passes independently, not by agreement alone |
| `SOURCE-COMPATIBILITY` | Verified common entry/helper bytes and full destination inventory | M2/M3 expand verified migrations and delivered-capability regression gates | Same authored source with explicit target host bindings |
| `NATIVE` | Pass manager, target descriptions, capability manifest; a handwritten Toggle per first target as the reference | M2 write-set scalarization and effect scheduling; M3 task structuring, with support reduced to what each host lacks | Printers start from the realization IR and the same pass results |
| `MEASUREMENT` | Record cold/warm/incremental and first consumer baselines; do not set guessed budgets | M2 track composition cost; M3 complete equivalent-semantics baselines and budgets | Target-native comparisons with the same semantic scope |
