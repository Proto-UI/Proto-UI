/** Check only the requested target's own tree; do not traverse other shadow roots. */
export function isWebFocusTargetActive(target: HTMLElement): boolean {
  return (
    target.isConnected && (target.getRootNode() as Document | ShadowRoot).activeElement === target
  );
}

export {
  isWebNativelyFocusable,
  projectWebFocusable,
  resolveWebFocusEntryTarget,
} from '@proto.ui/module-focus/web';
