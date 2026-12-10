import { describe, expect, it } from 'vitest';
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
import {
  FOCUS_INSTANCE_TOKEN_CAP,
  FOCUS_PARENT_CAP,
  FOCUS_RUN_IN_CALLBACK_CAP,
  FOCUS_ROOT_TARGET_CAP,
  FOCUS_REQUEST_FOCUS_CAP,
} from '@proto.ui/module-focus';

let fixtureId = 0;

async function fixture(rootProps: Record<string, unknown> = {}) {
  const probeProto = definePrototype({
    name: `tooltip-readiness-probe-${++fixtureId}`,
    setup(def) {
      let run: any;
      def.context.subscribe(TOOLTIP_CONTEXT);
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

  function make(token: EventTarget, raw: Record<string, unknown>) {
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
  function tick(ms: number) {
    now += ms;
    for (const timer of timers) {
      if (timer.active && timer.due <= now) {
        timer.active = false;
        timer.task();
      }
    }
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
    fire(type: 'host:focus' | 'host:blur') {
      targets.get(triggerToken)!.dispatchEvent(new Event(type));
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
      expect(f.snapshot().context.triggerInteractionOwner).toBe(null);

      f.flush();
      await pending;
      f.tick(10);
      expect(f.snapshot().context.triggerFocused).toBe(true);
      expect(f.snapshot().context.triggerInteractionOwner).not.toBe(null);
      expect(f.snapshot().open).toBe(true);

      // Subsequent blur must match the active owner ID, clear triggerFocused, and close Tooltip.
      f.fire('host:blur');
      f.flush();
      f.tick(10);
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
      f.tick(0);
      expect(f.snapshot().context.triggerFocused).toBe(true);
      expect(f.snapshot().open).toBe(true);

      await f.trigger.session.unmount();
      f.flush();
      f.tick(10);
      expect(f.snapshot().context.triggerFocused).toBe(false);
      expect(f.snapshot().context.triggerInteractionOwner).toBe(null);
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
      f.tick(10);

      expect(f.snapshot().context.triggerFocused).toBe(false);
      expect(f.snapshot().context.triggerInteractionOwner).toBe(null);
      expect(f.snapshot().open).toBe(false);
    } finally {
      await f.cleanup();
    }
  });
});
