import { acquireAnatomyControlLabelPair } from './anatomy-pair';
import { runAllSteps } from '@proto.ui/core/internal';
import {
  createA11ySemanticObjectRef,
  validateInstanceAssociations,
  type ControlLabelRef,
  type InstanceAssociations,
} from '@proto.ui/core';
import { createWebA11yProjector } from '@proto.ui/module-a11y/web';
import type { ControlLabelHost } from './caps';
import { bindControlLabel, type ControlLabelBinding } from './registry';

// Native interactive content plus authored editing/focus intent. Conditional
// media stay passive without controls; readonly/disabled controls still own
// their input and must not activate an unrelated associated target.
const INTERACTIVE =
  'a[href],area[href],button,input:not([type="hidden" i]),textarea,select,summary,details,embed,iframe,label,audio[controls],video[controls],img[usemap],img[controls],[contenteditable]:not([contenteditable="false"]),[tabindex]:not([tabindex="-1"])';
// ARIA's widget category also contains passive progressbar and tabpanel roles.
// Only input/action/selection widgets belong here; an ordinary meter, separator
// or content container is not turned into an interaction boundary by its role.
const INTERACTIVE_ROLES = new Set([
  'button',
  'checkbox',
  'combobox',
  'grid',
  'gridcell',
  'link',
  'listbox',
  'menu',
  'menubar',
  'menuitem',
  'menuitemcheckbox',
  'menuitemradio',
  'option',
  'radio',
  'radiogroup',
  'scrollbar',
  'searchbox',
  'slider',
  'spinbutton',
  'switch',
  'tab',
  'tablist',
  'textbox',
  'tree',
  'treegrid',
  'treeitem',
]);
function isInteractive(element: Element): boolean {
  return (
    element.matches(INTERACTIVE) ||
    (element
      .getAttribute('role')
      ?.split(/\s+/)
      .some((role) => INTERACTIVE_ROLES.has(role)) ??
      false)
  );
}
type ScopeMember = { anchor: Node; notify(): void };
type ScopeObserver = { observer: MutationObserver; members: Set<ScopeMember> };
const observers = new WeakMap<Node, ScopeObserver>();

/** One observer per actual tree scope; no document-wide scan per participant. */
function observeScope(scope: Node, anchor: Node, notify: () => void): () => void {
  const document = scope.nodeType === 9 ? (scope as Document) : scope.ownerDocument;
  const Observer = document?.defaultView?.MutationObserver;
  if (!Observer) return () => {};
  let entry = observers.get(scope);
  if (!entry) {
    const members = new Set<ScopeMember>();
    const observer = new Observer((mutations) => {
      const attributes = new Set<Node>();
      const subtrees = new Set<Node>();
      for (const mutation of mutations) {
        if (mutation.type === 'attributes') attributes.add(mutation.target);
        else {
          for (const node of mutation.addedNodes) subtrees.add(node);
          for (const node of mutation.removedNodes) subtrees.add(node);
        }
      }
      for (const member of [...members]) {
        if (!members.has(member)) continue;
        let affected = attributes.has(member.anchor);
        // A preceding notification may move this anchor before its turn.
        // Walk the live DOM ancestry without crossing ShadowRoot boundaries.
        if (subtrees.size) {
          for (let node: Node | null = member.anchor; node && !affected; node = node.parentNode)
            affected = subtrees.has(node);
        }
        if (affected) member.notify();
      }
    });
    observer.observe(scope, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['aria-label', 'aria-labelledby'],
    });
    entry = { observer, members };
    observers.set(scope, entry);
  }
  const ownEntry = entry;
  const member = { anchor, notify };
  ownEntry.members.add(member);
  return () => {
    ownEntry.members.delete(member);
    if (!ownEntry.members.size) {
      ownEntry.observer.disconnect();
      if (observers.get(scope) === ownEntry) observers.delete(scope);
    }
  };
}

type DetachedMember = { element: HTMLElement; notify(): void };
type DetachedTracker = { members: Set<DetachedMember>; frame: number | null };
const detachedTrackers = new WeakMap<Window, DetachedTracker>();

/** Only live, previously connected views enter this shared discovery loop.
 * An unknown (including closed) ShadowRoot cannot be observed in advance. */
function observeDetached(element: HTMLElement, notify: () => void): () => void {
  const window = element.ownerDocument.defaultView;
  if (!window?.requestAnimationFrame) return () => {};
  let entry = detachedTrackers.get(window);
  if (!entry) {
    entry = { members: new Set(), frame: null };
    detachedTrackers.set(window, entry);
  }
  const ownEntry = entry;
  const member = { element, notify };
  const retire = () => {
    if (ownEntry.frame !== null) window.cancelAnimationFrame(ownEntry.frame);
    ownEntry.frame = null;
    if (detachedTrackers.get(window) === ownEntry) detachedTrackers.delete(window);
  };
  const schedule = () => {
    if (
      detachedTrackers.get(window) !== ownEntry ||
      ownEntry.frame !== null ||
      !ownEntry.members.size
    )
      return;
    ownEntry.frame = window.requestAnimationFrame(() => {
      if (detachedTrackers.get(window) !== ownEntry) return;
      ownEntry.frame = null;
      try {
        for (const current of [...ownEntry.members]) {
          if (!ownEntry.members.has(current) || !current.element.isConnected) continue;
          ownEntry.members.delete(current);
          current.notify();
        }
      } finally {
        // Notification may dispose this tracker and install a successor.
        if (!ownEntry.members.size) retire();
        else schedule();
      }
    });
  };
  ownEntry.members.add(member);
  schedule();
  return () => {
    ownEntry.members.delete(member);
    if (!ownEntry.members.size) retire();
  };
}

/** A trusted non-pointer activation can be supplied by accessibility tooling.
 * This classifier is not evidence that a particular assistive technology was run. */
export function isTrustedNonPointerLabelActivation(facts: {
  trusted: boolean;
  detail: number;
  pointerId?: number;
  pointerType?: string;
}): boolean {
  return (
    facts.trusted &&
    (facts.pointerId === undefined
      ? facts.detail === 0
      : facts.pointerId === -1 && facts.pointerType === '')
  );
}

/** Host-only intent. Never looks up a target or dispatches a synthetic target click. */
export function createWebControlLabelHost(
  getTarget: () => HTMLElement | null,
  subscribeTargetChange?: (listener: () => void) => () => void
): ControlLabelHost {
  // One document-wide click sequence number lets a gesture receipt verify that
  // the click it is lent to is the first click after its release, without
  // wall-clock expiry: a touch tap's synthesized click can legally land in a
  // later task, while a synthetic click after an intercepted native one must
  // stay rejected.
  const clickCounts = new WeakMap<Document, { count: number; last: MouseEvent | null }>();
  const documentClicks = (document: Document) => {
    let entry = clickCounts.get(document);
    if (!entry) clickCounts.set(document, (entry = { count: 0, last: null }));
    return entry;
  };
  let clicks = 0;
  return {
    attach({ kind, activation, onActivate, onViewChange }) {
      let actionable = kind === 'label' && activation;
      let disposed = false;
      let target: HTMLElement | null = null;
      let eventDocument: Document | null = null;
      let observedChain: readonly Node[] = [];
      let scopeOffs: Array<() => void> = [];
      let lastConnected: HTMLElement | null = null;
      let detachedOff: (() => void) | null = null;
      let cleanListeners = () => {};
      type PointerReceipt = {
        id: number;
        x: number;
        y: number;
        root: Node;
        down: PointerEvent;
        up: PointerEvent | null;
        released: boolean;
        clicksAtRelease: number;
      };
      let pending: PointerReceipt | null = null;
      let capturedClick: {
        event: MouseEvent;
        clicksBefore: number;
        gesture: PointerReceipt | null;
        cancel(): void;
      } | null = null;
      const clearInteraction = () => {
        pending = null;
        capturedClick?.cancel();
        capturedClick = null;
      };
      const stopListeners = () => {
        const fn = cleanListeners;
        cleanListeners = () => {};
        fn();
      };
      const view = () => {
        const current = getTarget();
        return !disposed && current?.isConnected
          ? { identity: current, scope: current.getRootNode() }
          : null;
      };
      const observeCurrentScopes = (element: HTMLElement | null) => {
        if (element && !element.isConnected && element === lastConnected) {
          // Keep the previous observers for same-scope reinsertion, plus one
          // shared Window frame for movement into an otherwise unknown scope.
          detachedOff ??= observeDetached(element, sync);
          return;
        }
        const off = detachedOff;
        detachedOff = null;
        off?.();
        lastConnected = element?.isConnected ? element : null;
        const chain: Node[] = [];
        const anchors: Node[] = [];
        let anchor: Node | null = element;
        while (anchor) {
          const scope = anchor.getRootNode();
          chain.push(scope);
          anchors.push(anchor);
          anchor = 'host' in scope ? (scope as ShadowRoot).host : null;
        }
        if (
          chain.length === observedChain.length &&
          chain.every((scope, i) => scope === observedChain[i]) &&
          element === target
        )
          return;
        for (const off of scopeOffs) off();
        scopeOffs = [];
        observedChain = chain;
        chain.forEach((scope, i) => scopeOffs.push(observeScope(scope, anchors[i]!, sync)));
      };
      const sync = () => {
        if (disposed) return;
        const next = getTarget();
        if (next === target && (next?.ownerDocument ?? null) === eventDocument) {
          observeCurrentScopes(next);
          onViewChange();
          return;
        }
        stopListeners();
        clearInteraction();
        // Observe before replacing target so same-scope physical replacements
        // do not accidentally retain the previous anchor subscription.
        observeCurrentScopes(next);
        target = next;
        eventDocument = next?.ownerDocument ?? null;
        if (next) {
          const document = next.ownerDocument;
          const eligible = (event: Event) => {
            for (const node of event.composedPath()) {
              if (node === next) return true;
              if (
                node &&
                typeof node === 'object' &&
                (node as Node).nodeType === 1 &&
                isInteractive(node as Element)
              )
                return false;
            }
            return false;
          };
          const primaryEvent = (event: MouseEvent) =>
            actionable &&
            event.button === 0 &&
            !event.altKey &&
            !event.ctrlKey &&
            !event.metaKey &&
            !event.shiftKey &&
            eligible(event);
          const down = (event: PointerEvent) => {
            clearInteraction();
            if (event.defaultPrevented || !primaryEvent(event)) return;
            pending = {
              id: event.pointerId,
              x: event.clientX,
              y: event.clientY,
              root: next.getRootNode(),
              down: event,
              up: null,
              released: false,
              clicksAtRelease: 0,
            };
          };
          const countClick = (event: MouseEvent) => {
            const entry = documentClicks(document);
            if (entry.last === event) return;
            entry.last = event;
            entry.count += 1;
          };
          const move = (event: PointerEvent) => {
            if (
              pending &&
              event.pointerId === pending.id &&
              Math.hypot(event.clientX - pending.x, event.clientY - pending.y) > 6
            )
              pending = null;
          };
          const cancel = clearInteraction;
          const up = (event: PointerEvent) => {
            if (!pending || pending.id !== event.pointerId) return;
            move(event);
            if (pending) {
              pending.up = event;
              pending.released = eligible(event);
              pending.clicksAtRelease = documentClicks(document).count;
            }
          };
          const captureClick = (event: MouseEvent) => {
            countClick(event);
            const receipt = {
              event,
              clicksBefore: documentClicks(document).count,
              gesture: pending,
              cancel: () => {},
            };
            clearInteraction();
            capturedClick = receipt;
            // Use a task checkpoint: native listener boundaries may drain
            // microtasks before this event reaches its bubble listener.
            const timer = setTimeout(() => {
              if (capturedClick === receipt) capturedClick = null;
            }, 0);
            receipt.cancel = () => clearTimeout(timer);
          };
          const click = (event: MouseEvent) => {
            const receipt = capturedClick?.event === event ? capturedClick : null;
            const gesture = receipt?.gesture;
            if (receipt) {
              capturedClick?.cancel();
              capturedClick = null;
            }
            if (!primaryEvent(event)) return;
            const nonPointer = isTrustedNonPointerLabelActivation({
              trusted: event.isTrusted,
              detail: event.detail,
              ...('pointerId' in event
                ? {
                    pointerId: (event as PointerEvent).pointerId,
                    pointerType: (event as PointerEvent).pointerType,
                  }
                : {}),
            });
            const pointer =
              receipt !== null &&
              gesture != null &&
              gesture.released &&
              event.isTrusted === gesture.down.isTrusted &&
              event.isTrusted === gesture.up?.isTrusted &&
              receipt.clicksBefore - gesture.clicksAtRelease === 1;
            if (!pointer && !nonPointer) return;
            const root = next.getRootNode();
            // Preserve the originating user-activation turn for native editor
            // focus. This custom host intent is committed synchronously; only
            // cancellation observed before this listener can veto it. A later
            // listener cannot retroactively roll back the target operation.
            if (
              disposed ||
              target !== next ||
              getTarget() !== next ||
              !next.isConnected ||
              event.defaultPrevented
            )
              return;
            if (gesture && gesture.root !== root) return;
            onActivate(pointer ? 'pointer' : 'accessibility');
          };
          if (kind === 'label') {
            const toggle = (m: 'addEventListener' | 'removeEventListener') => {
              next[m]('pointerdown', down as EventListener);
              next[m]('pointerup', up as EventListener, true);
              document[m]('pointermove', move as EventListener, true);
              document[m]('pointerup', up as EventListener, true);
              document[m]('pointercancel', cancel as EventListener, true);
              document[m]('click', countClick as EventListener, true);
              next[m]('click', captureClick as EventListener, true);
              next[m]('click', click as EventListener);
            };
            toggle('addEventListener');
            cleanListeners = () => toggle('removeEventListener');
          }
        }
        onViewChange();
      };
      const off = subscribeTargetChange?.(sync);
      const dispose = () => {
        if (disposed) return;
        disposed = true;
        const stopDetached = detachedOff;
        detachedOff = null;
        const stops = scopeOffs;
        scopeOffs = [];
        observedChain = [];
        lastConnected = null;
        target = null;
        runAllSteps([
          () => clearInteraction(),
          () => stopListeners(),
          () => stopDetached?.(),
          ...stops,
          () => off?.(),
        ]);
      };
      try {
        sync();
      } catch (error) {
        try {
          dispose();
        } catch {
          /* Preserve the initiating sync failure after attempting every cleanup. */
        }
        throw error;
      }
      return {
        view,
        setActivation(enabled) {
          if (disposed) return;
          actionable = kind === 'label' && enabled;
          if (!actionable) clearInteraction();
        },
        dispose,
      };
    },
  };
}

export interface WebControlLabelRoute {
  readonly surface: HTMLElement | null;
  subscribe(change: () => void, signal: AbortSignal): void;
}

export function createWebControlLabelParticipant() {
  let ref: ControlLabelRef | null = null;
  let connect: ((ref: ControlLabelRef) => () => void) | undefined;
  let release: (() => void) | undefined;
  let detach: (() => void) | undefined;
  let currentOptions: { naming: boolean; activation: boolean } = {
    naming: false,
    activation: false,
  };
  let synced = false;
  let activeHost: { setActivation(enabled: boolean): void } | undefined;
  let activeBinding: ControlLabelBinding | undefined;
  const owner = {};
  const semanticRef = createA11ySemanticObjectRef();
  const replace = () => {
    const prev = release;
    release = undefined;
    prev?.();
    if (ref && connect) release = connect(ref);
  };
  return {
    update(input?: InstanceAssociations) {
      const next = validateInstanceAssociations(input).controlLabel ?? null;
      if (ref === next) return;
      ref = next;
      replace();
    },
    sync(next: { naming: boolean; activation: boolean }) {
      const changed =
        !synced ||
        currentOptions.naming !== next.naming ||
        currentOptions.activation !== next.activation;
      synced = true;
      if (!changed) return;
      currentOptions = { naming: next.naming, activation: next.activation };
      activeHost?.setActivation(currentOptions.activation);
      activeBinding?.refresh();
    },
    attach(
      member: HTMLElement,
      signal: AbortSignal,
      options: { naming: boolean; activation: boolean },
      activate?: (current: () => boolean, source: 'pointer' | 'accessibility') => void,
      route?: WebControlLabelRoute
    ) {
      if (!synced) currentOptions = { naming: options.naming, activation: options.activation };
      const kind = activate ? 'target' : 'label';
      function bind(root: HTMLElement, labelRef: ControlLabelRef) {
        let binding: ControlLabelBinding | undefined;
        const host = createWebControlLabelHost(() => root).attach({
          kind,
          activation: currentOptions.activation,
          onActivate: (source) => binding?.requestActivation(source),
          onViewChange: () => binding?.refresh(),
        });
        activeHost = host;
        const project = createWebA11yProjector(root);
        const subject = { objectRef: semanticRef, states: {}, actions: {}, relations: {} };
        project(subject);
        try {
          binding = bindControlLabel({
            owner,
            ref: labelRef,
            kind,
            semanticRef,
            view: host.view,
            options: () => currentOptions,
            activate: (current, source) => {
              if (current()) activate?.(current, source);
            },
            name(label, view) {
              if (project.hasAuthoredName?.()) return null;
              const lease = project.acquireControlLabelSource?.(label, view);
              if (!lease) return null;
              try {
                project({ ...subject, relations: { labelledBy: [lease.objectRef] } });
              } catch (error) {
                lease.dispose();
                throw error;
              }
              return {
                isActive: () => lease.isActive() && !project.hasAuthoredName?.(),
                dispose() {
                  try {
                    project(subject);
                  } finally {
                    lease.dispose();
                  }
                },
              };
            },
            diagnostic(code) {
              if (code) root.setAttribute('data-pui-control-label-diagnostic', code);
              else root.removeAttribute('data-pui-control-label-diagnostic');
            },
          });
          activeBinding = binding;
        } catch (error) {
          if (activeHost === host) activeHost = undefined;
          host.dispose();
          project.dispose?.();
          throw error;
        }
        return () => {
          if (activeHost === host) activeHost = undefined;
          if (activeBinding === binding) activeBinding = undefined;
          root.removeAttribute('data-pui-control-label-diagnostic');
          try {
            binding?.dispose();
          } finally {
            host.dispose();
            project.dispose?.();
          }
        };
      }
      detach?.();
      if (signal.aborted) return;
      let surface: HTMLElement | null = null;
      let subscription: AbortController | undefined;
      const retire = () => {
        detach = undefined;
        signal.removeEventListener('abort', retire);
        connect = undefined;
        try {
          replace();
        } finally {
          subscription?.abort();
        }
      };
      const refresh = () => {
        // A route can deliver a callback it captured before being unsubscribed.
        if (detach !== retire) return;
        const next = route ? route.surface : member;
        if (next === surface) return;
        surface = next;
        connect = next ? (r) => bind(next, r) : undefined;
        replace();
      };
      detach = retire;
      signal.addEventListener('abort', retire, { once: true });
      if (route) {
        subscription = new AbortController();
        route.subscribe(refresh, subscription.signal);
      } else refresh();
    },
  };
}

export function createWebAnatomyLabelParticipant(labelRole: string, targetRole: string) {
  const participant = createWebControlLabelParticipant();
  let current: ReturnType<typeof acquireAnatomyControlLabelPair> | undefined;
  return {
    ...participant,
    update(input?: InstanceAssociations) {
      if (validateInstanceAssociations(input).controlLabel != null)
        throw new TypeError(
          '[ControlLabel] anatomy pairing conflicts with an explicit association'
        );
    },
    join(domain: object) {
      const lease = acquireAnatomyControlLabelPair(
        { family: domain, labelRole, targetRole },
        domain
      );
      const previous = current;
      current = lease;
      try {
        if (previous) participant.update();
        participant.update({ controlLabel: lease.ref });
      } catch (error) {
        current = undefined;
        lease.dispose();
        throw error;
      } finally {
        previous?.dispose();
      }
      return () => {
        try {
          if (current === lease) {
            current = undefined;
            participant.update();
          }
        } finally {
          lease.dispose();
        }
      };
    },
  };
}
