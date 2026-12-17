import assert from 'node:assert/strict';
import test from 'node:test';
import { createFocusTarget } from '@proto.ui/compiler/support/traits';

function installGlobalObserver(t, Constructor) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'MutationObserver');
  Object.defineProperty(globalThis, 'MutationObserver', {
    value: Constructor,
    configurable: true,
    writable: true,
  });
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'MutationObserver', previous);
    else delete globalThis.MutationObserver;
  });
}

function makeFocusRoot(ownerDocument) {
  return {
    ownerDocument,
    matches: () => false,
    addEventListener() {},
  };
}

function makeObserverClass(instances) {
  return class {
    constructor(callback) {
      this.callback = callback;
      this.disconnected = false;
      instances.push(this);
    }
    observe(target, options) {
      this.target = target;
      this.options = options;
    }
    disconnect() {
      this.disconnected = true;
    }
  };
}

test('focus target observes attributes through the adopted ownerDocument realm', (t) => {
  let wrongRealmCalls = 0;
  installGlobalObserver(
    t,
    class {
      constructor() {
        wrongRealmCalls++;
        throw new Error('module-realm MutationObserver was used');
      }
    }
  );
  const instances = [];
  const RealmObserver = makeObserverClass(instances);
  const root = makeFocusRoot({ defaultView: { MutationObserver: RealmObserver } });
  const target = createFocusTarget();
  const signal = new AbortController();
  const published = [];

  target.attach(root, signal.signal, (focused, visible) => published.push([focused, visible]));

  assert.equal(wrongRealmCalls, 0);
  assert.equal(instances.length, 1);
  assert.equal(instances[0].target, root);
  assert.deepEqual(instances[0].options, {
    attributes: true,
    attributeFilter: ['disabled', 'aria-disabled', 'tabindex'],
  });
  assert.deepEqual(published, []);

  signal.abort();
  assert.equal(instances[0].disconnected, true);
});

test('focus target keeps the module MutationObserver when the document has no view', (t) => {
  const instances = [];
  installGlobalObserver(t, makeObserverClass(instances));
  const root = makeFocusRoot({ defaultView: null });
  const target = createFocusTarget();
  const signal = new AbortController();

  target.attach(root, signal.signal, () => {});

  assert.equal(instances.length, 1);
  assert.equal(instances[0].target, root);
  signal.abort();
  assert.equal(instances[0].disconnected, true);
});
