# Compiling the official library, one slice at a time

Start with Base Button and Toggle. Their input deadline, change observers, controlled ownership and portable traits have a lowering decision. The four Web targets implement the typed input, observation, view cleanup and controlled ownership needed by this slice. Focus and accessibility are the next shared capabilities. [Foundation decision](../../spec/decisions/D-COMPILER-FOUNDATION-0001.yaml) · [All families and waves](prototype-03-gap-map.md)

## Scope & Limits

The protocol contracts own Component behavior. The [authoring contract](../../spec/contracts/C-COMPILER-AUTHORING-0001.yaml) owns exact 0.4 spellings. The tables distinguish the current implementation from the planned lowering. Legal source with missing lowering stays in the compiler backlog.

| Slice | First consumers | Shared capability |
| --- | --- | --- |
| 1 | Button, Toggle | Typed input, observation, focus, accessibility, triggers and labels |
| 2 | Switch, Tabs, Collapsible | Anatomy, slots, logical Context and ordered parts |
| 3 | Dialog, Popover | Overlay, focus scopes and anchored positioning |

## What Button and Toggle reach

| Base surface | Governing criterion or contract | Current 0.4 support |
| --- | --- | --- |
| `press.commit` | `C-EVENT-TYPE-0002` | Button root activation |
| Six `pointer.*` connections | `C-EVENT-TYPE-0003`, `C-EVENT-0005` | Four Web targets normalize device and buttons per sample at root or global scope. |
| `key.down`, `key.up` | `C-EVENT-TYPE-0002`, `C-EVENT-0003-B` | Root and global listeners carry key, code, repeat and modifiers for the mounted view. |
| `press.start`, `press.end`, `press.cancel` | `C-EVENT-TYPE-0002` | Four Web targets track pointer and keyboard activation through release or cancellation. |
| Space default-action prevention | `HC-DEFAULT-ACTION-0001`, `EFFECTS`, `REENTRY` | `preventDefault(read, facts)` reads committed state during the native callback. Nested state actions wait for the interrupted segment. |
| `props.watch`, view unmount cleanup | `C-PROPS-0002`, `C-LIFECYCLE-0002`, `C-LIFECYCLE-0006` | `def.observe` runs a registered action after a changed commit delivers its effects. `def.lifecycle.onUnmounted` clears transient state once per mounted epoch. |
| `run.props.isProvided('active')` | `C-PROPS-0004`, `CONTROLLED` | Fixed inputs reject presence changes. A dynamic `def.expose.controlled(prop, request, localState)` accepts owner publications and keeps the last accepted value on withdrawal. |
| `asFocusable`, exposed `focusSelf` | `C-FOCUS-0001`, `C-EXPOSE-0007` | Public actions exist. Host focus facts and commands remain. |
| `asAccessible`, `asTrigger`, `asControlLabel` | `C-A11Y-0001`, `C-AS-TRIGGER-0001`, `C-CONTROL-LABEL-0001` | Missing accessibility projections, nested activation routing and label associations |
| `defineAsHook`, `def.rule`, `tw` | `C-AS-HOOK-0001`, `C-RULE-INTENT-FEEDBACK-STYLE-0001` | Element styles accept static tokens. Hook composition and feedback rules remain. |

[Button source](../../packages/prototypes/base/src/button/button.proto.ts) · [Toggle source](../../packages/prototypes/base/src/toggle/toggle.proto.ts) · [Web pointer trace](../../packages/compiler/test/pointer-connections.node-test.mjs)

## Lowering decisions and their proving cases

| Decision | What to implement | Observation in a generated consumer |
| --- | --- | --- |
| Input response | Declare a synchronous response alongside the event's state action. It reads event facts and entry-committed state and can only respond to that input. Reject await, Proto writes and arbitrary host commands there. | A nested Space event is cancelled before its callback returns. Its state action runs after the interrupted segment delivers its remaining effects. |
| Change observer | Use `def.derive` for pure values and a declarative watch for work. Analyze dependencies at compile time. Queue an observer action after the publishing segment's effects. | An observer sees both values from one commit. Rollback, repeated writes of the same value and structurally equal derived results produce no callback. |
| Controlled policy | IR distinguishes fixed and dynamic ownership. Only the dynamic policy emits its declared host-input transitions. | A fixed instance rejects a presence flip. Dynamic Toggle accepts an owner value, requests the next value, and resumes from the last accepted value on release. |
| Portable traits | Lower `@proto.ui/core/authoring` hooks, composed `defineAsHook` bodies and rule styles through middle-end IR. Select the target capability or its profile's authorized degradation. | A labelled, nested styled Button activates once and paints from the same focus owner. A missing required realization produces a target diagnostic. |

The same authored ownership fixture runs in Chromium on React, Vue 3, Vue 2 and Web Components. Vue deactivation clears `pressed` while its handle stays live. A same-turn custom-element move preserves the view. GPUI validates these declarations and reports `host-lowering` for change observers, view cleanup and dynamic ownership. [Generated Web consumer traces](../../packages/compiler/test/ownership-hosts.node-test.mjs) · [Authoring, IR and GPUI cases](../../packages/compiler/test/ownership.node-test.mjs)

Focus and accessibility supply the remaining facts that trigger groups, label associations and styled borrowers share. [Decision rationale](../../spec/decisions/D-COMPILER-FOUNDATION-0001.md) · [Independent foundation cases](../../spec/tests/T-COMPILER-FOUNDATION-0001.yaml)
