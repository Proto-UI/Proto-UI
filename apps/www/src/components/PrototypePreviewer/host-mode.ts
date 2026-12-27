export type PreviewHostMode = 'compiler' | 'adapter';

export const PREVIEW_HOST_MODE_ATTRIBUTE = 'data-preview-host-mode';

/**
 * Resolve which host implementation a preview is allowed to use.
 *
 * An explicit `hostMode` option always wins. Otherwise only an `'adapter'`
 * value on the root's own attribute grants Adapter authorization; ancestors,
 * nested independent preview roots and unknown values never do.
 */
export function resolveHostMode(
  optionHostMode: PreviewHostMode | undefined,
  root: Element
): PreviewHostMode {
  if (optionHostMode !== undefined) return optionHostMode === 'adapter' ? 'adapter' : 'compiler';
  return root.getAttribute(PREVIEW_HOST_MODE_ATTRIBUTE) === 'adapter' ? 'adapter' : 'compiler';
}
