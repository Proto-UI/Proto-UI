import type { TargetAlignmentConnection, TargetAlignmentStatus } from '@proto.ui/core';
import { createTargetAlignmentLease } from '@proto.ui/module-positioning/web';

// A portal keeps its logical owner even if the projected view lives in another subtree.
export const portalOwners = new WeakMap<Element, Element>();
function below(parent: Element | null, node: Element | null) {
  if (!parent || !node || parent === node) return false;
  const seen = new Set<Element>();
  while (node && !seen.has(node)) {
    seen.add(node);
    node =
      portalOwners.get(node) ??
      node.assignedSlot ??
      node.parentElement ??
      (node.getRootNode() as ShadowRoot).host;
    if (node === parent) return true;
  }
  return false;
}
export interface AlignmentOwner {
  readonly domain?: {
    resolveMember(lease: unknown): { node: Element | null; target: Element | null } | undefined;
    watchMembers(refresh: () => void): () => void;
  };
  readonly viewGeneration: number;
}
const keys = [
  'surface',
  'scrollport',
  'blockReference',
  'inlineReference',
  'blockTarget',
  'inlineTarget',
] as const;
function resolve(
  root: HTMLElement,
  domain: AlignmentOwner['domain'],
  request: TargetAlignmentConnection
) {
  if (!domain) return;
  const size = request.sizeMatch;
  const refs = [...keys.map((k) => request[k]), ...(size?.targets ?? [])];
  const entries = refs.map((ref) => domain.resolveMember(ref));
  if (entries.some((e) => !e)) return;
  const nodes = entries.map((e) => e!.node);
  const child = (a: number, b: number) => below(nodes[a]!, nodes[b]!);
  if (
    !below(root, nodes[0]!) ||
    !child(0, 1) ||
    !child(1, 4) ||
    (refs[2] !== refs[3] && !child(2, 3)) ||
    (refs[4] !== refs[5] && !child(4, 5)) ||
    (size &&
      (size.reference !== refs[2] ||
        !size.targets.length ||
        new Set(size.targets).size !== size.targets.length ||
        size.targets.some((_, i) => !child(1, i + 6))))
  )
    return;
  return entries.map((e) => e!.target);
}

/** One request owns the frame until the author withdraws it or this view ends. */
export class WebTargetAlignment {
  #release?: () => void;
  #refresh?: () => void;
  refresh() {
    this.#refresh?.();
  }
  #submit?: (request: TargetAlignmentConnection | null) => void;
  surface?: Element | null;
  get active() {
    return !!this.#release;
  }
  clear() {
    const release = this.#release;
    this.#release = this.#refresh = undefined;
    this.surface = undefined;
    release?.();
  }
  submit(request: TargetAlignmentConnection | null) {
    this.#submit?.(request);
  }
  attach(
    root: HTMLElement,
    owner: AlignmentOwner,
    signal: AbortSignal,
    open: () => boolean,
    update: () => void,
    report: (status: TargetAlignmentStatus) => void,
    connectionEpoch?: () => number
  ) {
    this.clear();
    const submit = (request: TargetAlignmentConnection | null) => {
      this.clear();
      if (signal.aborted || !open()) return;
      if (!request) return update();
      const { domain, viewGeneration } = owner;
      const epoch = connectionEpoch?.();
      let lease: ReturnType<typeof createTargetAlignmentLease> | undefined;
      let previous: (Element | null)[] | undefined;
      let revision = 0;
      const current = () =>
        this.#release === release &&
        !signal.aborted &&
        open() &&
        owner.domain === domain &&
        owner.viewGeneration === viewGeneration &&
        connectionEpoch?.() === epoch;
      const refresh = () => {
        if (!current()) {
          if (this.#release === release) this.clear();
          return;
        }
        const targets = resolve(root, domain, request);
        if (revision && (previous ? targets?.every((t, i) => t === previous![i]) : !targets))
          return;
        const ticket = ++revision;
        previous = targets;
        lease?.dispose();
        lease = undefined;
        this.surface = targets?.[0];
        // Host delivery may be synchronous. Install the lease before reentering authored code.
        const deliver = (status: TargetAlignmentStatus) =>
          queueMicrotask(() => {
            if (revision !== ticket) return;
            if (!current()) return refresh();
            const live = resolve(root, domain, request);
            if (targets ? !live?.every((t, i) => t === targets[i]) : live) return refresh();
            report(status);
          });
        if (!targets) return deliver({ status: 'unavailable', reason: 'invalid-association' });
        const [
          surface,
          scrollport,
          blockReference,
          inlineReference,
          blockTarget,
          inlineTarget,
          ...rows
        ] = targets;
        const targetAlignment: TargetAlignmentConnection = {
          surface,
          scrollport,
          blockReference,
          inlineReference,
          blockTarget,
          inlineTarget,
          atStart: request.atStart,
          atEnd: request.atEnd,
          constraints: request.constraints,
          ...(request.inlineStart && { inlineStart: request.inlineStart }),
          ...(request.sizeMatch && { sizeMatch: { reference: blockReference, targets: rows } }),
        };
        lease = createTargetAlignmentLease({
          floating: root,
          targetAlignment,
          onAlignment: deliver,
        });
      };
      const off = domain?.watchMembers(refresh);
      const release = () => {
        off?.();
        lease?.dispose();
      };
      this.#release = release;
      this.#refresh = refresh;
      refresh();
    };
    this.#submit = submit;
    signal.addEventListener(
      'abort',
      () => {
        if (this.#submit === submit) {
          this.#submit = undefined;
          this.clear();
        }
      },
      { once: true }
    );
  }
}
