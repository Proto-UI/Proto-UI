# Standalone Prototypes are embodied with one explicit Root Surface on every target

## Decision

Every standalone Prototype has one logical Root Node and exactly one embodied Root Surface on React, Vue 3, Vue 2, Web Components, GPUI, and Flutter. The Root Surface is resolved explicitly by contract as `host`, `materialized`, or `declared(tag)`; all three are embodied. There is no first-class `transparent` standalone surface.

Zero-node behavior belongs to hooks, modules, and composition units. A Context Provider installed as a hook may add no physical node. A Context Provider authored as a standalone Prototype is embodied on every target, including as a layout-neutral custom element on Web Components.

Template output always describes children of the resolved Root Surface. The outermost template node is never the Root Surface, the unavoidable host shell, or the owner of a root capability. Template shape, local style, children shape, and target-specific folding cannot decide root existence or capability ownership.

## Target ownership matrix

The resolved Root Surface owns root paint and material/style, focus, role and ARIA, root interaction, and DOM or native event attachment. A materialized or declared inner Root Surface projected through a Shadow Root is the only node that carries `part="surface"`; a `host` Root Surface has no separate part. An unavoidable outer shell owns host instantiation, terminal disposal, logical instance identity and hierarchy, the logical event boundary, host-facing element, handle, and expose identity, and the mount or composition boundary, but none of those root capabilities.

| Target / path | Root Surface resolution | Unavoidable shell | Root Surface owner | Root paint | `part="surface"` | Focus | Role / ARIA | Interaction | Event attachment |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 0.3 runtime adapter — React | `host`; a governed wrapped native-control profile may use `declared(tag)` | Same adapter root, or an explicit wrapper for a host-owned control | Adapter root element or declared physical control | Root Surface | N/A (no Shadow part) | Root Surface | Root Surface | Root Surface | Root Surface |
| 0.3 runtime adapter — Vue 3 | `host`; a governed wrapped native-control profile may use `declared(tag)` | Same adapter root, or an explicit wrapper for a host-owned control | Adapter root element or declared physical control | Root Surface | N/A (no Shadow part) | Root Surface | Root Surface | Root Surface | Root Surface |
| 0.3 runtime adapter — Vue 2 | `host`; a governed wrapped native-control profile may use `declared(tag)` | Same adapter root, or an explicit wrapper for a host-owned control | Adapter root element or declared physical control | Root Surface | N/A (no Shadow part) | Root Surface | Root Surface | Root Surface | Root Surface |
| 0.3 runtime adapter — Web Components | `host` by default; `materialized` or `declared(tag)` inner only by explicit governed profile | Custom element when an inner Root Surface exists; otherwise the same object is shell and Root Surface | Custom element (`host`) or inner materialized/declared Root Surface | Root Surface | Inner Root Surface only; host resolution has no part | Root Surface | Root Surface | Root Surface | Root Surface |
| 0.4 compiler — React | `materialized` default; `declared(tag)` for a concrete tag or content-model requirement | No separate DOM shell | Deterministic materialized or declared DOM element | Root Surface | N/A (no Shadow part) | Root Surface | Root Surface | Root Surface | Root Surface |
| 0.4 compiler — Vue 3 | `materialized` default; `declared(tag)` for a concrete tag or content-model requirement | No separate DOM shell | Deterministic materialized or declared DOM element | Root Surface | N/A (no Shadow part) | Root Surface | Root Surface | Root Surface | Root Surface |
| 0.4 compiler — Vue 2 | `materialized` default; `declared(tag)` for a concrete tag or content-model requirement | No separate DOM shell | Deterministic materialized or declared DOM element | Root Surface | N/A (no Shadow part) | Root Surface | Root Surface | Root Surface | Root Surface |
| 0.4 compiler — Web Components | `host` by default; inner `materialized` or `declared(tag)` only by explicit target profile | Custom element when an inner Root Surface exists; otherwise the same object is shell and Root Surface | Custom element (`host`) or inner materialized/declared Root Surface | Root Surface | Inner Root Surface only; host resolution has no part | Root Surface | Root Surface | Root Surface | Root Surface |
| 0.4 compiler — GPUI | `materialized` boxless or carrier-neutral default; `declared(tag)` for a native requirement | No outer host shell; framework instance boundary is logical only | Resolved GPUI node | Root Surface | N/A | Root Surface | Root Surface | Root Surface | Root Surface |
| 0.4 compiler — Flutter | `materialized` boxless or carrier-neutral default; `declared(tag)` for a native requirement | No outer host shell; widget instance boundary is logical only | Resolved Flutter widget or node | Root Surface | N/A | Root Surface | Root Surface | Root Surface | Root Surface |

Whole-root geometry, placement, hidden participation, and pointer-hit projection are separate concerns. A governed profile may retain those on the shell only where `C-HOST-SURFACE-PROJECTION-0001` and the specific profile name the mapping; that does not create a second Root Surface or move any of the listed root capabilities.

## Layout policy

The Root Surface contract has an explicit layout policy field resolved through target mappings. It is never inferred from template shape, template-local style, children, or an unstated host default.

A pure neutral Root Surface has no role, no paint or material, no focus stop, no root interaction, and no authored layout or geometry. It defaults to layout-neutral:

- DOM hosts: `display: contents`.
- GPUI and Flutter: a boxless or carrier-neutral node.

`display: contents` removes the layout box, not the DOM node. `:nth-child()`, child combinators, DOM parent and child traversal, event paths, `MutationObserver`, and slotting still observe the neutral DOM node. Neutrality is therefore not DOM transparency and never creates a `transparent` standalone surface.

A Root Surface that carries role, paint or material, a focus stop, root interaction, or authored layout or geometry must declare an explicit non-neutral layout/tag policy with target mappings. The policy may provide an explicit target layout mapping, a declared native tag requirement, or both; a content model that requires a concrete tag must declare it, and must add an explicit layout mapping when that tag alone cannot preserve target layout. The default `display: contents` is forbidden for such a surface and for any surface whose reachable branches can acquire those responsibilities.

Native content-model constraints, including table rows and cells, list items, select options, and equivalent structures, must use `declared(tag)` and/or an explicit layout policy with target mappings. A target mapping may use native tags such as `tr`, `td`, and `th`, or a governed ARIA and layout mapping; it must fail closed if no faithful representation exists. Default `display: contents` is forbidden there.

## Runtime and compiler parity

The 0.3 runtime adapters and the 0.4 compiler express the same resolution taxonomy, embodiment rule, capability ownership, and layout policy. Targets may differ only in their physical carrier, tag or content-model mapping, native accessibility or focus primitive, or declared layout translation. They may not differ in whether a standalone Prototype is embodied or which node owns a root capability.

Including Flutter in this six-target Root Surface inventory does not promote its current experimental compiler delivery status or reorder the compiler foundation's target delivery sequence.

## Migration sequencing

This decision is the specification-first Phase 1. Code, IR, emitter, runtime-adapter, prototype, test, and golden migration waits for the in-flight 0.4 M1/M2/M4 work and the current Web Components emitter work to merge. It then proceeds as one coordinated batch across all six targets with cross-target conformance and golden regeneration.

The coordinated conformance set includes at least Button, Text, Table Row/Cell, Context Provider in both hook and standalone forms, Transition, native controls, and overlay or portal roots. The migration removes plain-root unwrapping in `renderWith` and the shape-based `standsForHost`, `hostRoot`, and `slotRootOwner` paths completely; no compatibility fallback may preserve template-shape or target-folding inference.

## Rejected alternatives

- **Keep target-dependent transparent roots.** Rejected because root capability availability would still depend on template shape and target, and compiled React/Vue would disagree with unavoidable Web Components shells about whether a standalone Prototype is embodied.
- **Make `transparent` a standalone surface.** Rejected because Web Components cannot mount an elementless standalone custom element and native targets require a stable carrier for accessibility, focus, lifecycle, and events. Zero-node use cases remain available through hooks, modules, and composition units.
- **Use `display: contents` universally.** Rejected because it removes only the layout box. It does not make the DOM node transparent to selectors, combinators, event paths, mutation observers, slotting, focus, accessibility, or native content models.
- **Infer a root from the outermost template node.** Rejected because local style, tag, children, and capability presence are authored structure and target details, not Root Surface declarations.
