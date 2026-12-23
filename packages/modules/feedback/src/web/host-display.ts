/** The display of a custom element that is a component root, shared by the Adapter and the compiler. */
export const HOST_DISPLAY_CLASS = 'pui-host-root';
/** A custom element is inline by default, while the root that it stands for is a block. */
export const HOST_DISPLAY_RULE = `:where(.${HOST_DISPLAY_CLASS}) { display: block; }`;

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
  const normalized = token.split(':').pop()?.replace(/^!/, '') ?? token;
  return DISPLAY_TOKENS.has(normalized);
}
