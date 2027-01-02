import {
  createWebAvailableSpaceHost,
  readAvailableLayout,
  measurePosition,
  type PositionOptions,
  type PositionSample,
  type ViewGeometry,
} from '@proto.ui/module-positioning/web';

import { createWebBoundaryHostBridge } from '@proto.ui/module-boundary';
import { runAllSteps } from '@proto.ui/core/internal';
import { createWebOverlayModal } from './modal-lock';
import { createZIndexOverlayLayerScheduler } from './z-index-layer-scheduler';
import type { TargetAlignmentStatus } from '@proto.ui/core';
import { portalOwners, type AlignmentOwner, type WebTargetAlignment } from './target-alignment';
export { WebTargetAlignment } from './target-alignment';

const focusBindings = new WeakMap<HTMLElement, () => void>();
const logicalParent = Symbol.for('@proto.ui/adapter-base/__proto_parent_instance');

export function observeFocusOutside(
  root: HTMLElement,
  signal: AbortSignal,
  report: () => void,
  registered: OverlayRegions = {}
) {
  if (signal.aborted) return;
  let doc: LayerDocument;
  let bridge: ReturnType<typeof createWebBoundaryHostBridge>;
  const focus = (event: FocusEvent) => {
    if (signal.aborted || !root.isConnected || root.ownerDocument !== doc) return;
    const stack = doc[stackKey];
    const region = stack ? stack.focusRegion(root, event) : root;
    if (!region) return;
    const sample = bridge.sampleFocus?.(event);
    if (!sample) return;
    const regions = [region, ...targets(registered)].map((target) => ({ target }));
    if (bridge.classify({ regions, sample }) === 'outside') report();
  };
  // 独立观察没有几何提交。只监听祖先链上的直接移除，包括 ShadowRoot 的宿主。
  const parents = new Set<Node>();
  const Observer = root.ownerDocument.defaultView?.MutationObserver;
  const observer =
    Observer &&
    new Observer((records) => {
      if (
        records.some((record) => Array.from(record.removedNodes).some((node) => parents.has(node)))
      )
        bind();
    });
  function bind() {
    if (signal.aborted) return;
    if (doc !== root.ownerDocument) {
      doc?.removeEventListener('focusin', focus, true);
      doc = root.ownerDocument;
      bridge = createWebBoundaryHostBridge(doc);
      doc.addEventListener('focusin', focus, { capture: true, signal });
    }
    if (!observer) return;
    observer.disconnect();
    parents.clear();
    for (
      let node: Node | null = root;
      node;
      node = node.parentNode ?? (node.nodeType === 11 ? (node as ShadowRoot).host : null)
    ) {
      parents.add(node);
      if (node !== root) observer.observe(node, { childList: true });
    }
  }
  bind();
  focusBindings.set(root, bind);
  signal.addEventListener(
    'abort',
    () => {
      observer?.disconnect();
      if (focusBindings.get(root) === bind) focusBindings.delete(root);
    },
    { once: true }
  );
}

export type DismissReason = 'escape' | 'outside.press' | 'focus.outside';

export interface OverlayScope {
  entry?: 'first' | 'container' | 'manual';
  trap?: boolean;
  loop?: boolean;
  restore?: 'trigger' | 'previous' | 'none';
  /** What moves the focus. Without it the browser decides whether a focus ring shows. */
  reason?: 'programmatic' | 'keyboard' | 'pointer';
}
export interface OverlayLayerInputs {
  open: boolean;
  shown: boolean;
  /** Retain logical children in the framework's owned, hidden portal holder. */
  retainClosedContent?: boolean;
  modal?: boolean;
  /** `false` keeps a passive layer out of the arbitration of outside presses and focus. */
  boundaryStack?: boolean;
  layerRole?: string;
  availableSpace?: boolean;
  availableLayout?: import('@proto.ui/core').AvailableLayoutValues;
  portal?: boolean;
  container?: string;
  scope?: OverlayScope;
  /** Present for a standalone focus scope. `false` keeps the layer out of scope navigation. */
  scopeActive?: boolean;
  /** Standalone focus scope layers do not own dismissal arbitration. */
  scopeOnly?: boolean;
  boundary?: {
    closeOnEscape?: boolean;
    closeOnOutsidePress?: boolean;
    closeOnFocusOutside?: boolean;
  };
  position?: PositionOptions;
}
export interface OverlayRegions {
  trigger?: () => readonly HTMLElement[];
  anchor?: () => readonly HTMLElement[];
}
interface Layer {
  alignment?: WebTargetAlignment;
  root: HTMLElement;
  owner: HTMLElement;
  regions: OverlayRegions;
  read: () => OverlayLayerInputs;
  dismiss?: (reason: DismissReason) => void;
  previous: HTMLElement | null;
  parent?: Layer;
}

const stackKey = Symbol.for('@proto.ui/compiler/overlay-stack');
type LayerDocument = Document & { [stackKey]?: LayerStack };
const contentRegion = (layer: Layer) =>
  layer.alignment?.active ? layer.alignment.surface : layer.root;
const targets = (regions: OverlayRegions) => [
  ...(regions.trigger?.() ?? []),
  ...(regions.anchor?.() ?? []),
];

function ownerDoc(node: Node): Document | null {
  return node.nodeType === 9 ? (node as Document) : node.ownerDocument;
}

function isRealmNode(doc: Document | null | undefined, value: unknown): value is Node {
  if (!value || typeof value !== 'object') return false;
  const RealmNode = doc?.defaultView?.Node;
  if (typeof RealmNode === 'function' && value instanceof RealmNode) return true;
  if (typeof Node === 'function' && value instanceof Node) return true;
  const node = value as { nodeType?: unknown; ownerDocument?: unknown };
  return (
    typeof node.nodeType === 'number' &&
    (node.ownerDocument === doc ||
      node === doc ||
      (typeof RealmNode !== 'function' && typeof Node !== 'function'))
  );
}

function isRealmHtmlElement(
  doc: Document | null | undefined,
  value: unknown
): value is HTMLElement {
  if (!value || typeof value !== 'object') return false;
  const RealmHTMLElement = doc?.defaultView?.HTMLElement;
  if (typeof RealmHTMLElement === 'function' && value instanceof RealmHTMLElement) return true;
  if (typeof HTMLElement === 'function' && value instanceof HTMLElement) return true;
  const el = value as {
    nodeType?: unknown;
    namespaceURI?: unknown;
    ownerDocument?: unknown;
    focus?: unknown;
  };
  if (typeof el.focus !== 'function') return false;
  if (
    el.nodeType === 1 &&
    el.ownerDocument === doc &&
    (el.namespaceURI === 'http://www.w3.org/1999/xhtml' || el.namespaceURI === undefined)
  )
    return true;
  return typeof RealmHTMLElement !== 'function' && typeof HTMLElement !== 'function';
}

function computedStyle(el: HTMLElement): CSSStyleDeclaration | null {
  const view = el.ownerDocument?.defaultView;
  if (view && typeof view.getComputedStyle === 'function') return view.getComputedStyle(el);
  return typeof getComputedStyle === 'function' ? getComputedStyle(el) : null;
}

const inside = (root: Node, target: EventTarget | null) =>
  isRealmNode(ownerDoc(root), target) && root.contains(target);

function activeEl(doc: Document): HTMLElement | null {
  let cur: Element | null = doc.activeElement;
  while (cur?.shadowRoot?.activeElement && cur.shadowRoot.activeElement !== cur) {
    cur = cur.shadowRoot.activeElement;
  }
  return isRealmHtmlElement(doc, cur) ? cur : null;
}

function focusEl(target: HTMLElement | null | undefined, reason?: OverlayScope['reason']): boolean {
  if (
    !target?.isConnected ||
    target.matches(':disabled,[aria-disabled="true"]') ||
    target.closest('[inert]')
  )
    return false;
  target.focus({
    preventScroll: true,
    ...(reason === 'pointer' ? { focusVisible: false } : {}),
  } as FocusOptions);
  return target.matches(':focus') || activeEl(target.ownerDocument) === target;
}

function tabbable(root: HTMLElement) {
  return Array.from(
    root.querySelectorAll<HTMLElement>(
      'button,input,select,textarea,a[href],area[href],iframe,summary,[contenteditable],[tabindex]'
    )
  )
    .filter(
      (e) =>
        e.tabIndex >= 0 &&
        !e.matches(':disabled,[aria-disabled="true"],input[type="hidden"]') &&
        !e.closest('[inert],[hidden]') &&
        e.getClientRects().length > 0 &&
        computedStyle(e)?.visibility === 'visible'
    )
    .sort((a, b) => (a.tabIndex || Infinity) - (b.tabIndex || Infinity));
}

function enter(layer: Layer, container = false, last = false, reason?: OverlayScope['reason']) {
  const els = container ? [] : tabbable(layer.root);
  return focusEl((last ? els.at(-1) : els[0]) ?? layer.root, reason);
}

/** Where the focus goes when a scope opens: to the part that asks for it, else as `enter` does. */
function enterOpened(layer: Layer, container: boolean, reason?: OverlayScope['reason']) {
  const asks = container
    ? undefined
    : tabbable(layer.root).find((element) => element.getAttribute('data-pui-scope-entry') !== null);
  return (asks !== undefined && focusEl(asks, reason)) || enter(layer, container, false, reason);
}

class LayerStack {
  readonly layers: Layer[] = [];
  scheduler?: ReturnType<typeof createZIndexOverlayLayerScheduler>;
  readonly life = new AbortController();
  readonly doc: LayerDocument;
  #press?: { owner?: HTMLElement; dismissed: boolean };
  #byRoot = new Map<HTMLElement, Layer>();
  #focusOwners = new WeakMap<FocusEvent, Layer | null>();

  constructor(doc: LayerDocument) {
    this.doc = doc;
    const listen = { capture: true, signal: this.life.signal };
    doc.addEventListener(
      'keydown',
      (e) => {
        this.#press = undefined;
        if (e.isComposing) return;
        const top = this.escapeTop();
        if (top && e.key === 'Escape' && top.read().boundary?.closeOnEscape && top.dismiss) {
          e.preventDefault();
          top.dismiss('escape');
          return;
        }
        const scope = this.focusScope();
        const policy = scope?.read().scope;
        if (e.key !== 'Tab' || !scope || (!policy?.trap && !policy?.loop)) return;
        const list = tabbable(scope.root);
        const active = activeEl(doc);
        const idx = active ? list.indexOf(active) : -1;
        if (idx < 0 && !policy.trap && (!active || !scope.root.contains(active))) return;
        if (idx < 0 || (e.shiftKey ? idx === 0 : idx === list.length - 1)) {
          e.preventDefault();
          if (policy.loop || idx < 0) enter(scope, false, e.shiftKey);
        }
      },
      listen
    );
    doc.addEventListener(
      'pointerdown',
      (e) => {
        const top = this.dismissTop();
        this.#press = { owner: top?.root, dismissed: false };
        if (
          !top ||
          this.contains(top, e.composedPath()) ||
          !top.read().boundary?.closeOnOutsidePress ||
          !top.dismiss
        )
          return;
        this.#press.dismissed = true;
        top.dismiss('outside.press');
      },
      listen
    );
    const endPress = () => (this.#press = undefined);
    doc.addEventListener('pointerup', endPress, listen);
    doc.addEventListener('pointercancel', endPress, listen);
    doc.defaultView?.addEventListener('blur', endPress, { signal: this.life.signal });
    doc.addEventListener(
      'focusin',
      (e) => {
        const top = this.#focusOwner(e);
        if (e.target !== doc.activeElement) return;
        const path = e.composedPath();
        if (top && this.#byRoot.get(top.root) === top) {
          const press = this.#press;
          if (
            (!press || (press.owner === top.root && !press.dismissed)) &&
            !this.contains(top, path) &&
            top.read().boundary?.closeOnFocusOutside
          )
            top.dismiss?.('focus.outside');
        }
        const active = doc.activeElement;
        let currentPath = path;
        if (active !== e.target) {
          currentPath = [];
          for (let cur: Element | null = active; cur; cur = cur.shadowRoot?.activeElement ?? null)
            currentPath.push(cur);
        }
        const scope = this.focusScope();
        if (scope?.read().scope?.trap && !this.contains(scope, currentPath, false)) enter(scope);
      },
      listen
    );
  }

  #isLive = (l: Layer) =>
    l.owner.ownerDocument === this.doc &&
    l.root.ownerDocument === this.doc &&
    l.owner.isConnected &&
    l.root.isConnected &&
    l.read().open;
  // Independent focus listeners may run before or after this stack's own
  // listener. Never transfer the same native sample on a synchronous close.
  #focusOwner(event: FocusEvent) {
    let owner = this.#focusOwners.get(event);
    if (owner === undefined) {
      owner = this.dismissTop() ?? null;
      this.#focusOwners.set(event, owner);
    }
    return owner;
  }
  focusRegion(root: HTMLElement, event: FocusEvent) {
    const layer = this.#byRoot.get(root);
    if (!layer) return root;
    if (
      this.#focusOwner(event) !== layer ||
      (this.#press && (this.#press.owner !== root || this.#press.dismissed))
    )
      return;
    return contentRegion(layer);
  }
  #last(matches: (layer: Layer) => unknown) {
    for (let index = this.layers.length - 1; index >= 0; index--) {
      const layer = this.layers[index]!;
      if (matches(layer)) return layer;
    }
    return undefined;
  }
  top() {
    return this.#last(this.#isLive);
  }
  dismissTop() {
    return this.#last((l) => {
      if (!this.#isLive(l)) return false;
      const inputs = l.read();
      return !inputs.scopeOnly && inputs.boundaryStack !== false;
    });
  }
  /** A layer outside the arbitration of presses still takes Escape when it asks for it. */
  escapeTop() {
    return this.#last((l) => {
      if (!this.#isLive(l)) return false;
      const inputs = l.read();
      return (
        !inputs.scopeOnly && (inputs.boundaryStack !== false || inputs.boundary?.closeOnEscape)
      );
    });
  }
  focusScope() {
    return this.#last((l) => {
      if (!this.#isLive(l)) return false;
      const inputs = l.read();
      return Boolean(inputs.scope) && inputs.scopeActive !== false;
    });
  }
  contains(layer: Layer, path: EventTarget[], regions = true) {
    for (const item of this.layers) {
      let cur: Layer | undefined = item;
      while (cur && cur !== layer) cur = cur.parent;
      const region = contentRegion(item);
      if (
        cur &&
        ((region && path.some((n) => inside(region, n))) ||
          (regions && targets(item.regions).some((r) => path.some((n) => inside(r, n)))))
      )
        return true;
    }
    return false;
  }
  add(layer: Layer) {
    const owns = (p: Layer, c: Layer) =>
      p.root.contains(c.owner) || targets(c.regions).some((n) => p.root.contains(n));
    this.#byRoot.set(layer.root, layer);
    layer.parent = this.#last((p) => owns(p, layer));
    const child = this.layers.findIndex((c) => owns(layer, c));
    if (child < 0) this.layers.push(layer);
    else {
      for (const c of this.layers.slice(child))
        if (owns(layer, c) && c.parent === layer.parent) c.parent = layer;
      this.layers.splice(child, 0, layer);
    }
  }
  remove(layer: Layer, restore: boolean) {
    const idx = this.layers.indexOf(layer);
    if (idx < 0) return;
    const wasTop = restore && !this.layers.slice(idx + 1).some(this.#isLive);
    this.layers.splice(idx, 1);
    this.#byRoot.delete(layer.root);
    if (this.#press?.owner === layer.root) this.#press.owner = undefined;
    for (const c of this.layers) if (c.parent === layer) c.parent = layer.parent;
    if (!this.layers.length) {
      this.life.abort();
      delete this.doc[stackKey];
    }
    if (!wasTop) return;
    const scope = layer.read().scope;
    if (!scope || scope.restore === 'none') return;
    const triggers = scope.restore === 'trigger' ? (layer.regions.trigger?.() ?? []) : [];
    const opener =
      layer.previous && triggers.includes(layer.previous) ? layer.previous : triggers[0];
    if (focusEl(opener, scope.reason) || focusEl(layer.previous, scope.reason)) return;
    const parent = this.focusScope();
    if (parent?.read().scope?.trap) enter(parent);
  }
}

function projectPortal(
  root: HTMLElement,
  owner: HTMLElement,
  shown: boolean,
  portal: boolean,
  container?: string
) {
  const doc = owner.ownerDocument;
  const parent =
    shown && portal ? (container && doc.getElementById(container)) || doc.body || owner : owner;
  if (root.parentNode !== parent) parent.append(root);
  root.hidden = !shown;
}

export class OverlaySurface {
  #layer?: Layer;
  // Undefined starts a new opening. An adopted layer can have no opener (null).
  #adoptedFocus?: HTMLElement | null;
  #holder?: HTMLElement;
  #holderFromView = false;
  owner?: HTMLElement;
  #project?: () => void;
  #stop?: (restore: boolean) => void;
  #alignment?: WebTargetAlignment;
  #rawRead?: () => OverlayLayerInputs;
  #refresh?: () => void;
  #openOverride?: boolean;
  #openOverrideBase?: boolean;
  #scopeOverride?: Partial<OverlayScope>;
  #scopeActive = false;
  #scopeIntent?: boolean;
  #scopePending?: {
    reason?: OverlayScope['reason'];
    preventScroll?: boolean;
    entry?: 'configured' | 'manual';
  };

  target(owner: HTMLElement) {
    this.owner = owner;
    if (!this.#holder) {
      this.#holder = owner.ownerDocument.createElement('span');
      this.#holder.style.display = 'contents';
    }
    return this.#holder;
  }
  /** Wrap a native authored root without making its author-facing attributes the hide boundary. */
  wrapRoot(owner: HTMLElement, root: HTMLElement) {
    if (root.parentNode !== owner)
      throw new TypeError('The overlay root must belong to its declaring owner.');
    const holder = this.target(owner);
    owner.insertBefore(holder, root);
    holder.append(root);
  }
  /** A framework that owns the holder vnode delegates its movement, not its lifetime. */
  adoptHolder(owner: HTMLElement, holder: HTMLElement) {
    if (holder.parentNode !== owner || (this.#holder && this.#holder !== holder))
      throw new TypeError('The overlay holder must belong to its declaring owner.');
    this.owner = owner;
    this.#holder = holder;
    this.#holderFromView = true;
  }
  project() {
    this.#project?.();
  }
  close() {
    this.#adoptedFocus = undefined;
    this.#alignment?.clear();
    this.#scopeActive = false;
    this.#scopeIntent = undefined;
    this.#scopePending = undefined;
    this.#stop?.(true);
  }
  #currentOpen(): boolean {
    const raw = this.#rawRead?.().open;
    if (this.#openOverride !== undefined && raw !== this.#openOverrideBase) {
      this.#openOverride = undefined;
      this.#openOverrideBase = undefined;
    }
    return this.#openOverride ?? raw ?? false;
  }
  openOverlay(_reason?: string) {
    this.#openOverrideBase = this.#rawRead?.().open;
    this.#openOverride = true;
    this.#project?.();
    this.#refresh?.();
  }
  closeOverlay(_reason?: string) {
    this.#openOverrideBase = this.#rawRead?.().open;
    this.#openOverride = false;
    this.#project?.();
    this.#refresh?.();
  }
  toggleOverlay(_reason?: string) {
    const next = !this.#currentOpen();
    this.#openOverrideBase = this.#rawRead?.().open;
    this.#openOverride = next;
    this.#project?.();
    this.#refresh?.();
  }
  isOpen(fallback = false): boolean {
    if (this.#openOverride === undefined && !this.#rawRead) return fallback;
    return this.#currentOpen();
  }
  isScopeActive(): boolean {
    return this.#scopeActive;
  }
  activateScope(options?: {
    reason?: OverlayScope['reason'];
    preventScroll?: boolean;
    entry?: 'configured' | 'manual';
  }) {
    const wasActive = this.#scopeActive;
    this.#scopeActive = true;
    this.#scopeIntent = true;
    this.#scopePending = undefined;
    const layer = this.#layer;
    if (!layer) {
      this.#scopePending = options ? { ...options } : {};
      return;
    }
    const scope = layer.read().scope;
    const entry = options?.entry && options.entry !== 'configured' ? options.entry : scope?.entry;
    if (!wasActive && layer.read().scopeOnly) layer.previous = activeEl(layer.owner.ownerDocument);
    if (entry === 'manual') return;
    enterOpened(layer, entry === 'container', options?.reason ?? scope?.reason);
  }
  deactivateScope(options?: { reason?: OverlayScope['reason']; preventScroll?: boolean }) {
    const wasActive = this.#scopeActive;
    this.#scopeActive = false;
    this.#scopeIntent = false;
    this.#scopePending = undefined;
    const layer = this.#layer;
    if (!layer || !wasActive) return;
    const scope = layer.read().scope;
    if (!scope || scope.restore === 'none') return;
    const reason = options?.reason ?? scope.reason;
    const triggers = scope.restore === 'trigger' ? (layer.regions.trigger?.() ?? []) : [];
    const opener =
      layer.previous && triggers.includes(layer.previous) ? layer.previous : triggers[0];
    if (focusEl(opener, reason) || focusEl(layer.previous, reason)) return;
    const doc = layer.owner.ownerDocument as LayerDocument;
    const parent = doc[stackKey]?.focusScope();
    if (parent?.read().scope?.trap) enter(parent);
  }
  configureScope(patch: Partial<OverlayScope>) {
    this.#scopeOverride = { ...this.#scopeOverride, ...patch };
    this.#refresh?.();
  }
  focusScopeFirst() {
    const layer = this.#layer;
    if (layer)
      enter(layer, layer.read().scope?.entry === 'container', false, layer.read().scope?.reason);
  }
  focusScopeLast() {
    const layer = this.#layer;
    if (layer) enter(layer, false, true, layer.read().scope?.reason);
  }
  focusScopeNext() {
    this.#moveScopeFocus(1);
  }
  focusScopePrev() {
    this.#moveScopeFocus(-1);
  }
  focusScopeSelected() {
    const layer = this.#layer;
    if (!layer) return;
    const selected = layer.root.querySelector<HTMLElement>(
      '[aria-selected="true"],[data-selected="true"],[data-state="selected"]'
    );
    if (selected) focusEl(selected, layer.read().scope?.reason);
    else enter(layer, false, false, layer.read().scope?.reason);
  }
  #moveScopeFocus(delta: number) {
    const layer = this.#layer;
    if (!layer) return;
    const list = tabbable(layer.root);
    if (!list.length) return;
    const active = activeEl(layer.root.ownerDocument);
    const index = active ? list.indexOf(active) : -1;
    const moved = index >= 0 ? index + delta : delta > 0 ? 0 : list.length - 1;
    const scope = layer.read().scope;
    const nextIndex = scope?.loop
      ? ((moved % list.length) + list.length) % list.length
      : Math.max(0, Math.min(list.length - 1, moved));
    focusEl(list[nextIndex]!, scope?.reason);
  }
  attach(
    geometry: ViewGeometry,
    root: HTMLElement,
    owner: HTMLElement,
    signal: AbortSignal,
    rawRead: () => OverlayLayerInputs,
    regions: OverlayRegions,
    dismiss?: (reason: DismissReason) => void,
    report?: (sample: PositionSample) => void,
    alignment?: WebTargetAlignment,
    participant?: AlignmentOwner,
    onAlignment?: (status: TargetAlignmentStatus) => void,
    connectionEpoch?: () => number
  ) {
    this.#attach(
      geometry,
      root,
      owner,
      signal,
      rawRead,
      regions,
      dismiss,
      report,
      alignment,
      participant,
      onAlignment,
      connectionEpoch,
      false
    );
  }
  attachStandalone(
    geometry: ViewGeometry,
    root: HTMLElement,
    signal: AbortSignal,
    rawRead: () => OverlayLayerInputs
  ) {
    this.#attach(
      geometry,
      root,
      root,
      signal,
      rawRead,
      {},
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      true
    );
  }
  #attach(
    geometry: ViewGeometry,
    root: HTMLElement,
    owner: HTMLElement,
    signal: AbortSignal,
    rawRead: () => OverlayLayerInputs,
    regions: OverlayRegions,
    dismiss: ((reason: DismissReason) => void) | undefined,
    report: ((sample: PositionSample) => void) | undefined,
    alignment: WebTargetAlignment | undefined,
    participant: AlignmentOwner | undefined,
    onAlignment: ((status: TargetAlignmentStatus) => void) | undefined,
    connectionEpoch: (() => number) | undefined,
    standalone: boolean
  ) {
    if (signal.aborted) return;
    this.#rawRead = rawRead;
    const read = (): OverlayLayerInputs => {
      const inputs = rawRead();
      if (this.#openOverride !== undefined && inputs.open !== this.#openOverrideBase) {
        this.#openOverride = undefined;
        this.#openOverrideBase = undefined;
      }
      const open = this.#openOverride ?? inputs.open;
      const shown = this.#openOverride === undefined ? inputs.shown : open;
      const scope = this.#scopeOverride
        ? { ...inputs.scope, ...this.#scopeOverride }
        : inputs.scope;
      return {
        ...inputs,
        open,
        shown,
        ...(scope ? { scope } : {}),
        ...(this.#layer ? { scopeActive: this.#scopeActive } : {}),
      };
    };
    const holder = this.#holder;
    const holderFromView = this.#holderFromView;
    const moved = holder ?? root;
    this.#alignment = alignment;
    if (!standalone) portalOwners.set(root, owner);
    // portal 移走的节点保留通往声明位置的逻辑路径，尊重宿主已有的父链。
    const linked = moved as HTMLElement & Record<symbol, unknown>;
    let ownsLink = false;
    const unlink = () => {
      if (ownsLink && linked[logicalParent] === owner) delete linked[logicalParent];
      ownsLink = false;
    };
    this.#project = standalone
      ? () => {}
      : () => {
          const { open, shown, portal = true, container, retainClosedContent } = read();
          if (retainClosedContent) {
            if (!holder)
              throw new TypeError('Retained overlay content needs an owned portal holder.');
            holder.inert = !shown;
            if (shown) holder.removeAttribute('aria-hidden');
            else holder.setAttribute('aria-hidden', 'true');
            holder.style.setProperty(
              'display',
              shown ? 'contents' : 'none',
              shown ? '' : 'important'
            );
          }
          if (!open) this.close();
          if (!shown || !portal) unlink();
          else if (moved !== owner && !(logicalParent in linked)) {
            linked[logicalParent] = owner;
            ownsLink = true;
          }
          projectPortal(moved, owner, shown, portal, container);
          if (holder) root.hidden = !shown;
        };
    signal.addEventListener(
      'abort',
      () => {
        if (!standalone) {
          portalOwners.delete(root);
          unlink();
        }
        this.#project = undefined;
        this.#refresh = undefined;
        this.#rawRead = undefined;
        this.#openOverride = undefined;
        this.#openOverrideBase = undefined;
        this.#scopeOverride = undefined;
        this.#scopeActive = false;
        this.#scopeIntent = undefined;
        this.#scopePending = undefined;
        this.#adoptedFocus = undefined;
        if (!standalone) {
          if (holder && holderFromView) {
            // Return the still-owned vnode before its framework removes or rebinds it.
            if (holder.parentNode !== owner) owner.append(holder);
            this.#holder = undefined;
            this.#holderFromView = false;
          } else if (holder) holder.remove();
          else if (root.parentNode !== owner) owner.append(root);
        }
      },
      { once: true }
    );
    this.#project();
    let life: AbortController | undefined;
    let activeDoc: LayerDocument | undefined;
    let activeWin: Document['defaultView'] = null;
    let anchor: HTMLElement | undefined;
    let entering = false;
    let space: ReturnType<ReturnType<typeof createWebAvailableSpaceHost>['attach']> | undefined;
    let shownLayout: string | undefined;
    let observer: ResizeObserver | undefined;
    let scrollFrame: number | undefined;
    let scrollFrameWin: Document['defaultView'] = null;
    let last: PositionSample | undefined;
    let tabIndex: string | null = null;
    let styles: string[] = [];
    const styleNames = ['position', 'left', 'top'];
    const cancelScrollFrame = () => {
      if (scrollFrame === undefined) return;
      const frameId = scrollFrame;
      const frameWin = scrollFrameWin;
      scrollFrame = undefined;
      scrollFrameWin = null;
      if (frameWin && typeof frameWin.cancelAnimationFrame === 'function')
        frameWin.cancelAnimationFrame(frameId);
      else if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(frameId);
    };
    const scheduleScrollUpdate = () => {
      if (scrollFrame !== undefined || !life || life.signal.aborted || signal.aborted) return;
      const frameWin = activeWin;
      const raf =
        frameWin && typeof frameWin.requestAnimationFrame === 'function'
          ? (cb: FrameRequestCallback) => frameWin.requestAnimationFrame(cb)
          : typeof requestAnimationFrame === 'function'
            ? requestAnimationFrame
            : undefined;
      if (!raf) {
        update();
        return;
      }
      const currentLife = life;
      let fired = false;
      const frameId = raf(() => {
        fired = true;
        if (scrollFrame === frameId) {
          scrollFrame = undefined;
          scrollFrameWin = null;
        }
        if (currentLife.signal.aborted || signal.aborted) return;
        update();
      });
      if (!fired && !currentLife.signal.aborted && !signal.aborted) {
        scrollFrame = frameId;
        scrollFrameWin = frameWin;
      }
    };
    let acquiringLayer = false;
    let refreshAfterAcquisition = false;
    const update = () => {
      if (acquiringLayer) {
        refreshAfterAcquisition = true;
        return;
      }
      const frame = geometry.current();
      if (!frame || signal.aborted) return;
      const inputs = read();
      if (!inputs.open) {
        this.close();
        return;
      }
      const doc: LayerDocument = root.ownerDocument;
      const win = doc.defaultView;
      if (activeDoc !== doc) focusBindings.get(root)?.();
      // Retire the old document even when the destination cannot be measured yet.
      if (life && (activeDoc !== doc || activeWin !== win)) {
        this.#adoptedFocus = this.#layer?.previous ?? null;
        this.#stop?.(false);
        if (signal.aborted) return;
      }
      alignment?.refresh();
      if (!frame.measurable || !owner.isConnected) return;
      // Supersede any queued scroll frame because position is measured synchronously below.
      cancelScrollFrame();
      if (!life) {
        life = new AbortController();
        activeDoc = doc;
        activeWin = win;
        const stack = (doc[stackKey] ??= new LayerStack(doc));
        const layer: Layer = {
          root,
          owner,
          regions,
          alignment,
          read,
          dismiss,
          previous: this.#adoptedFocus === undefined ? activeEl(doc) : this.#adoptedFocus,
        };
        this.#layer = layer;
        this.#scopeActive =
          this.#scopeIntent !== undefined
            ? this.#scopeIntent
            : inputs.scopeActive !== undefined
              ? inputs.scopeActive
              : Boolean(inputs.scope);
        entering = this.#adoptedFocus === undefined;
        this.#adoptedFocus = undefined;
        tabIndex = root.getAttribute('tabindex');
        styles = styleNames.map((k) => root.style.getPropertyValue(k));
        const modal = inputs.modal ? createWebOverlayModal(doc) : undefined;
        let releaseLayer: (() => void) | undefined;
        let revoked = false;
        let restoreOnRetirement = false;
        const retire = (restore: boolean) => {
          this.#stop = this.#layer = undefined;
          space?.dispose();
          space = undefined;
          releaseLayer?.();
          modal?.unlock();
          alignment?.clear();
          cancelScrollFrame();
          life!.abort();
          life = undefined;
          activeDoc = undefined;
          activeWin = null;
          observer?.disconnect();
          observer = anchor = last = undefined;
          if (inputs.scope && tabIndex === null) root.removeAttribute('tabindex');
          if (inputs.position) styleNames.forEach((k, i) => root.style.setProperty(k, styles[i]!));
          stack.remove(layer, restore);
        };
        // Resource acquisition changes the real DOM and can synchronously run
        // authored/custom-element callbacks. Install the retirement intent now,
        // and finish releasing this layer before any successor acquires resources.
        this.#stop = (restore) => {
          if (acquiringLayer) {
            if (!revoked) restoreOnRetirement = restore;
            revoked = true;
          } else retire(restore);
        };
        const current = () =>
          !revoked &&
          !signal.aborted &&
          root.ownerDocument === doc &&
          owner.isConnected &&
          geometry.current() === frame &&
          read().open;
        const acquire = () => {
          stack.add(layer);
          if (!current()) return false;
          if (inputs.scope && tabIndex === null) root.tabIndex = -1;
          if (!current()) return false;
          if (inputs.position) {
            const viewObserver = win?.ResizeObserver;
            const Observer =
              typeof viewObserver === 'function'
                ? viewObserver
                : typeof ResizeObserver === 'function'
                  ? ResizeObserver
                  : undefined;
            if (Observer) observer = new Observer(update);
            win?.addEventListener('resize', update, { signal: life!.signal });
            // Coalesce high-frequency capture-phase scroll events to at most one layout pass per frame.
            doc.addEventListener('scroll', scheduleScrollUpdate, {
              capture: true,
              signal: life!.signal,
            });
          }
          if (!current()) return false;
          if (inputs.layerRole)
            releaseLayer = (stack.scheduler ??= createZIndexOverlayLayerScheduler()).attach(root, {
              role: inputs.layerRole,
              offset: 0,
              modal: inputs.modal ?? false,
              portal: inputs.portal ?? true,
            });
          if (!current()) return false;
          modal?.lock();
          if (!current()) return false;
          shownLayout = JSON.stringify(inputs.availableLayout);
          space = inputs.availableSpace
            ? createWebAvailableSpaceHost().attach({
                target: root,
                boundary: 'root-content',
                viewEpoch: frame.generation,
                layout: inputs.availableLayout && readAvailableLayout(inputs.availableLayout),
              })
            : undefined;
          return current();
        };
        acquiringLayer = true;
        let completed = false;
        let refresh = false;
        try {
          runAllSteps([
            () => {
              completed = acquire();
            },
            () => {
              if (!completed) retire(restoreOnRetirement);
            },
          ]);
        } finally {
          acquiringLayer = false;
          refresh = refreshAfterAcquisition;
          refreshAfterAcquisition = false;
        }
        if (refresh) {
          update();
          return;
        }
        if (!completed) return;
      }
      const layout = inputs.availableLayout && JSON.stringify(inputs.availableLayout);
      if (layout !== shownLayout && inputs.availableLayout) {
        shownLayout = layout;
        space?.updateLayout?.(readAvailableLayout(inputs.availableLayout));
      }
      if (alignment?.active) {
        last = undefined;
      } else if (inputs.position) {
        const target = regions.anchor?.()[0] ?? regions.trigger?.()[0];
        if (anchor !== target) {
          if (anchor) observer?.unobserve(anchor);
          if (target) observer?.observe(target);
          anchor = target;
        }
        const sample = measurePosition(frame, anchor, inputs.position);
        if (
          sample &&
          (!last ||
            (Object.keys(sample) as (keyof PositionSample)[]).some((k) => sample[k] !== last![k]))
        ) {
          last = Object.freeze(sample);
          report?.(last);
        }
      }
      if (entering && this.#layer && geometry.current() === frame && read().open) {
        entering = false;
        const pending = this.#scopePending;
        this.#scopePending = undefined;
        const scope = inputs.scope;
        const entry = pending
          ? pending.entry === 'manual'
            ? 'manual'
            : pending.entry === 'configured' || pending.entry === undefined
              ? scope?.entry
              : pending.entry
          : scope?.entry;
        if (
          this.#scopeActive &&
          scope &&
          entry !== 'manual' &&
          doc[stackKey]?.focusScope() === this.#layer
        )
          enterOpened(this.#layer, entry === 'container', pending?.reason ?? scope.reason);
      }
    };
    this.#refresh = update;
    if (alignment && participant && onAlignment)
      alignment.attach(
        root,
        participant,
        signal,
        () => read().open,
        update,
        onAlignment,
        connectionEpoch
      );
    geometry.listen(signal, update);
    signal.addEventListener('abort', () => this.#stop?.(false), { once: true });
  }
}
