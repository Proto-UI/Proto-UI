# Flutter host

What the Flutter output does differently from the Web outputs, and what it does not compile yet. [Library coverage](library-coverage.md) has the comparison with GPUI and the list of official parts.

## Anatomy parts

- A role prints as an interface, and a family as one class with a registry for each role.
- A part joins its root through an inherited scope. The element tree gives the order of a role.
- A keyed reorder tells no widget, so a root that subscribes compares the order after each frame. Other roots pay nothing.
- The handle of a part throws after disposal.

[SDK test](../../packages/compiler/test/flutter-anatomy.node-test.mjs)

### When actions run

Inputs change during a build, while parts still move. An action that reads or calls parts and is asked for then runs at the end of the frame, whoever asks.

- Later entries of the same component wait behind it.
- The result shows one frame later. A chain adds one frame for each component.
- Subscriptions run last, so they see parts after their own updates.
- The order of `onCreated` between different components is not defined.

### Unmount cleanup

- `onUnmounted` runs in place while the view is disposed. The tree is locked then, so a call to another part runs at the end of the frame, behind what that part already waits for.
- A part that leaves in the same frame drops the call.
- Parts detach from their family before cleanup, so a role lookup sees only the parts that are still mounted.

### Names and focus

- A committed `focusSelf()` on a focusable widget uses the same Flutter `FocusNode` as the public command. A disabled widget ignores the request. Flutter controls scrolling and the focus highlight. Native text editors still need a separate label binding. A native text field holds this node itself, and a label press reaches it.
- A `list` role maps to `SemanticsRole.list`, including Combobox Chips and Virtual List Content.
- A member exposed as `__name` prints as `familyName`, because Dart keeps a leading underscore inside its library.

## Roving focus and tabs

- The group finds its items in the focus tree. One traversal computes the tab stop once.
- Arrow keys, Home and End scroll the item into view. Arrow keys across the axis keep Flutter's own directional traversal.
- `ExcludeFocusTraversal` around the items removes the tab stop.
- An observer that moves the focus runs at the end of the frame, like an action that reads parts.
- A `tablist` may hold only tabs. Put a scroll view around the list, not inside it.

## Images and drawings

- An image is a `NetworkImage` that `ProtoImage` requests once for each source. It follows the `ImageStream`, so a cached picture is loaded after one frame, and a replaced source is silent.
- An image whose alternative text does not match its mode makes no request, as on the Web. A failed one leaves an empty box with its label.
- A drawing of `100%` by `100%` fills its parent and is centred in it. Where the parent has no end in one direction, that side follows the `viewBox`. Any other percentage diagnoses.

[SDK test](../../packages/compiler/test/flutter-images.node-test.mjs)

## Press facts

- `press.commit` gives `ProtoKeyPress` the key that ran the intent. A tap, assistive technology and an intent that the app invokes itself give an empty `key`. The modifiers are those held at that moment.
- A Checkbox root takes Space and leaves Enter alone. `Semantics` announces its checked, mixed, read-only and required state.

- A slider thumb announces a slider with its range and value. An adjust gesture of assistive technology does nothing yet, because a part cannot state such an action; the arrow keys work.

[SDK test](../../packages/compiler/test/flutter-checkbox.node-test.mjs)

- `host:dblclick` prints `ProtoDoublePress`. It stands outside the gesture arena, so a single press never waits for a second one.

## Values and dates

- `null` and an omitted field both print as a nullable Dart type. `??` stays `??`.
- `date.format` prints `protoFormatDate` from `proto_text.dart`. It writes English by itself. The hook `protoDateFormat` adds the languages of the application.
- `number.format`, `parse` and `canFormat` print calls into `proto_number.dart` in the same way. Its hook is `protoNumberFormat`. What the hook writes is also what a text is read by.
- A method with a result returns `ProtoActionDispatch<T>`. After the part has left, its outcome is `ended`.
- `run.isCurrentView()` is `mounted`.
- Flutter tells no `current` item, so an accessible `current` leaves a warning. A `grid` is a table: its cells need a row, and a row needs the table around it.

[SDK test](../../packages/compiler/test/flutter-calendar.node-test.mjs)

## Size and focus of a view

- `def.view.geometry` prints `ProtoGeometry`. It measures after the frame that draws a request, and again when the size changes. Requests that one frame overtakes are not told.
- `boundary({ onFocusOutside })` prints `ProtoFocusOutside`. It is no layer, so a press or a key closes nothing. A focus on a scope alone is nowhere and is not told.

[SDK test](../../packages/compiler/test/flutter-facts.node-test.mjs)

## Text search

`text.fold` and `matchPrefix` print a call into `proto_text.dart`, which an application adds beside `proto_support.dart` when a generated library imports it. The file holds a Unicode table, because Dart has no normalization and its lower case differs between the VM and the browser. A capital sigma always folds to `σ`; JavaScript gives `ς` at the end of a word. `node scripts/flutter/generate-text-fold.mjs` rewrites the table.

[SDK test](../../packages/compiler/test/flutter-anatomy.node-test.mjs)

## Facts that only warn

- `Semantics` has no orientation property and no `labelledBy` or `errorMessage` relation.
- It has no `tree`, `treeitem`, `listbox` or `option` role. A Tree Item keeps its name, its selected and its expanded state.
- It counts only the children of a scrolled list, so `posInSet` and `setSize` go. It levels only headings.
- When a part has a family key, Flutter reserves its one `identifier` for that key and warns about a competing accessible `id`. On other nodes a static or changing `id` becomes `Semantics.identifier`.
- A focus request has no options in Flutter, so `preventScroll` goes.

The target description lists each such fact with the one role that works without it. A shared pass drops the fact and gives the warning `host-unexpressed` (`host-limit`) at its source. The panel gets no label in exchange: a tab's name is its content, which the panel cannot read.

- `pui` and the compiler CLIs print the warning and still succeed.
- `pui` and `lint` print one line per fact and position.
- An emitter passes it to `onWarning`, and throws it when the caller gives no handler.

## What diagnoses

- `tableCell`.
- A `tab` without a selected state or without an activation, because Flutter asserts both.
- A second `accessible.part`, because `Semantics` has one identifier.
- A relation to a family in which the component claims no role.
- Two shared declarations with the same record type in one component, because each library declares its own class for it.

## Requests and labels

- An action that is asked for a result returns `ProtoActionDispatch`. `protoRequest` gives the answer in a microtask, after the effects of both parts.
- A request that fails is reported in the part that asked.
- A label and a target of one family pair through their nearest root. The root's parts object holds the reference, so such a part has no `associations` input.

## Scroll

A surface with one axis that nothing reads or moves is a `SingleChildScrollView`. Every other one imports `proto_scroll.dart`, which an application adds beside `proto_support.dart`.

- `ProtoScrollLine` is a surface with one axis that gives its facts, is moved, follows its end or keeps its anchor. A smooth `moveTo` takes 300 ms, and none when the platform turns animations off.
- `ProtoScroll` moves its content any way with one drag. The content is as wide as the surface, or as its widest unbreakable part. A child that builds itself for its width, such as a `LayoutBuilder`, takes the width of the surface.
- The style of the part lies around the surface and does not scroll.
- Arrow keys, Page Up, Page Down, Home and End move a surface with two axes while it has the focus itself, by the steps of GPUI. A field inside keeps its keys.
- With `follow: 'end'` the surface is at its end in the same frame that lays out the new content.
- With `preserveAnchor` the first of the rows may change. The surface then moves by what came before the old first row, in the same frame. The rows need keys, as anywhere in Flutter, and may come from the slot.
- `scrolling` ends 120 ms after the last movement, as on the Web and GPUI.
- `createAnatomyFamily({ scrollbars })` names the parts that draw the scrollbars. Each part is generated alone, so its library states its place as a fact of the family, with no search at run time.
- A thumb is as long as the share that shows, at least 18 pixels. It keeps the point where it was taken, and is gone when there is nothing to scroll.
- A scrollbar leaves the corner to the other one: `var(--proto-ui-scroll-track-end-inset,0px)` reaches the resolver of the application as the measured thickness.
- Without `chrome`, or with `projection: 'system'`, the platform shows its own scrollbars.

## Overlays

A part with an overlay imports `proto_overlay.dart`, which an application adds beside `proto_support.dart`. Its content is laid out after the page, so it stands beside its trigger in the same frame in which the trigger moves. It keeps its place in the widget tree: theme, scopes and the parts of its family reach it as before.

- `ProtoOverlay` places the content by the rules of the Web host: side, alignment, offsets, flip and shift at the edge of the page. `atPoint` chooses between the point and the part.
- `ProtoLayer` closes the layer that opened last, by Escape, by a press outside or by a focus outside, and tells the reason. A key that closes a layer reaches no other listener.
- `availableSpace` centres the content between the bars of the screen and the keyboard. A `*-content` layer shows above the mask that opens with it.
- A `modal` layer takes every press and wheel turn on it. `hitParticipation` in the mode `passthrough` lets them through.
- `ProtoLayerFocus` takes the focus when the layer opens. `trap` brings back a focus that lands outside, `loop` joins the ends for Tab, and `restore: 'previous'` returns the focus as the layer begins to leave.
- `ProtoPresence` keeps the content while it leaves and reports each phase. Without a duration it waits until the springs rest.
- A `closed` and an `entered` end make the root move between them (`ProtoPresencePath`). A root that turns back does so from where it is, in the time that its way took. Only paint moves: the layout stays that of the entered root, and presses follow the picture. Reduced motion skips the way.
- `ProtoEdgePanel` lays a panel out on an edge of the page, from `availableLayout`. Its springs move the layout. What it has moved out already is no part of the way of a path in that direction.

Positioning without an overlay or without an anchor is refused. `portal` and the arrow inputs are warnings: a Flutter overlay always shows on top, and only the application knows the fill that an arrow would continue.

### Asking for a context menu

`contextMenuInput` prints `ProtoContextMenuInput` around the focus of the part, so it hears the keys of everything inside.

- A right press asks at its place, a resting finger or pen after 600 ms, as on the Web. The menu key and Shift+F10 ask at the lower left corner, and so does the long press of assistive technology.
- One part inside another is asked first. The outer one hears a right press or a key that the inner one does not take, but no long press.
- A long press is no press: the part does not also run its `press.commit`, even when it declines the request. The Web keeps the click of a declined one.
- A request that has to wait behind a running action counts as declined.

### The content of a Select

- A layer can open before its presence: `ProtoPresence(early:)` lets the root stand, unseen by the style of the part, so that it can be measured.
- `controls.enter`, `leave` and `complete` lead the phases (`ProtoPresenceControls`). The target that an action chose holds until `present` changes. Without a mounted part they do nothing.
- Target alignment is a warning. Each request is answered `unavailable` with the reason `unsupported-host`, once the action that asked is over. A Select in the mode `auto` then opens beside its trigger, and `item-aligned` stays closed. The middle end drops the operands that no native host reads.
- `onUpdated` runs after a frame in which the mounted part was built again.
- The `combobox`, `tooltip` and `spinbutton` roles are warnings: Flutter names all three, but its own debug checks refuse them in every tree.

### Values of a form

- A `PlainValue` is `Object?` that holds null, a bool, a number, a text, or a list of texts or numbers. Two of them are equal by `protoEqualPlain`, and a value class copies a list that it takes.
- A `PlainRecord` is a `Map<String, Object?>` that nobody can change. It is a result or a payload, never a state.
- An optional or nullable field of type `PlainValue` is refused, because null is one of its values.

### Raster precision

[Glass performance settings](../models/liquid-glass/sampling.md) are scoped to a subtree. Input, semantic bounds and reduced-transparency rules apply at every precision.
