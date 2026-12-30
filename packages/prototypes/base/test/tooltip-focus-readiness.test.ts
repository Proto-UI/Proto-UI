import { describe, expect, it, vi } from 'vitest';
import { definePrototype } from '@proto.ui/core';
import { createRuntimeSession, type RuntimeHost } from '@proto.ui/runtime';
import { tooltipRoot, tooltipTrigger } from '../src/tooltip';
import { TOOLTIP_CONTEXT } from '../src/tooltip/shared';
import { EXPOSES_RECORD_SINK_CAP } from '@proto.ui/module-expose-state';
import { EXPOSE_EVENT_SINK_CAP } from '@proto.ui/module-expose-event';
import { EVENT_GLOBAL_TARGET_CAP, EVENT_ROOT_TARGET_CAP } from '@proto.ui/module-event';
import {
  ANATOMY_GET_PROTO_CAP,
  ANATOMY_INSTANCE_TOKEN_CAP,
  ANATOMY_PARENT_CAP,
  ANATOMY_ROOT_TARGET_CAP,
} from '@proto.ui/module-anatomy';
import { CONTEXT_INSTANCE_TOKEN_CAP, CONTEXT_PARENT_CAP } from '@proto.ui/module-context';
import { RAW_PROPS_SOURCE_CAP } from '@proto.ui/module-props';
import {
  FOCUS_INSTANCE_TOKEN_CAP,
  FOCUS_PARENT_CAP,
  FOCUS_RUN_IN_CALLBACK_CAP,
  FOCUS_ROOT_TARGET_CAP,
  FOCUS_REQUEST_FOCUS_CAP,
} from '@proto.ui/module-focus';

let fixtureId = 0;

async function fixture(rootProps: Record<string, unknown> = {}) {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
  let contextObserver: ((next: any) => void) | null = null;
  const probeProto = definePrototype({
    name: `tooltip-readiness-probe-${++fixtureId}`,
    setup(def) {
      let run: any;
      def.context.subscribe(TOOLTIP_CONTEXT, (_run, next) => {
        contextObserver?.(next);
      });
      def.lifecycle.onCreated((current) => {
        run = current;
      });
      def.expose.method('snapshot', () => run.context.read(TOOLTIP_CONTEXT));
    },
  });
  const rootToken = new EventTarget();
  const triggerToken = new EventTarget();
  const probeToken = new EventTarget();
  const parents = new Map([
    [rootToken, null],
    [triggerToken, rootToken],
    [probeToken, rootToken],
  ]);
  const protos = new Map<any, any>([
    [rootToken, tooltipRoot],
    [triggerToken, tooltipTrigger],
    [probeToken, probeProto],
  ]);
  const targets = new Map([
    [rootToken, new EventTarget()],
    [triggerToken, new EventTarget()],
    [probeToken, new EventTarget()],
  ]);
  const globalTarget = new EventTarget();
  const timers: { due: number; task(): void; active: boolean }[] = [];
  const applications: unknown[] = [];
  let now = 0;
  let targetReady = true;

  function make(token: EventTarget, initialRaw: Record<string, unknown>) {
    let raw = initialRaw;
    let rawListener: (() => void) | null = null;
    let record: any;
    let session: ReturnType<typeof createRuntimeSession>;
    const requests: [string, any][] = [];
    const queue: (() => void)[] = [];
    const host: RuntimeHost<any> = {
      prototypeName: protos.get(token).name,
      getRawProps: () => raw,
      commit(_children, signal) {
        signal?.done();
      },
      schedule(task) {
        queue.push(task);
      },
      scheduleDelay(duration, task) {
        const timer = { due: now + duration, task, active: true };
        timers.push(timer);
        return {
          cancel() {
            timer.active = false;
          },
        };
      },
      onRuntimeReady(wiring) {
        wiring.attach('expose-state', [
          [
            EXPOSES_RECORD_SINK_CAP,
            (next: any) => {
              record = next;
            },
          ],
        ]);
        wiring.attach('expose-event', [
          [EXPOSE_EVENT_SINK_CAP, (key: string, payload: any) => requests.push([key, payload])],
        ]);
        wiring.attach('event', [
          [EVENT_ROOT_TARGET_CAP, () => targets.get(token)],
          [EVENT_GLOBAL_TARGET_CAP, () => globalTarget],
        ]);
        wiring.attach('anatomy', [
          [ANATOMY_INSTANCE_TOKEN_CAP, token],
          [ANATOMY_PARENT_CAP, (item: EventTarget) => parents.get(item) ?? null],
          [ANATOMY_GET_PROTO_CAP, (item: EventTarget) => protos.get(item) ?? null],
          [ANATOMY_ROOT_TARGET_CAP, (item: EventTarget) => targets.get(item)],
        ]);
        wiring.attach('context', [
          [CONTEXT_INSTANCE_TOKEN_CAP, token],
          [CONTEXT_PARENT_CAP, (item: EventTarget) => parents.get(item) ?? null],
        ]);
        wiring.attach('props', [
          [
            RAW_PROPS_SOURCE_CAP,
            {
              get: () => raw,
              subscribe: (cb: () => void) => {
                rawListener = cb;
                return () => {
                  if (rawListener === cb) rawListener = null;
                };
              },
            },
          ],
        ]);
        wiring.attach('focus', [
          [FOCUS_INSTANCE_TOKEN_CAP, token],
          [FOCUS_PARENT_CAP, (item: EventTarget) => parents.get(item) ?? null],
          [FOCUS_ROOT_TARGET_CAP, () => (targetReady ? targets.get(token) : null)],
          [
            FOCUS_REQUEST_FOCUS_CAP,
            (target: EventTarget, options: unknown, kind: unknown) => {
              applications.push({ options, kind });
              target.dispatchEvent(new Event('host:focus'));
              return true;
            },
          ],
          [
            FOCUS_RUN_IN_CALLBACK_CAP,
            (fn: () => void) => (session ? session.invokeInCallbackScope(fn) : fn()),
          ],
        ]);
      },
    };
    session = createRuntimeSession(protos.get(token), host);
    return {
      session,
      queue,
      requests,
      setRawProps(nextRaw: Record<string, unknown>) {
        raw = nextRaw;
        rawListener?.();
      },
      get record() {
        return record;
      },
    };
  }

  const root = make(rootToken, { openDelay: 0, closeDelay: 20, ...rootProps });
  const trigger = make(triggerToken, {});
  const probe = make(probeToken, {});

  function flush() {
    while ([root, trigger, probe].some((item) => item.queue.length))
      for (const item of [root, trigger, probe]) while (item.queue.length) item.queue.shift()!();
  }
  async function tick(ms: number) {
    now += ms;
    await vi.advanceTimersByTimeAsync(ms);
    flush();
    for (const timer of timers) {
      if (timer.active && timer.due <= now) {
        timer.active = false;
        timer.task();
      }
    }
    flush();
    // A delayed task continues over several microtasks.
    await new Promise((resolve) => setImmediate(resolve));
    flush();
  }
  async function mount(item = trigger) {
    const pending = item.session.mount();
    flush();
    await pending;
    flush();
  }
  for (const item of [root, trigger, probe]) await mount(item);

  function snapshot() {
    let context: any;
    probe.session.invokeInCallbackScope(() => {
      context = probe.record.snapshot();
    });
    return { context, open: root.record.open.get(), focused: trigger.record.focused.get() };
  }
  function requestFocus() {
    trigger.session.invokeInCallbackScope(() => trigger.record.focusSelf({ reason: 'keyboard' }));
  }

  return {
    root,
    trigger,
    applications,
    flush,
    tick,
    mount,
    snapshot,
    requestFocus,
    fire(type: 'host:focus' | 'host:blur' | 'pointer.enter' | 'pointer.leave') {
      targets.get(triggerToken)!.dispatchEvent(new Event(type));
    },
    observeContext(observer: ((next: any) => void) | null) {
      contextObserver = observer;
    },
    async preparePending() {
      await trigger.session.unmount();
      targetReady = false;
      requestFocus();
      targets.set(triggerToken, new EventTarget());
      targetReady = true;
    },
    async cleanup() {
      for (const item of [trigger, probe, root]) await item.session.dispose();
      vi.useRealTimers();
    },
  };
}

describe('TooltipTrigger consumes real Focus readiness transitions without owner split-brain', () => {
  it('buffers pre-mount fulfilled focus until onMounted so blur cleanly clears triggerFocused and closes Tooltip', async () => {
    const f = await fixture({ openDelay: 10, closeDelay: 10 });
    try {
      await f.preparePending();
      expect(f.snapshot().focused).toBe(false);

      const pending = f.trigger.session.mount();
      // Focus onMountPhase fulfilled the request before author onMounted ran.
      expect(f.snapshot().focused).toBe(true);
      expect(f.applications).toHaveLength(1);
      expect(f.snapshot().context.triggerInteractionOwner).toBe('');

      f.flush();
      await pending;
      await f.tick(10);
      expect(f.snapshot().context.triggerFocused).toBe(true);
      expect(f.snapshot().context.triggerInteractionOwner).not.toBe('');
      expect(f.snapshot().open).toBe(true);

      // Subsequent blur must match the active owner ID, clear triggerFocused, and close Tooltip.
      f.fire('host:blur');
      f.flush();
      await f.tick(10);
      expect(f.snapshot().context.triggerFocused).toBe(false);
      expect(f.snapshot().open).toBe(false);
    } finally {
      await f.cleanup();
    }
  });

  it('releases triggerFocused on unmount after pre-mount fulfilled focus', async () => {
    const f = await fixture({ openDelay: 0, closeDelay: 10 });
    try {
      await f.preparePending();
      await f.mount(f.trigger);
      await f.tick(0);
      expect(f.snapshot().context.triggerFocused).toBe(true);
      expect(f.snapshot().open).toBe(true);

      await f.trigger.session.unmount();
      f.flush();
      await f.tick(10);
      expect(f.snapshot().context.triggerFocused).toBe(false);
      expect(f.snapshot().context.triggerInteractionOwner).toBe('');
      expect(f.snapshot().open).toBe(false);
    } finally {
      await f.cleanup();
    }
  });

  it('drops buffered pre-mount focus if unmounted before author onMounted runs', async () => {
    const f = await fixture({ openDelay: 0, closeDelay: 0 });
    try {
      await f.preparePending();
      const pending = f.trigger.session.mount();
      expect(f.snapshot().focused).toBe(true);
      expect(f.snapshot().context.triggerFocused).toBe(false);

      // Unmount before queued onMounted runs.
      await f.trigger.session.unmount();
      f.flush();
      await pending;
      await f.tick(10);

      expect(f.snapshot().context.triggerFocused).toBe(false);
      expect(f.snapshot().context.triggerInteractionOwner).toBe('');
      expect(f.snapshot().open).toBe(false);
    } finally {
      await f.cleanup();
    }
  });

  it('reconciles active trigger focus when Trigger mounts before Root (child-first mount order)', async () => {
    const f = await fixture({ openDelay: 100, closeDelay: 20 });
    try {
      await f.root.session.unmount();
      await f.preparePending();
      f.flush();

      // Trigger mounts with fulfilled pending focus before Root mounts.
      await f.mount(f.trigger);
      await f.tick(50);
      expect(f.snapshot().context.triggerFocused).toBe(true);
      expect(f.snapshot().open).toBe(false);
      expect(f.root.requests).toEqual([]);

      // Mounting Root reconciles the active focus intent immediately (0ms focus delay).
      await f.mount(f.root);
      await f.tick(0);
      expect(f.snapshot().open).toBe(true);
      expect(f.root.requests).toEqual([['openChange', { open: true, reason: 'trigger.focus' }]]);
    } finally {
      await f.cleanup();
    }
  });

  it('reconciles active trigger hover through openDelay when Trigger hovers before Root mounts', async () => {
    const f = await fixture({ openDelay: 50, closeDelay: 20 });
    try {
      await f.root.session.unmount();
      f.flush();

      f.fire('pointer.enter');
      f.flush();
      await f.tick(100);
      expect(f.snapshot().context.triggerHovered).toBe(true);
      expect(f.snapshot().open).toBe(false);
      expect(f.root.requests).toEqual([]);

      // Mounting Root starts openDelay from the new mount epoch.
      await f.mount(f.root);
      await f.tick(49);
      expect(f.snapshot().open).toBe(false);
      await f.tick(1);
      expect(f.snapshot().open).toBe(true);
      expect(f.root.requests).toEqual([
        ['openChange', { open: true, reason: 'trigger.pointerenter' }],
      ]);
    } finally {
      await f.cleanup();
    }
  });

  it('ignores a stale delay callback when callback-scope prelude remounts Root into a new epoch', async () => {
    const f = await fixture({ openDelay: 50, closeDelay: 20 });
    try {
      f.fire('pointer.enter');
      f.flush();

      // Queue an un-synced host prop change (openDelay: 80) that CallbackScope drains
      // right before executing epoch 1's delay callback at t=50. During that prelude,
      // Root synchronously unmounts epoch 1, remounts epoch 2, and starts a new 80ms hover.
      let remounted = false;
      f.root.setRawProps({ openDelay: 80, closeDelay: 20 });
      f.observeContext((next) => {
        if (remounted || next.openDelay !== 80) return;
        remounted = true;
        void f.root.session.unmount();
        void f.root.session.mount();
        f.flush();
        f.fire('pointer.enter');
        f.flush();
      });

      await f.tick(50);
      expect(remounted).toBe(true);
      expect(f.snapshot().open).toBe(false);
      expect(f.root.requests).toEqual([]);

      // Epoch 2's own 80ms openDelay must govern opening rather than epoch 1's stale callback.
      await f.tick(79);
      expect(f.snapshot().open).toBe(false);
      await f.tick(1);
      expect(f.snapshot().open).toBe(true);
      expect(f.root.requests).toEqual([
        ['openChange', { open: true, reason: 'trigger.pointerenter' }],
      ]);
    } finally {
      f.observeContext(null);
      await f.cleanup();
    }
  });
});
