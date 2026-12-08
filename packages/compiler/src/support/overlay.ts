import { ContextRequestEvent } from './elements.ts';
export { OverlaySurface } from '@proto.ui/module-overlay/web';

export function bridgePortal(root: HTMLElement, owner: HTMLElement, signal: AbortSignal) {
  root.addEventListener(
    'context-request',
    (e) => {
      if (root.parentNode === owner) return;
      const r = e as ContextRequestEvent<unknown>;
      e.stopPropagation();
      owner.dispatchEvent(new ContextRequestEvent(r.context, r.contextTarget, r.callback));
    },
    { signal }
  );
}
