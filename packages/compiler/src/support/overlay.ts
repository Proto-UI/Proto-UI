import { type ContextRequestEvent, createContextRequestEvent } from './elements.ts';
export {
  OverlaySurface,
  WebTargetAlignment,
  observeFocusOutside,
} from '@proto.ui/module-overlay/web';

export function bridgePortal(root: HTMLElement, owner: HTMLElement, signal: AbortSignal) {
  root.addEventListener(
    'context-request',
    (e) => {
      // Some DOM implementations keep a listener past its abort signal; the bridge ends with it.
      if (
        signal.aborted ||
        root.parentNode === owner ||
        (typeof root.contains === 'function' && root.contains(owner))
      )
        return;
      const r = e as Partial<ContextRequestEvent<unknown>>;
      if (r.context === undefined || typeof r.callback !== 'function') return;
      e.stopPropagation();
      owner.dispatchEvent(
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
