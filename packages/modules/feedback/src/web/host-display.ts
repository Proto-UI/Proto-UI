/** The display of a custom element that is a component root, shared by the Adapter and the compiler. */
export const HOST_DISPLAY_CLASS = 'pui-host-root';
/**
 * A custom element is inline by default, while the root that it stands for is a block. A rule of a
 * page wins over the browser's own rule for `hidden`, so this one leaves a hidden element alone.
 * One that is hidden until found stays a block, because the browser hides only its content.
 */
export const HOST_DISPLAY_RULE =
  ":where(.pui-host-root:not([hidden]), .pui-host-root[hidden='until-found' i]) { display: block; }";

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
