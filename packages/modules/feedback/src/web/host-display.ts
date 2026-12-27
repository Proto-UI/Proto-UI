import { ROOT_SURFACE_DOM_LAYOUTS } from '@proto.ui/core/internal';
/** The display of a custom element that is a component root, shared by the Adapter and the compiler. */
export const HOST_DISPLAY_CLASS = 'pui-host-root';
/**
 * A custom element is inline by default, while the root that it stands for is a block. A rule of a
 * page wins over the browser's own rule for `hidden`, so this one leaves a hidden element alone.
 * One that is hidden until found stays a block, because the browser hides only its content.
 */
export const HOST_DISPLAY_RULE =
  ":where(.pui-host-root:not([data-pui-root-layout]):not([hidden]), .pui-host-root:not([data-pui-root-layout])[hidden='until-found' i]) { display: block; }";

const DISPLAY_TOKENS = new Set([
  'block',
  'inline-block',
  'inline',
  'flex',
  'inline-flex',
  'grid',
  'inline-grid',
  'contents',
  'hidden',
  'table',
  'inline-table',
  'table-caption',
  'table-cell',
  'table-column',
  'table-column-group',
  'table-footer-group',
  'table-header-group',
  'table-row-group',
  'table-row',
  'flow-root',
  'list-item',
]);

export function isDisplayUtilityClass(token: string): boolean {
  const normalized = token.slice(token.lastIndexOf(':') + 1).replace(/^!/, '');
  return DISPLAY_TOKENS.has(normalized);
}

/** Root layout is a default, below direct rules in the existing proto-ui layer.
 * Nested-layer precedence is independent of stylesheet insertion order. */
export const ROOT_SURFACE_LAYOUT_ATTRIBUTE = 'data-pui-root-layout';
export const ROOT_SURFACE_LAYOUT_RULE =
  '@layer proto-ui.root-surface {\n' +
  ROOT_SURFACE_DOM_LAYOUTS.map(
    (display) =>
      `:where([${ROOT_SURFACE_LAYOUT_ATTRIBUTE}="${display}"]:not([hidden])) { display: ${display}; }`
  ).join('\n') +
  '\n}';
export function installRootSurfaceLayoutRule(root: Document | ShadowRoot): void {
  if (root.querySelector('style[data-pui-root-layout-rule]')) return;
  const doc = root.nodeType === 9 ? (root as Document) : root.ownerDocument!;
  const sheet = doc.createElement('style');
  sheet.setAttribute('data-pui-root-layout-rule', '');
  sheet.textContent = ROOT_SURFACE_LAYOUT_RULE;
  const target = root.nodeType === 9 ? (doc.head ?? doc.documentElement) : root;
  target.insertBefore(sheet, target.firstChild);
}
type RootLayoutLease = { count: number; sheet: HTMLStyleElement; owned: boolean };
const rootLayoutLeases = new WeakMap<ShadowRoot, RootLayoutLease>();

/** Shadow owner resources are revocable; page-wide baseline installation is not. */
export function retainRootSurfaceLayoutRule(root: ShadowRoot): () => void {
  let lease = rootLayoutLeases.get(root);
  if (lease) lease.count++;
  else {
    const existing = root.querySelector<HTMLStyleElement>('style[data-pui-root-layout-rule]');
    installRootSurfaceLayoutRule(root);
    const sheet = root.querySelector<HTMLStyleElement>('style[data-pui-root-layout-rule]')!;
    lease = { count: 1, sheet, owned: existing === null };
    rootLayoutLeases.set(root, lease);
  }
  const acquired = lease;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    if (--acquired.count !== 0) return;
    if (rootLayoutLeases.get(root) === acquired) rootLayoutLeases.delete(root);
    if (acquired.owned) acquired.sheet.remove();
  };
}

function installForSurface(element: Element | null): void {
  if (!element) return;
  const tree = element.getRootNode();
  installRootSurfaceLayoutRule(
    tree.nodeType === 11 && 'host' in tree ? (tree as ShadowRoot) : element.ownerDocument
  );
}
const layoutRefs = new WeakMap<object, Function>();
/** Preserve the host's function or object ref, including React cleanup returns. */
export function rootSurfaceLayoutRef<R extends (element: any) => any>(ref: R): R;
export function rootSurfaceLayoutRef(
  ref?: { value: any } | { current: any }
): (element: any) => void;
export function rootSurfaceLayoutRef(
  ref?: ((element: any) => any) | { value: any } | { current: any }
): (element: any) => any {
  if (!ref) return installForSurface;
  const prior = layoutRefs.get(ref);
  if (prior) return prior as (element: any) => any;
  const wrapped = (element: any) => {
    installForSurface(element);
    const result =
      typeof ref === 'function'
        ? ref(element)
        : 'value' in ref
          ? ((ref.value = element), undefined)
          : ((ref.current = element), undefined);
    installForSurface(element);
    return result;
  };
  layoutRefs.set(ref, wrapped);
  return wrapped;
}
