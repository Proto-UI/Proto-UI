import type { Prototype } from '@proto.ui/core';
import { retainBridgedKeyboardReset } from '../events/keyboard-press-owner';
import { runAllSteps } from '../host/synchronous-steps';
import { isDomNode, isHtmlElement, isShadowRoot } from './dom';

export type NativeFocusReadiness = {
  isReady(): boolean;
  getNativeTarget?(): HTMLElement | null;
  subscribe(listener: () => void): () => void;
};

type NativeFocusReadinessSlot = {
  source: NativeFocusReadiness | null;
  listeners: Set<() => void>;
};

const PROTO_PARENT_INSTANCE = Symbol.for('@proto.ui/adapter-base/__proto_parent_instance');
const TRIGGER_OWNER_MARK = Symbol.for('@proto.ui/as-trigger/confirm-owner');

type ElementWithProtoParent = HTMLElement & Record<symbol, unknown>;

export type RebindableEventTarget = EventTarget & {
  setTarget(target: EventTarget | null): void;
  getTarget(): EventTarget | null;
};

export function releaseWebTriggerSurface(target: HTMLElement): void {
  target.removeAttribute('tabindex');
  for (const attr of target.getAttributeNames()) {
    if (attr === 'role' || attr.startsWith('aria-') || attr.startsWith('data-pui-a11y-')) {
      target.removeAttribute(attr);
    }
  }
}

export function createRebindableEventTarget(): RebindableEventTarget {
  type Registration = [
    string,
    EventListenerOrEventListenerObject,
    boolean,
    boolean,
    boolean,
    EventListener,
    AbortSignal?,
    (() => void)?,
    (() => void)?,
  ];

  let target: EventTarget | null = null;
  const registrations: Registration[] = [];
  const attach = (host: EventTarget, registration: Registration) => {
    const [type, listener, capture, passive, once, wrapped, signal] = registration;
    const release =
      type === 'keydown' && capture && !passive && !once && !signal
        ? retainBridgedKeyboardReset(host, listener)
        : undefined;
    if (release) registration[8] = release;
    else host.addEventListener(type, wrapped, { capture, passive });
  };
  const detach = (host: EventTarget, registration: Registration) => {
    const release = registration[8];
    registration[8] = undefined;
    if (release) release();
    else host.removeEventListener(registration[0], registration[5], registration[2]);
  };
  const remove = (registration: Registration) => {
    const index = registrations.indexOf(registration);
    if (index < 0) return;
    registrations.splice(index, 1);
    if (target) detach(target, registration);
    if (registration[7]) registration[6]?.removeEventListener('abort', registration[7]);
  };

  const bridge = {
    addEventListener(
      type: string,
      listener: EventListenerOrEventListenerObject | null,
      options?: boolean | AddEventListenerOptions
    ) {
      if (!listener) return;
      const capture = typeof options === 'boolean' ? options : options?.capture === true;
      if (
        registrations.some(
          (entry) => entry[0] === type && entry[1] === listener && entry[2] === capture
        )
      ) {
        return;
      }
      const signal = typeof options === 'boolean' ? undefined : options?.signal;
      if (signal?.aborted) return;
      const registration = [
        type,
        listener,
        capture,
        typeof options === 'boolean' ? false : options?.passive === true,
        typeof options === 'boolean' ? false : options?.once === true,
        undefined,
        signal,
      ] as unknown as Registration;
      registration[5] = function (event) {
        if (registration[4]) remove(registration);
        if (typeof listener === 'function') listener.call(this, event);
        else listener.handleEvent(event);
      };
      if (signal) {
        registration[7] = () => remove(registration);
        signal.addEventListener('abort', registration[7], { once: true });
      }
      registrations.push(registration);
      if (target) attach(target, registration);
    },
    removeEventListener(
      type: string,
      listener: EventListenerOrEventListenerObject | null,
      options?: boolean | EventListenerOptions
    ) {
      if (!listener) return;
      const capture = typeof options === 'boolean' ? options : options?.capture === true;
      const registration = registrations.find(
        (entry) => entry[0] === type && entry[1] === listener && entry[2] === capture
      );
      if (registration) remove(registration);
    },
    dispatchEvent(event: Event) {
      return target?.dispatchEvent(event) ?? false;
    },
    setTarget(nextTarget: EventTarget | null) {
      if (target === nextTarget) return;
      if (target) {
        for (const entry of registrations) detach(target, entry);
      }
      target = nextTarget;
      if (target) {
        for (const entry of registrations) attach(target, entry);
      }
    },
    getTarget() {
      return target;
    },
  };

  return bridge as RebindableEventTarget;
}

export type LogicalInstanceToken = object & {
  readonly __protoUiLogicalInstance?: true;
};

function writeProtoParentMark(instance: HTMLElement, parent: HTMLElement | null): void {
  const target = instance as ElementWithProtoParent;
  if (parent) {
    target[PROTO_PARENT_INSTANCE] = parent;
    return;
  }
  delete target[PROTO_PARENT_INSTANCE];
}

function readProtoParentMark(instance: HTMLElement): HTMLElement | null {
  const mark = (instance as ElementWithProtoParent)[PROTO_PARENT_INSTANCE];
  return isHtmlElement(mark) ? mark : null;
}

export type InstanceTreeMarkerOptions = {
  releaseTriggerSurface?: (target: HTMLElement) => void;
};

export function createInstanceTreeMarkers(
  symbolName: string,
  options: InstanceTreeMarkerOptions = {}
) {
  const PROTO_INSTANCE = Symbol.for(symbolName);
  const PROTO_BY_INSTANCE = new WeakMap<HTMLElement, Prototype<any>>();
  const TOKEN_BY_INSTANCE = new WeakMap<HTMLElement, LogicalInstanceToken>();
  const INSTANCE_BY_TOKEN = new WeakMap<LogicalInstanceToken, HTMLElement>();
  const PROTO_BY_TOKEN = new WeakMap<LogicalInstanceToken, Prototype<any>>();
  const PARENT_BY_TOKEN = new WeakMap<LogicalInstanceToken, LogicalInstanceToken>();
  // A supplied owner root (null) is distinct from absent ownership information.
  const OWNER_PARENT_TOKENS = new WeakSet<LogicalInstanceToken>();
  const CHILDREN_BY_TOKEN = new WeakMap<LogicalInstanceToken, Set<LogicalInstanceToken>>();
  const TRIGGER_GROUP_ANCHOR_BY_TOKEN = new WeakMap<LogicalInstanceToken, LogicalInstanceToken>();
  const EVENT_TARGET_BY_TOKEN = new WeakMap<LogicalInstanceToken, RebindableEventTarget>();
  const BOUND_EVENT_TARGET_BY_TOKEN = new WeakMap<LogicalInstanceToken, EventTarget>();
  const TRIGGER_GROUP_MEMBERS_BY_ANCHOR = new WeakMap<
    LogicalInstanceToken,
    Set<LogicalInstanceToken>
  >();
  const TRIGGER_GROUP_SURFACE_BY_ANCHOR = new WeakMap<LogicalInstanceToken, LogicalInstanceToken>();
  const TRIGGER_SURFACE_LISTENERS = new WeakMap<LogicalInstanceToken, Set<() => void>>();
  const TRIGGER_TOKENS = new WeakSet<LogicalInstanceToken>();

  const getSet = <V>(map: WeakMap<LogicalInstanceToken, Set<V>>, key: LogicalInstanceToken) => {
    let set = map.get(key);
    if (!set) map.set(key, (set = new Set()));
    return set;
  };
  const anchorOf = (token: LogicalInstanceToken) =>
    TRIGGER_GROUP_ANCHOR_BY_TOKEN.get(token) ?? token;

  function notifyInstanceLifecycle(token: LogicalInstanceToken): void {
    const listeners = TRIGGER_SURFACE_LISTENERS.get(token);
    if (listeners?.size) runAllSteps([...listeners]);
  }

  function notifyTriggerSurface(owner: LogicalInstanceToken): void {
    syncTriggerGroupEventTargets(owner);
    const members = TRIGGER_GROUP_MEMBERS_BY_ANCHOR.get(owner);
    if (!members) return;
    const surface = TRIGGER_GROUP_SURFACE_BY_ANCHOR.get(owner);
    const memberSnapshot = [...members];
    const steps: (() => void)[] = memberSnapshot.map((member) => () => {
      const memberRoot = INSTANCE_BY_TOKEN.get(member);
      if (memberRoot && member !== surface) options.releaseTriggerSurface?.(memberRoot);
      notifyInstanceLifecycle(member);
    });
    // The logical group anchor outlives its own physical membership. Retained
    // observers must see later fallback/replacement surfaces even while its
    // view is detached (including an empty group receiving a new member).
    if (!memberSnapshot.includes(owner)) steps.push(() => notifyInstanceLifecycle(owner));
    runAllSteps(steps);
  }

  function syncTriggerGroupEventTargets(owner: LogicalInstanceToken): void {
    for (const member of TRIGGER_GROUP_MEMBERS_BY_ANCHOR.get(owner) ?? []) {
      syncLogicalEventTarget(member);
    }
  }

  function registerTriggerMember(
    token: LogicalInstanceToken,
    owner: LogicalInstanceToken,
    makeSurface: boolean
  ): void {
    const members = getSet(TRIGGER_GROUP_MEMBERS_BY_ANCHOR, owner);
    members.delete(token);
    members.add(token);
    const currentSurface = TRIGGER_GROUP_SURFACE_BY_ANCHOR.get(owner);
    let parent = currentSurface ? PARENT_BY_TOKEN.get(currentSurface) : undefined;
    let currentIsDeeper = false;
    while (parent) {
      if (parent === token) {
        currentIsDeeper = true;
        break;
      }
      parent = PARENT_BY_TOKEN.get(parent);
    }

    const currentRoot = currentSurface ? INSTANCE_BY_TOKEN.get(currentSurface) : null;
    const nextRoot = INSTANCE_BY_TOKEN.get(token);
    if ((makeSurface && !currentIsDeeper) || !currentSurface) {
      TRIGGER_GROUP_SURFACE_BY_ANCHOR.set(owner, token);
      if (currentRoot && currentRoot !== nextRoot) options.releaseTriggerSurface?.(currentRoot);
    } else if (makeSurface && currentIsDeeper && nextRoot && nextRoot !== currentRoot) {
      options.releaseTriggerSurface?.(nextRoot);
    }
  }

  function unregisterTriggerMember(
    token: LogicalInstanceToken,
    owner: LogicalInstanceToken = anchorOf(token)
  ): void {
    const members = TRIGGER_GROUP_MEMBERS_BY_ANCHOR.get(owner);
    if (!members?.delete(token)) return;
    if (TRIGGER_GROUP_SURFACE_BY_ANCHOR.get(owner) !== token) return;

    const list = [...members];
    const fallback =
      list.filter((member) => INSTANCE_BY_TOKEN.get(member)?.isConnected).at(-1) ??
      list.at(-1) ??
      owner;
    TRIGGER_GROUP_SURFACE_BY_ANCHOR.set(owner, fallback);
    notifyTriggerSurface(owner);
  }

  function syncLogicalEventTarget(token: LogicalInstanceToken): void {
    const bridge = getLogicalEventTarget(token) as RebindableEventTarget;
    const owner = anchorOf(token);
    const surface = TRIGGER_GROUP_SURFACE_BY_ANCHOR.get(owner) ?? owner;
    if (surface !== token) {
      bridge.setTarget(getLogicalEventTarget(surface));
      return;
    }
    bridge.setTarget(BOUND_EVENT_TARGET_BY_TOKEN.get(token) ?? null);
  }

  function isRegisteredTrigger(token: LogicalInstanceToken): boolean {
    return TRIGGER_GROUP_MEMBERS_BY_ANCHOR.get(anchorOf(token))?.has(token) === true;
  }

  // Validate prospective logical participation before changing parents, roles, or routes.
  // A detached view retains its logical identity but no longer occupies a group slot.
  function assertContinuousTriggerChain(
    token: LogicalInstanceToken,
    parent: LogicalInstanceToken | null | undefined,
    declaredAnchor?: LogicalInstanceToken
  ): void {
    const reject = () => {
      throw new Error(
        '[as-trigger] Trigger group must be a continuous chain; sibling Trigger branches are not supported.'
      );
    };
    if (parent && (isRegisteredTrigger(parent) || declaredAnchor === parent)) {
      for (const sibling of CHILDREN_BY_TOKEN.get(parent) ?? []) {
        if (sibling !== token && isRegisteredTrigger(sibling)) reject();
      }
    }
    let childCount = 0;
    for (const child of CHILDREN_BY_TOKEN.get(token) ?? []) {
      if (isRegisteredTrigger(child) && ++childCount > 1) reject();
    }
  }

  function mergeTriggerGroup(token: LogicalInstanceToken, owner: LogicalInstanceToken): void {
    assertContinuousTriggerChain(token, PARENT_BY_TOKEN.get(token), owner);
    const previousOwner = anchorOf(token);
    if (previousOwner !== owner) unregisterTriggerMember(token, previousOwner);
    TRIGGER_GROUP_ANCHOR_BY_TOKEN.set(token, owner);
    TRIGGER_TOKENS.add(token);
    registerTriggerMember(token, owner, true);
    (token as Record<symbol, unknown>)[TRIGGER_OWNER_MARK] = owner;
    projectTriggerGroupAnchor(token);
    syncLogicalEventTarget(token);
    notifyTriggerSurface(owner);
  }

  function recomputeTriggerGroup(token: LogicalInstanceToken): void {
    if (!isRegisteredTrigger(token)) return;
    let owner = token;
    let parent = PARENT_BY_TOKEN.get(token);
    while (parent && isRegisteredTrigger(parent)) {
      owner = parent;
      parent = PARENT_BY_TOKEN.get(parent);
    }
    mergeTriggerGroup(token, owner);
  }

  function recomputeTriggerBranch(token: LogicalInstanceToken): void {
    recomputeTriggerGroup(token);
    for (const child of CHILDREN_BY_TOKEN.get(token) ?? []) {
      recomputeTriggerBranch(child);
    }
  }

  function setLogicalParentInternal(
    token: LogicalInstanceToken,
    parent: LogicalInstanceToken | null
  ): void {
    const previous = PARENT_BY_TOKEN.get(token);
    if (previous === parent || (!previous && !parent)) return;
    if (isRegisteredTrigger(token)) assertContinuousTriggerChain(token, parent);
    if (previous) CHILDREN_BY_TOKEN.get(previous)?.delete(token);
    if (parent) {
      PARENT_BY_TOKEN.set(token, parent);
      getSet(CHILDREN_BY_TOKEN, parent).add(token);
    } else {
      PARENT_BY_TOKEN.delete(token);
    }
    recomputeTriggerBranch(token);
  }

  function projectTriggerGroupAnchor(token: LogicalInstanceToken): void {
    const root = INSTANCE_BY_TOKEN.get(token);
    if (!root) return;
    const owner = TRIGGER_GROUP_ANCHOR_BY_TOKEN.get(token);
    if (owner && TRIGGER_TOKENS.has(token)) {
      (root as ElementWithProtoParent)[TRIGGER_OWNER_MARK] = owner;
    } else delete (root as ElementWithProtoParent)[TRIGGER_OWNER_MARK];
  }

  function createLogicalInstance(proto: Prototype<any>): LogicalInstanceToken {
    // Tokens intentionally remain extensible: semantic modules attach
    // cross-adapter ownership marks (for example as-trigger confirmation).
    const token = {} as LogicalInstanceToken;
    PROTO_BY_TOKEN.set(token, proto);
    TRIGGER_GROUP_ANCHOR_BY_TOKEN.set(token, token);
    return token;
  }

  function bindLogicalParent(
    token: LogicalInstanceToken,
    parent: LogicalInstanceToken | null,
    options?: { authority: 'owner' }
  ): void {
    if (options?.authority === 'owner') {
      const previous = PARENT_BY_TOKEN.get(token);
      // Validate before publishing authority, but publish before recomputation
      // can notify synchronous observers that mark or project this same token.
      if (previous !== parent && (previous || parent) && isRegisteredTrigger(token)) {
        assertContinuousTriggerChain(token, parent);
      }
      OWNER_PARENT_TOKENS.add(token);
    }
    setLogicalParentInternal(token, parent);
  }

  function markProtoInstance(
    el: HTMLElement,
    proto: Prototype<any>,
    token: LogicalInstanceToken = createLogicalInstance(proto),
    clearMissingParent = false
  ): LogicalInstanceToken {
    const parentRoot = getProtoParent(el);
    const parentToken = parentRoot ? TOKEN_BY_INSTANCE.get(parentRoot) : undefined;
    if (TRIGGER_TOKENS.has(token)) {
      assertContinuousTriggerChain(
        token,
        OWNER_PARENT_TOKENS.has(token)
          ? PARENT_BY_TOKEN.get(token)
          : (parentToken ?? PARENT_BY_TOKEN.get(token))
      );
    }
    (el as any)[PROTO_INSTANCE] = true;
    PROTO_BY_INSTANCE.set(el, proto);
    TOKEN_BY_INSTANCE.set(el, token);
    INSTANCE_BY_TOKEN.set(token, el);
    PROTO_BY_TOKEN.set(token, proto);
    projectTriggerGroupAnchor(token);
    if (TRIGGER_TOKENS.has(token)) {
      const owner = anchorOf(token);
      registerTriggerMember(token, owner, true);
      notifyTriggerSurface(owner);
    } else {
      notifyInstanceLifecycle(token);
    }

    if (!OWNER_PARENT_TOKENS.has(token) && (parentToken || clearMissingParent)) {
      setLogicalParentInternal(token, parentToken ?? null);
    }
    for (const descendant of el.querySelectorAll<HTMLElement>('*')) {
      const descendantToken = TOKEN_BY_INSTANCE.get(descendant);
      if (!descendantToken || OWNER_PARENT_TOKENS.has(descendantToken)) continue;
      const nearestParent = getProtoParent(descendant);
      if (nearestParent !== el) continue;
      setLogicalParentInternal(descendantToken, token);
    }
    return token;
  }

  function unbindProtoInstance(token: LogicalInstanceToken, el?: HTMLElement): void {
    const current = INSTANCE_BY_TOKEN.get(token);
    if (!current || (el && current !== el)) return;
    INSTANCE_BY_TOKEN.delete(token);
    TOKEN_BY_INSTANCE.delete(current);
    PROTO_BY_INSTANCE.delete(current);
    delete (current as unknown as Record<PropertyKey, unknown>)[PROTO_INSTANCE];
    delete (current as ElementWithProtoParent)[TRIGGER_OWNER_MARK];
    unregisterTriggerMember(token);
    notifyInstanceLifecycle(token);
  }

  function mergeLogicalTriggerGroup(
    token: LogicalInstanceToken,
    anchor: LogicalInstanceToken
  ): void {
    mergeTriggerGroup(token, anchor);
    for (const child of CHILDREN_BY_TOKEN.get(token) ?? []) recomputeTriggerBranch(child);
    queueMicrotask(() => {
      notifyTriggerSurface(anchor);
      queueMicrotask(() => notifyTriggerSurface(anchor));
    });
  }

  function getLogicalTriggerGroupAnchor(token: LogicalInstanceToken): LogicalInstanceToken {
    return anchorOf(token);
  }

  const linkedParentOf = (el: HTMLElement) =>
    readProtoParentMark(el) ?? PROTO_PARENT_BY_INSTANCE.get(el) ?? null;

  function walkProtoAncestors<T>(
    start: Node | null,
    match: (el: HTMLElement) => T | null,
    visited = new Set<Node>()
  ): T | null {
    let cur = start;
    while (cur) {
      if (visited.has(cur)) return null;
      visited.add(cur);
      if (isShadowRoot(cur)) {
        cur = cur.host;
        continue;
      }
      if (isHtmlElement(cur)) {
        const hit = match(cur);
        if (hit !== null) return hit;
        const linked = linkedParentOf(cur);
        if (linked && linked !== cur) {
          cur = linked;
          continue;
        }
      }
      cur = cur.parentNode;
    }
    return null;
  }

  function getLogicalEventRouteSurfaceForTarget(
    target: EventTarget | null
  ): LogicalInstanceToken | null {
    return walkProtoAncestors(isDomNode(target) ? target : null, (el) => {
      const token = TOKEN_BY_INSTANCE.get(el);
      return token ? getLogicalTriggerSurfaceOwner(token) : null;
    });
  }

  function resolveLogicalTriggerEventRouteForTarget(
    target: EventTarget | null,
    visited = new Set<Node>()
  ): { matched: true; accepted: boolean; surface: LogicalInstanceToken } | null {
    return walkProtoAncestors(
      isDomNode(target) ? target : null,
      (el) => {
        const token = TOKEN_BY_INSTANCE.get(el);
        if (!token || !TRIGGER_TOKENS.has(token)) return null;
        const surface = getLogicalTriggerSurfaceOwner(token);
        return { matched: true as const, accepted: token === surface, surface };
      },
      visited
    );
  }

  function isLogicalEventRouteCandidate(root: HTMLElement, targets: EventTarget[]): boolean {
    // 首个节点自身就是触发器时，解析器只可能接受它自己的 token，
    // 或拒绝非 surface 命中。每次读取当前绑定，不能跨派发缓存 Event。
    const first = targets[0];
    if (first !== root && isHtmlElement(first)) {
      const hit = TOKEN_BY_INSTANCE.get(first);
      if (hit && TRIGGER_TOKENS.has(hit)) {
        const owner = TOKEN_BY_INSTANCE.get(root);
        if (owner && owner !== hit) return false;
      }
    }
    // Native composedPath already contains the physical ancestors. Only a
    // logical link diverging from that path can reach an unrelated root.
    // Nothing is retained across calls: synchronous reparenting stays visible.
    const path = new Set(targets);
    if (path.has(root)) return true;
    const visited = new Set<Node>();
    const reachesRoot = (start: EventTarget | null): boolean => {
      let node = isDomNode(start) ? start : null;
      while (node) {
        if (node === root) return true;
        if (visited.has(node)) return false;
        visited.add(node);
        if (isHtmlElement(node)) {
          const linked = linkedParentOf(node);
          if (linked && linked !== node && reachesRoot(linked)) return true;
        }
        node = isShadowRoot(node) ? node.host : node.parentNode;
      }
      return false;
    };
    // Also covers native.target / activeElement seeds whose ancestors may not
    // be in composedPath (keyboard fallback and host-local direct dispatch).
    for (const target of targets) {
      if (!isDomNode(target)) continue;
      if (isHtmlElement(target)) {
        const linked = linkedParentOf(target);
        if (linked && !path.has(linked) && reachesRoot(linked)) return true;
      }
      const parent = isShadowRoot(target) ? target.host : target.parentNode;
      if (parent && !path.has(parent) && reachesRoot(parent)) return true;
    }
    return false;
  }

  function getLogicalTriggerSurfaceOwner(token: LogicalInstanceToken): LogicalInstanceToken {
    return TRIGGER_GROUP_SURFACE_BY_ANCHOR.get(anchorOf(token)) ?? token;
  }

  function getLogicalTriggerSurfaceRoot(token: LogicalInstanceToken): HTMLElement | null {
    return INSTANCE_BY_TOKEN.get(getLogicalTriggerSurfaceOwner(token)) ?? null;
  }

  function subscribeLogicalTriggerSurface(
    token: LogicalInstanceToken,
    listener: () => void
  ): () => void {
    const listeners = getSet(TRIGGER_SURFACE_LISTENERS, token);
    listeners.add(listener);
    return () => listeners.delete(listener);
  }

  function getLogicalEventTarget(token: LogicalInstanceToken): EventTarget {
    let target = EVENT_TARGET_BY_TOKEN.get(token);
    if (!target) {
      target = createRebindableEventTarget();
      EVENT_TARGET_BY_TOKEN.set(token, target);
    }
    return target;
  }

  function bindLogicalEventTarget(token: LogicalInstanceToken, target: EventTarget): void {
    BOUND_EVENT_TARGET_BY_TOKEN.set(token, target);
    syncLogicalEventTarget(token);
  }

  function unbindLogicalEventTarget(token: LogicalInstanceToken, target?: EventTarget): void {
    const bridge = EVENT_TARGET_BY_TOKEN.get(token);
    const bound = BOUND_EVENT_TARGET_BY_TOKEN.get(token);
    if (!bridge || (target && bound !== target)) return;
    BOUND_EVENT_TARGET_BY_TOKEN.delete(token);
    syncLogicalEventTarget(token);
  }

  const PROTO_PARENT_BY_INSTANCE = new WeakMap<HTMLElement, HTMLElement>();

  function setProtoParent(
    instance: HTMLElement,
    parent: HTMLElement | null,
    options?: { retainMatchingPhysicalParent: boolean }
  ): void {
    if (parent) {
      PROTO_PARENT_BY_INSTANCE.set(instance, parent);
      writeProtoParentMark(instance, parent);
    } else {
      PROTO_PARENT_BY_INSTANCE.delete(instance);
      writeProtoParentMark(instance, null);
    }

    const token = TOKEN_BY_INSTANCE.get(instance);
    if (!token || OWNER_PARENT_TOKENS.has(token)) return;
    const previous = PARENT_BY_TOKEN.get(token);
    if (!parent && options?.retainMatchingPhysicalParent && previous) {
      // A reconnect may clear an old projection without changing the owner.
      const physicalParent = getProtoParent(instance);
      if (physicalParent && TOKEN_BY_INSTANCE.get(physicalParent) === previous) return;
    }
    const parentRoot = parent ? (isProtoInstance(parent) ? parent : getProtoParent(parent)) : null;
    const parentToken = parentRoot ? TOKEN_BY_INSTANCE.get(parentRoot) : undefined;
    setLogicalParentInternal(token, parentToken ?? null);
  }

  /** Removes a temporary host projection without changing logical ownership. */
  function clearProtoParentProjection(instance: HTMLElement): void {
    PROTO_PARENT_BY_INSTANCE.delete(instance);
    writeProtoParentMark(instance, null);
  }

  function getProtoParent(instance: HTMLElement): HTMLElement | null {
    return walkProtoAncestors(linkedParentOf(instance) ?? instance.parentNode, (el) =>
      isProtoInstance(el) ? el : null
    );
  }

  function getPrototypeByInstance(instance: HTMLElement): Prototype<any> | null {
    return PROTO_BY_INSTANCE.get(instance) ?? null;
  }

  function getLogicalParent(token: LogicalInstanceToken): LogicalInstanceToken | null {
    return PARENT_BY_TOKEN.get(token) ?? null;
  }

  function getLogicalRoot(token: LogicalInstanceToken): HTMLElement | null {
    return INSTANCE_BY_TOKEN.get(token) ?? null;
  }

  function getLogicalPrototype(token: LogicalInstanceToken): Prototype<any> | null {
    return PROTO_BY_TOKEN.get(token) ?? null;
  }

  function isProtoInstance(node: Node | null): node is HTMLElement {
    if (!node) return false;
    return (node as any)[PROTO_INSTANCE] === true;
  }

  const nativeFocusReadiness = new WeakMap<LogicalInstanceToken, NativeFocusReadinessSlot>();

  function readinessSlot(instance: LogicalInstanceToken): NativeFocusReadinessSlot {
    let slot = nativeFocusReadiness.get(instance);
    if (!slot) {
      slot = { source: null, listeners: new Set() };
      nativeFocusReadiness.set(instance, slot);
    }
    return slot;
  }

  function registerNativeFocusReadiness(
    instance: LogicalInstanceToken,
    source: NativeFocusReadiness,
    options?: { deferPublication?: boolean }
  ): (() => void) & { publish(): void } {
    const slot = readinessSlot(instance);
    slot.source = source;
    const notify = () => {
      runAllSteps(Array.from(slot.listeners));
    };
    const release = () => {
      if (slot.source !== source) return;
      slot.source = null;
      notify();
    };
    const publish = () => {
      if (slot.source === source) notify();
    };
    // Adapters first retain this release lease, finish constructing their view,
    // then publish. A throwing focus observer cannot strand an unowned source.
    if (!options?.deferPublication) publish();
    return Object.assign(release, { publish });
  }

  function isNativeFocusTargetReady(target: HTMLElement): boolean {
    const owner = getLogicalEventRouteSurfaceForTarget(target);
    return (
      !!owner &&
      (getLogicalRoot(owner) === target ||
        nativeFocusReadiness.get(owner)?.source?.getNativeTarget?.() === target) &&
      nativeFocusReadiness.get(owner)?.source?.isReady() === true
    );
  }

  function isFocusTargetOwnerReady(target: HTMLElement): boolean {
    const owner = getLogicalEventRouteSurfaceForTarget(target);
    return !!owner && nativeFocusReadiness.get(owner)?.source?.isReady() === true;
  }

  function subscribeFocusTargetOwnerReady(target: HTMLElement, listener: () => void): () => void {
    const initialOwner = getLogicalEventRouteSurfaceForTarget(target);
    if (!initialOwner) return () => {};
    const instance = getLogicalTriggerGroupAnchor(initialOwner);
    // A missing source invalidates entry policy; it is not acquisition readiness.
    // Teardown can precede DOM removal, so re-resolve once after that commit rather
    // than letting an unbound old node borrow its still-ready ancestor's route.
    let disposed = false;
    let invalidationQueued = false;
    let invalidationVersion = 0;
    const release = subscribeFocusSurfaceReady(
      instance,
      () => {
        const owner = getLogicalTriggerSurfaceOwner(instance);
        const source = nativeFocusReadiness.get(owner)?.source;
        if (source?.isReady()) {
          invalidationVersion += 1;
          invalidationQueued = false;
          listener();
        } else if (!source && !invalidationQueued) {
          invalidationQueued = true;
          const version = ++invalidationVersion;
          queueMicrotask(() => {
            if (disposed || version !== invalidationVersion) return;
            invalidationQueued = false;
            const currentOwner = getLogicalTriggerSurfaceOwner(instance);
            if (!nativeFocusReadiness.get(currentOwner)?.source) listener();
          });
        }
      },
      true
    );
    return () => {
      disposed = true;
      invalidationVersion += 1;
      release();
    };
  }

  function subscribeFocusSurfaceReady(
    instance: LogicalInstanceToken,
    listener: () => void,
    includeSelf = false
  ): () => void {
    let disposed = false;
    let owner: LogicalInstanceToken | undefined;
    let releaseReady: (() => void) | undefined;
    let releaseSource: (() => void) | undefined;
    const bindOwner = () => {
      const nextOwner = getLogicalTriggerSurfaceOwner(instance);
      if (owner === nextOwner) return;
      releaseReady?.();
      releaseSource?.();
      releaseReady = undefined;
      releaseSource = undefined;
      owner = nextOwner;
      if (owner === instance && !includeSelf) return;
      const slot = readinessSlot(owner);
      const bindReady = () => {
        releaseReady?.();
        const source = slot.source;
        releaseReady = source?.subscribe(() => {
          if (!disposed && owner === nextOwner && slot.source === source) listener();
        });
      };
      const sourceChanged = () => {
        // A source-change snapshot can outlive this owner binding or subscription.
        if (disposed || owner !== nextOwner) return;
        bindReady();
        listener();
      };
      slot.listeners.add(sourceChanged);
      releaseSource = () => slot.listeners.delete(sourceChanged);
      bindReady();
    };
    bindOwner();
    const releaseSurface = subscribeLogicalTriggerSurface(instance, () => {
      if (disposed) return;
      bindOwner();
      listener();
    });
    return () => {
      if (disposed) return;
      disposed = true;
      releaseSurface();
      releaseReady?.();
      releaseSource?.();
    };
  }

  return {
    PROTO_INSTANCE,
    createLogicalInstance,
    bindLogicalParent,
    markProtoInstance,
    unbindProtoInstance,
    setProtoParent,
    clearProtoParentProjection,
    getProtoParent,
    getPrototypeByInstance,
    getLogicalParent,
    getLogicalRoot,
    getLogicalPrototype,
    mergeLogicalTriggerGroup,
    getLogicalTriggerGroupAnchor,
    /** @deprecated Use mergeLogicalTriggerGroup. */
    setLogicalEventRouteOwner: mergeLogicalTriggerGroup,
    /** @deprecated Use getLogicalTriggerGroupAnchor. */
    getLogicalEventRouteOwner: getLogicalTriggerGroupAnchor,
    getLogicalEventRouteSurfaceForTarget,
    resolveLogicalTriggerEventRouteForTarget,
    isLogicalEventRouteCandidate,
    getLogicalTriggerSurfaceOwner,
    getLogicalTriggerSurfaceRoot,
    subscribeLogicalTriggerSurface,
    getLogicalEventTarget,
    bindLogicalEventTarget,
    unbindLogicalEventTarget,
    isProtoInstance,
    registerNativeFocusReadiness,
    isNativeFocusTargetReady,
    isFocusTargetOwnerReady,
    subscribeFocusTargetOwnerReady,
    subscribeFocusSurfaceReady,
  };
}
