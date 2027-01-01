import { afterEach, describe, expect, it } from 'vitest';
import { HOST_ELEMENT_CAP } from '@proto.ui/core';
import { createRuntimeSession } from '@proto.ui/runtime';
import { CONTEXT_INSTANCE_TOKEN_CAP, CONTEXT_PARENT_CAP } from '@proto.ui/module-context';
import {
  ANATOMY_GET_PROTO_CAP,
  ANATOMY_INSTANCE_TOKEN_CAP,
  ANATOMY_PARENT_CAP,
} from '@proto.ui/module-anatomy';
import { EVENT_GLOBAL_TARGET_CAP, EVENT_ROOT_TARGET_CAP } from '@proto.ui/module-event';
import {
  HIT_PARTICIPATION_HOST_BRIDGE_CAP,
  type HitParticipationHostBridge,
} from '@proto.ui/module-hit-participation';
import { AdaptToWebComponent, setElementProps } from '@proto.ui/adapter-web-component';
import * as dialog from '../src/dialog';
import * as popover from '../src/popover';

const prototypes = [
  dialog.dialogRoot,
  dialog.dialogTrigger,
  dialog.dialogMask,
  dialog.dialogContent,
  dialog.dialogClose,
  popover.popoverRoot,
  popover.popoverTrigger,
  popover.popoverContent,
  popover.popoverClose,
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
  protosByToken: Map<symbol, any>,
  hitBridge?: HitParticipationHostBridge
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
      if (hitBridge) {
        wiring.attach('hit-participation', [
          [HOST_ELEMENT_CAP, hostEl],
          [HIT_PARTICIPATION_HOST_BRIDGE_CAP, hitBridge],
        ]);
      }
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

describe('Dialog and Popover reparent, disconnect, and mask behavior', () => {
  it('Dialog and Popover command parts resync on reparent and tolerate CONTEXT_DISCONNECTED', async () => {
    const dRootEnabled = track(document.createElement(dialog.dialogRoot.name));
    const dRootDisabled = track(document.createElement(dialog.dialogRoot.name));
    const dTrigger = track(document.createElement(dialog.dialogTrigger.name));
    const dClose = track(document.createElement(dialog.dialogClose.name));
    setElementProps(dRootEnabled, { defaultOpen: false, disabled: false });
    setElementProps(dRootDisabled, { defaultOpen: true, disabled: true });
    dRootEnabled.append(dTrigger, dClose);

    const pRootEnabled = track(document.createElement(popover.popoverRoot.name));
    const pRootDisabled = track(document.createElement(popover.popoverRoot.name));
    const pTrigger = track(document.createElement(popover.popoverTrigger.name));
    const pClose = track(document.createElement(popover.popoverClose.name));
    setElementProps(pRootEnabled, { defaultOpen: false, disabled: false });
    setElementProps(pRootDisabled, { defaultOpen: true, disabled: true });
    pRootEnabled.append(pTrigger, pClose);
    // The trigger names a panel that is in the page.
    const dContent = track(document.createElement(dialog.dialogContent.name));
    // Focus that entered the dialog would close the popover.
    setElementProps(dContent, { focusEntry: 'manual' });
    dRootDisabled.append(dContent);
    pRootDisabled.append(track(document.createElement(popover.popoverContent.name)));

    document.body.append(dRootEnabled, dRootDisabled, pRootEnabled, pRootDisabled);
    await flush();

    expect(dTrigger.getAttribute('aria-disabled')).toBe('false');
    expect(dTrigger.getAttribute('aria-expanded')).toBe('false');
    const oldDialogControls = dTrigger.getAttribute('aria-controls');
    expect(dClose.getAttribute('aria-disabled')).toBe('false');

    expect(pTrigger.getAttribute('aria-disabled')).toBe('false');
    expect(pTrigger.getAttribute('aria-expanded')).toBe('false');
    const oldPopoverControls = pTrigger.getAttribute('aria-controls');
    expect(pClose.getAttribute('aria-disabled')).toBe('false');

    // Reparent into already-open disabled roots without mutating root props.
    dRootDisabled.append(dTrigger, dClose);
    pRootDisabled.append(pTrigger, pClose);
    await flush();

    expect(dTrigger.getAttribute('aria-disabled')).toBe('true');
    expect(dTrigger.getAttribute('aria-expanded')).toBe('true');
    expect(dTrigger.getAttribute('aria-controls')).not.toBe(oldDialogControls);
    expect(dClose.getAttribute('aria-disabled')).toBe('true');

    expect(pTrigger.getAttribute('aria-disabled')).toBe('true');
    expect(pTrigger.getAttribute('aria-expanded')).toBe('true');
    expect(pTrigger.getAttribute('aria-controls')).not.toBe(oldPopoverControls);
    expect(pClose.getAttribute('aria-disabled')).toBe('true');

    // Synchronously detach before microtask disposal -> CONTEXT_DISCONNECTED must not throw.
    for (const el of [dTrigger, dClose, pTrigger, pClose]) {
      el.remove();
      expect(() => setElementProps(el, { disabled: true })).not.toThrow();
      expect(() => setElementProps(el, { disabled: false })).not.toThrow();
      expect(() => el.click()).not.toThrow();
    }
    await flush();
  });

  it('Dialog Mask resyncs open state on mount/update after logical parent move and tolerates disconnect', async () => {
    const protos = new Map<symbol, any>();
    const noParent = { current: null as symbol | null };
    const rootClosed = createRuntimeTreeNode(
      dialog.dialogRoot,
      { defaultOpen: false },
      noParent,
      protos
    );
    const rootOpen = createRuntimeTreeNode(
      dialog.dialogRoot,
      { defaultOpen: true },
      noParent,
      protos
    );
    const maskParent = { current: rootClosed.token as symbol | null };
    const mask = createRuntimeTreeNode(
      dialog.dialogMask,
      { enterDuration: 0, leaveDuration: 0 },
      maskParent,
      protos
    );

    try {
      await Promise.all([rootClosed.session.mount(), rootOpen.session.mount()]);

      maskParent.current = rootOpen.token;
      await mask.session.mount();
      await flush();
      expect(mask.getExposes().isPresent.get()).toBe(true);

      // Move back to closed root and trigger update() -> onUpdated must resync.
      maskParent.current = rootClosed.token;
      mask.session.controller.update();
      await new Promise((r) => setTimeout(r, 10));
      await flush();
      expect(mask.getExposes().isPresent.get()).toBe(false);

      // Disconnect context while still mounted and trigger update() -> must not throw.
      maskParent.current = null;
      expect(() => mask.session.controller.update()).not.toThrow();
    } finally {
      await Promise.all([
        mask.session.dispose(),
        rootClosed.session.dispose(),
        rootOpen.session.dispose(),
      ]);
    }
  });

  it('Dialog Mask registers portable self hit-participation region without run.host', async () => {
    const protos = new Map<symbol, any>();
    const noParent = { current: null as symbol | null };
    const synced: Array<readonly { role?: string; mode?: string }[]> = [];
    const bridge: HitParticipationHostBridge = {
      sync({ regions }) {
        synced.push(regions.map((r) => ({ role: r.role, mode: r.mode })));
      },
    };
    const root = createRuntimeTreeNode(dialog.dialogRoot, { defaultOpen: true }, noParent, protos);
    const maskParent = { current: root.token as symbol | null };
    const mask = createRuntimeTreeNode(
      dialog.dialogMask,
      { enterDuration: 0, leaveDuration: 0, passthrough: false },
      maskParent,
      protos,
      bridge
    );

    try {
      await root.session.mount();
      await mask.session.mount();
      await flush();

      expect(synced.at(-1)).toEqual([{ role: 'mask', mode: 'participating' }]);

      mask.setProps({ passthrough: true });
      await flush();

      expect(synced.at(-1)).toEqual([{ role: 'mask', mode: 'passthrough' }]);
    } finally {
      await Promise.all([mask.session.dispose(), root.session.dispose()]);
    }
  });
});
