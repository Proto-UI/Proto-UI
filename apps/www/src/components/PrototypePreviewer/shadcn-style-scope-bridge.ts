/**
 * Bridges `shadcn-style-scope` host elements in apps/www to compiled 0.4
 * Shadcn Web Components via the standard DOM `context-request` protocol
 * (`debugName === 'shadcn-style-scope-04'`).
 *
 * Why this bridge exists:
 * - 0.3 Adapter `shadcn-style-scope` provides `SHADCN_STYLE_SCOPE` +
 *   `SHADCN_STYLE_SCOPE_04` through `@proto.ui/module-context` (in-memory
 *   adapter parent tree) so existing 0.3 Shadcn components keep working.
 * - Independently compiled 0.4 Web Components request `SHADCN_STYLE_SCOPE_04`
 *   via bubbling `context-request` events on the DOM tree.
 * - Until `@proto.ui/compiler` lowers shared cross-module context keys across
 *   separate compiled files (`localOnlyContextKeys: false`), this bridge lets
 *   every compiled `shadcn-*` WC under `<wc-shadcn-style-scope>` receive live
 *   `styleProfile` updates and nested scope inheritance with zero 0.3 regression.
 */

const SHADCN_STYLE_SCOPE_04_DEBUG_NAME = 'shadcn-style-scope-04';
const CTX_REQ = 'context-request';

const VALID_SHADCN_STYLE_IDS = new Set([
  'vega',
  'nova',
  'maia',
  'lyra',
  'mira',
  'luma',
  'sera',
  'rhea',
  'new-york-v4',
]);

type StyleScopeValue04 =
  | 'vega'
  | 'nova'
  | 'maia'
  | 'lyra'
  | 'mira'
  | 'luma'
  | 'sera'
  | 'rhea'
  | 'new-york-v4'
  | 'inherit';

type ContextRequestLike = Event & {
  readonly context?: { readonly debugName?: string };
  readonly contextTarget?: Element;
  readonly callback?: (read: () => StyleScopeValue04, unsub?: () => void) => void;
  readonly subscribe?: boolean;
};

type ScopeBridgeRecord = {
  explicit: StyleScopeValue04;
  resolved: StyleScopeValue04;
  subs: Set<() => void>;
  children: Set<ScopeBridgeRecord>;
  parent?: ScopeBridgeRecord;
  listener: EventListener;
};

const scopeBridges = new WeakMap<HTMLElement, ScopeBridgeRecord>();

function normalizeStyleChoice04(value: unknown): StyleScopeValue04 {
  if (value === undefined || value === null || value === 'inherit') return 'inherit';
  if (value === 'new-york') return 'new-york-v4';
  if (typeof value === 'string' && VALID_SHADCN_STYLE_IDS.has(value)) {
    return value as StyleScopeValue04;
  }
  return 'inherit';
}

function findAncestorBridge(el: HTMLElement): ScopeBridgeRecord | undefined {
  let cursor = el.parentElement;
  while (cursor) {
    const bridge = scopeBridges.get(cursor);
    if (bridge) return bridge;
    cursor = cursor.parentElement;
  }
  return undefined;
}

function computeResolved(el: HTMLElement, record: ScopeBridgeRecord): StyleScopeValue04 {
  const ancestor = findAncestorBridge(el);
  if (record.parent !== ancestor) {
    record.parent?.children.delete(record);
    record.parent = ancestor;
    ancestor?.children.add(record);
  }
  if (record.explicit !== 'inherit') return record.explicit;
  return ancestor ? computeResolvedParent(ancestor) : 'inherit';
}

function computeResolvedParent(record: ScopeBridgeRecord): StyleScopeValue04 {
  if (record.explicit !== 'inherit') return record.explicit;
  return record.parent ? computeResolvedParent(record.parent) : 'inherit';
}

function notifyBridgeTree(record: ScopeBridgeRecord): void {
  const next =
    record.explicit !== 'inherit'
      ? record.explicit
      : record.parent
        ? computeResolvedParent(record.parent)
        : 'inherit';
  if (record.resolved === next) return;
  record.resolved = next;
  for (const notify of [...record.subs]) {
    if (record.subs.has(notify)) notify();
  }
  for (const child of [...record.children]) {
    notifyBridgeTree(child);
  }
}

export function attachShadcnStyleScopeBridge(
  el: HTMLElement,
  rawProps: Record<string, unknown>
): void {
  const existing = scopeBridges.get(el);
  if (existing) {
    updateShadcnStyleScopeBridge(el, rawProps);
    return;
  }

  const explicit = normalizeStyleChoice04(rawProps.styleProfile);
  const record: ScopeBridgeRecord = {
    explicit,
    resolved: explicit,
    subs: new Set(),
    children: new Set(),
    listener(event: Event) {
      const req = event as ContextRequestLike;
      if (
        req.context?.debugName !== SHADCN_STYLE_SCOPE_04_DEBUG_NAME ||
        (req.contextTarget ?? event.target) === el ||
        typeof req.callback !== 'function'
      ) {
        return;
      }
      event.stopPropagation();
      // Refresh ancestor linkage at subscription time in case this scope was
      // connected inside a parent scope after initial creation.
      record.resolved = computeResolved(el, record);
      const read = () => record.resolved;
      const receive = req.callback;
      if (!req.subscribe) {
        receive(read);
        return;
      }
      const notify = () => receive(read, release);
      const release = () => {
        record.subs.delete(notify);
      };
      record.subs.add(notify);
      try {
        notify();
      } catch (error) {
        release();
        throw error;
      }
    },
  };

  scopeBridges.set(el, record);
  el.addEventListener(CTX_REQ, record.listener);
}

export function updateShadcnStyleScopeBridge(
  el: HTMLElement,
  rawProps: Record<string, unknown>
): void {
  const record = scopeBridges.get(el);
  if (!record) return;
  record.explicit = normalizeStyleChoice04(rawProps.styleProfile);
  // Ensure parent linkage is current before propagating.
  const next = computeResolved(el, record);
  if (record.resolved !== next) {
    record.resolved = next;
    for (const notify of [...record.subs]) {
      if (record.subs.has(notify)) notify();
    }
    for (const child of [...record.children]) {
      notifyBridgeTree(child);
    }
  }
}

export function disposeShadcnStyleScopeBridge(el: HTMLElement): void {
  const record = scopeBridges.get(el);
  if (!record) return;
  scopeBridges.delete(el);
  el.removeEventListener(CTX_REQ, record.listener);
  record.parent?.children.delete(record);
  record.parent = undefined;
  for (const child of [...record.children]) {
    child.parent = undefined;
  }
  record.children.clear();
  record.subs.clear();
}

type CardDensityValue = 'default' | 'sm';

type CardDensityBridgeRecord = {
  debugName: string;
  size: CardDensityValue;
  subs: Set<() => void>;
  listener: EventListener;
};

const cardDensityBridges = new WeakMap<HTMLElement, CardDensityBridgeRecord>();

function normalizeCardDensity(value: unknown): CardDensityValue {
  return value === 'sm' ? 'sm' : 'default';
}

export function attachCardDensityBridge(
  el: HTMLElement,
  debugName: 'brutalist-card-density' | 'shadcn-card-density-04',
  rawProps: Record<string, unknown>
): void {
  const existing = cardDensityBridges.get(el);
  if (existing) {
    updateCardDensityBridge(el, rawProps);
    return;
  }

  const record: CardDensityBridgeRecord = {
    debugName,
    size: normalizeCardDensity(rawProps.size),
    subs: new Set(),
    listener(event: Event) {
      const req = event as Event & {
        readonly context?: { readonly debugName?: string };
        readonly contextTarget?: Element;
        readonly callback?: (read: () => CardDensityValue, unsub?: () => void) => void;
        readonly subscribe?: boolean;
      };
      if (
        req.context?.debugName !== record.debugName ||
        (req.contextTarget ?? event.target) === el ||
        typeof req.callback !== 'function'
      ) {
        return;
      }
      event.stopPropagation();
      const read = () => record.size;
      const receive = req.callback;
      if (!req.subscribe) {
        receive(read);
        return;
      }
      const notify = () => receive(read, release);
      const release = () => {
        record.subs.delete(notify);
      };
      record.subs.add(notify);
      try {
        notify();
      } catch (error) {
        release();
        throw error;
      }
    },
  };

  cardDensityBridges.set(el, record);
  el.addEventListener(CTX_REQ, record.listener);
}

export function updateCardDensityBridge(el: HTMLElement, rawProps: Record<string, unknown>): void {
  const record = cardDensityBridges.get(el);
  if (!record) return;
  const next = normalizeCardDensity(rawProps.size);
  if (record.size === next) return;
  record.size = next;
  for (const notify of [...record.subs]) {
    if (record.subs.has(notify)) notify();
  }
}

export function disposeCardDensityBridge(el: HTMLElement): void {
  const record = cardDensityBridges.get(el);
  if (!record) return;
  cardDensityBridges.delete(el);
  el.removeEventListener(CTX_REQ, record.listener);
  record.subs.clear();
}
