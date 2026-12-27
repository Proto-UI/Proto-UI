import { type ContextRequestEvent, createContextRequestEvent } from './elements.ts';
import {
  OverlaySurface as NativeOverlaySurface,
  type OverlayPortalProjection,
} from '@proto.ui/module-overlay/web';
import {
  createWebComponentPortalMount,
  getWebComponentPortalOrigin,
} from '@proto.ui/adapter-base/platform/web-component-portal';
export { isWebPortalRelocating } from '@proto.ui/adapter-base/platform/web-component-portal';

/** The native custom-element host keeps its explicit Root; only its DOM projection moves. */
export class OverlaySurface extends NativeOverlaySurface {
  constructor() {
    const mount = createWebComponentPortalMount();
    let projected: HTMLElement | undefined;
    let containerId: string | undefined;
    const projection: OverlayPortalProjection = {
      project(root, owner, shown, portal, container) {
        if (root !== owner) return false;
        if (!shown || !portal || (projected && containerId !== container)) {
          mount.unmount(root);
          projected = undefined;
        }
        if (shown && portal && !projected) {
          containerId = container;
          mount.mount(
            root,
            container
              ? (_origin, target) => ({
                  destination:
                    target.ownerDocument.getElementById(container) ?? target.ownerDocument.body,
                  registration: null,
                })
              : undefined
          );
          projected = root;
        }
        root.hidden = !shown;
        return true;
      },
      detach(root, owner) {
        if (root === owner) {
          mount.unmount(root);
          projected = undefined;
        }
      },
    };
    super(projection);
  }
}

export function bridgePortal(root: HTMLElement, owner: HTMLElement, signal: AbortSignal) {
  root.addEventListener(
    'context-request',
    (e) => {
      const dispatcher = root === owner ? getWebComponentPortalOrigin(root, true) : owner;
      // No bridge for a native position or a cyclic physical ownership relation.
      if (
        signal.aborted ||
        !dispatcher ||
        root.parentNode === dispatcher ||
        root.contains(dispatcher)
      )
        return;
      const r = e as Partial<ContextRequestEvent<unknown>>;
      if (r.context === undefined || typeof r.callback !== 'function') return;
      e.stopPropagation();
      dispatcher.dispatchEvent(
        createContextRequestEvent(
          owner,
          r.context,
          r.contextTarget ?? (e.target as Element | null) ?? root,
          r.callback,
          Boolean(r.subscribe)
        )
      );
    },
    { signal }
  );
}
