import { getPreviewWcName } from './wc-name';

const parts = ['root', 'viewport', 'scrollbar', 'thumb'] as const;
const names = parts.map((part) => `shadcn-scroll-area-${part}`);

export async function enhanceCodeScrollArea(shell: HTMLElement): Promise<void> {
  const container = shell.querySelector<HTMLElement>('[data-code-scroll-root]');
  const content = container?.querySelector<HTMLElement>('[data-code-content]');
  if (!container || !content || container.hasAttribute('data-code-scroll-ready')) return;

  // Reuse the Previewer WC adapter and lazy public-family registry rather
  // than establishing a new raw adapter or prototype admission boundary.
  const [
    { loadPrototypes },
    { getPrototype },
    { ensurePreviewAdapterRegistered, setElementProps },
  ] = await Promise.all([
    import('./prototype-modules'),
    import('./registry'),
    import('./wc-adapter'),
  ]);
  await loadPrototypes(names);
  if (!content.isConnected || container.hasAttribute('data-code-scroll-ready')) return;

  const doc = shell.ownerDocument;
  const selection = doc.getSelection();
  // Do not disrupt someone who reached the readable first frame before this
  // lazy enhancement arrived. The native surface stays fully usable.
  if (
    container === doc.activeElement ||
    content.contains(doc.activeElement) ||
    (selection &&
      !selection.isCollapsed &&
      (content.contains(selection.anchorNode) || content.contains(selection.focusNode)))
  )
    return;

  const treeScroll = container.hasAttribute('data-code-tree-scroll');
  const previousScroll = treeScroll
    ? { left: container.scrollLeft, top: container.scrollTop }
    : null;

  const create = (part: (typeof parts)[number]) => {
    const id = `shadcn-scroll-area-${part}`;
    const tag = ensurePreviewAdapterRegistered(
      getPreviewWcName(`site-code-scroll-${part}`),
      getPrototype(id)
    );
    return doc.createElement(tag);
  };
  const root = create('root');
  const viewport = create('viewport');
  viewport.dataset.codeScrollViewport = '';
  if (treeScroll) viewport.dataset.codeTreeScroll = '';
  viewport.setAttribute('role', 'region');
  viewport.setAttribute('aria-label', container.dataset.codeScrollLabel ?? 'Example source');
  root.dataset.codeScrollAnatomy = '';
  root.append(viewport);
  for (const orientation of ['vertical', 'horizontal'] as const) {
    const track = create('scrollbar');
    track.dataset.codeScrollTrack = orientation;
    track.setAttribute('aria-hidden', 'true');
    setElementProps(track, { orientation });
    track.append(create('thumb'));
    root.append(track);
  }
  container.append(root);
  const atomicViewport = viewport as HTMLElement & {
    moveBefore?: (node: Node, child: Node | null) => void;
  };
  if (typeof atomicViewport.moveBefore === 'function') {
    atomicViewport.moveBefore(content, null);
  } else {
    viewport.append(content);
  }
  container.dataset.codeScrollReady = '';
  if (previousScroll) {
    // Tree focus reveal must address the actual viewport after adoption. Keep
    // the old region only while it is the native fallback scroll owner.
    container.removeAttribute('data-code-tree-scroll');
    container.removeAttribute('tabindex');
    container.removeAttribute('role');
    container.removeAttribute('aria-label');
    viewport.scrollLeft = previousScroll.left;
    viewport.scrollTop = previousScroll.top;
  }
  codeScrollTarget(shell);
}

export function codeScrollTarget(shell: HTMLElement): HTMLElement | null {
  const pre = shell.querySelector<HTMLElement>(
    '.proto-previewer__code, .install-command-card__body'
  );
  const viewport = shell.querySelector<HTMLElement>(
    '[data-code-scroll-ready] [data-code-scroll-viewport]'
  );
  if (!viewport || !pre) return pre;
  pre.removeAttribute('tabindex');
  return viewport;
}
