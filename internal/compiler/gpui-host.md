# The GPUI host

What differs in GPUI output, by feature.

## Scope & Limits

This page covers the GPUI target only. [Library coverage](library-coverage.md) covers the Web targets, Flutter, root bindings and the official parts.

## Anatomy parts

On GPUI, a part whose role nothing in its module looks up needs no registration, so the claim prints nothing. ScrollArea parts, the Base Switch thumb and the Checkbox and Tabs indicators compile this way. [Authoring, IR and GPUI tests](../../packages/compiler/test/anatomy.node-test.mjs)

### Order and timing

Where a role is looked up, the root owns one GPUI entity with that role's parts.

- The order is tree order. A part takes its place when a window draws it, in plain, cached, list or deferred content. Windows follow in the order in which they first drew a part.
- A part that hides itself stays in the order. A part below a hidden ancestor leaves it.
- States follow each commit without a new frame.
- A part keeps its opaque identity when it moves or changes state. A replacement with the same label gets a new identity. `idOfSelf` and `at(index).id()` agree for a drawn member. An attached member outside the order gets the empty string. An absent root fails the action.
- `indexOfId` searches the current root and role after filtering. It returns the index within that projection or `-1` when the member is absent.
- An observer or created hook that looks up parts runs after the next frame of its view. In a part, one that emits an event waits too, because the listener can look up parts. The hooks authored after it wait with it.
- A geometry sample that looks up parts comes after the frame has placed them.
- Subscribers hear of a change after those hooks, so they read what the hooks wrote. The first frame announces one.
- A failed lookup ends the action as `Failed`, before it publishes anything.

[Native GPUI consumer](../../packages/compiler/test/consumers/gpui/tests/ordered_parts/mod.rs)

### Commands to other parts

`call(name, ...args)` and `focusSelf()` on a part run after the commit that holds them. They keep their place among the events of that commit, because GPUI delivers both from one queue.

- The target runs its action before the next queued action of the part that asked.
- An event that the target emits comes after what the first commit still has to deliver. On the Web it comes at once.
- A part that retired before the delivery asks for nothing more, except from its own `onUnmounted`. A target that retired, or that no longer has a drawn place under the root, ignores the command.
- `focusSelf()` focuses the target in the window that shows it, and so does a part that asks for its own focus. A disabled target ignores it. GPUI never scrolls to a focused view, so `preventScroll` changes nothing.
- `request(name, reply, ...args)` is delivered like `call`. The reply runs in the part that asked, with `ok` and the value, or `invalid` when the target was gone. `cancelled` means that it retired before it answered. If its action fails, the part that asked reports the failure and gets no reply.
- A role gets this entry only if it declares an action or `focusSelf`. In a private family it holds only what the module asks for.

[Native GPUI consumer](../../packages/compiler/test/consumers/gpui/tests/part_commands/mod.rs)

### Limits

What GPUI cannot show, or does later than the Web:

- GPUI does not show where the cached views are that a frame reused. If a part in that frame is new, moved or out of order, the next frame draws all parts, and the old order stands until then.
- A part that moves without any drawn part changing its bounds or order keeps its old place until a frame shows it.
- Subscribers wait until every window that shows parts has drawn them, so a covered window can delay them. Hooks wait only for the window that draws their view.
- If two inputs change before a frame, a waiting hook runs once, with the last values. While its view is not drawn, it does not run.
- A child that is not a part can emit from an observer before the frame. A listener that looks up parts then reads the old order.

### Private and shared declarations

A family or Context key is private to its module unless `emitGpui` gets a `shared` path to the module that `emitGpuiDeclaration` prints. The project build passes it. A private family does not see parts of other modules, even when its own lookup compiles.

The file is a Rust module, such as `LEVEL_1a2b3c4d.rs`. Its users name it `super::LEVEL_1a2b3c4d`, so declare it beside them. Each file has its own `ContextScope`. `scope.shared()` of an outer view and `with_shared` of an inner one hand over all shared keys and parts in one call. [Native GPUI consumer](../../packages/compiler/test/consumers/gpui/tests/separate_modules/mod.rs)

GPUI reports `host-lowering` at the source of:

- a lookup in a private family without both the root and the role in its module
- a lookup outside an action, a task or a helper that only they use
- one record, tagged or literal type that two shared declarations carry, because each module declares its own
- one `shared` path for two declarations of a component

## Names and slots

A slot takes a closure through `with_content` or `set_content` and calls it in each render, so the caller's elements keep their own state under the same ids. The view owns the closure and releases it when it is replaced or the view is released. [Native GPUI consumer](../../packages/compiler/test/consumers/gpui/tests/slot_content/mod.rs)

A button, checkbox, radio button, link or menu item whose name comes from its content and that has a slot carries no label on GPUI. AccessKit then names it by the text nodes inside. A root with another such role, as a tab or a tree item, names itself with the accessible elements directly in it once they are drawn.

The compiler cannot see text that the caller nests in other elements. A plain string there gives no name, and the generated `set_content` and `with_content` say so. An element without a role has no name, like a plain `div` on the Web.

GPUI also rejects a capability or connection on a root that is a slot, since no element is drawn to carry it.

## Content that leaves

While `present` is false, a root with immediate `def.view.presence` stays and its content is not built. The generated `render` puts the content behind a plain `if`. GPUI then drops the state under the ids of the content, and the next opening starts anew. A view that the caller holds itself keeps its state.

A `transition` keeps the content until its phase is over: after `duration`, or with `until: 'motion'` in the first later frame at rest. A phase begins after the frame that asked for it, and `onSample` hears it. The clock stops when the window no longer draws the component, without another sample. A composed component inside a root that leaves, at once or later, reports `host-lowering`: the generated view would hold its state while it is absent.

`controls.enter()`, `leave()` and `complete()` act in the next frame, in their order, until `present` changes. They do nothing while the part is not drawn, and a `path` refuses them. [Native GPUI consumer](../../packages/compiler/test/consumers/gpui/tests/select/mod.rs)

A `path` leads the root from `closed` to `entered` in the time of the phase, on its own curves. A change of mind goes back from where the root is, in the time that it needed to get there. Until the root has entered, the opacity of the path replaces that of the style. With reduced motion the root is there at once. A path is refused:

- together with `until: 'motion'`
- with `top` on a layer that `availableSpace` does not center in the window

A translation with `cases` takes the case that holds in each frame. A case without a translation has no way from or to it, so the root is there at once. What a panel's `availableLayout` has moved out already is no part of the way in that direction, as on the Web.

[Native GPUI consumer](../../packages/compiler/test/consumers/gpui/tests/dialog/mod.rs)

## Names from other parts

A part takes its name from its `labelledBy` parts and its description from its `describedBy` and then its `errorMessage` parts, once they are drawn in the same frame. As on the Web, a key that two parts have names nothing. The name covers all text in the part. The description covers the part's own text and a bare string in its slot, because AccessKit hands on a description only as text. [Native GPUI consumer](../../packages/compiler/test/consumers/gpui/tests/accessible_parts/mod.rs)

A part that is drawn later, as the deferred content of a Tooltip trigger is, gives the text that it had in the frame before. When that text has changed, the reader asks for one more frame. So does a cached view, which GPUI leaves out of the accessibility tree. Until then the reader keeps its own name.

### Labels

A label hands its control the text in its slot too. A control after the label takes all accessible text in it, where nested text must be a `gpui::Text`. A control before or inside the label is drawn first, so it takes only the label's own text and a bare string in the slot. [Native GPUI consumer](../../packages/compiler/test/consumers/gpui/tests/control_label/mod.rs)

A label and a control that pair through a family find each other at the nearest root. A press inside the label that a control there takes the focus with is not the label's. A native child that listens without taking the focus shares its press with the label.

A part compiles without its `controls` relation and without the size of its set, each with a `host-unexpressed` warning:

- AccessKit relates elements by an identity that GPUI gives to nobody but the element itself. An identity that is absent from the frame stops the application.
- AccessKit reads the size of a set from an element around the members, not from a member.

AccessKit counts levels and places from zero, so the compiler subtracts one from `level` and `posInSet`.

除下述文本控件的 ID 引用外，GPUI 对其他关系和非部件目标报告诊断。

## Text controls

`def.native.textControl` 让单行和多行控件共用一个 GPUI 编辑器和焦点句柄。编辑器按 UTF-16 偏移报告选区，在输入法组合期间保留候选文本，失焦时提交变更。`resetValue(None)` 将非受控控件恢复到最新默认值。受控控件继续显示所有者的值。[原生消费端测试](../../packages/compiler/test/consumers/gpui/tests/text_control/mod.rs)

应用通过 `App::set_global` 注册 `proto_ui_gpui_support::text_control::TextInputHost`。`resolve_text` 在当前窗口解析 `labelledBy` 和 `describedBy` 的各个 ID，未解析到标签时保留控件自己的名称。`configure` 接收聚焦编辑器的名称、自动填充、输入模式、列数和换行提示。

可编辑的控件得到焦点时请求系统屏幕键盘，对话框自动聚焦也算。重绘不会唤回用户收起的键盘，再次点按才会。失去焦点或控件被移除时收起键盘，焦点直接转到另一个编辑器时保留。只读、禁用和 `inputMode: 'none'` 的控件不请求。GPUI 0.3 在 Windows、macOS 和 Linux 上不实现这个请求。Wayland 由合成器根据 text-input 协议决定。

未注册平台服务时，编辑器仍可用，外部 ID 和系统自动填充需要应用提供对应服务。多行控件在可用宽度内折行，`hard` 提交时的换行由消费表单处理。

## Scroll

`def.view.scroll` 在 GPUI 上支持垂直、水平和双轴滚动。

- 根元素用原生 `ScrollHandle` 跟踪滚动，`moveTo` 等到首次可测量时移动，平滑移动用时 300 毫秒，系统减少动态效果时立即到达。文字总是从左开始。
- `preserveAnchor` 根据根节点直接子项的声明位置识别头部插入。视口和偏移不变、读者位于两端之间时，按新增范围补偿。尾部追加、视口缩放和插槽内部变化保持原偏移。`follow: 'end'` 优先。
- 视图卸载后保留位置。
- 滚动或布局变化后报告各轴的位置、可见比例和能否继续滚动。没有 `chrome` 时 `projection` 为 `system`。偏移停止变化 120 毫秒后，`scrolling` 结束，时长与 Web 相同。
- 焦点在滚动区内时，方向键、Page Up、Page Down、Home 和 End 滚动内容，与浏览器一致。原型自己的按键先处理。带修饰键的按键留给应用，没有可滚动范围的轴不接收按键。双轴时 Home 和 End 走垂直方向，垂直方向没有范围时走水平方向。空格键不翻页。
- 生成的组件用 `scroll_handle()` 给出原生 `ScrollHandle`，宿主可以接自己的滚动条，或把插槽里的内容滚进视野。
- `chrome` 指定的滚动条和拇指由各自的组件绘制，滚动区只管它们的位置：
  - 拇指的长度和位置跟随滚动，最短 18 px，可以用鼠标或手指拖动。没有可滚动范围时，拇指不出现。
  - 两条滚动条同时出现时，各自在末端让出另一条的厚度。Web 把这段距离交给 `--proto-ui-scroll-track-end-inset`，GPUI 直接缩短滚动条，所以应用的 `resolve_token` 把 `h-[calc(100%_-_var(--proto-ui-scroll-track-end-inset,0px))]` 解释为全高即可，宽度同理。
  - GPUI 不画系统滚动条，所以 `auto` 显示原型自己的滚动条，`projection` 为 `composed`。`projection: 'system'` 隐藏它们。
  - 滚动条要和滚动区共用一个根，独立文件之间经 `with_shared` 交接。GPUI 按先后叠放，要拖动拇指，就把滚动条放在滚动区后面。
- `def.view.window` 仍报告源码绑定的 `host-lowering` 诊断。

[原生消费端测试](../../packages/compiler/test/consumers/gpui/tests/scroll/mod.rs) · [官方 Scroll Area](../../packages/compiler/test/consumers/gpui/tests/scroll_area/mod.rs)

## Images and file pickers

`def.native.imageView` 用 GPUI 的 `ImageAssetLoader` 解码 URI 或应用内嵌资源，再把结果交给 `img`。应用为网络图片配置 HTTP 客户端。信息图片以 `alt` 命名，装饰图片要求空 `alt`。无效组合保持 `idle`。切换源或卸载会取消请求并回收图像，单独修改 `fit` 沿用已解码的图像。

`def.native.filePicker` 用 `App::prompt_for_paths` 选择文件。GPUI 0.3.0 的 `PathPromptOptions` 支持多选，`accept` 只能显示为提示。后台读取元数据后，动作收到文件数、文件名和字节总数。取消、禁用、重置或卸载后，旧对话框的返回值不会触发选择动作。重置还会清空已显示的文件名。[原生消费端测试](../../packages/compiler/test/consumers/gpui/tests/media/mod.rs)

## Types with one text value

A type such as `'warm'` is a unit struct on GPUI, so it costs nothing to store or copy. Callers use `as_str()`. Flutter prints a `String`. [Authored fixture](../../packages/compiler/test/fixtures/authoring-literal/tone.proto.ts.txt) · [GPUI consumer](../../packages/compiler/test/consumers/gpui/tests/literal_values/mod.rs)

## Input

On GPUI, a prevented global key that goes to the root still runs the app's key bindings, then the root's own listeners and its press. It then stops, so the platform makes no text of it. A binding that handles the key takes the press too, as with any GPUI button.

Any other prevented key stops before the bindings. GPUI then also skips the key listeners of the view that has the focus, which a browser would still run. So a root that takes presses or keys, or composes a component that can, has to be focusable to prevent a key. A focusable component with a slot counts too.

Input on GPUI differs from the Web targets in these ways:

- **Nested triggers.** A pointer press on a trigger that the caller puts in a slot reaches both, as on the Web. Enter and Space reach only the inner one, where the Web targets press both.
- **Modified keys.** The Web targets also press with Shift+Space or Ctrl+Enter. GPUI does not, so a listener that reads no modifier leaves such a Space at a focused root to the app.
- **Key names.** Named keys and typed characters follow W3C `KeyboardEvent.key`. Without a typed character, as on key-up, a key cap of one character gives that character, in upper case with Shift. Any other key without a W3C name or a typed character is `Unidentified`.
- **Focus.** `focused` follows an active window only. `focusVisible` holds after keyboard input, and from the first key that the focused root receives. A view shown in two windows at once is not supported: it reports the focus of the window that drew it last.
- **Interrupted presses.** If the app moves the view under another element with an id during a press, neither the cancel nor `pointer.leave` arrives. An inactive window ends the press only of a root that listens to `press.cancel` or `pointer.cancel`. Any other root keeps GPUI's own click.
- **Focus entry.** A key that focuses a region passes the focus on to the first stop in it, before the next frame. GPUI tells no part whether a stop is inside, so a press still focuses the region. A key that its listener stops is not passed on.
- **Forgotten presses.** A press is forgotten when its root is disabled or its window becomes inactive. GPUI keeps a scroll offset with the press, so a root that both takes presses and scrolls goes back to the top. A disabled button gives up the focus, with or without `asFocusable`.
- **Reduced motion.** GPUI does not read its switch from the platform. An app that never sets it reports `no-preference`.
- **Axis gestures.** `def.view.axis` follows the left button from the press to the release, wherever it goes in the window. One that starts at the press also takes a finger. [Consumer](../../packages/compiler/test/consumers/gpui/tests/view_axis/mod.rs)
- **Speed at release (approximated).** GPUI input has no time stamps, so `velocityX` and `velocityY` use the time at which the window receives an event. After a stall of the UI thread that speed is wrong, and 0 when the waiting movements arrive within 8 ms.
- **Refused presses.** `axis_handle().admit(..)` lets the host refuse a press while the event is still on its way, so that a finger on empty ground scrolls instead.
- **Positioning.** `view.positioning` places the surface in prepaint by the rule of the Web, with an arrow in its colours. The anchor is the point `x`, `y` of the window, or a box there with `anchorWidth` and `anchorHeight`. `onSample` is refused. The available size is not published, so a surface that must scroll needs its own height.
- **Over the anchor.** `overAnchor` starts the surface at the edge of the anchor, on the side with more room, and draws no arrow.
- **Anchor part.** Without `x` and `y`, or with `atPoint` false, the anchor is the first part of the overlay's `anchor` role, or else of its `trigger` role. Its place comes from the frame that is being drawn. If the anchor is drawn after the surface, the surface is one frame late. Without such a part it stays in its layout.
- **`boundary`.** `dismissal.rs` keeps one stack of open layers per window. Escape and a press outside ask only the layer opened last, or its innermost open child, even when nothing has the focus.
- **Inside a layer.** A press is inside when it falls in the rectangle of the content, of one of its regions, or of a layer drawn in it. It is a test of rectangles, not of shapes.
- **Aligned to a target.** GPUI does not size a surface around a part of its anchor. `targetAlignment` compiles with the warning `target alignment` and answers each request with `unsupported-host`. A Select set to `auto` then opens beside its trigger, and one set to `item-aligned` stays closed and says why.
- **Escape stops there.** GPUI has no default to prevent, so other key listeners of the window do not hear an Escape that closed a layer.
- **Portal.** A content with regions of its family, a `modal` layer and one with `availableSpace` are drawn above the window, unless `portal` says otherwise.
- **Order of layers.** The layer that opened last is on top, and a layer inside another one is above it. Of those that open in one frame, a `layerRole` that ends in `-content` is above its mask.
- **Modal.** A `modal` root covers the window, and takes each press and wheel on it. `hitParticipation` with `passthrough` lets them through. Only the root of a modal layer may state it.
- **Free space.** Without a position, `availableSpace` puts the surface in the middle of the window, which it does not outgrow unless a style says so. The host clears the insets of the style for that.
- **Edge of the window.** A `layout` puts the surface on an edge at its own extent or a fraction of the free space. It follows a displacement without a lag, and a spring takes it on from there. Each frame asks for the next until it rests, so its content is laid out anew.
- **Focus outside.** After a frame that moved the focus, the top layer closes when the focus is not in it, in one of its regions or in a layer of it. A press that closed a layer, or that began under another one, has had its answer.
- **Focus elsewhere.** `boundary({ onFocusOutside })` on a root that is no layer runs after each frame that moved the focus to another place outside it. It is not on the stack, so a press or a key closes nothing. A window without a focus reports nothing.
- **Global cancel.** `def.event.onGlobal('pointer.cancel', …)` runs once when a drag takes a pressed pointer anywhere in the window. GPUI reports no other lost pointer.
- **Decorations.** `def.declareDecoration` becomes an empty `div` with the rules of its target. A press goes through it, and it is not in the accessibility tree.
- **Held knobs.** A knob that turns into a lens while it is held keeps its fill on GPUI, with the warning `lens glass`: GPUI glass sees only the scene that the app states, not the track under the knob. A glass `fade` happens at once, with the warning `glass fade`.
- **Double click.** `host:dblclick` runs after the press of the second click, and needs a `press.commit`.
- **Context menu.** `contextMenuInput` hears a right press as it goes down, the menu key, Shift+F10 and a long press, which GPUI times (half a second by default). A request that the action takes goes to no region around it. [Consumer](../../packages/compiler/test/consumers/gpui/tests/context_menu/mod.rs)
- **Dates, numbers.** They are written in English. `p::set_date_writer` and `set_number_writer` add languages. An accessible `current` leaves a warning.
- **`run.isCurrentView()`.** A part that asks holds a lease of its element, as a part with view hooks does. It answers false before the first frame, and at once in the frame that leaves the part out.
- **Element ids.** An accessible `id` sets the AccessKit author identifier without changing GPUI element identity.
- **`focusScope`.** When the layer opens, the focus goes to its first tab stop, or to the content. GPUI itself shows a ring after a key and none after a press, so `reason` changes nothing. A scope without a boundary on the same root is refused.
- **Focus trap.** With `trap`, a focus that lands outside comes back to the first stop, unless a later layer has it. With `loop`, Tab goes round; without it, Tab stops at the ends. `restore: 'previous'` gives the focus back as the layer closes, if it is still inside. A layer that is removed while open gives nothing back.
- **Axis limits.** `travelRole` measures parts of the family from any part. Outside its family it takes no drag. `geometryRole` measures another part, without `travelRole`. It hears its own part only: a press beside it starts no drag. `originRole` names the last part under the press. Multi-touch pointer-ID leases are refused.
- **Directional gestures.** A directional gesture follows the mouse only: GPUI offers a finger before its direction is known, and taking it would lose taps and scrolling.

## Updates and disposal

`onUpdated` runs after each frame that the part asked for, except its first. Several changes before a frame are one update.

`onBeforeDispose` compiles when its action only changes the part's own state: the part is gone then, so the action is left out. An action that emits, starts a task or uses a capability is refused. Flutter follows the same rule, and refuses `onUpdated`.

## Observers

The native consumer runs observers and the cleanup of a view that leaves. [GPUI observer trace](../../packages/compiler/test/consumers/gpui/tests/observer_probe/mod.rs) · [GPUI epoch trace](../../packages/compiler/test/consumers/gpui/tests/lifecycle_probe/mod.rs)

### Author identifiers and glass precision

A static or reactive accessible `id` reaches AccessKit as `author_id`. It leaves the GPUI element identity intact. It does not resolve a relation to another node. Unsupported relations retain their diagnostics.

The [glass performance settings](../models/liquid-glass/sampling.md) set the maximum sampling density and optional CPU budget per fresh picture.
