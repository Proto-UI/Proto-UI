# Compiling the official library, one slice at a time

The 0.4 language reaches the official library in dependency order. The protocol contracts already own every semantic below; a slice adds the authoring spelling, the IR construct and each target's realization. Slice 1 is the Base Button and Toggle. Its first step, pointer events on the component root, is in place.

## Scope & Limits

- The protocol contracts (`C-EVENT-*`, `C-FOCUS-*`, `C-A11Y-*` and the rest) own the semantics. This page maps them onto the compiler and adds no rule.
- Status is the checkout on 2026-12-02. "Missing" means legal source the compiler does not lower yet, which `SOURCE-COMPATIBILITY` counts as implementation work, never as an author error.
- The Base Switch is a compound of root and thumb that share Context and anatomy, so it moves to slice 2.

## Order

| Slice | Prototypes | What it adds to the language |
| --- | --- | --- |
| 1 | Button, Toggle | Interaction events, change triggers, accessibility, focus, trigger groups, control labels |
| 2 | Switch, Tabs, Collapsible | Anatomy and compound families, Context between parts, slots |
| 3 | Dialog, Popover | Overlay, focus scopes, anchored positioning |

## Slice 1: what Button and Toggle use

| Surface in Base | Governing contracts | 0.4 spelling | Realization | Status |
| --- | --- | --- | --- | --- |
| `press.commit` | `C-EVENT-TYPE-0002` | `def.event.on('press.commit', action)` | Root `button` element's `activate` | Done, button root only |
| `pointer.*` for hover and press | `C-EVENT-TYPE-0003`, `C-EVENT-0003`, `C-EVENT-0005` | `def.event.on('pointer.enter', action)` and the other five | Ordered root `connections`; DOM pointer events on the four Web targets | Done; GPUI and the probes refuse it |
| Pointer facts (`pointerType`, `pointerButtons`) | `C-EVENT-TYPE-0003-F`, `-G` | An action parameter | Event payload in the IR | Missing |
| `press.cancel`, `press.start`, `press.end` | `C-EVENT-TYPE-0002` | `def.event.on('press.cancel', action)` | A press state machine per host, as the Adapter synthesizes it from pointer and keyboard | Missing |
| `key.down` on the global target | `C-EVENT-0003-B`, `C-EVENT-TYPE-0002-F` | `def.event.onGlobal('key.down', action)` with typed key facts | Global interaction target per host | Missing |
| Preventing Space's default action | `HC-DEFAULT-ACTION-0001`, `EFFECTS` | Undefined | A synchronous response inside the host callback | Needs a spec decision |
| `props.watch` to sync `disabled` | `C-PROPS-0002` | None | A declared change trigger, or a derived value | Needs a spec decision |
| `run.props.isProvided` on every change | `C-PROPS-0004`, `CONTROLLED` | `optional: true` with `controlMode: 'fixed-instance'` | Another declared transition policy | Partial: fixed-instance only |
| `lifecycle.onUnmounted` | `C-LIFECYCLE-0002`, `C-LIFECYCLE-0006` | None | A connection to the end of a view epoch | Missing |
| `asFocusable`: focused, focusVisible, focusSelf | `C-FOCUS-0001`, `M-FOCUS-0001` | None | Host focus facts and a post-commit focus command | Missing |
| `asTrigger` | `C-AS-TRIGGER-0001`, `M-AS-TRIGGER-0001` | None | One activation route through nested triggers | Missing |
| `asAccessible`: role, name, states, actions | `C-A11Y-0001`, `M-A11Y-0001` | None | ARIA on Web hosts, the GPUI equivalent | Missing |
| `asControlLabel` | `C-CONTROL-LABEL-0001` | None | Instance associations outside Props | Missing |
| `def.expose.method('focusSelf')` | `C-EXPOSE-0007` | `def.expose.action` | Handle method | Partial: needs focus |
| `def.feedback.style.use(tw(...))` | `C-FEEDBACK-0001` | `style: tw(...)` on an element | Class tokens | Done for static tokens |

## Next steps in slice 1

1. **Press lifecycle and global keys.** Add `press.start`, `press.end`, `press.cancel` and `key.down`/`key.up`, and give an event a typed payload in the IR so keys and pointer facts can reach an action.
2. **The input-deadline response.** `EFFECTS` says that preventing a default action completes inside the host callback, reads only committed state and event facts, and that "the authoring form that makes this boundary visible in source is not yet defined". Define that form before implementing it.
3. **Change triggers and the view epoch.** Base syncs `disabled` from a prop watch and clears transient state on unmount. Decide whether 0.4 expresses these as declared triggers or as derived values, then lower them.
4. **Accessibility.** A typed declaration of role, name source, state projections and actions, realized as ARIA on the Web targets.
5. **Focus.** Facts the host owns (`focused`, `focusVisible`) and a post-commit command (`focusSelf`).
6. **Trigger groups and control labels**, which depend on focus and accessibility.

## Decisions this slice needs

| Question | Why it is open | Owner |
| --- | --- | --- |
| The source form of an input-deadline response | `EFFECTS` names the boundary and leaves its spelling undefined | `C-COMPILER-FOUNDATION-0001`, `C-COMPILER-AUTHORING-0001` |
| Change triggers in 0.4 | 0.3 uses callbacks; 0.4 computes dependencies and has no trigger yet | `C-COMPILER-AUTHORING-0001` |
| Controlled transition policies beyond fixed-instance | Base Toggle re-reads presence on every change | `CONTROLLED` and the authoring `PROPS` criterion |
| How host-capability hooks enter the language | `asFocusable`, `asTrigger` and `asAccessible` call Modules backed by Host Caps | `C-COMPILER-AUTHORING-0001`, with the Module contracts |

The design reasons for the pointer step are in the [decision notes](../../spec/decisions/D-COMPILER-FOUNDATION-0001.md).
