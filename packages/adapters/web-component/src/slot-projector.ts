import { withWebComponentCallerDomMove, withWebComponentOwnedRelocation } from './owned-relocation';

import {
  getWebComponentPortalOrigin,
  getWebComponentPortalProjectionForOrigin,
} from './portal-mount';
import { isOwnedVisualNode } from './visual-surface';

export class SlotProjector {
  private el: HTMLElement;

  // Replace the WeakSet on every commit so previously owned nodes are forgotten.
  owned: WeakSet<Node> = new WeakSet<Node>();

  // Currently projected caller nodes.
  projected: Node[] = [];

  // Light-DOM slot anchors (empty text nodes).
  slotStart: Text | null = null;
  slotEnd: Text | null = null;

  private mo: MutationObserver | null = null;
  private suppress = 0;

  constructor(
    el: HTMLElement,
    private readonly carrier?: Node
  ) {
    this.el = el;
    if (carrier) this.owned.add(carrier);
  }

  disconnect() {
    this.mo?.disconnect();
    this.mo = null;
    this.slotStart = null;
    this.slotEnd = null;
  }

  /** Collects and preserves caller nodes before a rebuild commit. */
  collectSlotPoolBeforeCommit(options: { detach?: boolean } = {}): Node[] {
    // Snapshot before detaching anything: observer delivery may lag a caller
    // removal, reparent, prepend or reorder. Only a no-slot commit parks nodes.
    const candidates = new Set<Node>();
    for (const node of this.projected) {
      if (isOwnedVisualNode(this.el, node)) continue;
      // While a caller node is in the portal, its origin marker holds its place in the slot.
      const origin = getWebComponentPortalOrigin(node as HTMLElement);
      if (origin && this.el.contains(origin)) candidates.add(origin);
      else if (this.el.contains(node) || (!this.slotEnd && !node.parentNode)) candidates.add(node);
    }
    for (const node of Array.from(this.el.childNodes)) {
      if (!this.owned.has(node) && !isOwnedVisualNode(this.el, node)) candidates.add(node);
    }
    const roots = [...candidates].filter((node) => {
      for (let parent = node.parentNode; parent && parent !== this.el; parent = parent.parentNode) {
        if (candidates.has(parent)) return false;
      }
      return true;
    });
    const parked = roots.filter((node) => !this.el.contains(node));
    const live = roots.filter((node) => this.el.contains(node));
    live.sort((a, b) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1));
    const pool = [...parked, ...live];
    // A staged commit must validate the full blueprint before touching caller
    // nodes. Cleanup callers retain the historical detach behavior by default.
    if (options.detach !== false) for (const node of pool) node.parentNode?.removeChild(node);
    return pool;
  }

  /** Updates anchors/owned/projected tracking and starts observation after commit. */
  afterCommit(args: {
    owned: WeakSet<Node>;
    slotStart?: Text;
    slotEnd?: Text;
    projected: Node[];
    enableMO: boolean;
  }) {
    this.owned = args.owned;
    if (this.carrier) this.owned.add(this.carrier);
    this.slotStart = args.slotStart ?? null;
    this.slotEnd = args.slotEnd ?? null;
    this.projected = args.projected.map(
      (node) => getWebComponentPortalProjectionForOrigin(node) ?? node
    );

    if (!args.enableMO) {
      this.disconnect();
      return;
    }

    if (!this.mo) {
      this.mo = new MutationObserver((muts) => this.onMutations(muts));
      // Observe subtree because caller-projected nodes can be removed from nested wrappers.
      this.mo.observe(this.el, { childList: true, subtree: true });
    }
  }

  private onMutations(muts: MutationRecord[]) {
    if (this.suppress) return;
    if (!this.slotEnd) return;

    // Project newly appended non-owned direct children into the slot anchor.
    const toMove: Node[] = [];
    for (const m of muts) {
      if (m.type !== 'childList') continue;
      if (m.target !== this.el) continue;
      for (const n of Array.from(m.addedNodes)) {
        if (this.owned.has(n) || isOwnedVisualNode(this.el, n)) continue;
        // Ignore nodes that are already projected in-place before slotEnd.
        // This prevents re-moving the same node and creating a mutation loop.
        if (!this.shouldMoveToSlot(n)) continue;
        toMove.push(n);
      }
    }

    if (toMove.length) {
      this.suppress++;
      try {
        const end = this.slotEnd!;
        const parent = end.parentNode;
        if (!parent) return;

        for (const n of toMove) {
          // A previous connected reaction may have reparented a later node
          // or replaced this projection. Do not reclaim author-moved nodes.
          if (this.slotEnd !== end || end.parentNode !== parent) break;
          if (n.parentNode !== this.el || !this.shouldMoveToSlot(n)) continue;
          withWebComponentOwnedRelocation([n], parent, () => {
            withWebComponentCallerDomMove([n], () => parent.insertBefore(n, end));
          });
          if (n.parentNode === parent && !this.projected.includes(n)) this.projected.push(n);
        }
      } finally {
        this.suppress--;
      }
    }

    // Prune projected nodes removed by the caller.
    if (this.projected.length) {
      this.projected = this.projected.filter((n) => !!n.parentNode);
    }
  }

  private shouldMoveToSlot(node: Node): boolean {
    const end = this.slotEnd;
    if (!end) return false;
    const slotParent = end.parentNode;
    if (!slotParent) return false;

    const fromHostDirectChild = node.parentNode === this.el;
    const alreadyInSlotParent = node.parentNode === slotParent;
    if (!fromHostDirectChild && !alreadyInSlotParent) return false;

    // If node is already before slotEnd in the same parent, it is already projected.
    if (alreadyInSlotParent) {
      const pos = node.compareDocumentPosition(end);
      const isBeforeEnd = (pos & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
      if (isBeforeEnd) return false;
    }

    return true;
  }
}
