import {
  isWebOwnedRelocating as isWebComponentOwnedRelocating,
  claimWebPortalRelocation as claimWebComponentOwnedRelocation,
  withWebPortalRelocation,
  wasWebPortalRelocationRevoked,
  webPortalRelocationPath as pathToRoot,
} from '@proto.ui/adapter-base/platform/web-component-portal';
import {
  getLogicalEventRouteSurfaceForTarget,
  isFocusTargetOwnerReady,
} from './platform/instance-tree';
export { isWebComponentOwnedRelocating, claimWebComponentOwnedRelocation };
let movingRoots: readonly Node[] = [];
/** Scope focus-loss admission to the actual adapter DOM operation, not its caller callback. */
export function withWebComponentCallerDomMove<T>(roots: readonly Node[], move: () => T): T {
  const previous = movingRoots;
  movingRoots = roots;
  try {
    return move();
  } finally {
    movingRoots = previous;
  }
}
/** Preserve only a live caller's focus lost by this transport, never steal author focus. */
export function captureWebComponentCallerFocus(roots: readonly Node[]) {
  const doc = roots[0]?.ownerDocument;
  let active = doc?.activeElement as HTMLElement | null | undefined;
  while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement as HTMLElement;
  const target = active;
  const owned = !!target && roots.some((root) => pathToRoot(target).includes(root));
  const owner = target ? getLogicalEventRouteSurfaceForTarget(target) : null;
  let blocked = !owned || !!target?.isContentEditable;
  let restoring = false;
  const onFocus = (event: Event) => {
    if (!restoring && !event.composedPath().includes(target!)) blocked = true;
  };
  const onBlur = (event: Event) => {
    // Chromium blurs before disconnecting a removed subtree. Admit that loss
    // only inside the exact DOM move of a captured root containing this target.
    const transported = movingRoots.some(
      (root) => roots.includes(root) && !!target && pathToRoot(target).includes(root)
    );
    if (!restoring && !transported && target?.isConnected && event.composedPath().includes(target))
      blocked = true;
  };
  if (owned) {
    doc!.addEventListener('focusin', onFocus, true);
    doc!.addEventListener('focusout', onBlur, true);
  }
  return {
    restore(isCurrent: (node: Node) => boolean) {
      if (
        blocked ||
        !target ||
        !doc ||
        !target.isConnected ||
        target.ownerDocument !== doc ||
        !isCurrent(target) ||
        getLogicalEventRouteSurfaceForTarget(target) !== owner ||
        (owner !== null && !isFocusTargetOwnerReady(target)) ||
        pathToRoot(target).some(wasWebPortalRelocationRevoked) ||
        target.matches(':disabled') ||
        pathToRoot(target).some(
          (node) => node.nodeType === 1 && (node as Element).hasAttribute('inert')
        )
      )
        return;
      const current = doc.activeElement;
      if (current && current !== doc.body && current !== doc.documentElement && current !== target)
        return;
      if (current === target) return;
      restoring = true;
      try {
        target.focus({ preventScroll: true });
        // Native text controls retain selection in the same node. Do not replay
        // a saved range after focus() author handlers: they may change value,
        // type or selection, or redirect focus deliberately.
      } finally {
        restoring = false;
      }
    },
    dispose() {
      if (owned) {
        doc!.removeEventListener('focusin', onFocus, true);
        doc!.removeEventListener('focusout', onBlur, true);
      }
    },
  };
}
/** stagingRoot is replaced by destination; otherwise roots are direct destination children. */
export function withWebComponentOwnedRelocation<T>(
  roots: readonly Node[],
  destination: Node,
  move: () => T,
  stagingRoot?: Node
): T {
  const focus = captureWebComponentCallerFocus(roots);
  try {
    return withWebPortalRelocation(
      roots,
      destination,
      () => {
        const result = move();
        focus.restore(isWebComponentOwnedRelocating);
        return result;
      },
      stagingRoot
    );
  } finally {
    focus.dispose();
  }
}
