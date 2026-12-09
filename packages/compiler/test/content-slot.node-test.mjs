import assert from 'node:assert/strict';
import test from 'node:test';
import { bindContentSlot } from '../src/support/elements.ts';

// Minimal DOM node stand-in to exercise bindContentSlot without needing a browser.
const makeNode = (name) => {
  const node = {
    name,
    parentNode: null,
    childNodes: [],
    get firstChild() {
      return this.childNodes[0] ?? null;
    },
    get nextSibling() {
      if (!this.parentNode) return null;
      const idx = this.parentNode.childNodes.indexOf(this);
      return idx >= 0 ? (this.parentNode.childNodes[idx + 1] ?? null) : null;
    },
    insertBefore(child, ref) {
      if (child.parentNode) {
        const oldIdx = child.parentNode.childNodes.indexOf(child);
        if (oldIdx >= 0) child.parentNode.childNodes.splice(oldIdx, 1);
      }
      child.parentNode = this;
      const idx = ref ? this.childNodes.indexOf(ref) : -1;
      if (idx >= 0) this.childNodes.splice(idx, 0, child);
      else this.childNodes.push(child);
      return child;
    },
    append(child) {
      return this.insertBefore(child, null);
    },
  };
  return node;
};

test('bindContentSlot preserves append order when overlay portals root out of host', () => {
  let observerCallback = null;
  const OriginalMutationObserver = globalThis.MutationObserver;
  globalThis.MutationObserver = class {
    constructor(cb) {
      observerCallback = cb;
    }
    observe() {}
    disconnect() {}
  };
  try {
    const body = makeNode('body');
    const host = makeNode('host');
    const root = makeNode('root');
    const start = makeNode('start');
    const end = makeNode('end');
    const x = makeNode('X');
    const c = makeNode('C');
    const d = makeNode('D');
    root.append(start);
    root.append(end);
    host.append(x);
    host.append(root);

    const stop = bindContentSlot(host, root, start, end);
    assert.deepEqual(
      root.childNodes.map((n) => n.name),
      ['start', 'X', 'end']
    );

    // Simulate overlay portaling root out of host into document.body.
    body.append(root);
    host.append(c);
    observerCallback();
    host.append(d);
    observerCallback();

    assert.deepEqual(
      root.childNodes.map((n) => n.name),
      ['start', 'X', 'C', 'D', 'end']
    );
    stop();
  } finally {
    globalThis.MutationObserver = OriginalMutationObserver;
  }
});
