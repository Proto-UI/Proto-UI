import { AdaptToWebComponent, setElementProps } from '@proto.ui/adapter-web-component';
import * as shadcn from '@proto.ui/prototypes-shadcn/tabs';
import * as brutalist from '@proto.ui/prototypes-brutalist/tabs';
import * as bootstrap from '@proto.ui/prototypes-duostrap/tabs';
import * as liquid from '@proto.ui/prototypes-liquid-glass/tabs';
import { runtimePreviewFamily } from './site-library-family';

const familyDefinitions = {
  shadcn,
  brutalist,
  'duostrap': bootstrap,
  'liquid-glass': liquid,
} as const;

/** Reveal only along the tab strip; never scroll the document vertically. */
export function revealCodeExampleTab(tab: HTMLElement, viewport: HTMLElement): void {
  const bounds = viewport.getBoundingClientRect();
  const target = tab.getBoundingClientRect();
  if (!bounds.width || !target.width) return;
  if (target.left < bounds.left) viewport.scrollLeft += target.left - bounds.left;
  else if (target.right > bounds.right) viewport.scrollLeft += target.right - bounds.right;
}

export type TabProjection = { select(index: number): void; destroy(): void };

/** Progressive legacy chrome, like runtime-tabs.ts: real family Tabs rendered
 * by WC, independently of the host whose source is being read. This is not a
 * claim that CodeExample has joined the page-wide runtime transaction. */
export function enhanceCodeExampleTabs(options: {
  list: HTMLElement;
  tabs: HTMLElement[];
  panels: HTMLElement[];
  onSelect(index: number): void;
}): TabProjection {
  const { list, tabs, panels, onSelect } = options;
  const doc = list.ownerDocument;
  const view = doc.defaultView;
  const active = doc.activeElement;
  if (list.contains(active) || panels.some((panel) => panel.contains(active))) {
    return { select() {}, destroy() {} };
  }
  const family = runtimePreviewFamily(list);
  // CodeExample host strips carry an explicit horizontal-overflow hint and may
  // reveal clipped tabs. File tabs wrap in place like standard Tabs and never
  // become a scroll container in the page.
  const isHostStrip = list.hasAttribute('data-code-host-tabs');
  const definitions = familyDefinitions[family];
  const entries = {
    root: definitions.tabsRoot,
    list: definitions.tabsList,
    trigger: definitions.tabsTrigger,
    content: definitions.tabsContent,
  };
  for (const [part, proto] of Object.entries(entries)) {
    const tag = `pui-code-example-${family}-tabs-${part}`;
    if (!customElements.get(tag)) {
      customElements.define(tag, AdaptToWebComponent(proto, { register: false }));
    }
  }
  const element = (part: keyof typeof entries, props: Record<string, unknown>) => {
    const node = doc.createElement(`pui-code-example-${family}-tabs-${part}`);
    setElementProps(node, props);
    return node;
  };
  let value = Math.max(
    0,
    tabs.findIndex((tab) => tab.getAttribute('aria-selected') === 'true')
  );
  let destroyed = false;
  const rootProps = () => ({
    value: String(value),
    orientation: 'horizontal',
    activationMode: 'automatic',
    ...(family === 'shadcn' ? { styleProfile: 'rhea' } : {}),
  });
  const root = element('root', {
    ...rootProps(),
    surfaceStyle: { display: 'block', minWidth: '0', width: '100%' },
  });
  root.dataset.codeExampleTabsProjection = family;
  const projectedList = element('list', {
    variant: isHostStrip && family === 'shadcn' ? 'line' : 'default',
    a11yLabel: list.getAttribute('aria-label') ?? 'Code example',
    loop: false,
    surfaceStyle: isHostStrip
      ? {
          maxWidth: '100%',
          overflowX: 'auto',
          height: 'auto',
          minHeight: '2.75rem',
          alignItems: 'center',
          justifyContent: 'flex-start',
          flexWrap: 'nowrap',
        }
      : {
          maxWidth: '100%',
          height: 'auto',
          overflowX: 'visible',
          overflowY: 'visible',
          justifyContent: 'flex-start',
          flexWrap: 'wrap',
        },
  });
  projectedList.style.setProperty('scrollbar-width', 'none');
  projectedList.dataset.codeExampleTablist = isHostStrip ? 'host' : 'file';
  root.append(projectedList);
  const originals = panels.map((panel) => ({
    panel,
    marker: doc.createComment('code-example-source'),
    role: panel.getAttribute('role'),
    labelledBy: panel.getAttribute('aria-labelledby'),
  }));
  if (panels.length !== tabs.length) throw new Error('[CodeExample] Tabs and panels must match.');
  const triggers: HTMLElement[] = [];
  const contents: HTMLElement[] = [];
  for (const [index, tab] of tabs.entries()) {
    const trigger = element('trigger', {
      value: String(index),
      surfaceStyle: isHostStrip
        ? { minHeight: '2.75rem', flex: 'none' }
        : {
            flex: '0 1 auto',
            minWidth: '0',
            maxWidth: '100%',
            height: 'auto',
            whiteSpace: 'normal',
            overflowWrap: 'anywhere',
          },
    });
    // Astro preserves formatting whitespace around authored labels. Keep the
    // projected label exact without touching source-code whitespace.
    trigger.textContent = tab.dataset.codeHostName ?? tab.textContent?.trim() ?? '';
    if (tab.dataset.codeHostName) trigger.dataset.codeHostName = tab.dataset.codeHostName;
    if (tab.dataset.cliFilePath) trigger.dataset.cliFilePath = tab.dataset.cliFilePath;
    if (tab.title) trigger.title = tab.title;
    if (tab.dataset.codeHostAvailability) {
      const status = doc.createElement('span');
      status.dataset.codeHostStatus = '';
      status.textContent = ` · ${tab.dataset.codeHostAvailability}`;
      trigger.append(status);
      trigger.dataset.codeHostAvailability = tab.dataset.codeHostAvailability;
    }
    trigger.dataset.codeExampleProjectedTab = String(index);
    projectedList.append(trigger);
    triggers.push(trigger);
    const content = element('content', {
      value: String(index),
      keepMounted: true,
      surfaceStyle: { margin: '0', minWidth: '0' },
    });
    const original = originals[index];
    if (!original) throw new Error('[CodeExample] Missing source panel for Tabs.');
    contents.push(content);
    root.append(content);
  }
  const strip = list.parentElement?.hasAttribute('data-code-toolbar') ? list.parentElement : list;
  const previousHidden = strip.hidden;
  const reveal = () => {
    if (hint) hint.hidden = projectedList.scrollWidth <= projectedList.clientWidth + 1;
    revealCodeExampleTab(triggers[value], projectedList);
  };
  let revealFrame: number | undefined;
  const scheduleReveal = () => {
    if (destroyed || !isHostStrip || revealFrame !== undefined) return;
    if (typeof view?.requestAnimationFrame !== 'function') {
      reveal();
      return;
    }
    // Selection still commits in its original microtask. Read layout after all
    // owners have published, instead of forcing layout between their writes.
    revealFrame = view.requestAnimationFrame(() => {
      revealFrame = undefined;
      if (!destroyed) reveal();
    });
  };
  const onFocus = (event: Event) => {
    if (!isHostStrip) return;
    const index = triggers.findIndex((trigger) => trigger.contains(event.target as Node));
    if (index >= 0) revealCodeExampleTab(triggers[index], projectedList);
  };
  const hint = isHostStrip
    ? list.closest('[data-code-example]')?.querySelector<HTMLElement>('[data-code-host-overflow]')
    : null;
  const hintMarker = hint ? doc.createComment('code-example-host-hint') : null;
  const updateOverflow = () => {
    if (destroyed) return;
    scheduleReveal();
  };
  const resize =
    typeof doc.defaultView?.ResizeObserver === 'function'
      ? new doc.defaultView.ResizeObserver(updateOverflow)
      : null;
  let queued = false;
  const publishValue = () => {
    if (queued || destroyed) return;
    queued = true;
    queueMicrotask(() => {
      queued = false;
      if (!destroyed) {
        setElementProps(root, {
          ...rootProps(),
          surfaceStyle: { display: 'block', minWidth: '0', width: '100%' },
        });
        scheduleReveal();
      }
    });
  };
  const change = (event: Event) => {
    if (destroyed || event.target !== root) return;
    const next = Number((event as CustomEvent<{ value?: unknown }>).detail?.value);
    if (!Number.isInteger(next) || next < 0 || next >= tabs.length || next === value) return;
    value = next;
    onSelect(next);
    publishValue();
  };
  const destroy = () => {
    if (destroyed) return;
    destroyed = true;
    if (revealFrame !== undefined) view?.cancelAnimationFrame?.(revealFrame);
    revealFrame = undefined;
    root.removeEventListener('valueChange', change);
    projectedList.removeEventListener('focusin', onFocus);
    resize?.disconnect();
    if (hint && hintMarker?.parentNode) hintMarker.replaceWith(hint);
    if (hint) hint.hidden = false;
    for (const { panel, marker, role, labelledBy } of originals) {
      if (marker.parentNode) marker.replaceWith(panel);
      if (role !== null) panel.setAttribute('role', role);
      if (labelledBy !== null) panel.setAttribute('aria-labelledby', labelledBy);
    }
    root.remove();
    strip.hidden = previousHidden;
  };
  try {
    for (const [index, { panel, marker }] of originals.entries()) {
      panel.before(marker);
      panel.removeAttribute('role');
      panel.removeAttribute('aria-labelledby');
      contents[index].append(panel);
    }
    root.addEventListener('valueChange', change);
    strip.after(root);
    // Keep the working native controls if a real Tabs owner fails to initialize.
    if (
      projectedList.getAttribute('role') !== 'tablist' ||
      !triggers.every((trigger) => trigger.getAttribute('role') === 'tab') ||
      !contents.every((content) => content.getAttribute('role') === 'tabpanel')
    ) {
      destroy();
      throw new Error(
        '[CodeExample] Tabs projection did not initialize; native controls retained.'
      );
    }
    // Do not steal a keyboard interaction already in progress during hydration.
    if (strip.contains(doc.activeElement)) {
      destroy();
      return { select() {}, destroy() {} };
    }
    if (hint && hintMarker) {
      hint.before(hintMarker);
      projectedList.after(hint);
    }
    strip.hidden = true;
    projectedList.addEventListener('focusin', onFocus);
    resize?.observe(projectedList);
    updateOverflow();
  } catch (error) {
    destroy();
    throw error;
  }
  return {
    select(index) {
      if (destroyed || index < 0 || index >= tabs.length) return;
      value = index;
      publishValue();
    },
    destroy,
  };
}

export type InstallCommandTabsProjection = {
  select(manager: string): void;
  destroy(): void;
};

/** Real family Tabs strip for InstallCommandCard package-manager selection. */
export function enhanceInstallCommandTabs(options: {
  container: HTMLElement;
  managers: readonly string[];
  activeManager: string;
  panelIds: ReadonlyMap<string, string>;
  label: string;
  onSelect(manager: string): void;
}): InstallCommandTabsProjection {
  const { container, managers, panelIds, label, onSelect } = options;
  const doc = container.ownerDocument;
  if (container.contains(doc.activeElement)) {
    return { select() {}, destroy() {} };
  }
  const family = runtimePreviewFamily(container);
  const definitions = familyDefinitions[family];
  const entries = {
    root: definitions.tabsRoot,
    list: definitions.tabsList,
    trigger: definitions.tabsTrigger,
  };
  for (const [part, proto] of Object.entries(entries)) {
    const tag = `pui-install-command-${family}-tabs-${part}`;
    if (!customElements.get(tag)) {
      customElements.define(tag, AdaptToWebComponent(proto, { register: false }));
    }
  }
  const element = (part: keyof typeof entries, props: Record<string, unknown>) => {
    const node = doc.createElement(`pui-install-command-${family}-tabs-${part}`);
    setElementProps(node, props);
    return node;
  };
  let value = managers.includes(options.activeManager) ? options.activeManager : managers[0]!;
  let destroyed = false;
  const rootProps = () => ({
    value,
    orientation: 'horizontal',
    activationMode: 'automatic',
    ...(family === 'shadcn' ? { styleProfile: 'new-york-v4' } : {}),
  });
  const root = element('root', {
    ...rootProps(),
    surfaceStyle: { display: 'inline-flex', minWidth: '0', maxWidth: '100%' },
  });
  root.dataset.installCommandTabsProjection = family;
  const projectedList = element('list', {
    variant: 'default',
    a11yLabel: label,
    loop: true,
    surfaceStyle:
      family === 'shadcn'
        ? {
            maxWidth: '100%',
            overflowX: 'auto',
            background: 'transparent',
            padding: '0',
            height: 'auto',
            gap: '0.125rem',
            justifyContent: 'flex-start',
            flexWrap: 'nowrap',
          }
        : {
            maxWidth: '100%',
            overflowX: 'auto',
            height: 'auto',
            justifyContent: 'flex-start',
            flexWrap: 'nowrap',
          },
  });
  projectedList.style.setProperty('scrollbar-width', 'none');
  projectedList.dataset.installCommandTablist = '';
  root.append(projectedList);
  const triggers: HTMLElement[] = [];
  for (const manager of managers) {
    const trigger = element('trigger', {
      value: manager,
      surfaceStyle:
        family === 'shadcn'
          ? {
              flex: 'none',
              height: '1.75rem',
              paddingInline: '0.5rem',
              paddingBlock: '0.125rem',
              fontFamily: 'var(--font-mono)',
              fontSize: '0.8125rem',
              lineHeight: '1.25rem',
              boxShadow: 'none',
            }
          : {
              flex: 'none',
              fontFamily: 'var(--font-mono)',
              fontSize: '0.8125rem',
            },
    });
    trigger.textContent = manager;
    trigger.dataset.managerTab = manager;
    trigger.dataset.installCommandProjectedTab = manager;
    const panelId = panelIds.get(manager);
    if (panelId) trigger.setAttribute('aria-controls', panelId);
    projectedList.append(trigger);
    triggers.push(trigger);
  }
  const previousHidden = container.hidden;
  let queued = false;
  const publishValue = () => {
    if (queued || destroyed) return;
    queued = true;
    queueMicrotask(() => {
      queued = false;
      if (!destroyed) {
        setElementProps(root, {
          ...rootProps(),
          surfaceStyle: { display: 'inline-flex', minWidth: '0', maxWidth: '100%' },
        });
      }
    });
  };
  const change = (event: Event) => {
    if (destroyed || event.target !== root) return;
    const next = (event as CustomEvent<{ value?: unknown }>).detail?.value;
    if (typeof next !== 'string' || !managers.includes(next) || next === value) return;
    value = next;
    onSelect(next);
    publishValue();
  };
  const destroy = () => {
    if (destroyed) return;
    destroyed = true;
    root.removeEventListener('valueChange', change);
    root.remove();
    container.hidden = previousHidden;
  };
  try {
    root.addEventListener('valueChange', change);
    container.after(root);
    if (
      projectedList.getAttribute('role') !== 'tablist' ||
      !triggers.every((trigger) => trigger.getAttribute('role') === 'tab')
    ) {
      destroy();
      throw new Error('[InstallCommandCard] Tabs projection did not initialize.');
    }
    if (container.contains(doc.activeElement)) {
      destroy();
      return { select() {}, destroy() {} };
    }
    container.hidden = true;
  } catch (error) {
    destroy();
    throw error;
  }
  return {
    select(manager) {
      if (destroyed || !managers.includes(manager) || manager === value) return;
      value = manager;
      publishValue();
    },
    destroy,
  };
}
