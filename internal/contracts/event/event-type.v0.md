# Event Types Contract (v0)

> **Status**: Draft – implementation-ready  
> **Version**: v0
>
> This document defines the **Proto UI event type system (EventTypeV0)**, including semantic layering, interpretation responsibilities, and adapter constraints.
>
> This document is **normative**.

---

## 0. Design Goals & Philosophical Premises

Proto UI’s event system is **not** an abstraction of any single platform (e.g. the Web), but a protocol-level model of **human–computer interaction (HCI) intent and state transitions**.

Therefore:

- Proto UI event types are **not a DOM Event mapping table**
- They are **not device enumerations** (mouse / keyboard / touch)
- They form a **layered, interpretable semantic protocol**

Event types are explicitly divided into **three levels**:

1. **Protocol Core Events**  
   Abstract, host-agnostic interaction intent semantics
2. **Interaction Medium Events (Optional)**  
   Medium-specific but still framework-independent events
3. **Host-Level Events (Extension)**  
   Host-bound escape hatches without cross-host guarantees

---

## 1. Event Type Layering Overview

### 1.1 EventTypeV0 Union (Normative Definition)

```ts
type EventTypeV0 = CoreEventType | OptionalEventType | ExtensionEventType;
```

---

## 2. Protocol Core Events (CoreEventType)

### 2.1 Definition & Positioning

**Protocol core events** operate at the most fundamental HCI level:

- Independent of concrete devices
- Independent of specific hosts or platforms
- Independent of UI frameworks
- Modeling **the lifecycle of user intent**

These events have the **highest abstraction level** and are the ones Proto UI aims to keep **maximally stable over time**.

---

### 2.2 Press Event Family — Activation Intent

“Press” does **not** mean “mouse click” or “touch tap”. It represents the **user’s intent to activate an interaction target** and the evolution of that intent.

#### 2.2.1 Event Set

```ts
'press.start';
'press.end';
'press.cancel';
'press.commit';
```

#### 2.2.2 Semantic Definitions (Normative)

- **`press.start`** Activation intent begins. The user explicitly starts an activation action on a target.

- **`press.end`** Activation intent ends. The activation intent finishes before confirmation (`press.commit`) or cancellation (`press.cancel`), regardless of whether activation succeeds; it marks the end of activation intent rather than physical input release (for keydown-confirmed Enter it occurs at `keydown`).

- **`press.commit`** Activation intent is confirmed. A **valid activation** has been completed.

- **`press.cancel`** Activation intent is canceled. The activation process is aborted and MUST NOT be treated as successful.

Across both producing legs (Web adapters and compiler-emitted Web hosts), `press.*` **MUST** preserve one consistent four-phase lifecycle: start, end, and a final confirmation or cancellation.

- Pointer press flow:
  - An eligible enabled primary `pointerdown` emits `press.start` to arm.
  - A valid `pointerup` on the target (passing hit-testing and pointer-capture/position guards) emits `press.end` followed immediately by `press.commit` at `pointerup`, ahead of native DOM click.
  - Cancellation while armed emits `press.end` followed by `press.cancel` as its sole outcome.
  - Cancellation triggers while armed: release outside the target, `pointercancel`, loss of pointer capture while active, `Escape`, focus leaving the target, or window blur while armed.

- Keyboard press flow:
  - Enter confirms on `keydown`: every enabled Enter keydown (initial or auto-repeat with `KeyboardEvent.repeat === true`) emits a complete `press.start` → `press.end` → `press.commit` cycle synchronously within that keydown.
  - K enabled Enter keydown events therefore produce K complete cycles and K `press.commit` events, each bracketed by start and end phases; the matching Enter `keyup` produces only key-channel output (`key.up`).
  - Space emits `press.start` on the initial non-repeat enabled keydown and keeps one armed intent across auto-repeat keydown events (press bus receives zero duplicate start phases from repeats).
  - While Space is armed, keyup emits `press.end` followed by `press.commit` once; on cancellation the terminal pair is `press.end` → `press.cancel`.

- Assistive technology and programmatic activation:
  - A zero-detail click (`event.detail === 0`) on an enabled target that originates outside a handled keyboard press (such as `el.click()` or assistive-technology activation) emits `press.commit` alone.
  - Follow-up click events synthesized from an already-confirmed keyboard press are suppressed from a second `press.commit` so one press yields at most one commit.

#### 2.2.3 Interpretation Responsibility (Normative)

- Proto UI prescribes portable `press.*` confirmation semantics and cross-leg timing, repeat, and cancellation rules that every producing leg (Web adapters and compiler-emitted Web hosts) **MUST** preserve.
- Required confirmation rules: Enter confirmation at `keydown`, Space confirmation at `keyup`, and guarded `pointerup` confirmation with four-phase delivery.
- Also required: Enter repeat commits with held-Space repeat suppression, plus the `press.end` → `press.cancel` cancellation pairing.
- Adapters **MUST** interpret and map host-level input (device, transport, and accessibility input) into these core-event semantics.
- Core event types **MUST** remain distinct from DOM `click`, `keydown`, `keyup`, and any concrete host event type; host keydown, keyup, and pointerup moments named above are semantic confirmation boundaries rather than event-type aliases.
- Non-key/pointer accessibility or programmatic activation delivered as a zero-detail `click` (`event.detail === 0`) not synthesized from a handled keyboard press **MUST** use the documented single `press.commit` fallback, and producing legs **MUST** suppress double commits from keyboard-synthesized follow-up `click` events.
- Multiple interaction media within the same host MAY share these core events.

#### 2.2.4 Examples (Non-normative)

- Pointer devices:
  - `press.start` → eligible primary pointerdown arm
  - `press.end` → `press.commit` → valid pointerup on the same target (passing hit-test and pointer-capture/position guards)
  - `press.end` → `press.cancel` → pointerup on a different target / outside target, `pointercancel`, active capture loss, `Escape`, focus leaving target, or window blur while armed

- Keyboard input (semantic confirmation boundaries, not DOM event aliases):
  - Enter: each enabled `keydown` (initial or `repeat: true` auto-repeat) emits `press.start` → `press.end` → `press.commit` immediately within that `keydown`; the matching `keyup` emits only `key.up` on the key channel and no `press.*` event
  - Space (`' '`): initial non-repeat enabled `keydown` emits `press.start` (auto-repeat `keydown` events emit no `press.*`); `keyup` emits `press.end` → `press.commit`; `Escape`, focus loss leaving target, or window blur while armed emits `press.end` → `press.cancel` with no `press.commit`

- Assistive technology / programmatic activation:
  - Enabled non-keyboard zero-detail `click` (`detail === 0`) → `press.commit` only (no `press.start`/`press.end`); keyboard-synthesized follow-up `click` after an already-confirmed keyboard press adds no `press.commit`

---

### 2.3 Key Event Family — Input Activation

```ts
'key.down';
'key.up';
```

#### Semantic Notes

Key events represent **activation and release of an input channel**:

- Not limited to physical keyboards
- May represent buttons, accessibility devices, or abstract inputs
- Key value enumeration is **intentionally coarse in v0**
- `key.down` and `key.up` track input-channel press and release regardless of the `press.*` confirmation point: on keyboard hosts, Enter `keyup` still produces `key.up` even though the corresponding `press.commit` already fired at `keydown`
- Adapters define how host input systems are mapped
- A key belongs to the element that had focus when it went down. A part that receives focus while the key is handled does not take the same key

---

## 3. Interaction Medium Events (OptionalEventType)

### 3.1 Definition & Positioning

Interaction medium events:

- Refer to a specific interaction medium (pointer, text, navigation)
- Still remain **framework-agnostic**
- Bridge the gap between abstract Core events and concrete Host events

These events:

- Are **not mandatory** for adapters to support
- But once supported, **MUST follow their semantic contract**

---

### 3.2 Pointer Event Family

```ts
'pointer.down';
'pointer.move';
'pointer.up';
'pointer.cancel';
'pointer.enter';
'pointer.leave';
```

- Describe spatial interaction via pointer-like devices
- May be directly mapped from Web Pointer Events
- Or synthesized by other host input systems

---

### 3.3 Focus & Text Events

```ts
'nav.focus';
'nav.blur';
'text.focus';
'text.blur';
'input';
'change';
'context.menu';
```

- `nav.*`: navigation focus (non-text interaction)
- `text.*`: text input focus
- `input` / `change`: value mutation semantics
- `context.menu`: context menu intent

---

## 4. Host-Level Events (ExtensionEventType)

### 4.1 Definition

```ts
type ExtensionEventType = `host:${string}`;
```

### 4.2 Semantic Positioning

Host-level events explicitly mean:

> **Cross-host semantics are abandoned in exchange for direct host access**

Characteristics:

- Proto UI provides **no semantic interpretation**
- Cross-platform consistency is **not guaranteed**
- Lifecycle and invocation ordering **are still guaranteed**

---

### 4.3 Naming Rules (Normative)

- `host:*`
  - Direct host-bound escape hatch event names
  - e.g. `host:click`, `host:keydown`

---

### 4.4 Adapter Responsibility

- Adapters **MUST** bind Host-level events directly to host-native events
- Adapters **MUST NOT** reinterpret their semantics
- Adapters **MUST NOT** mix them into Core or Optional event systems

---

## 5. Validity Rules (Normative)

Implementations **MUST reject**:

- Non-string event types
- Empty strings
- Event names that do not satisfy at least one of:
  - Belongs to `CoreEventType`
  - Belongs to `OptionalEventType`
  - Matches `host:*`

---

## 6. Evolution Policy (v0 Constraints)

- v0 **MUST NOT** remove or redefine existing Core events
- v0 MAY:
  - Add Optional events
  - Add Host-level events

- Any semantic change to Core events **MUST require a new contract version**

---

## 7. Relation to Event Contract

- This document defines **event type semantics and layering**
- `event.v0.md` defines **registration, binding, lifecycle, and invocation rules**
- Together they form the complete Proto UI Event contract for v0

---

## Appendix A: Design Principles (Informative)

- Core events model **intent state machines in HCI**
- Optional events express **interaction-medium semantics**
- Host events are a deliberate **escape hatch**
- Component Authors **SHOULD NOT** reason about event interpretation
- Adapters **MUST** own semantic mapping responsibilities
