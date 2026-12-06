import type { DismissReason, PositionSample } from '../../prelude/authoring.d.ts';
import { ContextRequestEvent } from './elements.ts';
import { focusElement } from './traits.ts';
import { measurePosition, type PositionOptions } from './overlay-position.ts';
import type { ViewGeometry } from './view-geometry.ts';

interface Scope {
  entry?: 'first' | 'container' | 'manual';
  trap?: boolean;
  loop?: boolean;
  restore?: 'trigger' | 'previous' | 'none';
}
interface LayerInputs {
  open: boolean;
  shown: boolean;
  portal?: boolean;
  container?: string;
  scope?: Scope;
  boundary?: {
    closeOnEscape?: boolean;
    closeOnOutsidePress?: boolean;
    closeOnFocusOutside?: boolean;
  };
  position?: PositionOptions;
}
interface Regions {
  trigger?: () => readonly HTMLElement[];
  anchor?: () => readonly HTMLElement[];
}
interface Layer {
  root: HTMLElement;
  owner: HTMLElement;
  regions: Regions;
  read: () => LayerInputs;
  dismiss?: (reason: DismissReason) => void;
  previous: HTMLElement | null;
  parent?: Layer;
}

const stackKey = Symbol.for('@proto.ui/compiler/overlay-stack');
type LayerDocument = Document & { [stackKey]?: LayerStack };
const targets = (layer: Layer) => [
  ...(layer.regions.trigger?.() ?? []),
  ...(layer.regions.anchor?.() ?? []),
];
const inside = (root: Node, target: EventTarget | null) =>
  target instanceof Node && root.contains(target);
function tabbable(root: HTMLElement) {
  const elements = Array.from(
    root.querySelectorAll<HTMLElement>(
      'button,input,select,textarea,a[href],area[href],iframe,summary,[contenteditable],[tabindex]'
    )
  );
  return elements
    .filter(
      (e) =>
        e.tabIndex >= 0 &&
        !e.matches(':disabled,[aria-disabled="true"],input[type="hidden"]') &&
        !e.closest('[inert],[hidden]') &&
        e.getClientRects().length &&
        getComputedStyle(e).visibility === 'visible'
    )
    .sort((a, b) => (a.tabIndex || Infinity) - (b.tabIndex || Infinity));
}
function enter(layer: Layer, container = false, last = false) {
  const elements = container ? [] : tabbable(layer.root);
  return focusElement((last ? elements.at(-1) : elements[0]) ?? layer.root, {
    preventScroll: true,
  });
}

/** A document owns exactly one arbitration listener per input while it has live layers. */
class LayerStack {
  readonly layers: Layer[] = [];
  readonly life = new AbortController();
  readonly doc: LayerDocument;
  constructor(doc: LayerDocument) {
    this.doc = doc;
    const listen = { capture: true, signal: this.life.signal };
    doc.addEventListener(
      'keydown',
      (e) => {
        this.#press = undefined;
        const top = this.top();
        if (!top || e.isComposing) return;
        if (e.key === 'Escape' && top.read().boundary?.closeOnEscape && top.dismiss) {
          e.preventDefault();
          top.dismiss('escape');
          return;
        }
        const scope = this.focusScope();
        const policy = scope?.read().scope;
        if (e.key !== 'Tab' || !scope || (!policy?.trap && !policy?.loop)) return;
        const list = tabbable(scope.root);
        const index = list.indexOf(doc.activeElement as HTMLElement);
        if (index < 0 && !policy.trap && !scope.root.contains(doc.activeElement)) return;
        if (index < 0 || (e.shiftKey ? index === 0 : index === list.length - 1)) {
          e.preventDefault();
          if (policy.loop || index < 0) enter(scope, false, e.shiftKey);
        }
      },
      listen
    );
    doc.addEventListener(
      'pointerdown',
      (e) => {
        const top = this.top();
        // Reserve this press and its default focus move for the same layer until release.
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
    const endPress = () => {
      this.#press = undefined;
    };
    doc.addEventListener('pointerup', endPress, listen);
    doc.addEventListener('pointercancel', endPress, listen);
    doc.defaultView?.addEventListener('blur', endPress, { signal: this.life.signal });
    doc.addEventListener(
      'focusin',
      (e) => {
        const top = this.top();
        if (!top || e.target !== doc.activeElement) return;
        const path = e.composedPath();
        const press = this.#press;
        if (
          (!press || (press.owner === top.root && !press.dismissed)) &&
          !this.contains(top, path) &&
          top.read().boundary?.closeOnFocusOutside
        )
          top.dismiss?.('focus.outside');
        const scope = this.focusScope();
        if (scope?.read().scope?.trap && !this.contains(scope, path, false)) enter(scope);
      },
      listen
    );
  }
  #press?: { owner?: HTMLElement; dismissed: boolean };
  top() {
    return [...this.layers]
      .reverse()
      .find((layer) => layer.owner.isConnected && layer.root.isConnected && layer.read().open);
  }
  focusScope() {
    return [...this.layers]
      .reverse()
      .find(
        (layer) =>
          layer.owner.isConnected &&
          layer.root.isConnected &&
          layer.read().open &&
          layer.read().scope
      );
  }
  contains(layer: Layer, path: EventTarget[], regions = true) {
    for (const item of this.layers) {
      let current: Layer | undefined = item;
      while (current && current !== layer) current = current.parent;
      if (
        current &&
        (path.some((node) => inside(item.root, node)) ||
          (regions && targets(item).some((region) => path.some((node) => inside(region, node)))))
      )
        return true;
    }
    return false;
  }
  add(layer: Layer) {
    layer.parent = [...this.layers]
      .reverse()
      .find((p) => p.root.contains(layer.owner) || targets(layer).some((n) => p.root.contains(n)));
    // Child mounts may commit before their parent on the initial render.
    const child = this.layers.findIndex((c) => layer.root.contains(c.owner));
    if (child < 0) this.layers.push(layer);
    else {
      for (const c of this.layers.slice(child))
        if (layer.root.contains(c.owner) && !c.parent) c.parent = layer;
      this.layers.splice(child, 0, layer);
    }
  }
  remove(layer: Layer, restore: boolean) {
    const index = this.layers.indexOf(layer);
    const wasTop =
      restore &&
      !this.layers
        .slice(index + 1)
        .some((l) => l.owner.isConnected && l.root.isConnected && l.read().open);
    this.layers.splice(index, 1);
    if (this.#press?.owner === layer.root) this.#press.owner = undefined;
    for (const child of this.layers) if (child.parent === layer) child.parent = layer.parent;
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
    if (
      focusElement(opener, { preventScroll: true }) ||
      focusElement(layer.previous, { preventScroll: true })
    )
      return;
    const parent = this.focusScope();
    if (parent?.read().scope?.trap) enter(parent);
  }
}

/** Keep the logical owner in place while the framework owns the surface and its descendants. */
function portalDestination(doc: Document, container?: string) {
  return (container && doc.getElementById(container)) || doc.body;
}
function projectPortal(
  root: HTMLElement,
  owner: HTMLElement,
  shown: boolean,
  portal: boolean,
  container?: string
) {
  const parent = shown && portal ? portalDestination(owner.ownerDocument, container) : owner;
  if (root.parentNode !== parent) parent.append(root);
  root.hidden = !shown;
}
export function bridgePortal(root: HTMLElement, owner: HTMLElement, signal: AbortSignal) {
  root.addEventListener(
    'context-request',
    (event) => {
      if (root.parentNode === owner) return;
      const request = event as ContextRequestEvent<unknown>;
      event.stopPropagation();
      owner.dispatchEvent(
        new ContextRequestEvent(request.context, request.contextTarget, request.callback)
      );
    },
    { signal }
  );
}

export class OverlaySurface {
  #layer?: Layer;
  #holder?: HTMLElement;
  owner?: HTMLElement;
  #project?: () => void;
  target(owner: HTMLElement) {
    this.owner = owner;
    if (!this.#holder) {
      this.#holder = owner.ownerDocument.createElement('span');
      this.#holder.style.display = 'contents';
    }
    return this.#holder;
  }
  project() {
    this.#project?.();
  }
  #stop?: (restore: boolean) => void;
  /** Logical close can precede the physical portal's ref cleanup. Owner disposal never restores focus. */
  close() {
    this.#stop?.(true);
  }
  attach(
    geometry: ViewGeometry,
    root: HTMLElement,
    owner: HTMLElement,
    signal: AbortSignal,
    read: () => LayerInputs,
    regions: Regions,
    dismiss?: (reason: DismissReason) => void,
    report?: (sample: PositionSample) => void
  ) {
    const holder = this.#holder;
    const moved = holder ?? root;
    this.#project = () => {
      const { open, shown, portal = true, container } = read();
      if (!open) this.close();
      projectPortal(moved, owner, shown, portal, container);
      if (holder) root.hidden = !shown;
    };
    signal.addEventListener(
      'abort',
      () => {
        this.#project = undefined;
        if (holder) holder.remove();
        else if (root.parentNode !== owner) owner.append(root);
      },
      { once: true }
    );
    const doc: LayerDocument = root.ownerDocument;
    const win = doc.defaultView!;
    let life: AbortController | undefined;
    let anchor: HTMLElement | undefined;
    let entering = false;
    let observer: ResizeObserver | undefined;
    let last: PositionSample | undefined;
    let tabIndex: string | null = null;
    let styles: string[] = [];
    const styleNames = ['position', 'left', 'top'];
    const update = () => {
      const frame = geometry.current();
      if (!frame || signal.aborted) return;
      const inputs = read();
      if (!inputs.open) {
        this.close();
        return;
      }
      if (!frame.measurable || !owner.isConnected) return;
      if (!life) {
        life = new AbortController();
        const stack = (doc[stackKey] ??= new LayerStack(doc));
        const layer: Layer = {
          root,
          owner,
          regions,
          read,
          dismiss,
          previous: doc.activeElement instanceof HTMLElement ? doc.activeElement : null,
        };
        this.#layer = layer;
        stack.add(layer);
        entering = true;
        tabIndex = root.getAttribute('tabindex');
        styles = styleNames.map((k) => root.style.getPropertyValue(k));
        if (inputs.scope && tabIndex === null) root.tabIndex = -1;
        if (inputs.position) {
          observer = new ResizeObserver(update);
          win.addEventListener('resize', update, { signal: life.signal });
          doc.addEventListener('scroll', update, { capture: true, signal: life.signal });
        }
        this.#stop = (restore) => {
          this.#stop = undefined;
          this.#layer = undefined;
          life!.abort();
          life = undefined;
          observer?.disconnect();
          observer = undefined;
          anchor = undefined;
          last = undefined;
          if (inputs.scope && tabIndex === null) root.removeAttribute('tabindex');
          if (inputs.position) styleNames.forEach((k, i) => root.style.setProperty(k, styles[i]!));
          stack.remove(layer, restore);
        };
      }
      if (inputs.position) {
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
        if (
          inputs.scope &&
          inputs.scope.entry !== 'manual' &&
          doc[stackKey]?.focusScope() === this.#layer
        )
          enter(this.#layer, inputs.scope.entry === 'container');
      }
    };
    geometry.listen(signal, update);
    signal.addEventListener('abort', () => this.#stop?.(false), { once: true });
  }
}
