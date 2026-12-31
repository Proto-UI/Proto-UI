import { afterEach, describe, expect, it } from 'vitest';
import { createRuntimeSession } from '@proto.ui/runtime';
import { CONTEXT_INSTANCE_TOKEN_CAP, CONTEXT_PARENT_CAP } from '@proto.ui/module-context';
import {
  ANATOMY_GET_PROTO_CAP,
  ANATOMY_INSTANCE_TOKEN_CAP,
  ANATOMY_PARENT_CAP,
} from '@proto.ui/module-anatomy';
import { EVENT_GLOBAL_TARGET_CAP, EVENT_ROOT_TARGET_CAP } from '@proto.ui/module-event';
import { AdaptToWebComponent, setElementProps } from '@proto.ui/adapter-web-component';
import * as drawer from '../src/drawer';
import * as alert from '../src/alert-dialog';

const prototypes = [
  drawer.drawerRoot,
  drawer.drawerTrigger,
  drawer.drawerMask,
  drawer.drawerContent,
  drawer.drawerClose,
  drawer.drawerHandle,
  alert.alertDialogRoot,
  alert.alertDialogTrigger,
  alert.alertDialogMask,
  alert.alertDialogContent,
  alert.alertDialogTitle,
  alert.alertDialogDescription,
  alert.alertDialogAction,
  alert.alertDialogCancel,
];

const owned = new Set<HTMLElement>();
const lives = new Map<string, { created: number; disposed: number }>();

for (const proto of prototypes) {
  AdaptToWebComponent(proto as any, {
    diagnostics: {
      onLifecycleEvent(event) {
        const count = lives.get(proto.name) ?? { created: 0, disposed: 0 };
        if (event.type === 'instance.created') count.created++;
        if (event.type === 'instance.dispose.done') count.disposed++;
        lives.set(proto.name, count);
      },
    },
  });
}

const flush = async () => {
  for (let i = 0; i < 12; i++) await Promise.resolve();
};

const exposes = (el: HTMLElement) => (el as any).getExposes();

function track<T extends HTMLElement>(el: T): T {
  owned.add(el);
  return el;
}

afterEach(async () => {
  for (const el of owned) el.remove();
  await expect.poll(() => [...lives.values()].every((x) => x.created === x.disposed)).toBe(true);
  owned.clear();
});

function createRuntimeTreeNode(
  proto: any,
  initialProps: Record<string, unknown>,
  parentRef: { current: symbol | null },
  protosByToken: Map<symbol, any>
) {
  const token = Symbol(proto.name);
  const hostEl = document.createElement('div');
  protosByToken.set(token, proto);
  let rawProps = { ...initialProps };
  const session = createRuntimeSession(proto, {
    prototypeName: proto.name,
    getRawProps: () => rawProps as any,
    schedule: (task) => queueMicrotask(task),
    scheduleDelay: (ms, task) => {
      const id = setTimeout(task, ms);
      return { cancel: () => clearTimeout(id) };
    },
    commit: (_children, signal) => signal?.done(),
    onRuntimeReady: (wiring) => {
      wiring.attach('event', [
        [EVENT_ROOT_TARGET_CAP, () => hostEl],
        [EVENT_GLOBAL_TARGET_CAP, () => window],
      ]);
      wiring.attach('context', [
        [CONTEXT_INSTANCE_TOKEN_CAP, token],
        [
          CONTEXT_PARENT_CAP,
          (instance: unknown) => (instance === token ? parentRef.current : null),
        ],
      ]);
      wiring.attach('anatomy', [
        [ANATOMY_INSTANCE_TOKEN_CAP, token],
        [
          ANATOMY_PARENT_CAP,
          (instance: unknown) => (instance === token ? parentRef.current : null),
        ],
        [
          ANATOMY_GET_PROTO_CAP,
          (instance: unknown) => protosByToken.get(instance as symbol) ?? null,
        ],
      ]);
    },
  });
  return {
    token,
    session,
    getExposes: () => session.caps.getPort<any>('expose')?.getAll?.() ?? {},
    setProps(next: Record<string, unknown>) {
      rawProps = { ...rawProps, ...next };
      session.controller.applyRawProps(rawProps as any);
    },
  };
}

describe('Drawer and AlertDialog reparent, mask, and disconnect', () => {
  it('Drawer Content re-admitted on a new Root preserves rootOpen, handle state, and requestSnapPoint', async () => {
    const rootA = track(document.createElement(drawer.drawerRoot.name));
    const maskA = track(document.createElement(drawer.drawerMask.name));
    const content = track(document.createElement(drawer.drawerContent.name));
    const handle = track(document.createElement(drawer.drawerHandle.name));
    setElementProps(rootA, { defaultOpen: false });
    setElementProps(maskA, { enterDuration: 0, leaveDuration: 0 });
    setElementProps(content, {
      enterDuration: 0,
      leaveDuration: 0,
      snapPoints: [0.4, 0.8],
      defaultSnapPoint: 0.8,
    });
    content.append(handle);
    rootA.append(maskA, content);

    const rootB = track(document.createElement(drawer.drawerRoot.name));
    const maskB = track(document.createElement(drawer.drawerMask.name));
    setElementProps(rootB, { defaultOpen: false });
    setElementProps(maskB, { enterDuration: 0, leaveDuration: 0 });
    rootB.append(maskB);

    document.body.append(rootA, rootB);
    await flush();

    // Move Content to Root B, then open Root B.
    // Regression: Root B's open context arrives with `contentAdmitted: false`; after
    // `sync(run, true)` re-admits Content synchronously, the outer subscriber previously
    // overwrote `rootOpen` with stale `next.contentAdmitted === false`, leaving handle
    // disabled and `requestSnapPoint` a no-op.
    rootB.append(content);
    await flush();
    exposes(rootB).openDrawer();
    await flush();

    expect(exposes(maskB).isPresent.get()).toBe(true);
    expect(exposes(content).isPresent.get()).toBe(true);
    expect(exposes(handle).disabled.get()).toBe(false);

    exposes(content).requestSnapPoint(0.4, 'programmatic');
    await flush();
    expect(exposes(content).snapPoint.get()).toBe(0.4);

    // Former Root A admission was released.
    exposes(rootA).openDrawer();
    await flush();
    expect(exposes(maskA).isPresent.get()).toBe(false);
  });

  it('Drawer Mask and AlertDialog Mask resync open state from context on mount/update after logical parent move', async () => {
    const protos = new Map<symbol, any>();
    const noParent = { current: null as symbol | null };

    // Drawer: closed rootA vs open+admitted rootB.
    const dRootA = createRuntimeTreeNode(
      drawer.drawerRoot,
      { defaultOpen: false },
      noParent,
      protos
    );
    const dRootB = createRuntimeTreeNode(
      drawer.drawerRoot,
      { defaultOpen: true },
      noParent,
      protos
    );
    const dMaskParent = { current: dRootA.token as symbol | null };
    const dMask = createRuntimeTreeNode(
      drawer.drawerMask,
      { enterDuration: 0, leaveDuration: 0 },
      dMaskParent,
      protos
    );

    // AlertDialog: closed rootA vs open rootB.
    const aRootA = createRuntimeTreeNode(
      alert.alertDialogRoot,
      { defaultOpen: false },
      noParent,
      protos
    );
    const aRootB = createRuntimeTreeNode(
      alert.alertDialogRoot,
      { defaultOpen: true },
      noParent,
      protos
    );
    const aMaskParent = { current: aRootA.token as symbol | null };
    const aMask = createRuntimeTreeNode(
      alert.alertDialogMask,
      { enterDuration: 0, leaveDuration: 0 },
      aMaskParent,
      protos
    );

    try {
      await Promise.all([
        dRootA.session.mount(),
        dRootB.session.mount(),
        aRootA.session.mount(),
        aRootB.session.mount(),
      ]);
      dRootB.session.invokeInCallbackScope(() =>
        dRootB.getExposes().__admitContent('stub-content')
      );

      // Reparent both masks to the already-open roots BEFORE mounting them,
      // proving onMounted reads current context instead of stale `open.get()`.
      dMaskParent.current = dRootB.token;
      aMaskParent.current = aRootB.token;
      await Promise.all([dMask.session.mount(), aMask.session.mount()]);
      await flush();

      expect(dMask.getExposes().isPresent.get()).toBe(true);
      expect(aMask.getExposes().isPresent.get()).toBe(true);

      // Reparent back to the closed roots and trigger update(), proving onUpdated resyncs.
      dMaskParent.current = dRootA.token;
      aMaskParent.current = aRootA.token;
      dMask.session.controller.update();
      aMask.session.controller.update();
      await new Promise((r) => setTimeout(r, 10));
      await flush();

      expect(dMask.getExposes().isPresent.get()).toBe(false);
      expect(aMask.getExposes().isPresent.get()).toBe(false);

      // Disconnect context while still mounted and trigger update() — must close cleanly without throwing.
      dMaskParent.current = null;
      aMaskParent.current = null;
      expect(() => dMask.session.controller.update()).not.toThrow();
      expect(() => aMask.session.controller.update()).not.toThrow();
    } finally {
      await Promise.all([
        dMask.session.dispose(),
        dRootA.session.dispose(),
        dRootB.session.dispose(),
        aMask.session.dispose(),
        aRootA.session.dispose(),
        aRootB.session.dispose(),
      ]);
    }
  });

  it('AlertDialog Mask does not preventDefault when closed and registers hit participation on passthrough', async () => {
    const root = track(document.createElement(alert.alertDialogRoot.name));
    const mask = track(document.createElement(alert.alertDialogMask.name));
    setElementProps(root, { defaultOpen: false });
    setElementProps(mask, { enterDuration: 0, leaveDuration: 0 });
    root.append(mask);
    document.body.append(root);
    await flush();

    expect(exposes(mask).isPresent.get()).toBe(false);
    const closedDown = new Event('pointerdown', { bubbles: true, cancelable: true });
    mask.dispatchEvent(closedDown);
    expect(closedDown.defaultPrevented).toBe(false);

    exposes(root).openAlertDialog();
    await flush();
    expect(exposes(mask).isPresent.get()).toBe(true);

    const openDown = new Event('pointerdown', { bubbles: true, cancelable: true });
    mask.dispatchEvent(openDown);
    expect(openDown.defaultPrevented).toBe(true);

    setElementProps(mask, { passthrough: true });
    await flush();
    const passthroughDown = new Event('pointerdown', { bubbles: true, cancelable: true });
    mask.dispatchEvent(passthroughDown);
    expect(passthroughDown.defaultPrevented).toBe(false);
    expect(mask.style.pointerEvents).toBe('none');
  });

  it('Drawer and AlertDialog command parts resync on reparent and tolerate CONTEXT_DISCONNECTED', async () => {
    const dRootEnabled = track(document.createElement(drawer.drawerRoot.name));
    const dRootDisabled = track(document.createElement(drawer.drawerRoot.name));
    const dContentDisabled = track(document.createElement(drawer.drawerContent.name));
    const dTrigger = track(document.createElement(drawer.drawerTrigger.name));
    const dClose = track(document.createElement(drawer.drawerClose.name));
    const dContentEnabled = track(document.createElement(drawer.drawerContent.name));
    const dHandle = track(document.createElement(drawer.drawerHandle.name));
    setElementProps(dRootEnabled, { defaultOpen: false, disabled: false });
    setElementProps(dRootDisabled, { defaultOpen: true, disabled: true });
    setElementProps(dContentEnabled, { enterDuration: 0, leaveDuration: 0 });
    setElementProps(dContentDisabled, { enterDuration: 0, leaveDuration: 0 });
    dContentEnabled.append(dClose, dHandle);
    dRootEnabled.append(dTrigger, dContentEnabled);
    dRootDisabled.append(dContentDisabled);

    const aRootEnabled = track(document.createElement(alert.alertDialogRoot.name));
    const aRootDisabled = track(document.createElement(alert.alertDialogRoot.name));
    const aTrigger = track(document.createElement(alert.alertDialogTrigger.name));
    const aAction = track(document.createElement(alert.alertDialogAction.name));
    const aCancel = track(document.createElement(alert.alertDialogCancel.name));
    setElementProps(aRootEnabled, { defaultOpen: false, disabled: false });
    setElementProps(aRootDisabled, { defaultOpen: true, disabled: true });
    const aContentEnabled = track(document.createElement(alert.alertDialogContent.name));
    const aContentDisabled = track(document.createElement(alert.alertDialogContent.name));
    aContentEnabled.append(aAction, aCancel);
    aRootEnabled.append(aTrigger, aContentEnabled);
    aRootDisabled.append(aContentDisabled);

    document.body.append(dRootEnabled, dRootDisabled, aRootEnabled, aRootDisabled);
    await flush();

    expect(dTrigger.getAttribute('aria-disabled')).toBe('false');
    expect(dTrigger.getAttribute('aria-expanded')).toBe('false');
    const oldDrawerControls = dTrigger.getAttribute('aria-controls');
    expect(aTrigger.getAttribute('aria-disabled')).toBe('false');
    expect(aTrigger.getAttribute('aria-expanded')).toBe('false');
    const oldAlertControls = aTrigger.getAttribute('aria-controls');

    // Reparent command parts into the already-open disabled roots without mutating root props.
    dRootDisabled.append(dTrigger);
    dContentDisabled.append(dClose, dHandle);
    aRootDisabled.append(aTrigger);
    aContentDisabled.append(aAction, aCancel);
    await flush();

    expect(dTrigger.getAttribute('aria-disabled')).toBe('true');
    expect(dTrigger.getAttribute('aria-expanded')).toBe('true');
    expect(dTrigger.getAttribute('aria-controls')).not.toBe(oldDrawerControls);
    expect(dClose.getAttribute('aria-disabled')).toBe('true');
    expect(dHandle.getAttribute('aria-controls')).toBe(dTrigger.getAttribute('aria-controls'));

    expect(aTrigger.getAttribute('aria-disabled')).toBe('true');
    expect(aTrigger.getAttribute('aria-expanded')).toBe('true');
    expect(aTrigger.getAttribute('aria-controls')).not.toBe(oldAlertControls);
    expect(aAction.getAttribute('aria-disabled')).toBe('true');
    expect(aCancel.getAttribute('aria-disabled')).toBe('true');

    // Synchronously detach before microtask disposal -> CONTEXT_DISCONNECTED on prop watch / click must not throw.
    for (const el of [dTrigger, dClose, dHandle, aTrigger, aAction, aCancel]) {
      el.remove();
      expect(() => setElementProps(el, { disabled: true })).not.toThrow();
      expect(() => setElementProps(el, { disabled: false })).not.toThrow();
      expect(() => el.click()).not.toThrow();
    }
    await flush();
  });
});
