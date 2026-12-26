import { LucideChevronDownIcon } from '../generated/compiled/wc/lucide-chevron-down-icon';
import { LucideChevronRightIcon } from '../generated/compiled/wc/lucide-chevron-right-icon';
import { LucideFileBracesIcon } from '../generated/compiled/wc/lucide-file-braces-icon';
import { LucideFileCodeIcon } from '../generated/compiled/wc/lucide-file-code-icon';
import { LucideFileCogIcon } from '../generated/compiled/wc/lucide-file-cog-icon';
import { LucideFileIcon } from '../generated/compiled/wc/lucide-file-icon';
import { LucideFileTextIcon } from '../generated/compiled/wc/lucide-file-text-icon';
import { LucideFolderIcon } from '../generated/compiled/wc/lucide-folder-icon';
import { codeFileIcon } from './code-file-icon';
import { AdaptToWebComponent, setElementProps } from '@proto.ui/adapter-web-component';
import * as shadcn from '@proto.ui/prototypes-shadcn/tree';
import * as brutalist from '@proto.ui/prototypes-brutalist/tree';
import * as bootstrap from '@proto.ui/prototypes-duostrap/tree';
import * as liquid from '@proto.ui/prototypes-liquid-glass/tree';
import { runtimePreviewFamily } from './site-library-family';

const treeDefinitions = {
  shadcn,
  brutalist,
  'duostrap': bootstrap,
  'liquid-glass': liquid,
} as const;

const compiledTreeIcons = {
  down: LucideChevronDownIcon,
  right: LucideChevronRightIcon,
  file: LucideFileIcon,
  'file-code': LucideFileCodeIcon,
  'file-braces': LucideFileBracesIcon,
  'file-cog': LucideFileCogIcon,
  'file-text': LucideFileTextIcon,
  folder: LucideFolderIcon,
} as const;

type CompiledTreeIconElement = HTMLElement & { size?: number };

import { codeFileNodes, codeTreeIndent } from './code-file-tree-model';
export { codeFileNodes, codeTreeIndent } from './code-file-tree-model';

type TreeProjection = { select(index: number): void; destroy(): void };

/** Actual family Tree owns selection, expansion, roving focus and keyboard.
 * This consumer adapts branch activation to expansion while selecting only files. */
export function enhanceCodeExampleTree(options: {
  list: HTMLElement;
  tabs: HTMLElement[];
  panels: HTMLElement[];
  onSelect(index: number, panel: HTMLElement): void;
  directories?: readonly string[];
}): TreeProjection {
  const { list, tabs, panels, onSelect } = options;
  const doc = list.ownerDocument;
  if (list.contains(doc.activeElement) || panels.some((panel) => panel.contains(doc.activeElement)))
    return { select() {}, destroy() {} };
  if (tabs.length !== panels.length || !tabs.length)
    throw new Error('[CodeExample] File controls and source panels must match.');
  const panelsById = new Map(panels.map((panel) => [panel.id, panel]));
  // File links follow directory order; source panels follow authored order.
  const panelsInTabOrder = tabs.map((tab) => {
    const target = tab.getAttribute('aria-controls');
    const panel = target ? panelsById.get(target) : undefined;
    if (!panel) throw new Error('[CodeExample] File controls and source panels must match.');
    return panel;
  });
  if (new Set(panelsInTabOrder).size !== panels.length)
    throw new Error('[CodeExample] File controls and source panels must match.');
  const nodes = codeFileNodes(
    tabs.map((tab) => tab.dataset.codeFilePath ?? tab.textContent?.trim() ?? ''),
    options.directories
  );
  const family = runtimePreviewFamily(list);
  const definitions = treeDefinitions[family];
  for (const [part, proto] of Object.entries({
    root: definitions.treeRoot,
    item: definitions.treeItem,
  })) {
    const tag = `pui-code-example-${family}-tree-${part}`;
    if (!customElements.get(tag))
      customElements.define(tag, AdaptToWebComponent(proto, { register: false }));
  }
  for (const [direction, CompiledIcon] of Object.entries(compiledTreeIcons)) {
    const tag = `pui-code-example-chevron-${direction}`;
    if (!customElements.get(tag)) {
      const Icon: CustomElementConstructor = CompiledIcon;
      customElements.define(tag, class extends Icon {});
    }
  }
  const root = doc.createElement(`pui-code-example-${family}-tree-root`);
  root.dataset.codeExampleTree = family;
  let value = tabs.findIndex((tab) => tab.getAttribute('aria-selected') === 'true');
  if (value < 0) value = 0;
  let expanded = nodes.filter((node) => node.fileIndex === undefined).map((node) => node.key);
  let destroyed = false;
  let queued = false;
  const path = (index: number) => nodes.find((node) => node.fileIndex === index)!.key;
  // Reserve indentation, fixed decorations and a readable filename prefix.
  // The bounded consumer scrollport, not the page, absorbs enlarged text.
  const maxIndent = Math.max(
    ...nodes.map((node) => parseFloat(codeTreeIndent(node.depth, node.fileIndex === undefined)))
  );
  const props = () => ({
    ...(family === 'shadcn' ? { appearance: 'embedded' } : {}),
    value: path(value),
    expandedKeys: expanded,
    a11yLabel: list.getAttribute('aria-label') ?? 'Files',
    surfaceStyle: {
      ...(family === 'brutalist' ? { display: 'block' } : {}),
      minWidth: family === 'shadcn' ? `calc(${maxIndent}rem + 4rem + 10ch)` : '0',
      width: '100%',
    },
  });
  setElementProps(root, props());
  const items = new Map<string, HTMLElement>();
  const groups = new Map<string, HTMLElement>();
  for (const node of nodes) {
    const item = doc.createElement(`pui-code-example-${family}-tree-item`);
    item.dataset.codeTreePath = node.key;
    item.dataset.codeTreeKind = node.fileIndex === undefined ? 'folder' : 'file';
    if (node.fileIndex !== undefined) {
      item.dataset.codeFileIndex = String(node.fileIndex);
      item.id = `${tabs[node.fileIndex].id}-tree`;
      item.setAttribute('aria-controls', panelsInTabOrder[node.fileIndex].id);
    }
    // Indentation is consumer layout; the actual Tree owns all state paint.
    setElementProps(item, {
      nodeKey: node.key,
      parentKey: node.parentKey,
      textValue: node.name,
      ...(family === 'shadcn' ? { appearance: 'embedded' } : {}),
      surfaceStyle: {
        paddingInlineStart:
          family === 'shadcn'
            ? codeTreeIndent(node.depth, node.fileIndex === undefined)
            : `${0.5 + node.depth * 0.75}rem`,
        paddingInlineEnd: '0.5rem',
        overflowWrap: 'anywhere',
        ...(family === 'brutalist' ? { minHeight: '2.75rem', fontSize: '0.8125rem' } : {}),
      },
    });
    const hasChildren = nodes.some((child) => child.parentKey === node.key);
    if (node.fileIndex === undefined && !hasChildren) item.dataset.codeTreeEmpty = 'true';
    if (node.fileIndex === undefined && hasChildren) {
      for (const direction of ['down', 'right']) {
        const glyph = doc.createElement(
          `pui-code-example-chevron-${direction}`
        ) as CompiledTreeIconElement;
        glyph.dataset.codeTreeChevron = direction;
        glyph.setAttribute('aria-hidden', 'true');
        glyph.hidden = direction === 'right';
        glyph.size = family === 'shadcn' ? 16 : 14;
        // Keep display on the stylesheet rule so the [hidden] toggle in publish()
        // always wins; an inline display would override UA [hidden] { display:none }.
        glyph.style.flex = 'none';
        glyph.style.alignItems = 'center';
        glyph.style.justifyContent = 'center';
        glyph.style.lineHeight = '0';
        glyph.style.transformOrigin = 'center';
        glyph.style.pointerEvents = 'none';
        item.append(glyph);
      }
    }
    if (node.fileIndex !== undefined || !hasChildren) {
      const spacer = doc.createElement('span');
      spacer.dataset.codeTreeChevronSpacer = '';
      spacer.setAttribute('aria-hidden', 'true');
      const slotWidth = family === 'shadcn' ? '1rem' : '0.875rem';
      spacer.style.cssText = `width:${slotWidth};flex:none;pointer-events:none`;
      item.append(spacer);
    }
    if (family === 'shadcn') {
      const iconKind = node.fileIndex === undefined ? 'folder' : codeFileIcon(node.key);
      const icon = doc.createElement(
        `pui-code-example-chevron-${iconKind}`
      ) as CompiledTreeIconElement;
      icon.dataset.codeTreeIcon = iconKind;
      icon.setAttribute('aria-hidden', 'true');
      icon.size = 16;
      icon.style.display = 'inline-flex';
      icon.style.alignItems = 'center';
      icon.style.justifyContent = 'center';
      icon.style.lineHeight = '0';
      icon.style.flex = 'none';
      icon.style.pointerEvents = 'none';
      item.append(icon);
    }
    const label = doc.createElement('span');
    label.dataset.codeTreeLabel = '';
    label.textContent =
      family === 'shadcn' ? node.name : node.fileIndex === undefined ? `${node.name}/` : node.name;
    // File-navigation text may truncate visually, never in its accessible name.
    // The full canonical path remains available on hover and in the source caption.
    label.title = node.key;
    item.title = node.key;
    label.style.cssText =
      family === 'shadcn'
        ? `min-width:${node.fileIndex === undefined ? 'max-content' : '10ch'};flex:1 ${node.fileIndex === undefined ? '0' : '1'} auto;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;align-self:center`
        : 'min-width:0;flex:1 1 auto;overflow-wrap:anywhere;align-self:center';
    item.append(label);
    if (node.fileIndex === undefined && !hasChildren) {
      const empty = doc.createElement('small');
      empty.textContent = ` (${list.dataset.emptyDirectoryLabel ?? 'empty'})`;
      empty.style.cssText =
        family === 'shadcn'
          ? 'flex:0 1 auto;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis'
          : 'flex:none;white-space:nowrap';
      empty.id = `${tabs[0].id}-empty-${items.size}`;
      empty.setAttribute('aria-hidden', 'true');
      item.setAttribute('aria-describedby', empty.id);
      item.title = `${node.key} (${list.dataset.emptyDirectoryLabel ?? 'empty'})`;
      item.append(empty);
    }
    if (family === 'shadcn') {
      // Non-semantic layout wrappers preserve the real Tree's canonical model.
      // Root siblings keep the family 6px gap; nested siblings use 4px.
      const branch = doc.createElement('div');
      branch.dataset.codeTreeLayout = node.key;
      branch.style.cssText = 'display:flex;flex-direction:column;min-width:0';
      branch.append(item);
      (groups.get(node.parentKey) ?? root).append(branch);
      if (node.fileIndex === undefined) {
        const children = doc.createElement('div');
        children.dataset.codeTreeChildren = node.key;
        children.style.cssText = 'display:flex;flex-direction:column;gap:0.25rem;min-width:0';
        branch.append(children);
        groups.set(node.key, children);
      }
    } else root.append(item);
    items.set(node.key, item);
  }
  const originalHidden = list.hidden;
  const originals = panels.map((panel) => ({
    panel,
    role: panel.getAttribute('role'),
    label: panel.getAttribute('aria-labelledby'),
  }));
  const publish = () => {
    if (queued || destroyed) return;
    queued = true;
    queueMicrotask(() => {
      queued = false;
      if (!destroyed) {
        setElementProps(root, props());
        for (const node of nodes)
          if (node.fileIndex === undefined) {
            const item = items.get(node.key)!;
            const children = groups.get(node.key);
            if (children) {
              children.hidden = !expanded.includes(node.key);
              children.style.display = children.hidden ? 'none' : 'flex';
            }
            item.querySelectorAll<HTMLElement>('[data-code-tree-chevron]').forEach((glyph) => {
              glyph.hidden =
                (glyph.dataset.codeTreeChevron === 'down') !== expanded.includes(node.key);
            });
          }
      }
    });
  };
  const change = (event: Event) => {
    if (event.target !== root || destroyed) return;
    const key = (event as CustomEvent<{ value?: unknown }>).detail?.value;
    const node = nodes.find((node) => node.key === key);
    if (!node) return;
    if (node.fileIndex === undefined) {
      if (!nodes.some((child) => child.parentKey === node.key)) {
        publish();
        return;
      }
      expanded = expanded.includes(node.key)
        ? expanded.filter((key) => key !== node.key)
        : [...expanded, node.key];
    } else {
      value = node.fileIndex;
      onSelect(value, panelsInTabOrder[value]);
    }
    publish();
  };
  const expand = (event: Event) => {
    if (event.target !== root || destroyed) return;
    const next = (event as CustomEvent<{ expandedKeys?: unknown }>).detail?.expandedKeys;
    if (
      !Array.isArray(next) ||
      next.some((key) => !nodes.some((node) => node.key === key && node.fileIndex === undefined))
    )
      return;
    expanded = [...new Set(next)] as string[];
    publish();
  };
  const revealFocusedLabel = (event: FocusEvent) => {
    const target = event.target;
    if (!(target instanceof HTMLElement)) return;
    const label = target
      .closest('[data-code-tree-path]')
      ?.querySelector<HTMLElement>('[data-code-tree-label]');
    const scrollport = root.closest<HTMLElement>('[data-code-tree-scroll]');
    if (!label || !scrollport) return;
    const text = label.getBoundingClientRect();
    const port = scrollport.getBoundingClientRect();
    if (text.left < port.left || text.width > scrollport.clientWidth)
      scrollport.scrollLeft += text.left - port.left;
    else if (text.right > port.left + scrollport.clientWidth)
      scrollport.scrollLeft += text.right - port.left - scrollport.clientWidth;
  };
  const destroy = () => {
    if (destroyed) return;
    destroyed = true;
    root.removeEventListener('focusin', revealFocusedLabel);
    root.removeEventListener('valueChange', change);
    root.removeEventListener('expandedChange', expand);
    root.remove();
    list.hidden = originalHidden;
    for (const { panel, role, label } of originals) {
      if (role === null) panel.removeAttribute('role');
      else panel.setAttribute('role', role);
      if (label === null) panel.removeAttribute('aria-labelledby');
      else panel.setAttribute('aria-labelledby', label);
    }
  };
  try {
    root.addEventListener('focusin', revealFocusedLabel);
    root.addEventListener('valueChange', change);
    root.addEventListener('expandedChange', expand);
    list.after(root);
    if (
      root.getAttribute('role') !== 'tree' ||
      [...items.values()].some((item) => item.getAttribute('role') !== 'treeitem')
    )
      throw new Error('[CodeExample] Tree did not initialize; native file controls retained.');
    if (list.contains(doc.activeElement)) {
      destroy();
      return { select() {}, destroy() {} };
    }
    panelsInTabOrder.forEach((panel, index) => {
      panel.setAttribute('role', 'region');
      panel.setAttribute('aria-labelledby', items.get(path(index))!.id);
    });
    list.hidden = true;
  } catch (error) {
    destroy();
    throw error;
  }
  return {
    select(index) {
      if (destroyed || index < 0 || index >= tabs.length) return;
      value = index;
      const targetKey = path(index);
      const missingFolders: string[] = [];
      let parentKey = nodes.find((node) => node.fileIndex === index)?.parentKey ?? '';
      while (parentKey) {
        if (!expanded.includes(parentKey) && !missingFolders.includes(parentKey)) {
          missingFolders.push(parentKey);
        }
        parentKey = nodes.find((node) => node.key === parentKey)?.parentKey ?? '';
      }
      if (missingFolders.length > 0) expanded = [...expanded, ...missingFolders];
      publish();
      // Reveal after publish()'s microtask has applied expanded/hidden layout,
      // scrolling only the tree viewport and never the document.
      queueMicrotask(() => {
        if (destroyed) return;
        const item = items.get(targetKey);
        if (!item || !item.isConnected) return;
        const scrollport =
          item.closest<HTMLElement>('[data-code-scroll-viewport]') ??
          item.closest<HTMLElement>('[data-code-tree-scroll]');
        if (!scrollport) return;
        const bounds = scrollport.getBoundingClientRect();
        const target = item.getBoundingClientRect();
        if (!bounds.width || !bounds.height || !target.width || !target.height) return;
        const left = bounds.left + scrollport.clientLeft;
        const top = bounds.top + scrollport.clientTop;
        if (target.top < top) scrollport.scrollTop += target.top - top;
        else if (target.bottom > top + scrollport.clientHeight)
          scrollport.scrollTop += target.bottom - (top + scrollport.clientHeight);
        if (target.left < left) scrollport.scrollLeft += target.left - left;
        else if (target.right > left + scrollport.clientWidth)
          scrollport.scrollLeft += target.right - (left + scrollport.clientWidth);
      });
    },
    destroy,
  };
}
