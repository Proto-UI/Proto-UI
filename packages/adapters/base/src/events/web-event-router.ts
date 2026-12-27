import type { SemanticEventType } from '@proto.ui/types';
import {
  clearKeyboardPressOwner,
  focusOfKeyboardEvent,
  KEYBOARD_PRESS_OWNER,
  markBridgedKeyboardReset,
  retainNativeKeyboardReset,
} from './keyboard-press-owner';
import { readPointerSampleField } from './pointer-sample';
import { settleTouchPressFocus } from '@proto.ui/module-focus/web/touch-press-focus';
import { createWebPointerContactWriter, type WebPointerContact } from './pointer-contact';
import {
  observeDirectionalPointerDown,
  observeDirectionalPointerUp,
  suppressDirectionalClick,
} from '../gestures/web-move-click-arbitration';
import { runAllSteps } from '../host/synchronous-steps';
import { isDomNode, isHtmlElement, isShadowRoot } from '../platform/dom';

type Unsub = () => void;
const PRESS_COMMIT_EMITTED_ROOTS = Symbol.for('@proto.ui/router/press-commit-emitted-roots');
const PRESS_LIFECYCLE_TYPES = ['press.start', 'press.end', 'press.cancel', 'press.commit'] as const;
const PROTO_PARENT_INSTANCE_MARK = Symbol.for('@proto.ui/adapter-base/__proto_parent_instance');
const PROTO_INSTANCE_MARKS = [
  Symbol.for('@proto.ui/adapter-web-component/__proto_instance'),
  Symbol.for('@proto.ui/adapter-react/__proto_instance'),
  Symbol.for('@proto.ui/adapter-vue/__proto_instance'),
  Symbol.for('@proto.ui/adapter-vue2/__proto_instance'),
] as const;
const TRIGGER_OWNER_MARK = Symbol.for('@proto.ui/as-trigger/confirm-owner');
const REJECTED_TRIGGER_ROUTE = Symbol('rejected-trigger-route');
const POINTER_SAMPLE_NATIVE_TYPES: Readonly<Record<string, string>> = {
  'pointer.down': 'pointerdown',
  'pointer.move': 'pointermove',
  'pointer.up': 'pointerup',
  'pointer.cancel': 'pointercancel',
  'pointer.enter': 'pointerenter',
  'pointer.leave': 'pointerleave',
};
const GLOBAL_ROOT_EVENT_TYPES: Record<string, string> = {
  pointerdown: 'pointer.down',
  pointermove: 'pointer.move',
  pointerup: 'pointer.up',
  pointercancel: 'pointer.cancel',
  click: 'press.commit',
  contextmenu: 'context.menu',
};

type ElementWithSymbols = HTMLElement & Record<symbol, unknown>;

export type SemanticEventRouteResolution = {
  matched: true;
  accepted: boolean;
  surface: object;
};

type Listener = {
  type: string;
  target?: EventTarget;
  cb: any;
  options?: any;
  wrapped?: any;
};

const payloadStateByNativeEvent = new WeakMap<object, Record<PropertyKey, unknown>>();
const activeRouterByRoot = new WeakMap<HTMLElement, object>();

export function createWebProtoEventRouter(opt: {
  rootEl: HTMLElement;
  /** Logical boundary when the resolved physical carrier is inside an unavoidable shell. */
  instanceRoot?: HTMLElement;
  /** Physical native editor ingress for focus/blur only; no event redispatch. */
  focusEventTarget?: EventTarget;
  instanceToken?: object;
  /** Official tree's conservative reachability filter; never grants delivery. */
  isSemanticEventRouteCandidate?: (root: HTMLElement, targets: EventTarget[]) => boolean;
  resolveSemanticEventRoute?: (
    target: EventTarget | null,
    /** Query-local visited ancestors; never retained across routing decisions. */
    visited?: Set<Node>
  ) => SemanticEventRouteResolution | null;
  /** @deprecated Use resolveSemanticEventRoute so non-surface hits can be rejected. */
  resolveEventRouteOwner?: (target: EventTarget | null) => object | null;
  /** Setup-time registration inventory for stateless root events. */
  rootRegistrations?: { hasRootRegistration?(type: SemanticEventType): boolean };
  /** Setup-time global keyboard demand if the adapter has the complete inventory. */
  globalKeyDown?: boolean;
  globalKeyUp?: boolean;
  globalEl?: EventTarget; // window by default
  isEnabled: () => boolean; // bridge to eventGate
}) {
  // proto semantic bus: press.*, pointer.*, key.*, context.menu...
  const protoRootBus = new EventTarget();
  const protoGlobalBus = new EventTarget();
  const terminalDeliveryEvents = new WeakSet<Event>();
  const physicalRootDeliveries = new WeakSet<Event>();
  const physicalRootKeyDownDeliveries = new WeakSet<Event>();

  const rootEl = opt.rootEl;
  const instanceRoot = opt.instanceRoot ?? rootEl;
  const globalEl = opt.globalEl ?? window;
  // Trigger surfaces can also serve a different owner's registrations.
  const rootRegistrations =
    opt.rootRegistrations?.hasRootRegistration && !opt.resolveSemanticEventRoute?.(rootEl)
      ? opt.rootRegistrations
      : undefined;
  const routerIdentity = {};
  activeRouterByRoot.set(rootEl, routerIdentity);
  const isRouterAlive = () => activeRouterByRoot.get(rootEl) === routerIdentity;
  const isEnabled = () => isRouterAlive() && opt.isEnabled();
  const contactWriter = createWebPointerContactWriter(rootEl);
  let suppressFollowupDirectClick = false;
  let armedPointer: { pointerId: number; down: PointerEvent } | null = null;
  let spaceArmed = false;
  let pointerActivation: {
    pointerId: number;
    pointerType: string;
    cancelled: boolean;
  } | null = null;
  let contact: {
    pointerId: number;
    rect: DOMRect;
    startX: number;
    startY: number;
    value: WebPointerContact;
  } | null = null;
  const sampled = new WeakSet<Event>();
  function endContact(reason: WebPointerContact['reason']) {
    if (!contact) return;
    const value = { ...contact.value, active: false, reason };
    contact = null;
    contactWriter.publish(value);
  }
  function sampleContact(native: PointerEvent) {
    if (sampled.has(native)) return;
    sampled.add(native);
    const pointerId = Number.isFinite(native.pointerId) ? native.pointerId : 0;
    if (native.type === 'pointerdown') {
      if ((typeof native.button === 'number' && native.button !== 0) || native.isPrimary === false)
        return;
      endContact('replaced');
      const rect = rootEl.getBoundingClientRect();
      if (
        ![rect.x, rect.y, rect.width, rect.height, native.clientX, native.clientY].every(
          Number.isFinite
        ) ||
        rect.width <= 0 ||
        rect.height <= 0
      )
        return;
      contact = {
        pointerId,
        rect,
        startX: native.clientX,
        startY: native.clientY,
        value: {
          active: true,
          session: contactWriter.nextSession(),
          x: 0.5,
          y: 0.5,
          deltaX: 0,
          deltaY: 0,
          reason: 'down',
        },
      };
    }
    if (!contact || contact.pointerId !== pointerId) return;
    if (native.type === 'pointercancel') {
      endContact('cancel');
      return;
    }
    const { rect, startX, startY } = contact;
    if (Number.isFinite(native.clientX) && Number.isFinite(native.clientY)) {
      const clamp = (value: number, min: number, max: number) =>
        Math.max(min, Math.min(max, value));
      contact.value = {
        ...contact.value,
        x: clamp((native.clientX - rect.x) / rect.width, 0, 1),
        y: clamp((native.clientY - rect.y) / rect.height, 0, 1),
        deltaX: clamp((native.clientX - startX) / rect.width, -1, 1),
        deltaY: clamp((native.clientY - startY) / rect.height, -1, 1),
        reason: native.type === 'pointerdown' ? 'down' : 'move',
      };
    }
    if (native.type === 'pointerup') {
      endContact('up');
      return;
    }
    contactWriter.publish(contact.value);
  }

  // --- helper: emit proto event to proto bus ---
  function emit(target: EventTarget, type: string, native: any, terminalBypass = false) {
    if (
      target === protoRootBus &&
      type === 'pointer.down' &&
      native.button === 0 &&
      native.isPrimary !== false &&
      Number.isFinite(native.pointerId)
    ) {
      pointerActivation = null;
      const kind = readPointerSampleField(native, 'pointerType');
      if (kind.readable && typeof kind.value === 'string') {
        pointerActivation = {
          pointerId: native.pointerId,
          pointerType: kind.value,
          cancelled: false,
        };
      }
    }
    if (
      target === protoRootBus &&
      ['pointer.down', 'pointer.move', 'pointer.up', 'pointer.cancel'].includes(type)
    )
      sampleContact(native);
    const ev = new CustomEvent(type, { detail: createProtoEventPayload(type, native) });
    if (
      terminalBypass &&
      target === protoRootBus &&
      (type === 'press.end' || type === 'press.cancel')
    ) {
      terminalDeliveryEvents.add(ev);
    }
    target.dispatchEvent(ev);
  }

  function emitFromPhysicalRoot(type: string, native: Event) {
    if (GLOBAL_ROOT_EVENT_TYPES[native.type] === type) physicalRootDeliveries.add(native);
    emit(protoRootBus, type, native);
  }

  function hasPressLifecycleDemand() {
    return (
      rootProxy.__hasProtoListeners('press.start') ||
      rootProxy.__hasProtoListeners('press.end') ||
      rootProxy.__hasProtoListeners('press.cancel') ||
      rootProxy.__hasProtoListeners('press.commit')
    );
  }

  function pointerIdOf(native: Event) {
    const id = (native as PointerEvent).pointerId;
    return typeof id === 'number' && Number.isFinite(id) ? id : 0;
  }

  function claimKeyboardPress(native: Event) {
    (native as Event & { [KEYBOARD_PRESS_OWNER]?: object })[KEYBOARD_PRESS_OWNER] =
      opt.instanceToken ?? rootEl;
  }

  function clearFollowupClickSuppression() {
    suppressFollowupDirectClick = false;
  }

  function markKeyboardFollowupClick() {
    suppressFollowupDirectClick = true;
  }

  function disarmPressState() {
    armedPointer = null;
    spaceArmed = false;
  }

  function emitPressEndOutcome(native: Event, commit: boolean) {
    // Terminal phases of an already-armed intent flush across mid-gesture disable;
    // commit never bypasses isEnabled().
    emit(protoRootBus, 'press.end', native, !isEnabled() && isRouterAlive());
    const canCommit = commit && isEnabled();
    emit(
      protoRootBus,
      canCommit ? 'press.commit' : 'press.cancel',
      native,
      !canCommit && !isEnabled() && isRouterAlive()
    );
  }

  function cancelArmedPress(native: Event) {
    if (!armedPointer && !spaceArmed) return false;
    disarmPressState();
    emitPressEndOutcome(native, false);
    return true;
  }

  function cancelPointerPress(native: Event) {
    if (!armedPointer || pointerIdOf(native) !== armedPointer.pointerId) return false;
    armedPointer = null;
    emitPressEndOutcome(native, false);
    return true;
  }

  function canRoutePressKey(native: KeyboardEvent) {
    const acceptedOwner = (native as Event & { [KEYBOARD_PRESS_OWNER]?: object })[
      KEYBOARD_PRESS_OWNER
    ];
    if (acceptedOwner && acceptedOwner !== (opt.instanceToken ?? rootEl)) return false;
    if (shouldRouteToCurrentRoot(native)) return true;
    const pathIncludesRoot =
      typeof native.composedPath === 'function' && native.composedPath().includes(rootEl);
    if (!pathIncludesRoot) return isWithinRoot(native.target) && hasFocusedDescendant(native);
    const triggerOwner = resolveOwningTrigger(native, { includeActiveFallback: false });
    if (triggerOwner === REJECTED_TRIGGER_ROUTE) return false;
    if (triggerOwner && triggerOwner !== (opt.instanceToken ?? rootEl)) return false;
    const protoOwner = resolveOwningProtoInstance(native, { includeActiveFallback: false });
    return !protoOwner || protoOwner === instanceRoot;
  }

  function isPressReleaseHit(native: PointerEvent, down: PointerEvent) {
    const pathHit =
      typeof native.composedPath === 'function' && native.composedPath().includes(rootEl);
    if (!pathHit && !isWithinRoot(native.target)) {
      if (!shouldRouteToCurrentRoot(native, { includeActiveFallback: false })) return false;
    }
    if (!native.isTrusted || typeof rootEl.hasPointerCapture !== 'function') return true;
    if (!rootEl.hasPointerCapture(native.pointerId)) return true;
    // UA touch target adjustment can retarget the release (and click) to rootEl while
    // leaving pointerup clientX/clientY unadjusted. A stationary touch delivered to
    // rootEl is a native activation, not an outside release; moved drags still check
    // the release point.
    if (
      pathHit &&
      native.pointerType === 'touch' &&
      native.clientX === down.clientX &&
      native.clientY === down.clientY
    ) {
      return true;
    }
    const rootNode = rootEl.getRootNode();
    const doc =
      rootNode && typeof (rootNode as Document).elementFromPoint === 'function'
        ? (rootNode as Document)
        : rootEl.ownerDocument;
    const pointTarget =
      doc && typeof doc.elementFromPoint === 'function'
        ? doc.elementFromPoint(native.clientX, native.clientY)
        : null;
    return pointTarget !== null && (pointTarget === rootEl || rootEl.contains(pointTarget));
  }

  function isSpaceReleaseHit(native: KeyboardEvent) {
    if (typeof native.composedPath === 'function' && native.composedPath().includes(rootEl))
      return true;
    if (isWithinRoot(native.target)) return true;
    return shouldRouteToCurrentRoot(native);
  }

  function tryStartPointerPress(native: PointerEvent) {
    if (native.button || !native.isPrimary || armedPointer || !hasPressLifecycleDemand()) return;
    armedPointer = { pointerId: pointerIdOf(native), down: native };
    emit(protoRootBus, 'press.start', native);
  }

  function handlePointerRelease(native: PointerEvent) {
    if (!armedPointer || pointerIdOf(native) !== armedPointer.pointerId) return;
    const { down } = armedPointer;
    armedPointer = null;
    // A directional gesture that accepted or yielded also suppresses pointerup activation.
    const kind = readPointerSampleField(native, 'pointerType');
    const directionalProbe = {
      detail: 1,
      pointerId: pointerIdOf(native),
      pointerType: kind.readable ? kind.value : '',
      button: native.button,
      clientX: native.clientX,
      clientY: native.clientY,
    } as unknown as MouseEvent;
    const directional = suppressDirectionalClick(rootEl, directionalProbe);
    const commit = !directional && isPressReleaseHit(native, down);
    if (commit && isEnabled() && !down.defaultPrevented) settleTouchPressFocus(native, rootEl);
    emitPressEndOutcome(native, commit);
  }

  function handlePressKeyDown(e: KeyboardEvent) {
    if (e.key === 'Escape') {
      cancelArmedPress(e);
      return;
    }
    if (!isCommitKey(e.key)) {
      clearFollowupClickSuppression();
      return;
    }
    if (!hasPressLifecycleDemand() || !canRoutePressKey(e)) return;
    if (e.key === ' ') {
      if (e.repeat || spaceArmed) return;
      spaceArmed = true;
      claimKeyboardPress(e);
      markKeyboardFollowupClick();
      emit(protoRootBus, 'press.start', e);
      return;
    }
    if (hasPressCommitBeenEmittedForRoot(e)) return;
    claimKeyboardPress(e);
    markPressCommitEmittedForRoot(e);
    markKeyboardFollowupClick();
    emit(protoRootBus, 'press.start', e);
    emitPressEndOutcome(e, true);
  }

  function handleSpaceKeyup(e: KeyboardEvent) {
    if (e.key !== ' ' || !spaceArmed) return;
    spaceArmed = false;
    if (isEnabled()) {
      markKeyboardFollowupClick();
      emitPressEndOutcome(e, isSpaceReleaseHit(e));
    } else {
      emitPressEndOutcome(e, false);
    }
  }

  function handleFocusOut(e: FocusEvent) {
    if (!isEnabled()) {
      disarmPressState();
      return;
    }
    // Focus shifting onto a pointer target on press is part of the pointer gesture, not cancellation.
    // Keyboard Space intent follows compiler bindPress focusout-leaving-scope cancellation.
    if (spaceArmed && !isWithinRoot(e.relatedTarget)) {
      spaceArmed = false;
      emitPressEndOutcome(e, false);
    }
  }

  function isCommitKey(key: string) {
    return key === 'Enter' || key === ' ';
  }

  function isNativeMouseClick(event: Event): event is MouseEvent {
    const candidate = event as MouseEvent;
    return (
      event.type === 'click' &&
      typeof candidate.detail === 'number' &&
      typeof candidate.clientX === 'number' &&
      typeof candidate.clientY === 'number' &&
      typeof candidate.button === 'number'
    );
  }

  function isWithinRoot(target: EventTarget | null) {
    return target === rootEl || (isDomNode(target) && rootEl.contains(target));
  }

  function getLinkedProtoParent(target: EventTarget | null): HTMLElement | null {
    if (!isHtmlElement(target)) return null;
    const linkedParent = (target as ElementWithSymbols)[PROTO_PARENT_INSTANCE_MARK];
    return isHtmlElement(linkedParent) ? linkedParent : null;
  }

  function isProtoInstanceNode(target: EventTarget | null): target is HTMLElement {
    if (!isHtmlElement(target)) return false;
    return PROTO_INSTANCE_MARKS.some((mark) => (target as ElementWithSymbols)[mark] === true);
  }

  function getTriggerRouteOwner(target: EventTarget | null): object | HTMLElement | null {
    if (!isHtmlElement(target)) return null;
    const owner = (target as ElementWithSymbols)[TRIGGER_OWNER_MARK];
    if (owner === true) return target;
    return owner && (typeof owner === 'object' || typeof owner === 'function')
      ? (owner as object)
      : null;
  }

  function getNearestProtoInstance(
    target: EventTarget | null,
    visited = new Set<Node>()
  ): HTMLElement | null {
    let cur: Node | null = isDomNode(target) ? target : null;
    while (cur) {
      if (visited.has(cur)) return null;
      visited.add(cur);

      if (isShadowRoot(cur)) {
        cur = cur.host;
        continue;
      }

      if (isProtoInstanceNode(cur)) return cur;

      const linkedParent = getLinkedProtoParent(cur);
      if (linkedParent && linkedParent !== cur) {
        cur = linkedParent;
        continue;
      }

      cur = cur.parentNode;
    }
    return null;
  }

  function getNearestTriggerOwner(
    target: EventTarget | null,
    visited = new Set<Node>()
  ): object | HTMLElement | null {
    let cur: Node | null = isDomNode(target) ? target : null;
    while (cur) {
      if (visited.has(cur)) return null;
      visited.add(cur);
      if (isShadowRoot(cur)) {
        cur = cur.host;
        continue;
      }
      const owner = getTriggerRouteOwner(cur);
      if (owner) return owner;
      cur = cur.parentNode;
    }
    return null;
  }

  function resolveAlongEventPath<T>(
    native: Event,
    options: { includeActiveFallback?: boolean } | undefined,
    resolve: (target: EventTarget | null) => T | null,
    resolveTarget?: () => T | null
  ): T | null {
    if (typeof native.composedPath === 'function') {
      for (const entry of native.composedPath()) {
        const resolved = resolve(entry);
        if (resolved) return resolved;
      }
    }
    // External resolvers retain method lookup before the native target getter.
    const resolved = resolveTarget ? resolveTarget() : resolve(native.target);
    if (resolved) return resolved;
    if (options?.includeActiveFallback === false) return null;
    return resolve(focusOfKeyboardEvent(native, rootEl.ownerDocument));
  }

  function semanticRouteOwner(
    resolution: SemanticEventRouteResolution | null
  ): object | null | typeof REJECTED_TRIGGER_ROUTE {
    return resolution ? (resolution.accepted ? resolution.surface : REJECTED_TRIGGER_ROUTE) : null;
  }

  function resolveOwningTrigger(
    native: Event,
    options?: { includeActiveFallback?: boolean }
  ): object | HTMLElement | null | typeof REJECTED_TRIGGER_ROUTE {
    if (opt.resolveSemanticEventRoute) {
      const visited = new Set<Node>();
      const owner = resolveAlongEventPath(
        native,
        options,
        (target) => semanticRouteOwner(opt.resolveSemanticEventRoute!(target, visited)),
        () => semanticRouteOwner(opt.resolveSemanticEventRoute!(native.target, visited))
      );
      if (owner) return owner;
    }
    if (opt.resolveEventRouteOwner) {
      const owner = resolveAlongEventPath(
        native,
        options,
        (target) => opt.resolveEventRouteOwner!(target),
        () => opt.resolveEventRouteOwner!(native.target)
      );
      if (owner) return owner;
    }
    const visited = new Set<Node>();
    return resolveAlongEventPath(native, options, (target) =>
      getNearestTriggerOwner(target, visited)
    );
  }

  function resolveOwningProtoInstance(
    native: Event,
    options?: { includeActiveFallback?: boolean }
  ) {
    const visited = new Set<Node>();
    return resolveAlongEventPath(native, options, (target) =>
      getNearestProtoInstance(target, visited)
    );
  }

  function shouldRouteToCurrentRoot(native: Event, options?: { includeActiveFallback?: boolean }) {
    const acceptedOwner = (native as Event & { [KEYBOARD_PRESS_OWNER]?: object })[
      KEYBOARD_PRESS_OWNER
    ];
    if (
      native.type === 'keydown' &&
      acceptedOwner &&
      acceptedOwner !== (opt.instanceToken ?? rootEl)
    )
      return false;
    if (opt.isSemanticEventRouteCandidate) {
      const targets = typeof native.composedPath === 'function' ? native.composedPath() : [];
      if (native.target) targets.push(native.target);
      const focus = focusOfKeyboardEvent(native, rootEl.ownerDocument);
      if (options?.includeActiveFallback !== false && focus) targets.push(focus);
      if (!opt.isSemanticEventRouteCandidate(rootEl, targets)) return false;
    }
    const triggerOwner = resolveOwningTrigger(native, options);
    if (triggerOwner === REJECTED_TRIGGER_ROUTE) return false;
    if (triggerOwner) return triggerOwner === (opt.instanceToken ?? rootEl);

    const owner = resolveOwningProtoInstance(native, options);
    if (owner) return owner === instanceRoot;
    return isWithinRoot(native.target);
  }

  function shouldRouteGlobalRootEvent(
    native: Event,
    options?: { includeActiveFallback?: boolean }
  ) {
    // Keep native listener order and Portal fallback semantics. An instance
    // without a consumer has no root delivery to resolve. pointerdown also
    // resets the keyboard follow-up click state for press consumers.
    const hasMappedListener = rootProxy.__hasProtoListeners(GLOBAL_ROOT_EVENT_TYPES[native.type]);
    const resetsPressCommit = native.type === 'pointerdown' && hasPressLifecycleDemand();
    // A once/aborted listener can disappear during the keyboard commit before
    // its native zero-detail follow-up click arrives. That click still owns
    // this root's pending suppression state, so route it before applying the
    // ordinary no-demand fast path. Unrelated routes cannot consume the flag.
    const consumesPendingPressCommit = native.type === 'click' && suppressFollowupDirectClick;
    if (!hasMappedListener && !resetsPressCommit && !consumesPendingPressCommit) return false;
    // A Shadow boundary retargets native.target for the global listener. Skip
    // only input already delivered by this physical root; a path-only check
    // would incorrectly consume a real global/slot fallback with no root ingress.
    if (
      physicalRootDeliveries.has(native) &&
      typeof native.composedPath === 'function' &&
      native.composedPath().includes(rootEl)
    ) {
      physicalRootDeliveries.delete(native);
      return false;
    }
    if (isWithinRoot(native.target)) return false;
    return shouldRouteToCurrentRoot(native, options);
  }

  type EventWithSymbols = Event & Record<symbol, Set<EventTarget> | undefined>;

  function getPressCommitEmittedRoots(native: Event): Set<EventTarget> {
    const seen = (native as EventWithSymbols)[PRESS_COMMIT_EMITTED_ROOTS];
    if (seen instanceof Set) return seen;
    const next = new Set<EventTarget>();
    (native as EventWithSymbols)[PRESS_COMMIT_EMITTED_ROOTS] = next;
    return next;
  }

  function hasPressCommitBeenEmittedForRoot(native: Event) {
    return getPressCommitEmittedRoots(native).has(rootEl);
  }

  function markPressCommitEmittedForRoot(native: Event) {
    getPressCommitEmittedRoots(native).add(rootEl);
  }

  function clearPressCommitMarkForRoot(native: Event) {
    const seen = (native as EventWithSymbols)[PRESS_COMMIT_EMITTED_ROOTS];
    if (seen instanceof Set) seen.delete(rootEl);
  }

  function hasFocusedDescendant(native: Event) {
    const active = focusOfKeyboardEvent(native, rootEl.ownerDocument);
    return isDomNode(active) && rootEl.contains(active);
  }

  function shouldSuppressFollowupClick(native: MouseEvent) {
    // Keyboard direct activation of a native descendant button often synthesizes
    // a follow-up click with detail===0. The semantic keyboard commit has already
    // been emitted on keydown, so suppress the zero-detail click once here.
    if (!suppressFollowupDirectClick) return false;
    if (native.detail !== 0) {
      suppressFollowupDirectClick = false;
      return false;
    }
    suppressFollowupDirectClick = false;
    return true;
  }

  function shouldSuppressCancelledPointerClick(native: MouseEvent) {
    const pointer = native as PointerEvent;
    const kind = readPointerSampleField(native, 'pointerType');
    if (
      !pointerActivation ||
      native.detail === 0 ||
      pointer.pointerId !== pointerActivation.pointerId ||
      !kind.readable ||
      kind.value !== pointerActivation.pointerType
    )
      return false;
    const cancelled = pointerActivation.cancelled;
    pointerActivation = null;
    return cancelled;
  }

  // Fixed listeners that interpret protocol semantic events.
  const unsubs: Unsub[] = [];
  const add = (t: any, type: string, cb: (ev: any) => void) => {
    t.addEventListener(type, cb);
    unsubs.push(() => t.removeEventListener(type, cb));
  };

  // pointer -> pointer.*
  add(rootEl, 'pointerdown', (e) => {
    observeDirectionalPointerDown(rootEl, e);
    if (!isEnabled()) {
      disarmPressState();
      return;
    }
    // C-EVENT-0003-E: the root path uses the same owner boundary as its
    // global/portal fallback. A descendant owner's input is not our input.
    if (!shouldRouteToCurrentRoot(e, { includeActiveFallback: false })) return;
    clearFollowupClickSuppression();
    emitFromPhysicalRoot('pointer.down', e);
    tryStartPointerPress(e);
  });
  add(rootEl, 'pointermove', (e) => {
    if (!isEnabled()) return;
    emitFromPhysicalRoot('pointer.move', e);
  });
  add(rootEl, 'pointerup', (e) => {
    observeDirectionalPointerUp(rootEl, e);
    if (!isEnabled()) {
      cancelPointerPress(e);
      return;
    }
    emitFromPhysicalRoot('pointer.up', e);
    handlePointerRelease(e);
  });
  add(rootEl, 'pointercancel', (e) => {
    observeDirectionalPointerUp(rootEl, e);
    if (!isEnabled()) {
      cancelPointerPress(e);
      return;
    }
    emitFromPhysicalRoot('pointer.cancel', e);
    cancelPointerPress(e);
  });
  if (rootRegistrations?.hasRootRegistration?.('pointer.enter') !== false) {
    add(rootEl, 'pointerenter', (e) => {
      if (!isEnabled()) return;
      emit(protoRootBus, 'pointer.enter', e);
    });
  }
  if (rootRegistrations?.hasRootRegistration?.('pointer.leave') !== false) {
    add(rootEl, 'pointerleave', (e) => {
      if (!isEnabled()) return;
      emit(protoRootBus, 'pointer.leave', e);
    });
  }

  add(rootEl, 'lostpointercapture', (e: PointerEvent) => {
    if (!isEnabled()) {
      cancelPointerPress(e);
      return;
    }
    if (!shouldRouteToCurrentRoot(e, { includeActiveFallback: false })) return;
    cancelPointerPress(e);
    // Normal pointerup already ended this contact. Its implicit capture
    // release must not cancel surviving hover or a later keyboard gesture.
    if (!contact || contact.pointerId !== e.pointerId) return;
    endContact('lostcapture');
    emit(protoRootBus, 'pointer.cancel', e);
  });
  add(globalEl, 'blur', (e) => {
    if (pointerActivation) pointerActivation.cancelled = true;
    endContact('blur');
    if (!isEnabled()) {
      // Only armed intents flush end+cancel across disable; idle disabled blur stays silent.
      cancelArmedPress(e);
      return;
    }
    if (!cancelArmedPress(e)) emit(protoRootBus, 'press.cancel', e);
  });
  add(rootEl, 'focusout', handleFocusOut);
  if (globalEl !== rootEl) add(globalEl, 'focusout', handleFocusOut);

  // portal fallback: globally mounted nodes do not bubble pointer events to rootEl
  add(globalEl, 'pointerdown', (e) => {
    observeDirectionalPointerDown(rootEl, e);
    if (!isEnabled()) {
      endContact('cancel');
      disarmPressState();
      return;
    }
    // A fresh primary gesture elsewhere retires the old visual session,
    // without routing that new gesture into this semantic owner.
    if (contact && !sampled.has(e) && e.button === 0 && e.isPrimary !== false)
      endContact('replaced');
    if (!shouldRouteGlobalRootEvent(e, { includeActiveFallback: false })) return;
    clearFollowupClickSuppression();
    emit(protoRootBus, 'pointer.down', e);
    tryStartPointerPress(e);
  });

  add(globalEl, 'pointermove', (e) => {
    if (!isEnabled()) {
      endContact('cancel');
      return;
    }
    if (contact) sampleContact(e);
    if (!shouldRouteGlobalRootEvent(e, { includeActiveFallback: false })) return;
    emit(protoRootBus, 'pointer.move', e);
  });

  add(globalEl, 'pointerup', (e) => {
    observeDirectionalPointerUp(rootEl, e);
    if (!isEnabled()) {
      endContact('cancel');
      cancelPointerPress(e);
      return;
    }
    if (contact) sampleContact(e);
    handlePointerRelease(e);
    if (!shouldRouteGlobalRootEvent(e, { includeActiveFallback: false })) return;
    emit(protoRootBus, 'pointer.up', e);
  });

  add(globalEl, 'pointercancel', (e) => {
    observeDirectionalPointerUp(rootEl, e);
    if (!isEnabled()) {
      endContact('cancel');
      cancelPointerPress(e);
      return;
    }
    if (contact) sampleContact(e);
    cancelPointerPress(e);
    if (!shouldRouteGlobalRootEvent(e, { includeActiveFallback: false })) return;
    emit(protoRootBus, 'pointer.cancel', e);
  });

  // The owner marker is shared through the native Event while routers process one dispatch.
  // Clear a prior dispatch's marker before either a root-local or global route can observe it.
  const resetAtRoot = (native: Event) => {
    clearKeyboardPressOwner(native);
    clearPressCommitMarkForRoot(native);
  };
  rootEl.addEventListener('keydown', resetAtRoot, true);
  unsubs.push(() => rootEl.removeEventListener('keydown', resetAtRoot, true));
  if (globalEl !== rootEl) {
    // The marker is private to dispatch. One native Window capture reset
    // serves its routers before their existing bubble listeners run.
    const release = retainNativeKeyboardReset(globalEl, rootEl);
    if (release) {
      unsubs.push(release);
    } else {
      markBridgedKeyboardReset(resetAtRoot, rootEl);
      globalEl.addEventListener('keydown', resetAtRoot, true);
      unsubs.push(() => globalEl.removeEventListener('keydown', resetAtRoot, true));
    }
    globalEl.addEventListener('keydown', resetAtRoot, true);
    unsubs.push(() => globalEl.removeEventListener('keydown', resetAtRoot, true));
  }

  const needsPressLifecycle = PRESS_LIFECYCLE_TYPES.some(
    (type) => rootRegistrations?.hasRootRegistration?.(type) !== false
  );
  // Root key.down can also come through the global route, including Portals.
  if (
    opt.globalKeyDown !== false ||
    rootRegistrations?.hasRootRegistration?.('key.down') !== false ||
    needsPressLifecycle
  ) {
    add(globalEl, 'keydown', (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        cancelArmedPress(e);
        if (!isEnabled()) return;
      } else if (!isEnabled()) {
        disarmPressState();
        return;
      }
      emit(protoGlobalBus, 'key.down', e);
      if (
        rootProxy.__hasProtoListeners('key.down') &&
        !physicalRootKeyDownDeliveries.has(e) &&
        shouldRouteToCurrentRoot(e)
      ) {
        emit(protoRootBus, 'key.down', e);
      }
      handlePressKeyDown(e);
    });
  }

  if (needsPressLifecycle) {
    add(rootEl, 'keydown', (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        cancelArmedPress(e);
        if (!isEnabled()) return;
      } else if (!isEnabled()) {
        disarmPressState();
        return;
      }
      if (rootProxy.__hasProtoListeners('key.down') && shouldRouteToCurrentRoot(e)) {
        physicalRootKeyDownDeliveries.add(e);
        emit(protoRootBus, 'key.down', e);
      }
      handlePressKeyDown(e);
    });
  }

  // A committed key still uses release to retire its follow-up click suppression.
  if (
    opt.globalKeyUp !== false ||
    rootRegistrations?.hasRootRegistration?.('key.up') !== false ||
    needsPressLifecycle
  ) {
    add(globalEl, 'keyup', (e: KeyboardEvent) => {
      if (!isEnabled()) {
        handleSpaceKeyup(e);
        return;
      }
      emit(protoGlobalBus, 'key.up', e);
      if (rootProxy.__hasProtoListeners('key.up') && shouldRouteToCurrentRoot(e)) {
        emit(protoRootBus, 'key.up', e);
      }
      handleSpaceKeyup(e);
      if (isCommitKey(e.key)) queueMicrotask(() => clearFollowupClickSuppression());
    });
  }

  if (needsPressLifecycle) {
    add(rootEl, 'keyup', (e: KeyboardEvent) => {
      handleSpaceKeyup(e);
    });
  }

  // click -> press.commit for assistive/programmatic zero-detail activation only (root).
  // Pointer taps commit on pointerup; keyboard commits follow native_split/commit_repeats.
  // 只响应真实的 MouseEvent；由 event.emit() 分发的 CustomEvent 不触发 press.commit，
  // 避免组件暴露的合成 click 事件（如 asButton）导致重复 toggle。
  add(rootEl, 'click', (e) => {
    if (!isEnabled()) return;
    if (!isNativeMouseClick(e)) return;
    if (!shouldRouteToCurrentRoot(e)) return;
    if (suppressDirectionalClick(rootEl, e) || shouldSuppressFollowupClick(e)) return;
    if (shouldSuppressCancelledPointerClick(e)) {
      // The root consumed this dispatch; a retargeted Portal fallback must not replay it.
      physicalRootDeliveries.add(e);
      return;
    }
    if (e.detail !== 0) return;
    emitFromPhysicalRoot('press.commit', e);
  });

  add(globalEl, 'click', (e) => {
    if (!isEnabled()) return;
    if (!isNativeMouseClick(e)) return;
    if (!shouldRouteGlobalRootEvent(e, { includeActiveFallback: false })) return;
    if (suppressDirectionalClick(rootEl, e) || shouldSuppressFollowupClick(e)) return;
    if (shouldSuppressCancelledPointerClick(e)) return;
    if (e.detail !== 0) return;
    emit(protoRootBus, 'press.commit', e);
  });

  if (rootRegistrations?.hasRootRegistration?.('context.menu') !== false) {
    // contextmenu -> context.menu
    add(rootEl, 'contextmenu', (e) => {
      if (!isEnabled() || !shouldRouteToCurrentRoot(e, { includeActiveFallback: false })) return;
      emitFromPhysicalRoot('context.menu', e);
    });

    add(globalEl, 'contextmenu', (e) => {
      if (!isEnabled()) return;
      if (!shouldRouteGlobalRootEvent(e, { includeActiveFallback: false })) return;
      emit(protoRootBus, 'context.menu', e);
    });
  }

  // (B) 懒绑定：host:* host-bound events
  const rootProxy = createProxyTarget({
    protoBus: protoRootBus,
    // hostTarget：先工作假设= rootEl；未来可以换成更准确的 host 专用 target
    hostTarget: rootEl,
    focusEventTarget: opt.focusEventTarget,
    isEnabled,
    allowProtoEvent: (event) => {
      const type = (event as CustomEvent | null)?.type;
      return (type === 'press.end' || type === 'press.cancel') && terminalDeliveryEvents.has(event);
    },
    // 注：rootProxy 不做“解释”，只做“路由 + gating”
  });

  // Global semantic pointer samples are broadcast only when an actual global
  // subscriber asks for that type. Existing root/Portal fallback is unchanged.
  const globalPointerBindings = new Map<string, { stop: Unsub }>();
  function setGlobalPointerDemand(type: string, wanted: boolean) {
    if (!Object.hasOwn(POINTER_SAMPLE_NATIVE_TYPES, type)) return;
    const nativeType = POINTER_SAMPLE_NATIVE_TYPES[type];
    if (!wanted) {
      const lease = globalPointerBindings.get(type);
      // Retire logical ownership before physical cleanup. Even a throwing
      // host remover cannot let a stale lease deliver into a newer binding.
      globalPointerBindings.delete(type);
      lease?.stop();
      return;
    }
    if (globalPointerBindings.has(type)) return;
    const capture = nativeType === 'pointerenter' || nativeType === 'pointerleave';
    const lease: { stop: Unsub } = {
      stop: () => globalEl.removeEventListener(nativeType, callback, capture),
    };
    const callback = (event: Event): void => {
      if (globalPointerBindings.get(type) === lease && isEnabled())
        emit(protoGlobalBus, type, event);
    };
    // enter/leave do not bubble: capture observes actual samples without
    // redispatching an event or inventing mouseover-derived semantics.
    globalPointerBindings.set(type, lease);
    try {
      globalEl.addEventListener(nativeType, callback, capture);
    } catch (error) {
      globalPointerBindings.delete(type);
      try {
        lease.stop();
      } catch {
        /* Keep the original attachment failure. */
      }
      throw error;
    }
  }

  const globalProxy = createProxyTarget({
    protoBus: protoGlobalBus,
    hostTarget: globalEl,
    isEnabled,
    onProtoDemandChange: setGlobalPointerDemand,
  });

  return {
    /** Inject these into EVENT_*_TARGET_CAP */
    rootTarget: rootProxy as EventTarget,
    globalTarget: globalProxy as EventTarget,
    /** Adapter-private ingress for a trusted physical host target. */
    dispatchHostRootEvent(type: string, event: Event) {
      rootProxy.__dispatchHost(type, event);
    },

    dispose() {
      if (activeRouterByRoot.get(rootEl) === routerIdentity) activeRouterByRoot.delete(rootEl);
      disarmPressState();
      clearFollowupClickSuppression();
      runAllSteps([
        () => endContact('unmount'),
        ...unsubs.splice(0),
        () => rootProxy.__dispose?.(),
        () => globalProxy.__dispose?.(),
      ]);
    },
  };
}

/** A failed host field read is unavailable evidence, not a failed semantic dispatch. */

function createProtoEventPayload(type: string, native: any) {
  const target: Record<PropertyKey, unknown> = {
    type,
    nativeEvent: native,
    target: native?.target,
    key: typeof native?.key === 'string' ? native.key : undefined,
    repeat: typeof native?.repeat === 'boolean' ? native.repeat : undefined,
    shiftKey: typeof native?.shiftKey === 'boolean' ? native.shiftKey : undefined,
    altKey: typeof native?.altKey === 'boolean' ? native.altKey : undefined,
    ctrlKey: typeof native?.ctrlKey === 'boolean' ? native.ctrlKey : undefined,
    metaKey: typeof native?.metaKey === 'boolean' ? native.metaKey : undefined,
    requestDefaultPrevented:
      typeof native?.preventDefault === 'function' ? () => native.preventDefault() : undefined,
    preventDefault:
      typeof native?.preventDefault === 'function' ? () => native.preventDefault() : undefined,
    stopPropagation:
      typeof native?.stopPropagation === 'function' ? () => native.stopPropagation() : undefined,
  };

  if (Object.hasOwn(POINTER_SAMPLE_NATIVE_TYPES, type)) {
    const kind = readPointerSampleField(native, 'pointerType').value;
    const buttons = readPointerSampleField(native, 'buttons').value;
    target.pointerType = kind === 'mouse' || kind === 'touch' || kind === 'pen' ? kind : 'unknown';
    target.pointerButtons =
      typeof buttons === 'number' && Number.isInteger(buttons) && buttons >= 0
        ? buttons === 0
          ? 'none'
          : 'active'
        : 'unknown';
  }

  if (!native || (typeof native !== 'object' && typeof native !== 'function')) return target;

  let sharedState = payloadStateByNativeEvent.get(native);
  if (!sharedState) {
    sharedState = {};
    payloadStateByNativeEvent.set(native, sharedState);
  }
  const state = sharedState;

  return new Proxy(target, {
    get(obj, prop) {
      if (prop in obj) return obj[prop];
      return state[prop];
    },
    set(obj, prop, value) {
      if (prop in obj) obj[prop] = value;
      else state[prop] = value;
      return true;
    },
    has(obj, prop) {
      return prop in obj || prop in state;
    },
  });
}

function createProxyTarget(args: {
  protoBus: EventTarget;
  hostTarget: EventTarget;
  focusEventTarget?: EventTarget;
  isEnabled: () => boolean;
  onProtoDemandChange?: (type: string, wanted: boolean) => void;
  allowProtoEvent?: (event: Event) => boolean;
}) {
  // 记录已转发到 host 的监听器，便于 remove 时精确解绑
  const hostListeners: (Listener & { capture: boolean })[] = [];
  const protoListeners: (Listener & { capture: boolean; cleanup: () => void })[] = [];

  function parseType(type: string) {
    if (type.startsWith('host:')) {
      return { kind: 'host' as const, inner: type.slice('host:'.length) };
    }
    return { kind: 'proto' as const, inner: type };
  }
  const captureOf = (options?: any) =>
    typeof options === 'boolean' ? options : Boolean(options?.capture);

  const api: any = {
    addEventListener(type: string, cb: any, options?: any) {
      const p = parseType(String(type));
      const capture = captureOf(options);
      const once = Boolean(options?.once);

      if (p.kind === 'proto') {
        const signal = options?.signal;
        if (!cb || signal?.aborted) return;
        if (protoListeners.some((r) => r.type === p.inner && r.cb === cb && r.capture === capture))
          return;
        const record = {
          type: p.inner,
          cb,
          options,
          capture,
          wrapped: undefined as any,
          cleanup: () => {},
        };
        record.cleanup = () => {
          const index = protoListeners.indexOf(record);
          if (index < 0) return;
          protoListeners.splice(index, 1);
          args.protoBus.removeEventListener(p.inner, record.wrapped, capture);
          signal?.removeEventListener('abort', record.cleanup);
          if (!protoListeners.some((r) => r.type === p.inner))
            args.onProtoDemandChange?.(p.inner, false);
        };
        record.wrapped = (event: Event) => {
          // Recheck each callback: an earlier callback may disable, dispose or
          // replace this router during the same native/semantic dispatch.
          if (!protoListeners.includes(record)) return;
          if (!args.isEnabled() && !args.allowProtoEvent?.(event)) return;
          if (once) record.cleanup();
          if (typeof cb === 'function') cb.call(args.protoBus, event);
          else cb.handleEvent(event);
        };
        args.protoBus.addEventListener(p.inner, record.wrapped, {
          capture,
          // A rejected callback must not consume its once registration.
          once: false,
          signal,
          passive: Boolean(options?.passive),
        });
        protoListeners.push(record);
        signal?.addEventListener('abort', record.cleanup, { once: true });
        if (protoListeners.filter((r) => r.type === p.inner).length === 1) {
          try {
            args.onProtoDemandChange?.(p.inner, true);
          } catch (error) {
            try {
              record.cleanup();
            } catch {
              /* Preserve the attachment error. */
            }
            throw error;
          }
        }
        return;
      }

      // host:*
      const target =
        p.inner === 'focus' || p.inner === 'blur'
          ? (args.focusEventTarget ?? args.hostTarget)
          : args.hostTarget;
      const record: Listener & { capture: boolean } = {
        type: p.inner,
        target,
        cb,
        options,
        capture,
        wrapped: undefined,
      };
      record.wrapped = (ev: any) => {
        if (once) {
          const idx = hostListeners.indexOf(record);
          if (idx >= 0) hostListeners.splice(idx, 1);
        }
        if (!args.isEnabled()) return;
        if (typeof cb === 'function') cb(ev);
        else cb.handleEvent(ev);
      };
      hostListeners.push(record);
      target.addEventListener(p.inner, record.wrapped as any, options);
    },

    removeEventListener(type: string, cb: any, options?: any) {
      const p = parseType(String(type));
      const capture = captureOf(options);

      if (p.kind === 'proto') {
        protoListeners
          .find((r) => r.type === p.inner && r.cb === cb && r.capture === capture)
          ?.cleanup();
        return;
      }

      // Remove latest matching host listener first.
      for (let i = hostListeners.length - 1; i >= 0; i--) {
        const r = hostListeners[i];
        if (r.type !== p.inner || r.cb !== cb || r.capture !== capture) continue;

        hostListeners.splice(i, 1);
        (r.target ?? args.hostTarget).removeEventListener(p.inner, r.wrapped as any, r.options);
        return;
      }
    },

    dispatchEvent(ev: Event) {
      return args.protoBus.dispatchEvent(ev);
    },

    __hasProtoListeners(type: string) {
      return protoListeners.some((r) => r.type === type);
    },

    /** Private adapter ingress; does not emit another public DOM event. */
    __dispatchHost(type: string, event: Event) {
      for (const listener of [...hostListeners]) {
        if (listener.type !== type) continue;
        listener.wrapped?.(event);
      }
    },
    __dispose() {
      const steps = protoListeners.slice().map((r) => r.cleanup);
      for (const r of hostListeners.splice(0)) {
        steps.push(() =>
          (r.target ?? args.hostTarget).removeEventListener(r.type, r.wrapped as any, r.options)
        );
      }
      runAllSteps(steps);
    },
  };

  return api;
}
