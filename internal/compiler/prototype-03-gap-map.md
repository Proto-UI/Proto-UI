# 0.3 prototype compiler gap map

The migration covers 3,082 public Prototype identities across six packages. Preserve each interaction on the Adapter and generated hosts while moving shared definitions to the [0.4 authoring contract](../../spec/contracts/C-COMPILER-AUTHORING-0001.yaml).

## Scope & Limits

The [foundation decision](../../spec/decisions/D-COMPILER-FOUNDATION-0001.yaml) requires independent consumer evidence. Test React, GPUI, Vue 3, Vue 2, Web Components and Flutter separately. Track source generation, native builds, interaction and cleanup independently. [Library coverage](library-coverage.md) explains which entries the compiler tests exercise.

## Source and public exports

The original 0.3 inventory counted 3,078 identities, 299 package export keys and 1,033 source files. The baseline below uses [ca389ff8](https://github.com/Proto-UI/Proto-UI/commit/ca389ff8b3b01df14e1c0165073f19cce20c44cc). Each package contributes its own keys, including its root. One entry can expose many Prototypes. Aliases of the same object count once per package.

| Package | Export keys | Expanded entries | `*.proto.ts` files | Prototype identities |
| --- | ---: | ---: | ---: | ---: |
| Base | 191 | 191 | 212 | 275 |
| Shadcn | 59 | 59 | 243 | 288 |
| Brutalist | 60 | 60 | 232 | 277 |
| Duostrap | 56 | 56 | 229 | 274 |
| Liquid Glass | 56 | 56 | 229 | 272 |
| Lucide | 7 | 1,702 | 1 | 1,696 |
| **Total** | **429** | **2,124** | **1,146** | **3,082** |

Lucide's wildcard expands to individual icon modules. Other families also define parts through factories and helpers outside `*.proto.ts`. The former [Bootstrap package](../../spec/prototypes/P-BOOTSTRAP-2-3-2-BUTTON.yaml) has Duostrap replacements and contributes no current exports.

### Compile individual Tabs and Checkbox Group parts

The four styled packages now expose 27 additional aliases for the migrated parts. Shadcn, Liquid Glass and Duostrap add seven each. Brutalist adds six because it has no Tabs Indicator. This gives 456 export keys and 2,151 expanded entries. The same 3,082 distinct objects remain. Liquid Glass and Duostrap stay private.

Select a leaf such as `@proto.ui/prototypes-shadcn/checkbox-group/item/proto` or `@proto.ui/prototypes-brutalist/tabs/trigger/proto` to compile that part. The grouped imports keep their existing types and runtime objects. A group can still depend on legacy code, including Checkbox Group Root. Generating a leaf gives no evidence about the rest of that group.

A default export in `list.proto.ts` infers the class name `List`. The Flutter emitter reserves that name for Dart’s built-in list type. For a Flutter build, set the component name to `TabsList` in the app or pass `--name TabsList` to the compiler. The inventory keeps the default name and reports the original `host-name` diagnostic.

### Measure the export inventory

Run the [inventory](../../packages/compiler/test/benchmarks/official-library-inventory.mjs) from the repository root. The default command probes five Buttons and Lucide Activity. `--plan` selects one binding per public identity and retains its aliases. `--measure` records each binding’s source closure, configuration, producer diagnostics and six emission results. Analysis is shared only within one entry and project.

```sh
node packages/compiler/test/benchmarks/official-library-inventory.mjs --plan
node packages/compiler/test/benchmarks/official-library-inventory.mjs --measure --shard 1/8 --out /tmp/proto-inventory-1.json
node packages/compiler/test/benchmarks/official-library-inventory.mjs --measure --verify-web --out /tmp/proto-inventory.json
```

Schema 4 counts **18,492 identity and target pairs** in `coverage.totals`, with breakdowns in `byFamily` and `byTarget`. `unmeasuredPairs` keeps the other partitions in the denominator. A source violation yields `invalid`. Incomplete analysis without a violation yields `unknown`. `producerReasons` counts the first blocking capability or code. `targetRejections` groups emission failures by diagnostic code. Warnings stay on the emitted module.

`--verify-web` type-checks the emitted modules against each installed Web SDK and bundles them with esbuild. Failed batches split until each failure has its own diagnostic. `nativeBuildsVerified` counts successful builds. GPUI and Flutter stay `not-run` until their SDKs build those outputs.

`independentTracesVerified` counts pairs where both the React Adapter and generated component satisfy the [Toggle expectations](../../spec/prototypes/P-BASE-TOGGLE.yaml) in happy-dom. The scenario checks initial state, press, disabled suppression, controlled requests and owner updates. The report distinguishes missing output, failed builds, missing scenarios, failed traces and checks left unrun.

### Coverage by public binding

At [3ed8c94693](https://github.com/Proto-UI/Proto-UI/commit/3ed8c9469325f980cba74d73287aa98e7eb1f812), all 3,082 bindings were measured. Source analysis found 1,826 valid, 992 invalid and 264 unknown. The producer could not supply IR for 1,016 bindings on any target, blocking 6,096 pairs. The most common first diagnostic was `PUI_COMPOSITE_MUTATION` on 451 bindings.

| Target | Pairs | Emitted | Builds verified | Independent traces |
| --- | ---: | ---: | ---: | ---: |
| React, Vue 3, Vue 2, Web Components (each) | 3,082 | 2,066 | 2,066 | 5 |
| GPUI | 3,082 | 1,885 | 0 | 0 |
| Flutter | 3,082 | 2,024 | 0 | 0 |
| **Total** | **18,492** | **12,173** | **8,264** | **20** |

GPUI rejected 178 pairs for `host-lowering` and three for `host-name`. Flutter rejected 33 and nine respectively. Of the emitted modules, three on GPUI and 70 on Flutter carried warnings.

The 20 traces cover one Toggle in each of five families on four Web hosts. Another 8,244 Web outputs lack scenarios. The 3,909 emitted GPUI and Flutter modules still need SDK builds and traces. The remaining 6,319 pairs have no output to exercise.

### Migration by source file

The [official part test](../../packages/compiler/test/official-native-coverage.node-test.mjs) scans five families for `@proto.ui/core/authoring`. At the inventory revision, 712 of 1,145 files contained that entry. Four files produced no component IR, leaving 708 parts. Lucide has separate icon coverage.

Migrating Checkbox Group Item and All in Shadcn, Brutalist, Duostrap and Liquid Glass adds eight parts. The resulting source set has 720 files with the entry, 716 parts that produce component IR and 425 files still using the older entry. The four exclusions remain Base's focus visibility helper, Liquid Glass's held bar and panel, and the Shadcn style scope root.

Keep each unconverted source and each target rejection visible. For example, the multi-value Slider still needs shared value ordering and collision handling, and Table needs live row and span coordinates. Check the corresponding interaction before counting a migration.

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

The rows group related components by the first wave of capabilities they need. Several package subpaths can serve a single component family. A part becomes deliverable in the latest wave its own capabilities require. The same rule covers every generated part and every styled projection.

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

## Compiler capabilities by source pattern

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

These 0.3 examples describe earlier source patterns. Use the linked implementations to check how their portable replacements handle lifetime and publication. [Foundation: CAPTURES, VALUES and ASYNC](../../spec/contracts/C-COMPILER-FOUNDATION-0001.yaml)

| 0.3 idiom | Why this form needs a change | Portable expression |
| --- | --- | --- |
| `setupToggle` mutates its captured `controlled` flag in `def.props.watch` and reads it in later activations. [Toggle](../../packages/prototypes/base/src/toggle/toggle.proto.ts) | A writable capture shared across segments has no Proto publication or rollback boundary. | Declare dynamic control policy. Owner publication sets the value and release retains the last accepted value. |
| `createWindowedCollection` closes over mutable `keys`, `revision` and `generation` shared by its returned methods. [Model](../../packages/prototypes/base/src/virtual-list/model.ts) | A failed action could leave those captures changed without publishing state. | Declare the collection state on its owner. Keep the same key order, revision checks and single materializer lease. |
| `RADIO_GROUP_COORDINATORS` stores callbacks under JS object keys in a module `WeakMap`. [RadioGroup](../../packages/prototypes/base/src/radio-group/shared.ts) | The table hides registration lifetime and identity behind object references outside the owning instance. | Register a typed action on the logical owner and retire the binding with that owner. Preserve item order and focus. |
| `setupSwitchRoot` keeps `currentRun` for a later `delay(0)` field report. [Switch](../../packages/prototypes/base/src/switch/root.proto.ts) | An action's writable view expires at the segment boundary. A later callback cannot safely reuse it. | Keep the owner's typed handle, cancel on view retirement and read current state in a fresh task segment. |

For each newly reached capability, compile the same source and helper closure into a real host. Compare inputs, state, effects and cleanup with the protocol's independent trace. Record missing target support against the full export inventory. [Completion checklist](atomic-lowering-completion.md)
