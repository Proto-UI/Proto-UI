import { expect, it } from 'vitest';
import { definePrototype } from '@proto.ui/core';
import { createRuntimeSession, type RuntimeHost } from '@proto.ui/runtime';
import { EXPOSE_EVENT_SINK_CAP } from '@proto.ui/module-expose-event';
import { EXPOSE_STATE_SET_EXPOSES_CAP } from '@proto.ui/module-expose-state';
import {
  ANATOMY_INSTANCE_TOKEN_CAP,
  ANATOMY_PARENT_CAP,
  ANATOMY_GET_PROTO_CAP,
} from '@proto.ui/module-anatomy';
import { CONTEXT_INSTANCE_TOKEN_CAP, CONTEXT_PARENT_CAP } from '@proto.ui/module-context';
import { resizableRoot } from '../src/resizable';

it.each([false, true])(
  'Resizable keeps detached requests retired across prop updates=%s',
  async (updateDetached) => {
    let setupCount = 0;
    let exposes: Record<string, any> = {};
    const token = {};
    let raw: Record<string, unknown> = { sizes: [50, 50] };
    const requests: number[] = [],
      commits: number[] = [];
    const proto = definePrototype({
      ...resizableRoot,
      name: 'resizable-request-lifetime',
      setup(def) {
        setupCount++;
        return resizableRoot.setup(def);
      },
    });
    const host: RuntimeHost<any> = {
      prototypeName: proto.name,
      getRawProps: () => raw,
      commit(_children, signal) {
        signal?.done();
      },
      schedule(task) {
        task();
      },
      onRuntimeReady(wiring) {
        wiring.attach('anatomy', [
          [ANATOMY_INSTANCE_TOKEN_CAP, token],
          [ANATOMY_PARENT_CAP, () => null],
          [ANATOMY_GET_PROTO_CAP, () => proto],
        ]);
        wiring.attach('context', [
          [CONTEXT_INSTANCE_TOKEN_CAP, token],
          [CONTEXT_PARENT_CAP, () => null],
        ]);
        wiring.attach('expose-event', [
          [
            EXPOSE_EVENT_SINK_CAP,
            (name: string, payload: any) => {
              if (name === 'sizesChange') requests.push(payload.sizes[0]);
              if (name === 'sizesCommit') commits.push(payload.sizes[0]);
            },
          ],
        ]);
        wiring.attach('expose-state', [
          [
            EXPOSE_STATE_SET_EXPOSES_CAP,
            (next: Record<string, unknown>) => {
              exposes = next;
            },
          ],
        ]);
      },
    };
    const session = createRuntimeSession(proto, host);
    try {
      await session.mount();
      session.invokeInCallbackScope(() => exposes.requestResize(0, 60));
      expect(requests).toEqual([60]);
      expect(exposes.sizes.get()[0]).toBe(50);
      await session.unmount();
      if (updateDetached) {
        raw = { sizes: [55, 45], direction: 'rtl' };
        session.controller.applyRawProps(raw);
        expect(exposes.sizes.get()[0]).toBe(55);
      }
      expect(session.invokeInCallbackScope(() => exposes.requestResize(0, 70, true))).toBe(false);
      expect(requests).toEqual([60]);
      expect(commits).toEqual([]);
      await session.mount();
      session.invokeInCallbackScope(() => exposes.requestResize(0, 60, true));
      expect(setupCount).toBe(1);
      expect(requests).toEqual([60, 60]);
      expect(commits).toEqual([60]);
      expect(exposes.sizes.get()[0]).toBe(updateDetached ? 55 : 50);
    } finally {
      session.dispose();
    }
  }
);
