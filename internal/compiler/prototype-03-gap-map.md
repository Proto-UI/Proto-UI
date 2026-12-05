# 0.3 prototype compiler gap map

Support all 3,078 official prototype exports by extending the 0.4 compiler. Change a shared prototype only when its idiom violates static Proto semantics. The same source and helpers must preserve the interaction on the Adapter and compiled targets. [Foundation decision](../../spec/decisions/D-COMPILER-FOUNDATION-0001.yaml)

## Scope & Limits

The inventory covers the six source packages in `packages/prototypes` and the former Bootstrap name. It counts package exports at this checkout. Target conformance requires independent consumer traces on React, GPUI, Vue 3, Vue 2 and Web Components. The 0.4 Badge, Toggle, Tabs and pointer fixtures exercise individual capabilities. [Delivery evidence](README.md) · [Slice 1](library-coverage.md)

## Source and public exports

| Package | `src` dirs | Export keys | `*.proto.ts` | Prototypes | `asHook` / `hook` | Representative entry and 0.4 gap |
| --- | --: | --: | --: | --: | --: | --- |
| Base | 61 | 60 | 184 | 274 | 275 / 4 | Button, Toggle and Tabs. Root pointer connections exist on four Web hosts. Global keys, traits and anatomy remain. |
| Shadcn | 57 | 59 | 222 | 287 | 0 / 0 | StyleScope, InputShell and Dialog. Base hook composition, scoped styles and part rules remain. |
| Brutalist | 58 | 60 | 212 | 277 | 0 / 0 | Button, Badge, Skeleton and Spinner. Borrowed states and finite token rules remain. |
| Duostrap | 54 | 56 | 209 | 274 | 0 / 0 | Button needs state-selected paint and motion. Its Tabs Indicator borrows Base Context without adding paint. |
| Liquid Glass | 54 | 56 | 205 | 270 | 0 / 0 | Button and Surface. Material intent, live preferences and opaque fallback remain. |
| Lucide | 3 | 7 | 1 | 1,696 | 1,696 / 0 | Name-based Icon and 1,695 fixed icons. Four Web hosts compile the 0.4 fixed and finite-registry patterns. The 0.3 source closures still need migration. |
| bootstrap-2-3-2 | 0 | 0 | 0 | 0 | 0 / 0 | All 116 catalog identities have `removedSince: 0.3.0` and Duostrap replacements. [Button history](../../spec/prototypes/P-BOOTSTRAP-2-3-2-BUTTON.yaml) |
| **Total** | **287** | **298** | **1,033** | **3,078** | **1,971 / 4** | Six current packages |

- **Directory and file counts** cover immediate directories under each `src` and recursive `*.proto.ts` files. The sibling `test-utils` contains test helpers. Base also declares parts in factories and in files with other names.
- **Export keys** count `package.json` entries, including `.` and the one Lucide wildcard. The Prototype and hook counts expand those entries and deduplicate aliases by value identity within each package. Types, render helpers and theme data have their own roles.
- **Hooks** count callable values marked `asHook` or `hook` by Core. The four Base hooks are `useEscapeKey`, `useOpenState`, `useTooltipTrigger` and `useTypeaheadNavigation`. Styled packages borrow Base hooks internally. [Core definitions](../../packages/core/src/prototype.ts)

The union of all subpaths, including individual Lucide icon modules, gives the same component and hook counts as each root barrel. To reproduce the counts from repository sources, run this at the repository root:

```sh
node --require tsx/cjs <<'JS'
const { readdirSync } = require('node:fs');
for (const family of ['base', 'shadcn', 'brutalist', 'duostrap', 'liquid-glass', 'lucide']) {
  const pkg = `./packages/prototypes/${family}`, src = `${pkg}/src`;
  const dirs = readdirSync(src, { withFileTypes: true }).filter(d => d.isDirectory()).length;
  const keys = Object.keys(require(`${pkg}/package.json`).exports).length;
  const files = readdirSync(src, { recursive: true }).filter(f => f.endsWith('.proto.ts')).length;
  const values = [...new Set(Object.values(require(`${src}/index.ts`)))];
  const parts = values.filter(v => typeof v === 'object' && typeof v?.name === 'string' && typeof v.setup === 'function');
  const hooks = kind => values.filter(v => typeof v === 'function' && v.kind === kind).length;
  console.log(family, dirs, keys, files, parts.length, hooks('asHook'), hooks('hook'));
}
JS
```

As a compiler spot check, `compile --target react` on each family's `src/button/button.proto.ts` and Lucide's `src/icons/activity.ts` emitted no source for any of the six inputs. The frontend reported both `compiler-missing` and `source-invalid` diagnostics in their 0.3 closures. Full-family execution on all five targets is pending.

## Capability dependencies

Each row names its direct prerequisites. Independent branches can land separately. The compiler follows reached bindings, hook bodies and target capabilities through IR. The package and component names below identify consumers only.

| Wave | Capability | Requires | What a consumer can observe |
| --- | --- | --- | --- |
| 1 | Declarations and feedback | Typed props, state and pure derivations | Constant factories expose distinct parts. A content slot, vector geometry and ordered style rules follow declared inputs. |
| 1 | Input and traits | Declarations and feedback | Typed root/global input, synchronous responses, observers and controlled policies share one activation, focus and accessibility owner. View cleanup clears transient state. |
| 2 | Parts and collections | Input and traits | Logical Context, anatomy roles, keyed order, public part actions, roving focus and associations survive reorder and release removed parts. |
| 2 | Native controls and owned work | Input and traits | Hosts supply text editing, selection, IME, image and picker facts. Owned tasks, cancellable timers and typed results expire with their owner. |
| 3 | Geometry and presentation | Parts and collections, native controls and owned work | Acknowledged view geometry drives axis gestures, viewport windows, scroll anchors and presence completion. Late samples cannot affect a replacement. |
| 3 | Overlays and focus scopes | Parts and collections, geometry and presentation | Anchors position content. Entry, trapping, outside dismissal and focus return follow the logical opener across portals and nested overlays. |
| 3 | Material feedback | Declarations and feedback, geometry and presentation | A reached material uses host capabilities and live preferences. Withdrawing the provider restores the declared fallback. |

### Route for every family

These are all 62 distinct non-icon public component subpaths, plus Lucide. Each row gives the first wave for the named family across packages. A part becomes deliverable in the latest wave its own capabilities require. The same rule covers every generated part and every styled projection.

| First wave | Component family subpaths |
| --- | --- |
| 1 · Interaction | button, toggle, selectable-row, label, live-region, async-region |
| 1 · Feedback | text, surface, separator, badge, card, skeleton, spinner, plus Lucide's generic and fixed icons |
| 2 · Parts and order | accordion, calendar, checkbox, checkbox-group, collapsible, data-table, meter, progress, radio-group, switch, table, tabs, toggle-group, toolbar, tree |
| 2 · Native controls and composition | field, fieldset, form, image, input, input-otp, input-shell, native-file-input, number-field, style-scope, textarea |
| 3 · Presentation and movement | carousel, message-scroller, resizable, scroll-area, slider, transition, virtual-list |
| 3 · Menus and search | autocomplete, combobox, command, context-menu, dropdown, menubar, navigation-menu, select |
| 3 · Floating content | alert-dialog, date-picker, dialog, drawer, hover-card, popover, toast, tooltip |

Switch starts with Root and Thumb in wave 2. Its draggable path needs axis geometry in wave 3. DatePicker needs Calendar and Popover. Shadcn ancestors can supply a button's style in wave 2, and Liquid Glass material uses wave 3 even on a Button. A NavigationMenu owns link interaction while the host performs routing. [Switch](../../packages/prototypes/base/src/switch/root.proto.ts) · [Style selection](../../packages/prototypes/shadcn/src/style-scope/selection.ts) · [Menu family](../../packages/prototypes/base/src/menu-primitives/family.ts)

## Compiler capabilities to add

| Source and symbol | Lowering work |
| --- | --- |
| `setupButton` registers `def.event.onGlobal`, requests default-action prevention, watches `disabled` and clears press on unmount. [Button](../../packages/prototypes/base/src/button/button.proto.ts) | Separate the host's input response, the deferred state action and view-epoch cleanup. Lower the four portable traits once. |
| `createMenuFamily` and `createSearchFamily` construct parts from fixed arguments. Search's `fold` normalizes Unicode for matching. [Menu](../../packages/prototypes/base/src/menu-primitives/family.ts) · [Search](../../packages/prototypes/base/src/search-primitives/family.ts) | Specialize finite declaration factories from their bindings. Lower explicit text normalization and case conversion for filtering. |
| `createLucideFixedIcon` captures one shape. `renderLucideIcon` selects a shape from an enum-indexed registry. [Fixed icon](../../packages/prototypes/lucide/src/icon/fixed.ts) · [Registry lookup](../../packages/prototypes/lucide/src/icon/render-icon.ts) | Compile each fixed shape and retain only its geometry. A dynamic icon name reaches the full finite dispatch table. |
| `setupButtonVisual` reads inherited handles. Brutalist iterates finite token choices. Liquid Glass declares material and a fallback. [Duostrap](../../packages/prototypes/duostrap/src/button/visual.ts) · [Brutalist](../../packages/prototypes/brutalist/src/button/button.proto.ts) · [Liquid Glass](../../packages/prototypes/liquid-glass/src/button/button.proto.ts) | Expand `defineAsHook` and `def.rule` with one state owner. Keep rule order, lower preference reads, and select the target's declared material realization or degradation. |
| `setupTabsRoot` reads ordered parts and their exposed values. `setupSelectContent` binds a roving focus scope and an overlay. [Tabs](../../packages/prototypes/base/src/tabs/root.proto.ts) · [Select](../../packages/prototypes/base/src/select/content.proto.ts) | Type the anatomy and Expose edges. Lower logical order, focus, anchor geometry and release at host view boundaries. |
| Toast's `schedule` and `cancel` sample `Date.now()` and own a delay. `asTransition` publishes presence and receives completion. [Toast](../../packages/prototypes/base/src/toast/root.proto.ts) · [Transition](../../packages/prototypes/base/src/transition/as-transition.proto.ts) | Bind a clock observation, owned timers and view acknowledgements. Preserve remaining duration on pause and withdraw stale completion. |
| `createWindowedCollection` owns logical keys. `attachWebVirtualList` reads DOM bounds and registers a `ResizeObserver`. [Model](../../packages/prototypes/base/src/virtual-list/model.ts) · [Web binding](../../packages/prototypes/base/src/virtual-list/web.ts) | Lower the keyed window and revision checks in shared IR. Each host supplies measurement and materialization. The DOM helper is an existing Web binding. |

## Shared-source adaptations

These idioms keep mutable data or a write capability beyond its declared lifetime. Change the storage or binding in the shared source, not the interaction. [Foundation: CAPTURES, VALUES and ASYNC](../../spec/contracts/C-COMPILER-FOUNDATION-0001.yaml)

| 0.3 idiom | Why this form needs a change | Portable expression |
| --- | --- | --- |
| `setupToggle` mutates its captured `controlled` flag in `def.props.watch` and reads it in later activations. [Toggle](../../packages/prototypes/base/src/toggle/toggle.proto.ts) | A writable capture shared across segments has no Proto publication or rollback boundary. | Declare dynamic control policy. Owner publication sets the value and release retains the last accepted value. |
| `createWindowedCollection` closes over mutable `keys`, `revision` and `generation` shared by its returned methods. [Model](../../packages/prototypes/base/src/virtual-list/model.ts) | A failed action could leave those captures changed without publishing state. | Declare the collection state on its owner. Keep the same key order, revision checks and single materializer lease. |
| `RADIO_GROUP_COORDINATORS` stores callbacks under JS object keys in a module `WeakMap`. [RadioGroup](../../packages/prototypes/base/src/radio-group/shared.ts) | The table hides registration lifetime and identity behind object references outside the owning instance. | Register a typed action on the logical owner and retire the binding with that owner. Preserve item order and focus. |
| `setupSwitchRoot` keeps `currentRun` for a later `delay(0)` field report. [Switch](../../packages/prototypes/base/src/switch/root.proto.ts) | An action's writable view expires at the segment boundary. A later callback cannot safely reuse it. | Keep the owner's typed handle, cancel on view retirement and read current state in a fresh task segment. |

For each newly reached capability, compile the same source and helper closure into a real host. Compare inputs, state, effects and cleanup with the protocol's independent trace. Record missing target support against the full export inventory. [Completion checklist](atomic-lowering-completion.md)
