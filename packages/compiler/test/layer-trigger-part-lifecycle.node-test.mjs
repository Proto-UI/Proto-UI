import assert from 'node:assert/strict';
import test from 'node:test';
import { Window } from 'happy-dom';
import React, { act, createElement, useInsertionEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { renderToString } from 'react-dom/server';
import { createRoot } from 'react-dom/client';
import { OverlaySurface } from '@proto.ui/compiler/support/overlay';
import { ViewGeometry } from '@proto.ui/compiler/support/view-geometry';
import { TriggerRoute } from '@proto.ui/compiler/support/traits';
import { PartDomain, PartParticipant } from '@proto.ui/compiler/support/anatomy';
import {
  LiveInputs,
  dispatchAction,
  observeNativeActions,
} from '@proto.ui/compiler/support/actions';
import {
  useInputPublication,
  useCleanupState,
  useViewCleanup,
  withDeferredReactRender,
} from '../src/support/react/index.ts';
import { HostValueError, acceptedInputs, presentInput } from '@proto.ui/compiler/support/values';

function installDom(t) {
  const win = new Window();
  const prev = new Map();
  const setGlobal = (name, value) => {
    prev.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
    Object.defineProperty(globalThis, name, {
      value,
      configurable: true,
      writable: true,
    });
  };
  setGlobal('window', win);
  setGlobal('document', win.document);
  setGlobal('Node', win.Node);
  setGlobal('Element', win.Element);
  setGlobal('HTMLElement', win.HTMLElement);
  setGlobal('Event', win.Event);
  setGlobal('KeyboardEvent', win.KeyboardEvent);
  setGlobal('FocusEvent', win.FocusEvent);
  setGlobal('PointerEvent', win.PointerEvent ?? win.MouseEvent);
  setGlobal('MouseEvent', win.MouseEvent);
  setGlobal('MutationObserver', win.MutationObserver);
  setGlobal('getComputedStyle', win.getComputedStyle.bind(win));
  setGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
  );
  t.after(async () => {
    for (const [name, desc] of prev) {
      if (desc) Object.defineProperty(globalThis, name, desc);
      else delete globalThis[name];
    }
    await win.happyDOM.close();
  });
  return win;
}

function makeMeasurable(el) {
  el.getClientRects = () => [{}];
  el.getBoundingClientRect = () => ({
    x: 0,
    y: 0,
    top: 0,
    left: 0,
    right: 100,
    bottom: 40,
    width: 100,
    height: 40,
  });
  return el;
}

function mountLayer(root, owner, inputs, regions = {}, dismiss) {
  makeMeasurable(root);
  const geometry = new ViewGeometry();
  const surface = new OverlaySurface();
  const ac = new AbortController();
  geometry.attach(root, ac.signal);
  surface.attach(geometry, root, owner, ac.signal, () => inputs, regions, dismiss);
  geometry.publish(1);
  geometry.commit(1);
  return { surface, geometry, ac };
}

test('LayerStack.add reparents 3-level nested overlays and orders trigger-owned children before parent', (t) => {
  const win = installDom(t);
  const doc = win.document;

  // Subcase A: 3-level nested overlay (grandparent open -> child mounts before parent with trap).
  const gpOwner = doc.createElement('div');
  const gpRoot = doc.createElement('div');
  const parentOwner = doc.createElement('div');
  const parentRoot = doc.createElement('div');
  const parentBtn = makeMeasurable(doc.createElement('button'));
  const childOwner = doc.createElement('div');
  const childRoot = doc.createElement('div');
  const childInput = makeMeasurable(doc.createElement('input'));

  childRoot.append(childInput);
  parentRoot.append(parentBtn, childOwner, childRoot);
  gpRoot.append(parentOwner, parentRoot);
  doc.body.append(gpOwner, gpRoot);

  const gp = mountLayer(gpRoot, gpOwner, { open: true, shown: true, portal: false });
  // Child mounts BEFORE parent (bottom-up initial render).
  const child = mountLayer(childRoot, childOwner, { open: true, shown: true, portal: false });
  const parent = mountLayer(parentRoot, parentOwner, {
    open: true,
    shown: true,
    portal: false,
    scope: { trap: true, entry: 'manual' },
  });

  childInput.focus();
  childInput.dispatchEvent(new win.FocusEvent('focusin', { bubbles: true, composed: true }));
  assert.equal(
    doc.activeElement,
    childInput,
    'focus inside child layer must not be yanked back to parent focus trap'
  );

  child.ac.abort();
  parent.ac.abort();
  gp.ac.abort();

  // Subcase B: child's DOM owner is a sibling of parent, owned only via regions.trigger inside parent.root.
  const dismissed = [];
  const pOwner2 = doc.createElement('div');
  const pRoot2 = doc.createElement('div');
  const triggerBtn = makeMeasurable(doc.createElement('button'));
  pRoot2.append(triggerBtn);
  const cOwner2 = doc.createElement('div');
  const cRoot2 = doc.createElement('div');
  doc.body.append(pOwner2, pRoot2, cOwner2, cRoot2);

  // Child commits BEFORE parent.
  const child2 = mountLayer(
    cRoot2,
    cOwner2,
    { open: true, shown: true, portal: false, boundary: { closeOnEscape: true } },
    { trigger: () => [triggerBtn] },
    () => dismissed.push('child')
  );
  const parent2 = mountLayer(
    pRoot2,
    pOwner2,
    { open: true, shown: true, portal: false, boundary: { closeOnEscape: true } },
    {},
    () => dismissed.push('parent')
  );

  doc.dispatchEvent(
    new win.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
  );
  assert.deepEqual(dismissed, ['child']);

  child2.ac.abort();
  parent2.ac.abort();
});

test('LayerStack focusin re-checks current activeElement after top.dismiss restores focus', (t) => {
  const win = installDom(t);
  const doc = win.document;

  const outsideBtn = makeMeasurable(doc.createElement('button'));
  const dialogOwner = doc.createElement('div');
  const dialogRoot = doc.createElement('div');
  const firstBtn = makeMeasurable(doc.createElement('button'));
  const triggerBtn = makeMeasurable(doc.createElement('button'));
  const popOwner = doc.createElement('div');
  const popRoot = doc.createElement('div');
  const popBtn = makeMeasurable(doc.createElement('button'));

  popRoot.append(popBtn);
  dialogRoot.append(firstBtn, triggerBtn, popOwner, popRoot);
  doc.body.append(outsideBtn, dialogOwner, dialogRoot);

  const dialog = mountLayer(dialogRoot, dialogOwner, {
    open: true,
    shown: true,
    portal: false,
    scope: { trap: true, entry: 'manual' },
  });

  triggerBtn.focus();
  let popLayer;
  const popInputs = {
    open: true,
    shown: true,
    portal: false,
    boundary: { closeOnFocusOutside: true },
    scope: { restore: 'trigger', entry: 'manual' },
  };
  popLayer = mountLayer(popRoot, popOwner, popInputs, { trigger: () => [triggerBtn] }, () => {
    popInputs.open = false;
    popLayer.surface.close();
  });

  // Move focus outside both dialog and popover -> popover closes & restores focus to triggerBtn.
  // Parent dialog's trap must check current doc.activeElement (triggerBtn), NOT stale outsideBtn.
  outsideBtn.focus();
  outsideBtn.dispatchEvent(new win.FocusEvent('focusin', { bubbles: true, composed: true }));
  assert.equal(doc.activeElement, triggerBtn);

  popLayer.ac.abort();
  dialog.ac.abort();
});

test('TriggerRoute tracks participating routes per gesture and ignores already-aborted signals', (t) => {
  const win = installDom(t);
  const doc = win.document;
  const btn = doc.createElement('button');
  doc.body.append(btn);

  // Subcase A: parent disabled at press start receives neither end nor cancel.
  const parentEventsA = [];
  const parentA = new TriggerRoute();
  const leafA = new TriggerRoute();
  const acA = new AbortController();
  let parentEnabledA = false;
  parentA.attach(
    btn,
    acA.signal,
    undefined,
    false,
    {
      start: [() => parentEventsA.push('start')],
      end: [() => parentEventsA.push('end')],
      cancel: [() => parentEventsA.push('cancel')],
      commit: [() => parentEventsA.push('commit')],
    },
    () => parentEnabledA
  );
  leafA.attach(btn, acA.signal, parentA, true, {}, () => true);

  const ptr = (type) =>
    Object.assign(new win.Event(type, { bubbles: true }), {
      button: 0,
      isPrimary: true,
      pointerId: 1,
    });

  btn.dispatchEvent(ptr('pointerdown'));
  doc.body.dispatchEvent(ptr('pointerup'));
  assert.deepEqual(parentEventsA, []);

  // Subcase B: parent enabled at start, then disabled mid-press before release -> receives start, end, cancel.
  parentEnabledA = true;
  btn.dispatchEvent(ptr('pointerdown'));
  parentEnabledA = false;
  btn.dispatchEvent(ptr('pointerup'));
  assert.deepEqual(parentEventsA, ['start', 'end', 'cancel']);
  acA.abort();

  // Subcase C: already-aborted signal in TriggerRoute.attach/subscribe leaves parent unlinked.
  const parentC = new TriggerRoute();
  const deadLeaf = new TriggerRoute();
  const liveLeaf = new TriggerRoute();
  const acC = new AbortController();
  parentC.attach(btn, acC.signal, undefined, false, {});
  let subCalls = 0;
  parentC.subscribe(() => subCalls++, AbortSignal.abort());
  assert.equal(subCalls, 0);
  deadLeaf.attach(btn, AbortSignal.abort(), parentC, true, {});
  // Subsequent live child must attach without throwing 'branch into sibling triggers'.
  assert.doesNotThrow(() => liveLeaf.attach(btn, acC.signal, parentC, true, {}));
  assert.equal(parentC.surface, btn);
  acC.abort();
});

test('PartDomain pairs each connected surface with its own current lease across gaps and reordering', (t) => {
  const { document } = installDom(t);
  const domain = new PartDomain();
  const nodes = ['horizontal', 'pending', 'vertical'].map(() => document.createElement('div'));
  const [x, gap, y] = nodes;
  document.body.append(...nodes);
  const leaveX = domain.join('axis', x, () => 'horizontal');
  domain.join(
    'axis',
    gap,
    () => 'pending',
    () => null
  );
  domain.join(
    'axis',
    null,
    () => 'logical',
    () => assert.fail('logical members have no physical surface')
  );
  domain.join('axis', y, () => 'vertical');
  const [firstX, firstY] = domain.surfaceEntriesOf('axis');
  const entries = () =>
    domain.surfaceEntriesOf('axis').map(({ read, surface }) => [read(), surface]);
  assert.deepEqual(entries(), [
    ['horizontal', x],
    ['vertical', y],
  ]);
  assert.deepEqual(
    domain.partsOf('axis').map((read) => read()),
    ['horizontal', 'pending', 'logical', 'vertical']
  );
  document.body.prepend(y);
  assert.deepEqual(
    domain.partsOf('axis').map((read) => read()),
    ['vertical', 'horizontal', 'logical', 'pending']
  );
  assert.deepEqual(entries(), [
    ['vertical', y],
    ['horizontal', x],
  ]);
  assert.equal(domain.surfaceEntriesOf('axis')[1].signal, firstX.signal);
  leaveX();
  assert.equal(firstX.signal.aborted, true);
  assert.equal(firstY.signal.aborted, false);
  assert.deepEqual(entries(), [['vertical', y]]);
  domain.join('axis', x, () => 'new');
  assert.equal(domain.surfaceEntriesOf('axis')[1].signal.aborted, false);
  assert.deepEqual(entries(), [
    ['vertical', y],
    ['new', x],
  ]);
});

test('PartDomain observes ownerDocument for disconnected parts and PartParticipant ignores aborted attach', async (t) => {
  const win = installDom(t);
  const doc = win.document;

  const domain = new PartDomain();
  const seen = [];
  const unsub = domain.subscribe('item', (parts) => seen.push(parts.length));

  const el = doc.createElement('div');
  const read = () => ({ id: 'a' });
  const leave = domain.join('item', el, read);
  await Promise.resolve();
  await Promise.resolve();

  // Connecting detached element later must trigger MutationObserver on ownerDocument.
  doc.body.append(el);
  await new Promise((r) => setTimeout(r, 10));
  assert.deepEqual(seen, [1]);

  // Removing and later re-inserting must also notify.
  el.remove();
  await new Promise((r) => setTimeout(r, 10));
  assert.deepEqual(seen, [1, 0]);

  doc.body.append(el);
  await new Promise((r) => setTimeout(r, 10));
  assert.deepEqual(seen, [1, 0, 1]);
  leave();
  unsub();

  // Already-aborted AbortSignal in PartParticipant.attach must not join domain.
  const rootPart = new PartParticipant('root', true);
  const childPart = new PartParticipant('item', false);
  childPart.bind(rootPart.domain);
  childPart.attach(el, AbortSignal.abort(), {});
  assert.deepEqual(rootPart.domain.partsOf('item'), []);
});

test('observeNativeActions suppresses disposed completion for reentrantly queued secondary registrations', async () => {
  const lease = new LiveInputs(() => ({ ok: true }));
  const uncaught = [];
  const onUnhandled = (err) => uncaught.push(err);
  process.on('uncaughtException', onUnhandled);
  try {
    dispatchAction(lease, () => {
      // Inside an active action, dispatchAction queues both registrations.
      // Registration 0 retires the lease; registration 1 resolves to 'disposed'.
      observeNativeActions(
        dispatchAction(lease, () => {
          lease.release();
        }),
        dispatchAction(lease, () => {})
      );
    });
    await new Promise((r) => setTimeout(r, 10));
    assert.deepEqual(uncaught, []);
  } finally {
    process.off('uncaughtException', onUnhandled);
  }
});

test('useInputPublication still delivers newer transitions if an earlier queued transition throws', async (t) => {
  const win = installDom(t);
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  t.after(() => {
    delete globalThis.IS_REACT_ACT_ENVIRONMENT;
  });

  const container = win.document.createElement('div');
  win.document.body.append(container);
  const calls = [];
  const errors = [];

  class Boundary extends React.Component {
    state = { caught: false };
    static getDerivedStateFromError() {
      return { caught: true };
    }
    componentDidCatch(error) {
      errors.push(error);
    }
    render() {
      return this.props.children;
    }
  }

  function Harness({ value }) {
    useInputPublication(
      value,
      (before, after) => {
        calls.push([before, after]);
        if (before === 1 && after === 2) throw new Error('first-transition-failed');
      },
      [value]
    );
    return createElement('span', null, String(value));
  }

  // Simulate two consecutive commits before microtasks flush (e.g. hidden Activity -> visible):
  // intercept queueMicrotask so publish1 stays queued when publish2 commits and runs via useLayoutEffect.
  const queued = [];
  const origQueueMicrotask = globalThis.queueMicrotask;
  const Activity = React.Activity;
  const root = createRoot(container);
  await act(async () => {
    root.render(
      createElement(
        Boundary,
        null,
        createElement(Activity, { mode: 'hidden' }, createElement(Harness, { value: 1 }))
      )
    );
  });

  // Pause microtask delivery so transition 1->2 remains pending when 2->3 commits visibly.
  globalThis.queueMicrotask = (fn) => queued.push(fn);
  try {
    await act(async () => {
      root.render(
        createElement(
          Boundary,
          null,
          createElement(Activity, { mode: 'hidden' }, createElement(Harness, { value: 2 }))
        )
      );
    });
    // Now commit visible 2->3: useLayoutEffect runs publish2(), which calls earlier() (publish1, throws)
    // and MUST still run changed(2, 3) instead of dropping transition 2->3.
    await act(async () => {
      root.render(
        createElement(
          Boundary,
          null,
          createElement(Activity, { mode: 'visible' }, createElement(Harness, { value: 3 }))
        )
      );
    });
  } finally {
    globalThis.queueMicrotask = origQueueMicrotask;
  }

  assert.deepEqual(calls, [
    [1, 2],
    [2, 3],
  ]);
  assert.equal(errors.length, 1);
  assert.match(String(errors[0]), /first-transition-failed/);

  // Flushing any leftover microtasks must not double-deliver either transition.
  for (const fn of queued) fn();
  assert.deepEqual(calls, [
    [1, 2],
    [2, 3],
  ]);

  await act(async () => {
    root.unmount();
  });
});

test('acceptedInputs retains last accepted snapshot when post-mount read() throws HostValueError', () => {
  let raw = true;
  const reported = [];
  const readAccepted = acceptedInputs(
    () => {
      if (typeof raw !== 'boolean') throw new HostValueError('a boolean', 'Toggle.active');
      return { active: presentInput(raw) };
    },
    (before, after) => {
      if (before.active.kind !== after.active.kind) {
        throw new HostValueError('fixed presence', 'Toggle.active');
      }
    },
    (err) => reported.push(err.message)
  );

  // Initial valid read establishes accepted snapshot.
  const first = readAccepted();
  assert.equal(first.active.value, true);

  // Post-mount HostValueError in read() reports once and preserves previous snapshot.
  raw = 'not-a-bool';
  assert.equal(readAccepted(), first);
  assert.equal(readAccepted(), first);
  assert.deepEqual(reported, ['Toggle.active requires a boolean.']);

  // Valid update afterwards clears reported error and accepts new snapshot.
  raw = false;
  const second = readAccepted();
  assert.equal(second.active.value, false);

  // First-mount HostValueError still throws directly.
  const badInitial = acceptedInputs(
    () => {
      throw new HostValueError('a boolean', 'Toggle.active');
    },
    () => {},
    () => {}
  );
  assert.throws(() => badInitial(), HostValueError);
});

test('React retirement keeps data cleanup synchronous while later live writes supersede deferred renders', async (t) => {
  const win = installDom(t);
  const priorAct = Object.getOwnPropertyDescriptor(globalThis, 'IS_REACT_ACT_ENVIRONMENT');
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  t.after(() => {
    if (priorAct) Object.defineProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT', priorAct);
    else delete globalThis.IS_REACT_ACT_ENVIRONMENT;
  });
  const div = win.document.body.appendChild(win.document.createElement('div'));
  const warnings = [];
  const error = console.error;
  console.error = (...args) => {
    warnings.push(args.map(String).join(' '));
    error(...args);
  };
  t.after(() => {
    console.error = error;
  });
  // Same real insertion effect cleanup and state mutation; only scheduling differs.
  async function exercise(legacy) {
    const state = legacy ? useState : useCleanupState;
    const cleanup = legacy
      ? (bind) => useInsertionEffect(() => () => bind(null), [bind])
      : useViewCleanup;
    let parent,
      retireCalls = 0,
      terminalData;
    function Child() {
      const [rendered, set] = state(() => 0);
      const data = useRef(rendered);
      const [bind] = useState(() => () => {
        retireCalls++;
        terminalData = data.current = 1;
        set(data.current);
        parent.write(1);
      });
      cleanup(bind);
      return createElement('i', null, rendered);
    }
    function Parent({ child }) {
      const [rendered, set] = state(() => 0);
      const data = useRef(rendered);
      parent = {
        read: () => data.current,
        write(value) {
          set((data.current = value));
        },
      };
      return createElement(
        'div',
        null,
        createElement('span', null, rendered),
        child ? createElement(Child) : null
      );
    }
    const root = createRoot(div);
    const draw = (child) =>
      flushSync(() =>
        root.render(createElement(React.StrictMode, null, createElement(Parent, { child })))
      );
    const start = warnings.length;
    await act(async () => {
      draw(true);
    });
    assert.equal(
      retireCalls,
      0,
      'StrictMode must not retire insertion hook on simulated layout replay'
    );
    await act(async () => {
      draw(false);
      assert.equal(retireCalls, 1);
      assert.equal(terminalData, 1);
      assert.equal(parent.read(), 1, 'authored ref data visible synchronously during retirement');
      // This later publication precedes pending microtasks, so 1 cannot overwrite 2.
      flushSync(() => parent.write(2));
      assert.equal(parent.read(), 2);
    });
    assert.equal(div.querySelector('span').textContent, '2');
    await act(async () => {
      draw(true);
    });
    assert.equal(
      div.querySelector('i').textContent,
      '0',
      'fresh child generation cannot see retired state'
    );
    await act(async () => {
      draw(false);
    });
    assert.equal(
      div.querySelector('span').textContent,
      '1',
      'a surviving receiver must get deferred 1 when there is no newer write'
    );
    assert.equal(retireCalls, 2);
    await act(async () => {
      root.unmount();
    });
    return warnings
      .slice(start)
      .filter((text) => text.includes('useInsertionEffect must not schedule updates.'));
  }
  const legacy = await exercise(true);
  assert.ok(legacy.length > 0, 'positive control must reproduce actual React diagnostic');
  const patched = await exercise(false);
  assert.deepEqual(
    patched,
    [],
    'fixed cleanup must schedule no React updates inside insertion effect'
  );
  assert.equal(
    warnings.filter((text) => !text.includes('useInsertionEffect must not schedule updates.'))
      .length,
    0
  );
  console.log(
    'actual React',
    React.version,
    'legacy warnings',
    legacy.length,
    'fixed warnings',
    patched.length
  );
});

test('SSR initial state and thrown teardown errors preserve their original behavior', () => {
  let cleanupCalls = 0;
  function Server() {
    const [value] = useCleanupState(() => 4);
    useViewCleanup(() => {
      cleanupCalls++;
    });
    return createElement('span', null, value);
  }
  assert.equal(renderToString(createElement(Server)), '<span>4</span>');
  assert.equal(cleanupCalls, 0);
  const exact = new Error('retirement sentinel');
  assert.throws(
    () =>
      withDeferredReactRender(() =>
        withDeferredReactRender(() => {
          throw exact;
        })
      ),
    (e) => e === exact
  );
});
