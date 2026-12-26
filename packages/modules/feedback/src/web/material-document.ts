import { runAllSteps } from '@proto.ui/core/internal';
import { TOUCH_LIGHT_MARK } from './touch-light';

// 触光读取层叠样式时会临时移除再写回 color。只忽略它在声明列表中的位置变化，
// 保留颜色值、优先级及其余声明的顺序，避免两个观察器反复触发对方。
function inlineStyle(root: HTMLElement) {
  if (!root.hasAttribute(TOUCH_LIGHT_MARK)) return root.getAttribute('style');
  const { style } = root;
  const values = [style.getPropertyValue('color'), style.getPropertyPriority('color')];
  for (let i = 0; i < style.length; i++) {
    const name = style.item(i);
    if (name !== 'color')
      values.push(name, style.getPropertyValue(name), style.getPropertyPriority(name));
  }
  return values.join('\0');
}

export function glassLevel(doc: Document) {
  const value = doc.documentElement?.dataset.glassLevel;
  return value === 'off' || value === 'light' ? value : 'full';
}

// A removal may be an adoption of an entire subtree, even when neither the
// surface's size nor its explicit preferences changed. Share one observer.
const watches = new WeakMap<
  Document,
  { observer: MutationObserver; listeners: Map<() => void, () => boolean> }
>();

function containingShadow(node: Node): ShadowRoot | undefined {
  const tree = node.getRootNode();
  return tree.nodeType === 11 && 'host' in tree ? (tree as ShadowRoot) : undefined;
}

export function observeMaterialDocument(root: HTMLElement, invalidate: () => void) {
  const doc = root.ownerDocument;
  const Observer = doc.defaultView?.MutationObserver;
  if (!Observer) return;
  let watch = watches.get(doc);
  if (!watch) {
    const listeners = new Map<() => void, () => boolean>();
    let level = glassLevel(doc);
    const observer = new Observer((records) => {
      const next = glassLevel(doc);
      const changed = level !== next;
      level = next;
      if (!changed && !records.some((record) => record.type === 'childList')) return;
      // A refresh may replace a view or throw while publishing its sample. Keep
      // this delivery bound to the views that witnessed the document change.
      let pending: (() => void)[] | undefined;
      for (const [refresh, moved] of listeners) {
        if (moved() || changed) (pending ??= []).push(refresh);
      }
      if (pending) runAllSteps(pending);
    });
    observer.observe(doc, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['data-glass-level'],
    });
    watch = { observer, listeners };
    watches.set(doc, watch);
  }
  // A document observer cannot see a removal inside a shadow tree. Reuse the
  // surface observer for each boundary, including an outer shadow host's move.
  let connected = root.isConnected;
  let shadows: ShadowRoot[] | undefined;
  let paintedStyle = inlineStyle(root);
  const attributes = new Observer((records) => {
    if (
      (records.some((record) => record.type === 'childList') && moved()) ||
      records.some((record) => record.type === 'attributes' && record.attributeName !== 'style') ||
      inlineStyle(root) !== paintedStyle
    )
      invalidate();
  });
  function observe() {
    attributes.disconnect();
    attributes.observe(root, {
      attributeFilter: ['class', 'style', 'hidden', 'disabled', 'aria-disabled'],
    });
    if (shadows) shadows.length = 0;
    for (let tree = containingShadow(root); tree; tree = containingShadow(tree.host)) {
      (shadows ??= []).push(tree);
      attributes.observe(tree, { childList: true, subtree: true });
    }
  }
  function moved() {
    if (root.ownerDocument !== doc) return true;
    const changed = connected !== root.isConnected;
    connected = root.isConnected;
    let tree = containingShadow(root);
    let depth = 0;
    while (tree && tree === shadows?.[depth]) {
      depth++;
      tree = containingShadow(tree.host);
    }
    // Keep watching the last containing tree through a temporary removal so
    // reinserting the surface there also refreshes its lease.
    if (tree || (connected && depth !== (shadows?.length ?? 0))) {
      observe();
      return true;
    }
    return changed;
  }
  observe();
  watch.listeners.set(invalidate, moved);
  return {
    painted() {
      paintedStyle = inlineStyle(root);
      if (root.isConnected !== connected) moved();
    },
    stop() {
      attributes.disconnect();
      if (!watch.listeners.delete(invalidate) || watch.listeners.size) return;
      watch.observer.disconnect();
      watches.delete(doc);
    },
  };
}
