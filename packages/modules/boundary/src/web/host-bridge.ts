import type { BoundaryClassification, BoundaryRegion, BoundarySample } from '@proto.ui/core';
import type { BoundaryHostBridge } from '../caps';

const PROTO_PARENT_INSTANCE_MARK = Symbol.for('@proto.ui/adapter-base/__proto_parent_instance');

type ElementWithSymbols = HTMLElement & Record<symbol, unknown>;

function getLinkedProtoParent(target: Node, realm: typeof globalThis): HTMLElement | null {
  if (!(target instanceof HTMLElement || target instanceof realm.HTMLElement)) return null;
  const linkedParent = (target as ElementWithSymbols)[PROTO_PARENT_INSTANCE_MARK];
  return linkedParent instanceof HTMLElement || linkedParent instanceof realm.HTMLElement
    ? linkedParent
    : null;
}

function containsWithLinkedParents(
  container: Node | Set<Node>,
  target: Node,
  realm: typeof globalThis
): boolean {
  const roots = container instanceof Set ? container : undefined;
  const stack: Node[] = [target];
  const visited = new Set<Node>();

  while (stack.length > 0) {
    const cur = stack.pop()!;
    if (cur === container || roots?.has(cur)) return true;
    if (visited.has(cur)) continue;
    visited.add(cur);

    const physical =
      (typeof ShadowRoot !== 'undefined' && cur instanceof ShadowRoot) ||
      (typeof realm.ShadowRoot !== 'undefined' && cur instanceof realm.ShadowRoot)
        ? cur.host
        : cur.parentNode;
    if (physical && physical !== cur) stack.push(physical);

    const linkedParent = getLinkedProtoParent(cur, realm);
    if (linkedParent && linkedParent !== cur) stack.push(linkedParent);
  }

  return false;
}

export function createWebBoundaryHostBridge(doc?: Document): BoundaryHostBridge {
  // A parent-window module may own nodes created in the iframe or adopted
  // from the parent. Both realms provide actual DOM constructors.
  const realm = doc?.defaultView ?? globalThis;
  const isNode = (value: unknown): value is Node =>
    value instanceof Node || value instanceof realm.Node;
  return {
    sampleFocus(nativeEvent): BoundarySample | null {
      if (
        !(nativeEvent instanceof FocusEvent || nativeEvent instanceof realm.FocusEvent) ||
        nativeEvent.type !== 'focusin'
      )
        return null;
      const target = nativeEvent.composedPath()[0] ?? nativeEvent.target;
      if (!(target instanceof Element || target instanceof realm.Element)) return null;
      let active = target.ownerDocument.activeElement;
      // focusin may be retargeted at a shadow host. Use the deepest observable
      // current focus, rather than a stale event target or scope focus history.
      while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement;
      if (!active || (active !== target && !containsWithLinkedParents(target, active, realm)))
        return null;
      return { type: 'focusin', target: active, nativeEvent };
    },
    classify(args: {
      regions: readonly BoundaryRegion[];
      sample?: BoundarySample;
    }): BoundaryClassification {
      const target = args.sample?.target;
      if (!isNode(target)) return 'unknown';
      if (args.regions.length === 0) return 'unknown';

      // Walk physical and linked ancestors once, regardless of how many regions
      // are currently registered. Keep single-region samples allocation-free here.
      let roots: Node | Set<Node> | undefined;
      let allRegionsAreNodes = true;
      for (const region of args.regions) {
        if (!isNode(region.target)) {
          allRegionsAreNodes = false;
          continue;
        }
        if (region.target === target) return 'inside';
        if (!roots) roots = region.target;
        else if (roots instanceof Set) roots.add(region.target);
        else roots = new Set([roots, region.target]);
      }
      if (roots && containsWithLinkedParents(roots, target, realm)) return 'inside';
      return allRegionsAreNodes ? 'outside' : 'unknown';
    },
  };
}
