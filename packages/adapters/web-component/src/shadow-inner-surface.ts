import type { ShadowOwnerShell } from './shadow-owner-shell';
import { isOwnedVisualNode } from './visual-surface';

export type ShadowInnerSurface = {
  readonly element: HTMLElement;
  replaceRenderedChildren(nodes: Readonly<ArrayLike<Node>>): void;
  clearRenderedChildren(): void;
  hasOnlyRenderedNode(node: Node): boolean;
  dispose(): void;
};

const innerSurfaces = new WeakMap<ShadowRoot, ShadowInnerSurface>();

/**
 * Creates the stable inner carrier of a split profile. Explicit Root Surface
 * contracts supply its tag; legacy presentation profiles use a div. The carrier
 * is owner-lived while its children are view-epoch material. Style delivery and
 * publication remain owned by the profile transaction.
 */
export function createShadowInnerSurface(shell: ShadowOwnerShell, tag = 'div'): ShadowInnerSurface {
  const current = innerSurfaces.get(shell.root);
  if (current) {
    shell.attachOwnerNode(current.element);
    return current;
  }

  const element = shell.root.ownerDocument.createElement(tag);
  // Only singleton identity participates in continuity and native-editor checks.
  let renderedNode: Node | null = null;
  let disposed = false;
  shell.attachOwnerNode(element);

  const assertActive = () => {
    if (disposed) {
      throw new Error('shadow-inner:disposed');
    }
  };

  const clearRenderedChildren = () => {
    element.replaceChildren();
    renderedNode = null;
  };

  const surface: ShadowInnerSurface = {
    element,
    replaceRenderedChildren(nodes) {
      assertActive();
      shell.attachOwnerNode(element);
      // Replacing an equivalent native slot removes assigned content from the
      // flattened tree and cancels its CSS transitions, even if consumer Node
      // identities never change. Preserve the validated slot-only view within
      // an epoch, including siblings owned by this host's optical sink. Caller
      // nodes and another host's visual nodes cannot authorize continuity.
      // This is split-local; detach/remount still clears the view.
      const previous = renderedNode;
      const nextSlot = nodes[0];
      if (
        nodes.length === 1 &&
        Array.from(element.childNodes).every(
          (node) => node === previous || isOwnedVisualNode(shell.root.host as HTMLElement, node)
        ) &&
        previous?.parentNode === element &&
        previous.nodeType === 1 &&
        (previous as Element).localName === 'slot' &&
        nextSlot?.isEqualNode(previous)
      )
        return;
      clearRenderedChildren();
      const next = Array.from(nodes);
      element.replaceChildren(...next);
      renderedNode = next.length === 1 ? next[0]! : null;
    },
    clearRenderedChildren() {
      assertActive();
      clearRenderedChildren();
    },
    hasOnlyRenderedNode(node) {
      assertActive();
      return renderedNode === node && node.parentNode === element;
    },
    dispose() {
      if (disposed) return;
      clearRenderedChildren();
      disposed = true;
      shell.detachOwnerNode(element);
      if (innerSurfaces.get(shell.root) === surface) innerSurfaces.delete(shell.root);
    },
  };

  innerSurfaces.set(shell.root, surface);
  return surface;
}
