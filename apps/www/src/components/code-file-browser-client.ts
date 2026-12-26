import { enhanceCodeExampleTree } from './code-example-tree';
import { refreshCodePanel } from './PrototypePreviewer/code-panel-client';
import { enhanceVisibleCodeScrollArea } from './PrototypePreviewer/code-scroll-area-client';
import { ensurePreviewWcRegistered } from './PrototypePreviewer/wc-registry';

const nativeRevealOwners = new WeakSet<HTMLElement>();
const collapseControllers = new WeakSet<HTMLElement>();

const NARROW_VIEWPORT_QUERY = '(max-width: 56rem)';
const NARROW_CONTAINER_WIDTH = 560;

function installNativeFileReveal(files: HTMLElement): void {
  if (nativeRevealOwners.has(files)) return;
  nativeRevealOwners.add(files);
  files.addEventListener('focusin', (event) => {
    if (!(event.target instanceof HTMLElement)) return;
    const link = event.target.closest<HTMLElement>('[data-code-file-tab]');
    const viewport = link?.closest<HTMLElement>('[data-code-tree-scroll]');
    if (!link || !viewport || !files.contains(viewport)) return;
    const width = viewport.clientWidth;
    const height = viewport.clientHeight;
    const target = link.getBoundingClientRect();
    if (!width || !height || !target.width || !target.height) return;
    const bounds = viewport.getBoundingClientRect();
    const left = bounds.left + viewport.clientLeft;
    const top = bounds.top + viewport.clientTop;
    // Native host navigation uses preventScroll. Reveal within its actual
    // viewport without moving the document or depending on wrapper depth.
    if (target.left < left || target.width > width) viewport.scrollLeft += target.left - left;
    else if (target.right > left + width) viewport.scrollLeft += target.right - left - width;
    if (target.top < top || target.height > height) viewport.scrollTop += target.top - top;
    else if (target.bottom > top + height) viewport.scrollTop += target.bottom - top - height;
  });
}

function isNarrow(browser: HTMLElement): boolean {
  const view = browser.ownerDocument.defaultView;
  const narrowViewport =
    typeof view?.matchMedia === 'function' && view.matchMedia(NARROW_VIEWPORT_QUERY).matches;
  if (narrowViewport) return true;
  const rectWidth = browser.getBoundingClientRect?.().width ?? 0;
  const measuredWidth = rectWidth > 0 ? rectWidth : browser.clientWidth;
  return measuredWidth > 0 && measuredWidth < NARROW_CONTAINER_WIDTH;
}

function setCodeFileBrowserCollapsed(
  browser: HTMLElement,
  collapsed: boolean,
  restoreFocus = false
): void {
  const files = browser.querySelector<HTMLElement>('[data-code-files]');
  if (!files) return;
  const doc = browser.ownerDocument;
  const activeElement = doc.activeElement;
  browser.dataset.filesCollapsed = collapsed ? 'true' : 'false';
  files.hidden = collapsed;
  for (const toggle of browser.querySelectorAll<HTMLElement>('[data-code-files-toggle]')) {
    if (toggle.closest('[data-code-file-browser]') !== browser) continue;
    toggle.setAttribute('aria-expanded', String(!collapsed));
  }
  const activePanel = browser.querySelector<HTMLElement>('[data-code-file-panel]:not([hidden])');
  if (activePanel) refreshCodePanel(activePanel);
  if (restoreFocus) {
    if (collapsed && activeElement instanceof HTMLElement && files.contains(activeElement)) {
      activePanel
        ?.querySelector<HTMLElement>('[data-code-files-toggle="expand"]')
        ?.focus({ preventScroll: true });
    } else if (
      !collapsed &&
      activeElement instanceof HTMLElement &&
      browser.contains(activeElement) &&
      activeElement.dataset.codeFilesToggle === 'expand'
    ) {
      files
        .querySelector<HTMLElement>('[data-code-files-toggle="collapse"]')
        ?.focus({ preventScroll: true });
    }
  }
}

function initCodeFileBrowserCollapse(browser: HTMLElement): void {
  if (collapseControllers.has(browser) || browser.hasAttribute('data-single-file')) return;
  const files = browser.querySelector<HTMLElement>('[data-code-files]');
  if (!files) return;
  const doc = browser.ownerDocument;
  const view = doc.defaultView;
  if (!view || browser.hasAttribute('data-file-browser-fallback')) return;
  // Base Button is eager. Upgrade both controls before syncWidth reveals either one.
  const toggleTag = ensurePreviewWcRegistered('base-button');
  collapseControllers.add(browser);
  // Keep phone and desktop choices separate. A wide-screen preference should
  // not consume the code column when this example first opens on a phone.
  let narrow: boolean | undefined;
  const key = () => `proto-ui:code-files:${narrow ? 'narrow' : 'wide'}`;
  const syncWidth = () => {
    const next = isNarrow(browser);
    if (next === narrow) return;
    narrow = next;
    let collapsed = narrow;
    try {
      const saved = view.sessionStorage.getItem(key());
      if (saved === 'true' || saved === 'false') collapsed = saved === 'true';
    } catch {
      // Sandboxed examples can still use the responsive defaults.
    }
    setCodeFileBrowserCollapsed(browser, collapsed, true);
  };
  const onClick = (event: Event) => {
    // Only the Button's committed activation can move focus or save a preference.
    const toggle = event.target;
    if (
      !(event instanceof view.CustomEvent) ||
      !(toggle instanceof view.HTMLElement) ||
      toggle.localName !== toggleTag ||
      !toggle.hasAttribute('data-code-files-toggle') ||
      toggle.closest('[data-code-file-browser]') !== browser
    )
      return;
    const collapsed = toggle.dataset.codeFilesToggle === 'collapse';
    setCodeFileBrowserCollapsed(browser, collapsed, true);
    try {
      view.sessionStorage.setItem(key(), String(collapsed));
    } catch {
      // Keep the current panel usable without storage.
    }
  };
  syncWidth();
  const observer =
    typeof view.ResizeObserver === 'function' ? new view.ResizeObserver(syncWidth) : null;
  observer?.observe(browser);
  view.addEventListener('resize', syncWidth);
  browser.addEventListener('click', onClick);
  doc.addEventListener(
    'astro:before-swap',
    () => {
      view.removeEventListener('resize', syncWidth);
      browser.removeEventListener('click', onClick);
      observer?.disconnect();
      collapseControllers.delete(browser);
    },
    { once: true }
  );
}

/** Both host examples and standalone files share the public ScrollArea anatomy. */
export function initCodeFileBrowsers(scope: ParentNode = document): void {
  initStandaloneCodeFileBrowsers(scope);
  for (const browser of scope.querySelectorAll<HTMLElement>('[data-code-file-browser]')) {
    initCodeFileBrowserCollapse(browser);
  }
  for (const files of scope.querySelectorAll<HTMLElement>(
    '[data-code-file-browser] [data-code-files]'
  )) {
    installNativeFileReveal(files);
    void enhanceVisibleCodeScrollArea(files).catch((error) => {
      console.error(
        '[CodeFileBrowser] ScrollArea unavailable; retaining native file scrolling.',
        error
      );
    });
  }
}

/** Standalone generated files reuse the same real Tree as host-specific examples. */
export function initStandaloneCodeFileBrowsers(scope: ParentNode = document): void {
  for (const root of scope.querySelectorAll<HTMLElement>('[data-standalone-file-browser]')) {
    if (root.dataset.fileBrowserInit) continue;
    const list = root.querySelector<HTMLElement>('[data-code-file-tabs]');
    if (!list) continue;
    const tabs = [...list.querySelectorAll<HTMLElement>('[data-code-file-tab]')];
    const panels = [...root.querySelectorAll<HTMLElement>('[data-code-file-panel]')];
    const directories = [...list.querySelectorAll<HTMLElement>('[data-code-directory-path]')].map(
      (node) => node.dataset.codeDirectoryPath!
    );
    const select = (index: number, selectedPanel: HTMLElement) => {
      for (const panel of panels) panel.hidden = panel !== selectedPanel;
      for (const [i, tab] of tabs.entries()) tab.dataset.codeFileSelected = String(i === index);
      refreshCodePanel(selectedPanel);
    };
    // Initial state is authored in SSR. Real Tree reads this state before admission.
    tabs.forEach((tab) =>
      tab.setAttribute('aria-selected', String(tab.dataset.codeFileSelected === 'true'))
    );
    try {
      const projection = enhanceCodeExampleTree({
        list,
        tabs,
        panels,
        directories,
        onSelect: select,
      });
      tabs.forEach((tab) => tab.removeAttribute('aria-selected'));
      if (!list.hidden) {
        panels.forEach((panel) => {
          panel.hidden = false;
        });
        root.dataset.fileBrowserFallback = '';
        continue;
      }
      // A previous focused/failed admission may have revealed every source.
      // Restore the authored selection before returning to the bounded layout.
      const selectedTab = tabs.find((tab) => tab.dataset.codeFileSelected === 'true') ?? tabs[0];
      const selectedPanel = panels.find(
        (panel) => panel.id === selectedTab.getAttribute('aria-controls')
      );
      if (selectedPanel) select(tabs.indexOf(selectedTab), selectedPanel);
      root.dataset.fileBrowserInit = '1';
      delete root.dataset.fileBrowserFallback;
      document.addEventListener(
        'astro:before-swap',
        () => {
          projection.destroy();
          panels.forEach((panel) => {
            panel.hidden = false;
          });
          root.dataset.fileBrowserFallback = '';
          delete root.dataset.fileBrowserInit;
        },
        { once: true }
      );
    } catch (error) {
      tabs.forEach((tab) => tab.removeAttribute('aria-selected'));
      panels.forEach((panel) => {
        panel.hidden = false;
      });
      root.dataset.fileBrowserFallback = '';
      setCodeFileBrowserCollapsed(root, false);
      console.error(
        '[CodeFileBrowser] Tree unavailable; retaining native file links and all source.',
        error
      );
    }
  }
}
