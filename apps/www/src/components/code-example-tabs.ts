import { runtimePreviewFamily, type PreviewControlFamily } from './site-library-family';
import {
  getCompiledPreviewWcCtor,
  getCompiledPreviewWcRegistration,
  prepareCompiledPreviewWc,
} from './PrototypePreviewer/wc-registry';
import {
  UNDERLINE_TAB_TRIGGER_SURFACE_STYLE,
  underlineTabsListSurfaceStyle,
} from './underline-tabs-style';

const PARTS = ['root', 'list', 'trigger', 'content'] as const;
type TabPart = (typeof PARTS)[number];

type TabProps = Record<string, unknown> & { surfaceStyle: Record<string, string> };

type TabTriggerFocusExposes = {
  focusVisible: { get(): boolean };
  disabled: { get(): boolean };
  focusSelf(options: { reason: string; preventScroll?: boolean }): void;
};

export type SiteTabTrigger = HTMLElement & {
  focusSelf(options: { reason: string; preventScroll?: boolean }): void;
  focusVisible: boolean;
  disabled: boolean;
  getExposes(): TabTriggerFocusExposes;
};

function writeProps(node: HTMLElement, props: TabProps) {
  const host = node as HTMLElement & {
    setProps?: (inputs: Record<string, unknown>) => void;
  };
  if (typeof host.setProps !== 'function') return;
  const { surfaceStyle, ...inputs } = props;
  host.setProps({ ...inputs, styleProjection: () => surfaceStyle });
}

/**
 * Build family Tabs elements exclusively from compiled WC registrations.
 * Native fallback controls stay in place until every part's load() resolves;
 * missing compiled parts never import or fall back to an Adapter.
 */
export function tabElements(
  doc: Document,
  family: PreviewControlFamily,
  scope: 'code-example' | 'install-command' | 'runtime'
) {
  const registry = doc.defaultView!.customElements;
  const tags: Record<TabPart, string> = {
    root: `pui-${scope}-${family}-tabs-root`,
    list: `pui-${scope}-${family}-tabs-list`,
    trigger: `pui-${scope}-${family}-tabs-trigger`,
    content: `pui-${scope}-${family}-tabs-content`,
  };
  const tracked = new Set<HTMLElement>();
  const latest = new WeakMap<HTMLElement, TabProps>();

  const tasks = PARTS.map(async (part) => {
    const id = `${family}-tabs-${part}`;
    const registration = getCompiledPreviewWcRegistration(id);
    if (!registration) return id;
    try {
      await prepareCompiledPreviewWc(id);
    } catch {
      return id;
    }
    const ctor = getCompiledPreviewWcCtor(id);
    if (!ctor) return id;
    const tag = tags[part];
    if (!registry.get(tag)) {
      // Subclass per surface tag so multiple strips never share a registry entry.
      registry.define(tag, class extends ctor {});
    }
    return null;
  });

  const ready = Promise.all(tasks).then((results) => ({
    missing: results.filter((id): id is string => id !== null),
  }));

  const replayProps = () => {
    for (const node of tracked) {
      const props = latest.get(node);
      if (props) writeProps(node, props);
    }
  };

  const update = (node: HTMLElement, props: TabProps) => {
    latest.set(node, props);
    writeProps(node, props);
  };

  const element = (part: TabPart, props: TabProps): HTMLElement => {
    const node = doc.createElement(tags[part]);
    tracked.add(node);
    update(node, props);
    return node;
  };

  return { element, update, ready, replayProps };
}

/** Reveal only along the tab strip; never scroll the document vertically. */
export function revealCodeExampleTab(tab: HTMLElement, viewport: HTMLElement): void {
  const bounds = viewport.getBoundingClientRect();
  const target = tab.getBoundingClientRect();
  if (!bounds.width || !target.width) return;
  if (target.left < bounds.left) viewport.scrollLeft += target.left - bounds.left;
  else if (target.right > bounds.right) viewport.scrollLeft += target.right - bounds.right;
}

export type TabProjection = { select(index: number): void; destroy(): void };

/** The documentation's Tabs family is independent of the example's host. */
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
  // Host strips stay on a single row with native prototype Tabs styling and
  // reveal clipped tabs horizontally on narrow viewports. File strips wrap.
  const isHostStrip = list.hasAttribute('data-code-host-tabs');
  const { element, update, ready, replayProps } = tabElements(doc, family, 'code-example');
  let value = Math.max(
    0,
    tabs.findIndex((tab) => tab.getAttribute('aria-selected') === 'true')
  );
  let destroyed = false;
  let placed = false;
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
    variant: isHostStrip ? 'line' : 'default',
    a11yLabel: list.getAttribute('aria-label') ?? 'Code example',
    loop: false,
    surfaceStyle: isHostStrip
      ? underlineTabsListSurfaceStyle(family)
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
        ? UNDERLINE_TAB_TRIGGER_SURFACE_STYLE
        : {
            flex: '0 1 auto',
            minWidth: '0',
            maxWidth: '100%',
            height: 'auto',
            whiteSpace: 'normal',
            overflowWrap: 'anywhere',
          },
    });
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
        update(root, {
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
  const restorePanels = () => {
    for (const { panel, marker, role, labelledBy } of originals) {
      if (marker.parentNode) marker.replaceWith(panel);
      if (role !== null) panel.setAttribute('role', role);
      else panel.removeAttribute('role');
      if (labelledBy !== null) panel.setAttribute('aria-labelledby', labelledBy);
      else panel.removeAttribute('aria-labelledby');
    }
  };
  const destroy = () => {
    if (destroyed) return;
    destroyed = true;
    if (revealFrame !== undefined) view?.cancelAnimationFrame?.(revealFrame);
    revealFrame = undefined;
    root.removeEventListener('valueChange', change);
    projectedList.removeEventListener('focusin', onFocus);
    resize?.disconnect();
    if (placed) restorePanels();
    root.remove();
    strip.hidden = previousHidden;
  };
  void ready.then(({ missing }) => {
    if (destroyed) return;
    if (missing.length) {
      // No compiled adapter fallback: native tabs stay visible and interactive.
      list.dataset.missingCompiledTabs = missing.join(',');
      destroy();
      return;
    }
    try {
      for (const [index, { panel, marker }] of originals.entries()) {
        panel.before(marker);
        panel.removeAttribute('role');
        panel.removeAttribute('aria-labelledby');
        contents[index].append(panel);
      }
      root.addEventListener('valueChange', change);
      strip.after(root);
      placed = true;
      doc.defaultView?.customElements.upgrade?.(root);
      replayProps();
      // Keep the working native controls if a real Tabs owner fails to initialize.
      if (
        projectedList.getAttribute('role') !== 'tablist' ||
        !triggers.every((trigger) => trigger.getAttribute('role') === 'tab') ||
        !contents.every((content) => {
          // Compiled presence keeps the slot inside a physical panel root.
          const panel = content.querySelector('[role="tabpanel"]') ?? content.firstElementChild ?? content;
          return panel?.getAttribute('role') === 'tabpanel';
        })
      ) {
        destroy();
        return;
      }
      // Do not steal a keyboard interaction already in progress during hydration.
      if (strip.contains(doc.activeElement)) {
        destroy();
        return;
      }
      strip.hidden = true;
      projectedList.addEventListener('focusin', onFocus);
      resize?.observe(projectedList);
      updateOverflow();
    } catch {
      destroy();
    }
  });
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
  const { element, update, ready, replayProps } = tabElements(doc, family, 'install-command');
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
        update(root, {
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
  void ready.then(({ missing }) => {
    if (destroyed) return;
    if (missing.length) {
      container.dataset.missingCompiledTabs = missing.join(',');
      destroy();
      return;
    }
    root.addEventListener('valueChange', change);
    container.after(root);
    doc.defaultView?.customElements.upgrade?.(root);
    replayProps();
    if (
      projectedList.getAttribute('role') !== 'tablist' ||
      !triggers.every((trigger) => trigger.getAttribute('role') === 'tab')
    ) {
      destroy();
      return;
    }
    if (container.contains(doc.activeElement)) {
      destroy();
      return;
    }
    container.hidden = true;
  });
  return {
    select(manager) {
      if (destroyed || !managers.includes(manager) || manager === value) return;
      value = manager;
      publishValue();
    },
    destroy,
  };
}
