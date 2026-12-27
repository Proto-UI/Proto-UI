import {
  installViewVisibilityRule,
  PUI_VIEW_DETACHED_ATTR,
  PUI_VIEW_REVEALING_ATTR,
  PUI_PORTAL_PREPARING_ATTR,
} from '@proto.ui/adapter-base';
const HOST_VISIBILITY_STYLE_ID = 'proto-ui-wc-host-display';
export { PUI_VIEW_DETACHED_ATTR, PUI_PORTAL_PREPARING_ATTR };

const RULES_BY_DOCUMENT = new WeakMap<Document, boolean>();

/** Root display comes exclusively from its resolved contract. These document
 * rules govern view conceal/reveal and portal preparation, not Root layout. */
export function installHostVisibilityRules(doc: Document) {
  if (RULES_BY_DOCUMENT.get(doc)) return;

  installViewVisibilityRule(doc);

  const styleEl = getOrCreateStyleElement(doc);
  // A newly projected portal publishes its whole light-DOM subtree together.
  // Root animation remains governed by the shared Presence reveal rule.
  styleEl.textContent = `${styleEl.textContent ?? ''}\n:where([${PUI_VIEW_REVEALING_ATTR}="portal"] *) { transition: none !important; }\n:where([${PUI_PORTAL_PREPARING_ATTR}]) { display: none !important; }\n`;
  RULES_BY_DOCUMENT.set(doc, true);
}

function getOrCreateStyleElement(doc: Document): HTMLStyleElement {
  const existing = doc.getElementById(HOST_VISIBILITY_STYLE_ID);
  if (existing?.localName === 'style') return existing as HTMLStyleElement;

  const styleEl = doc.createElement('style');
  styleEl.id = HOST_VISIBILITY_STYLE_ID;
  styleEl.setAttribute('data-proto-ui-wc-host-display', '');

  const parent = doc.head ?? doc.documentElement ?? doc.body;
  parent?.appendChild(styleEl);

  return styleEl;
}
