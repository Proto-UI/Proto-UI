# Root Surface corpus migration

This tool supports the approved migration toward the **draft** [C-ROOT-SURFACE-0001](../../spec/contracts/C-ROOT-SURFACE-0001.yaml) and [D-ROOT-SURFACE-0001](../../spec/decisions/D-ROOT-SURFACE-0001.yaml). It does not promote those entities or claim completed six-target conformance.

## Inventory and review queue

Run from the repository root with Node 24:

```sh
node scripts/prototypes/root-surface-migration.mjs inventory /tmp/root-surfaces.json
node scripts/prototypes/root-surface-migration.mjs plan > /tmp/root-surface-queue.json
node --test scripts/prototypes/root-surface-migration.test.mjs
```

The inventory reads every `packages/prototypes/**/*.proto.ts` in stable path order. It records family/API file counts, standalone declarations, explicit/remaining surfaces, remaining files and hooks separately. One file can contain several Prototypes; hook-only files need no standalone migration. Named import aliases are recognized. Each declaration includes its setup and returned-root candidates; each file includes imports and source/line evidence for templates/attributes, style/material, semantics, focus, interaction/events, native controls, layout and hook/helper composition. The queue lists every remaining standalone declaration. No source is executed, and no timestamp or absolute checkout path enters the output.

**Root candidates are evidence, not inferred ownership.** Follow imported hooks, local setup helpers and applicable `spec/**` relations before approving a plan. Unresolved/helper/conditional renderers remain review work. An absent lexical `asFocusable` call is not proof of neutrality. Legacy templates were already children; their first node must not automatically become the Root Surface.

## Canonical decisions

| Existing semantics | Explicit contract | TemplateChildren |
| --- | --- | --- |
| Pure wrapper, slot, passive text vocabulary | `host` + `neutral` (or deliberately reviewed `materialized` + `neutral`) | Slot or actual child; remove only the obsolete authoring wrapper |
| Standalone context/provider or behavior-only unit | Embodied `host` + `neutral`, if it owns no paint/role/focus/interaction | Existing slot/no-render projection; never convert it into a hook |
| `defineAsHook` | No `rootSurface`; remains zero-node | No independently rendered carrier |
| Root action/paint/role/focus | `host` or `materialized` + explicit per-target layout | Children only; root rules, a11y, focus and events stay in setup/hooks |
| Required semantic element | `declared(tag)` + explicit layout/tag mapping | Content inside that element, not another copy of it |
| Native editor/image | Matching `declared(input/textarea/img)` + explicit layout and native capability | `() => null`; remove `nativeControl()` sentinel |
| Native button/select | `declared(button/select)` + explicit layout, after reviewing native default actions/value policy | Button content or option children, not a second control |
| Table Row / Cell / HeaderCell | `declared(tr/td/th)` + `table-row` / `table-cell` content model and DOM layout | Preserve slot and structural identity; native backends currently diagnose unsupported parent-dependent models |
| List item / select option | `declared(li/option)` + `list-item` / `select-option` content model | Existing children; never infer these tags from an ARIA role alone |
| Overlay / portal | Explicit non-neutral carrier; the pilot uses `host` with block/box layout | Preserve caller slot and presence/portal policy; root paint becomes setup feedback |

A role-button abstraction is not automatically a native HTML button. The Base and Shadcn Button pilots keep their existing activation/default-action policy on a host carrier. Shadcn explicitly declares inline-flex/row layout; Base keeps its block/box action carrier. Text remains neutral and does not acquire document semantics. Hooks supplying these capabilities do not inherit standalone metadata.

DOM neutral means `display: contents`, **not node removal**. GPUI/Flutter use their carrier-neutral/boxless nodes. Native mappings must be faithful: the current backends reject parent-dependent table/list/select structures rather than fabricate DOM wrappers. Table parents and caller grouping remain separate authoring duties: React/Vue applications using native rows need a native table and appropriate `tbody`/`thead` structure. WC still has an unavoidable custom-element shell; inspect real browser layout and never treat that shell as a second role/focus owner.

WC host resolution does not create another `part=surface`. Explicit inner surfaces alone own that part. The governed split profile is incompatible with a host carrier; non-governed inner portal relocation is rejected. Choose the contract/profile as a pair, not by copying the root of a template. The Button, Text, Dialog provider, Transition and Popover host pilots therefore reject an inner-split override; family batches with existing split consumers must choose a reviewed materialized contract and update carrier selectors before deployment. Existing geometry/pointer exceptions are not permission to duplicate paint, semantics or event listeners.

## Apply a reviewed batch

`root-surface-pilot.json` is a bounded reviewed plan, with one source decision and reason per standalone definition. Its entries preserve public exports and hook behavior. It can be replayed and checked idempotently:

```sh
node scripts/prototypes/root-surface-migration.mjs apply scripts/prototypes/root-surface-pilot.json
node scripts/prototypes/root-surface-migration.mjs apply scripts/prototypes/root-surface-pilot.json --write
```

The default is a dry run. All files are validated before any writes. Existing contracts must match the plan. The supported edits are deliberately narrow:

- `preserve-children`: add metadata without folding legacy template nodes or hooks.
- `native-empty`: replace a direct native-control sentinel with an empty renderer.
- `unwrap-authoring-root`: remove one reviewed direct authoring wrapper with exactly one child. Only its literal `style: tw('…')` attribute can be automatically transferred. With `moveStyleToRule`, unconditional paint is installed before hook rules so conditional `hidden`, state and variant rules retain priority.

Other attributes (including `tabIndex`/`disabled`), dynamic renderer-dependent styles, multiple children, helper-returned trees and conditional roots stop with a review diagnostic. Move those attributes to the relevant capability explicitly; keep rules in setup, preserve native control configuration and state ownership, and validate before recording the completed decision. Do not manufacture fragments that the 0.4 view grammar cannot represent. Never use a bulk tag-name replacement.

## Batch boundaries and checks

Partition subsequent work by family and owned files. Agree on shared hook changes first; modifying a hook affects non-migrated family consumers as well. Re-run the inventory after each batch rather than counting `.proto.ts` files as components. The runtime fallback remains only for definitions without metadata. Do not add compatibility conditions to migrated definitions. Run focused prototype tests, the four adapter authoring suites, package types, the prototype catalog, and style preset checks. The pilot additionally exercises native Chromium controls, table layout and portal movement, plus compiler IR and generated SDK typechecks.

The compiler pilot intentionally asserts existing fail-closed gaps: WC Input's `inputMode` host-name collision; React/Vue Popover anatomy plus root-style lowering; GPUI/Flutter overlay metadata. Flutter text-control output reports its existing labelledBy/describedBy/minLength/wrap limitations. Legacy APIs still require their separate 0.4-authoring conversion before compiler production. Do not erase those diagnostics or claim full native parity because a root contract was added.

Full prototype migration and golden regeneration are separate coordinated work. Generated preset files must only change through their generators, and this pilot should not require regenerating them.
