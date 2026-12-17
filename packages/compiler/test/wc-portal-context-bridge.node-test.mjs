import assert from 'node:assert/strict';
import test from 'node:test';
import { Window } from 'happy-dom';
import {
  ContextRequestEvent,
  ElementProvider,
  createContextRequestEvent,
  createElementContext,
  requestContext,
} from '../src/support/elements.ts';
import { bridgePortal } from '../src/support/overlay.ts';

class RealmEvent {
  constructor(type, init = {}) {
    this.type = type;
    this.bubbles = Boolean(init.bubbles);
    this.composed = Boolean(init.composed);
    this.target = null;
    this.cancelBubble = false;
  }
  stopPropagation() {
    this.cancelBubble = true;
  }
}

function makeRealm() {
  class ScopedEvent extends RealmEvent {}
  const view = { Event: ScopedEvent };
  const doc = { defaultView: view };
  return { Event: ScopedEvent, view, doc };
}

function makeElement(name, realm, options = {}) {
  const listeners = new Map();
  return {
    name,
    ownerDocument: realm.doc,
    parentNode: null,
    childNodes: [],
    _listeners: listeners,
    append(...children) {
      for (const child of children) {
        if (child.parentNode) {
          const prev = child.parentNode.childNodes;
          const idx = prev.indexOf(child);
          if (idx >= 0) prev.splice(idx, 1);
        }
        child.parentNode = this;
        this.childNodes.push(child);
      }
    },
    contains(other) {
      for (let cur = other; cur; cur = cur.parentNode) {
        if (cur === this) return true;
      }
      return false;
    },
    addEventListener(type, fn, opts) {
      const entry = { fn };
      const list = listeners.get(type) ?? [];
      list.push(entry);
      listeners.set(type, list);
      const signal = opts && typeof opts === 'object' ? opts.signal : undefined;
      if (signal) {
        if (signal.aborted) {
          const idx = list.indexOf(entry);
          if (idx >= 0) list.splice(idx, 1);
          return;
        }
        signal.addEventListener(
          'abort',
          () => {
            const current = listeners.get(type);
            const idx = current?.indexOf(entry) ?? -1;
            if (idx >= 0) current.splice(idx, 1);
          },
          { once: true }
        );
      }
    },
    dispatchEvent(event) {
      if (options.strictRealm) {
        const RealmEventCtor = this.ownerDocument?.defaultView?.Event;
        if (typeof RealmEventCtor === 'function' && !(event instanceof RealmEventCtor)) {
          throw new TypeError(`Foreign Event dispatched on ${this.name}`);
        }
      }
      if (event.target == null) {
        Object.defineProperty(event, 'target', { value: this, configurable: true });
      }
      let stopped = false;
      const origStop = event.stopPropagation.bind(event);
      Object.defineProperty(event, 'stopPropagation', {
        value() {
          stopped = true;
          origStop();
        },
        configurable: true,
      });
      let cur = this;
      while (cur) {
        for (const { fn } of [...(cur._listeners.get(event.type) ?? [])]) {
          if (options.catchListenerErrors) {
            try {
              fn(event);
            } catch (error) {
              options.errors?.push(error);
            }
          } else {
            fn(event);
          }
        }
        if (stopped || !event.bubbles) break;
        cur = cur.parentNode;
      }
      return true;
    },
  };
}

test('bridgePortal preserves one-shot subscribe: false, nested portals, guards, and abort teardown', () => {
  const realm = makeRealm();
  const ctx = createElementContext('theme');
  const opts = { strictRealm: true };
  const ancestor = makeElement('ancestor', realm, opts);
  const body = makeElement('body', realm, opts);
  const detached = makeElement('detached', realm, opts);
  const owner = makeElement('owner', realm, opts);
  const root = makeElement('root', realm, opts);
  const child = makeElement('child', realm, opts);

  let value = 'light';
  const provider = new ElementProvider(ancestor, ctx, () => value);
  new ElementProvider(body, ctx, () => 'wrong-physical');

  ancestor.append(owner);
  owner.append(root);
  root.append(child);

  const ac = new AbortController();
  bridgePortal(root, owner, ac.signal);

  // Unportaled: root.parentNode === owner lets the event bubble naturally.
  const unportaled = [];
  const offUnportaled = requestContext(child, ctx, (read) => unportaled.push(read()));
  assert.equal(typeof offUnportaled, 'function');
  assert.deepEqual(unportaled, ['light']);
  offUnportaled();

  // Portaled to body: logical ancestry reaches ancestor, bypassing body's physical provider.
  body.append(root);
  const subscribed = [];
  const offSub = requestContext(child, ctx, (read) => subscribed.push(read()));
  assert.equal(typeof offSub, 'function');
  assert.deepEqual(subscribed, ['light']);

  value = 'dark';
  provider.publish();
  assert.deepEqual(subscribed, ['light', 'dark']);

  // One-shot (subscribe: false) request crossing the portal must not leak a subscription.
  const oneShot = [];
  const oneShotEvent = createContextRequestEvent(
    child,
    ctx,
    child,
    (read, unsub) => oneShot.push([read(), unsub === undefined]),
    false
  );
  assert.equal(oneShotEvent.subscribe, false);
  child.dispatchEvent(oneShotEvent);
  assert.deepEqual(oneShot, [['dark', true]]);

  value = 'night';
  provider.publish();
  assert.deepEqual(subscribed, ['light', 'dark', 'night']);
  assert.deepEqual(oneShot, [['dark', true]]);

  offSub();
  value = 'dawn';
  provider.publish();
  assert.deepEqual(subscribed, ['light', 'dark', 'night']);

  // Nested portals preserve subscribe: false and logical ancestry across multiple hops.
  const outerOwner = makeElement('outer-owner', realm, opts);
  const outerRoot = makeElement('outer-root', realm, opts);
  const innerOwner = makeElement('inner-owner', realm, opts);
  const innerRoot = makeElement('inner-root', realm, opts);
  const leaf = makeElement('leaf', realm, opts);
  ancestor.append(outerOwner);
  outerRoot.append(innerOwner);
  innerRoot.append(leaf);
  body.append(outerRoot, innerRoot);
  bridgePortal(outerRoot, outerOwner, ac.signal);
  bridgePortal(innerRoot, innerOwner, ac.signal);

  const nestedOneShot = [];
  leaf.dispatchEvent(
    createContextRequestEvent(leaf, ctx, leaf, (read) => nestedOneShot.push(read()), false)
  );
  assert.deepEqual(nestedOneShot, ['dawn']);

  const nestedSub = [];
  const offNested = requestContext(leaf, ctx, (read) => nestedSub.push(read()));
  assert.deepEqual(nestedSub, ['dawn']);
  value = 'noon';
  provider.publish();
  assert.deepEqual(nestedSub, ['dawn', 'noon']);
  assert.deepEqual(nestedOneShot, ['dawn']);
  offNested();

  // Malformed context-request without a callback must pass through unintercepted.
  let rawReachedBody = 0;
  body.addEventListener('context-request', () => {
    rawReachedBody += 1;
  });
  child.dispatchEvent(new realm.Event('context-request', { bubbles: true, composed: true }));
  assert.equal(rawReachedBody, 1);

  // Cyclic DOM containment (owner placed inside root) must not recurse.
  const cyclicRoot = makeElement('cyclic-root', realm, opts);
  const cyclicOwner = makeElement('cyclic-owner', realm, opts);
  cyclicRoot.append(cyclicOwner);
  bridgePortal(cyclicRoot, cyclicOwner, ac.signal);
  assert.doesNotThrow(() => {
    cyclicOwner.dispatchEvent(
      createContextRequestEvent(cyclicOwner, ctx, cyclicOwner, () => {}, true)
    );
  });

  // Aborting the portal signal removes the bridge listener.
  ac.abort();
  detached.append(root);
  const afterAbort = [];
  const offAfterAbort = requestContext(child, ctx, (read) => afterAbort.push(read()));
  assert.equal(offAfterAbort, undefined);
  assert.deepEqual(afterAbort, []);
});

test('requestContext returns undefined when initial delivery throws while preserving reentrant move release', () => {
  const realm = makeRealm();
  const errors = [];
  const opts = { strictRealm: true, catchListenerErrors: true, errors };
  const parent = makeElement('parent', realm, opts);
  const otherParent = makeElement('other-parent', realm, opts);
  const child = makeElement('child', realm, opts);
  parent.append(child);

  const ctx = createElementContext('level');
  let valueA = 'first';
  let valueB = 'other-1';
  const providerA = new ElementProvider(parent, ctx, () => valueA);
  const providerB = new ElementProvider(otherParent, ctx, () => valueB);

  // Initial delivery failure: ElementProvider rolls back subs and requestContext returns undefined.
  const failedSeen = [];
  const failedOff = requestContext(child, ctx, (read) => {
    failedSeen.push(read());
    throw new Error('initial-boom');
  });
  assert.equal(failedOff, undefined);
  assert.equal(errors.length, 1);
  assert.match(errors[0].message, /initial-boom/);

  valueA = 'second';
  providerA.publish();
  assert.deepEqual(failedSeen, ['first']);

  // Nested synchronous publish inside initial delivery before throwing still rolls back and returns undefined.
  const nestedSeen = [];
  let publishedOnce = false;
  const nestedOff = requestContext(child, ctx, (read) => {
    nestedSeen.push(read());
    if (!publishedOnce) {
      publishedOnce = true;
      providerA.publish();
      throw new Error('outer-boom');
    }
  });
  assert.equal(nestedOff, undefined);
  assert.equal(errors.length, 2);
  assert.match(errors[1].message, /outer-boom/);
  assert.deepEqual(nestedSeen, ['second', 'second']);

  valueA = 'third';
  providerA.publish();
  assert.deepEqual(nestedSeen, ['second', 'second']);

  // Reentrant move during successful initial delivery returns providerA's release handle.
  let moved = false;
  let offB;
  const seenA = [];
  const seenB = [];
  const offA = requestContext(child, ctx, (read) => {
    seenA.push(read());
    if (!moved) {
      moved = true;
      otherParent.append(child);
      offB = requestContext(child, ctx, (nextRead) => seenB.push(nextRead()));
    }
  });
  assert.equal(typeof offA, 'function');
  assert.equal(typeof offB, 'function');
  assert.deepEqual(seenA, ['third']);
  assert.deepEqual(seenB, ['other-1']);

  // Calling the returned release handle detaches the superseded providerA subscription only.
  offA();
  valueA = 'fourth';
  providerA.publish();
  assert.deepEqual(seenA, ['third']);

  valueB = 'other-2';
  providerB.publish();
  assert.deepEqual(seenB, ['other-1', 'other-2']);
  offB();
});

test('requestContext and bridgePortal construct events in the adopted document realm', () => {
  const realmA = makeRealm();
  const realmB = makeRealm();
  assert.notEqual(realmA.Event, realmB.Event);

  const ctx = createElementContext('realm');
  const opts = { strictRealm: true };
  const hostA = makeElement('host-a', realmA, opts);
  const hostB = makeElement('host-b', realmB, opts);
  const portalB = makeElement('portal-b', realmB, opts);
  const owner = makeElement('owner', realmA, opts);
  const root = makeElement('root', realmA, opts);
  const child = makeElement('child', realmA, opts);

  new ElementProvider(hostA, ctx, () => 'from-A');
  new ElementProvider(hostB, ctx, () => 'from-B');

  const seenRealms = [];
  hostA.addEventListener('context-request', (e) => {
    seenRealms.push(['A', e instanceof realmA.Event, e instanceof realmB.Event]);
  });
  hostB.addEventListener('context-request', (e) => {
    seenRealms.push(['B', e instanceof realmA.Event, e instanceof realmB.Event]);
  });

  hostA.append(owner);
  owner.append(child);
  const valuesA = [];
  const offA = requestContext(child, ctx, (read) => valuesA.push(read()));
  assert.deepEqual(valuesA, ['from-A']);
  offA();

  // Adopt owner, root, and child into realmB and portal root into portalB.
  owner.ownerDocument = realmB.doc;
  root.ownerDocument = realmB.doc;
  child.ownerDocument = realmB.doc;
  hostB.append(owner);
  root.append(child);
  portalB.append(root);

  const ac = new AbortController();
  bridgePortal(root, owner, ac.signal);

  const valuesB = [];
  const offB = requestContext(child, ctx, (read) => valuesB.push(read()));
  assert.deepEqual(valuesB, ['from-B']);
  assert.deepEqual(seenRealms, [
    ['A', true, false],
    ['B', false, true],
  ]);

  // Negative control: dispatching a module-realm ContextRequestEvent fails strict realm checks.
  assert.throws(
    () => child.dispatchEvent(new ContextRequestEvent(ctx, child, () => {})),
    /Foreign Event dispatched on child/
  );
  assert.equal(new ContextRequestEvent(ctx, child, () => {}).subscribe, true);
  assert.equal(new ContextRequestEvent(ctx, child, () => {}, false).subscribe, false);

  offB();
  ac.abort();
});

test('ElementProvider ignores malformed events and skips self-dispatched requests without contextTarget', () => {
  const realm = makeRealm();
  const ctx = createElementContext('cfg');
  const grandparent = makeElement('grandparent', realm, { strictRealm: true });
  const parent = makeElement('parent', realm, { strictRealm: true });
  const child = makeElement('child', realm, { strictRealm: true });
  grandparent.append(parent);
  parent.append(child);

  new ElementProvider(parent, ctx, () => 'outer');
  new ElementProvider(child, ctx, () => 'inner');

  // W3C-style context-request without contextTarget dispatched on child skips child's own provider.
  const seen = [];
  child.dispatchEvent(
    Object.assign(new realm.Event('context-request', { bubbles: true, composed: true }), {
      context: ctx,
      callback: (read) => seen.push(read()),
      subscribe: false,
    })
  );
  assert.deepEqual(seen, ['outer']);

  // Malformed event with matching context but non-function callback is ignored and keeps bubbling past parent.
  let bubbledToGrandparent = 0;
  grandparent.addEventListener('context-request', () => {
    bubbledToGrandparent += 1;
  });
  assert.doesNotThrow(() => {
    child.dispatchEvent(
      Object.assign(new realm.Event('context-request', { bubbles: true, composed: true }), {
        context: ctx,
        contextTarget: child,
        callback: 'not-a-function',
      })
    );
  });
  assert.equal(bubbledToGrandparent, 1);
});

test('requestContext and bridgePortal interoperate with a real happy-dom Window without patching global Event', (t) => {
  const win = new Window();
  t.after(() => win.happyDOM.close());
  assert.notEqual(win.Event, globalThis.Event);

  const doc = win.document;
  const host = doc.createElement('section');
  const owner = doc.createElement('div');
  const portal = doc.createElement('aside');
  const root = doc.createElement('div');
  const child = doc.createElement('span');

  doc.body.append(host, portal);
  host.append(owner);
  root.append(child);
  portal.append(root);

  const ctx = createElementContext('live');
  let val = 'v1';
  const provider = new ElementProvider(host, ctx, () => val);
  const ac = new win.AbortController();
  bridgePortal(root, owner, ac.signal);

  const sub = [];
  const off = requestContext(child, ctx, (read) => sub.push(read()));
  assert.equal(typeof off, 'function');
  assert.deepEqual(sub, ['v1']);

  val = 'v2';
  provider.publish();
  assert.deepEqual(sub, ['v1', 'v2']);

  const once = [];
  child.dispatchEvent(
    createContextRequestEvent(child, ctx, child, (read) => once.push(read()), false)
  );
  assert.deepEqual(once, ['v2']);

  val = 'v3';
  provider.publish();
  assert.deepEqual(sub, ['v1', 'v2', 'v3']);
  assert.deepEqual(once, ['v2']);

  off();
  val = 'v4';
  provider.publish();
  assert.deepEqual(sub, ['v1', 'v2', 'v3']);

  ac.abort();
  assert.equal(
    requestContext(child, ctx, () => {}),
    undefined
  );
});
