import type { BoundaryClassification, BoundaryRegion, BoundarySample } from '@proto.ui/core';
import type { BoundaryHostBridge } from '../caps';

const PROTO_PARENT_INSTANCE_MARK = Symbol.for('@proto.ui/adapter-base/__proto_parent_instance');

export function createWebBoundaryHostBridge(owner?: Document): BoundaryHostBridge {
  const realm = owner?.defaultView ?? globalThis;
  // Adopted nodes can retain the constructors of the window that created them.
  function is<K extends 'Node' | 'Element' | 'HTMLElement' | 'ShadowRoot' | 'FocusEvent'>(
    value: unknown,
    kind: K
  ): value is InstanceType<(typeof globalThis)[K]> {
    const mounted = realm[kind];
    const local = globalThis[kind];
    return !!((mounted && value instanceof mounted) || (local && value instanceof local));
  }
  function ancestors(target: Node) {
    const stack: Node[] = [target];
    const visited = new Set<Node>();
    while (stack.length) {
      const cur = stack.pop()!;
      if (visited.has(cur)) continue;
      visited.add(cur);
      const physical = is(cur, 'ShadowRoot') ? cur.host : cur.parentNode;
      if (physical) stack.push(physical);
      if (is(cur, 'HTMLElement')) {
        const linked = (cur as HTMLElement & Record<symbol, unknown>)[PROTO_PARENT_INSTANCE_MARK];
        if (is(linked, 'HTMLElement')) stack.push(linked);
      }
    }
    return visited;
  }
  return {
    sampleFocus(nativeEvent): BoundarySample | null {
      if (!is(nativeEvent, 'FocusEvent') || nativeEvent.type !== 'focusin') return null;
      const target = nativeEvent.composedPath()[0] ?? nativeEvent.target;
      if (!is(target, 'Element') || (owner && target.ownerDocument !== owner)) return null;
      let active = target.ownerDocument.activeElement;
      // focusin may be retargeted at a shadow host. Use the deepest observable
      // current focus, rather than a stale event target or scope focus history.
      while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement;
      if (!active || (active !== target && !ancestors(active).has(target))) return null;
      return { type: 'focusin', target: active, nativeEvent };
    },
    classify(args: {
      regions: readonly BoundaryRegion[];
      sample?: BoundarySample;
    }): BoundaryClassification {
      const target = args.sample?.target;
      if (!is(target, 'Node')) return 'unknown';
      // 仅在需要判断包含关系时遍历一次，复用防环集合来查询所有区域。
      let path: Set<Node> | undefined;
      let resolved = args.regions.length > 0;
      for (const { target: region } of args.regions) {
        if (!is(region, 'Node')) resolved = false;
        else if (region === target || (path ??= ancestors(target)).has(region)) return 'inside';
      }
      return resolved ? 'outside' : 'unknown';
    },
  };
}
