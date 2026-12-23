import {
  installViewVisibilityRule,
  PUI_VIEW_DETACHED_ATTR,
  PUI_VIEW_REVEALING_ATTR,
  PUI_PORTAL_PREPARING_ATTR,
} from '@proto.ui/adapter-base';
import {
  HOST_DISPLAY_CLASS,
  HOST_DISPLAY_RULE,
  isDisplayUtilityClass,
} from '@proto.ui/module-feedback/web/host-display';

const HOST_DISPLAY_STYLE_ID = 'proto-ui-wc-host-display';
const PUI_STYLE_ATTR = 'data-pui-style';
export { PUI_VIEW_DETACHED_ATTR, PUI_PORTAL_PREPARING_ATTR };

const RULES_BY_DOCUMENT = new WeakMap<Document, boolean>();

export type HostDisplayController = {
  sync(): void;
  disconnect(): void;
};

export function installDefaultHostDisplay(
  el: HTMLElement,
  { displayOwner = 'fallback' }: { displayOwner?: 'fallback' | 'presentation' } = {}
): HostDisplayController {
  const doc = el.ownerDocument;
  if (doc) ensureDefaultHostDisplayRule(doc);

  const sync = () => {
    ensureDefaultHostDisplayRule(el.ownerDocument);
    // A split recipe owns grid/inline-grid inside Shadow. Even a low-specificity
    // document rule on the host wins across that boundary. Keep view visibility
    // infrastructure, but do not compete with the presentation owner's display.
    if (displayOwner === 'presentation' || hasExplicitDisplayClass(el)) {
      if (el.classList.contains(HOST_DISPLAY_CLASS)) el.classList.remove(HOST_DISPLAY_CLASS);
      return;
    }
    if (!el.classList.contains(HOST_DISPLAY_CLASS)) el.classList.add(HOST_DISPLAY_CLASS);
  };

  sync();

  return {
    sync,
    disconnect() {
      if (el.classList.contains(HOST_DISPLAY_CLASS)) el.classList.remove(HOST_DISPLAY_CLASS);
    },
  };
}

function ensureDefaultHostDisplayRule(doc: Document) {
  if (RULES_BY_DOCUMENT.get(doc)) return;

  installViewVisibilityRule(doc);

  const styleEl = getOrCreateStyleElement(doc);
  // A newly projected portal publishes its whole light-DOM subtree together.
  // Root animation remains governed by the shared Presence reveal rule.
  styleEl.textContent = `${styleEl.textContent ?? ''}\n${HOST_DISPLAY_RULE}\n:where([${PUI_VIEW_REVEALING_ATTR}="portal"] *) { transition: none !important; }\n:where([${PUI_PORTAL_PREPARING_ATTR}]) { display: none !important; }\n`;
  RULES_BY_DOCUMENT.set(doc, true);
}

function hasExplicitDisplayClass(el: HTMLElement): boolean {
  for (const token of Array.from(el.classList)) {
    if (token === HOST_DISPLAY_CLASS) continue;
    if (isDisplayUtilityClass(token)) return true;
  }
  for (const token of (el.getAttribute(PUI_STYLE_ATTR) ?? '').split(/\s+/)) {
    if (token && isDisplayUtilityClass(token)) return true;
  }
  return false;
}

function getOrCreateStyleElement(doc: Document): HTMLStyleElement {
  const existing = doc.getElementById(HOST_DISPLAY_STYLE_ID);
  if (existing?.localName === 'style') return existing as HTMLStyleElement;

  const styleEl = doc.createElement('style');
  styleEl.id = HOST_DISPLAY_STYLE_ID;
  styleEl.setAttribute('data-proto-ui-wc-host-display', '');

  const parent = doc.head ?? doc.documentElement ?? doc.body;
  parent?.appendChild(styleEl);

  return styleEl;
}
