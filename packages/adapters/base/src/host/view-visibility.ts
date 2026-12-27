import { installRootSurfaceLayoutRule } from '@proto.ui/module-feedback/web/host-display';
export const PUI_VIEW_PENDING_ATTR = 'data-pui-view-pending';
export const PUI_VIEW_REVEALING_ATTR = 'data-pui-view-revealing';
export const PUI_VIEW_DETACHED_ATTR = 'data-pui-view-detached';
/** Private first-render portal guard shared by its owner and presentation reader. */
export const PUI_PORTAL_PREPARING_ATTR = 'data-pui-portal-preparing';

const VIEW_VISIBILITY_STYLE_ID = 'proto-ui-view-visibility';

export function installViewVisibilityRule(doc: Document): void {
  installRootSurfaceLayoutRule(doc);
  if (doc.getElementById(VIEW_VISIBILITY_STYLE_ID)) return;

  const styleEl = doc.createElement('style');
  styleEl.id = VIEW_VISIBILITY_STYLE_ID;
  (doc.head ?? doc.documentElement).appendChild(styleEl);

  // The reveal guard suppresses transitions from the unpublished host style.
  // An explicitly bound Presence or a fresh portal can keep authored keyframes.
  // Retained Proto children share the Presence reveal's first-paint barrier;
  // their ordinary transitions resume when that existing guard is removed.
  styleEl.textContent = `
:where([${PUI_VIEW_PENDING_ATTR}]) { visibility: hidden !important; }
:where([${PUI_VIEW_PENDING_ATTR}], [${PUI_VIEW_REVEALING_ATTR}]), :where([${PUI_VIEW_REVEALING_ATTR}="presence"]) :where([data-pui-root]) { transition: none !important; }
:where([${PUI_VIEW_PENDING_ATTR}], [${PUI_VIEW_REVEALING_ATTR}]:not([${PUI_VIEW_REVEALING_ATTR}="presence"], [${PUI_VIEW_REVEALING_ATTR}="portal"])) { animation: none !important; }
:where([${PUI_VIEW_DETACHED_ATTR}]) { display: none !important; }
`;
}
