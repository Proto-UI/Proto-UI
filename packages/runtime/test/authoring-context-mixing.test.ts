import { describe, expect, it } from 'vitest';
import { definePrototype as defineLegacyPrototype } from '@proto.ui/core';
import {
  bindAuthoring,
  createContextKey,
  defineAsHook,
  definePrototype as defineAuthoringPrototype,
} from '@proto.ui/core/authoring';
import { CONTEXT_INSTANCE_TOKEN_CAP, CONTEXT_PARENT_CAP } from '@proto.ui/module-context';
import { EXPOSES_RECORD_SINK_CAP } from '@proto.ui/module-expose-state';
import { createRuntimeSession, type RuntimeSession } from '../src';

function createAuthoringSession(
  proto: ReturnType<typeof defineAuthoringPrototype>,
  options: {
    props?: Record<string, unknown>;
    token?: object;
    parent?: object | null;
  } = {}
) {
  let exposes: Record<string, any> = {};
  const props = { ...(options.props ?? {}) };
  const token = options.token ?? {};
  const parent = options.parent ?? null;
  const session = createRuntimeSession(bindAuthoring(proto, { target: 'react' }), {
    prototypeName: proto.name,
    getRawProps: () => props,
    schedule: (task) => task(),
    commit: (_children, signal) => signal?.done(),
    onRuntimeReady(wiring) {
      wiring.attach('expose-state', [
        [EXPOSES_RECORD_SINK_CAP, (record: Record<string, unknown>) => (exposes = record)],
      ]);
      wiring.attach('context', [
        [CONTEXT_INSTANCE_TOKEN_CAP, token],
        [CONTEXT_PARENT_CAP, (current: unknown) => (current === token ? parent : null)],
      ]);
    },
  });
  return { session, props, exposes: () => exposes };
}

async function disposeAll(sessions: Array<RuntimeSession | undefined>) {
  for (const session of sessions) await session?.dispose();
}

describe('0.4 Authoring Context mixed with 0.3 subscriptions', () => {
  it('keeps a 0.4 as-hook provider compatible with a 0.3 required subscribe on the same instance', async () => {
    const KEY = createContextKey<{ value: number }>('runtime-mixed-provide');
    const asProvider = defineAsHook({
      name: 'asRuntimeMixedProvider',
      setup(def) {
        const props = def.props.define({
          value: { type: 'number', default: 1 },
        });
        def.context.provide(KEY, (read) => ({ value: read.get(props.value) }));
      },
    });
    const seen: number[] = [];
    let initial: number | undefined;
    const Wrapper = defineLegacyPrototype({
      name: 'runtime-mixed-provide-wrapper',
      setup(def) {
        asProvider();
        def.context.subscribe(KEY, (_run, next) => seen.push(next.value as number));
        def.lifecycle.onCreated((run) => {
          initial = run.context.read(KEY).value as number;
        });
        return (r) => r.el('div');
      },
    });
    const token = {};
    let raw: Record<string, unknown> = { value: 1 };
    const session = createRuntimeSession(Wrapper, {
      prototypeName: Wrapper.name,
      getRawProps: () => raw,
      schedule: (task) => task(),
      commit: (_children, signal) => signal?.done(),
      onRuntimeReady(wiring) {
        wiring.attach('context', [
          [CONTEXT_INSTANCE_TOKEN_CAP, token],
          [CONTEXT_PARENT_CAP, () => null],
        ]);
      },
    });
    try {
      await session.mount();
      expect(initial).toBe(1);
      expect(seen).toEqual([1]);
      raw = { value: 2 };
      session.controller.applyRawProps(raw);
      expect(seen).toEqual([1, 2]);
    } finally {
      await session.dispose();
    }
  });

  it('keeps a 0.4 as-hook consumer compatible with a 0.3 required subscribe on the same instance', async () => {
    const KEY = createContextKey<{ value: number }>('runtime-mixed-consume');
    const outerToken = {};
    const innerToken = {};
    const getParent = (token: unknown) => (token === innerToken ? outerToken : null);
    const Outer = defineLegacyPrototype({
      name: 'runtime-mixed-consume-outer',
      setup(def) {
        def.context.provide(KEY, { value: 1 });
        return (r) => r.el('div');
      },
    });
    const asConsumer = defineAsHook({
      name: 'asRuntimeMixedConsumer',
      setup(def) {
        def.context.consumeOptional(KEY);
      },
    });
    const seen: number[] = [];
    let initial: number | undefined;
    const Inner = defineLegacyPrototype({
      name: 'runtime-mixed-consume-inner',
      setup(def) {
        asConsumer();
        def.context.subscribe(KEY, (_run, next) => seen.push(next.value as number));
        def.lifecycle.onCreated((run) => {
          initial = run.context.read(KEY).value as number;
        });
        return (r) => r.el('div');
      },
    });
    const outer = createRuntimeSession(Outer, {
      prototypeName: Outer.name,
      getRawProps: () => ({}),
      schedule: (task) => task(),
      commit: (_children, signal) => signal?.done(),
      onRuntimeReady(wiring) {
        wiring.attach('context', [
          [CONTEXT_INSTANCE_TOKEN_CAP, outerToken],
          [CONTEXT_PARENT_CAP, getParent],
        ]);
      },
    });
    const inner = createRuntimeSession(Inner, {
      prototypeName: Inner.name,
      getRawProps: () => ({}),
      schedule: (task) => task(),
      commit: (_children, signal) => signal?.done(),
      onRuntimeReady(wiring) {
        wiring.attach('context', [
          [CONTEXT_INSTANCE_TOKEN_CAP, innerToken],
          [CONTEXT_PARENT_CAP, getParent],
        ]);
      },
    });
    try {
      await outer.mount();
      await inner.mount();
      expect(initial).toBe(1);
      outer.invokeInCallbackScope(() => outer.kernel.run.context.update(KEY, { value: 2 }));
      expect(seen).toEqual([2]);
    } finally {
      await disposeAll([inner, outer]);
    }
  });

  it('reads and updates an own 0.4 provider through ActionContext.context on the real context module', async () => {
    const KEY = createContextKey<{ tone: string }>('runtime-authoring-own-provider');
    const proto = defineAuthoringPrototype({
      name: 'runtime-authoring-own-provider',
      setup(def) {
        const tone = def.state.define<string>('tone', { initialize: () => 'neutral' });
        def.context.provide(KEY, (read) => ({ tone: read.get(tone) }));
        def.expose.state('tone', tone);
        def.expose.action(
          'probe',
          def.action('probe', (run) => {
            const before = run.context.read(KEY);
            const optional = run.context.tryRead(KEY);
            run.context.update(KEY, (previous) => ({ tone: `${previous.tone}-updated` }));
            const after = run.context.read(KEY);
            const updated = run.context.tryUpdate(KEY, { tone: 'final' });
            run.set(tone, `${before.tone}|${optional?.tone ?? 'none'}|${after.tone}|${updated}`);
          })
        );
        return (r) => r.el('div');
      },
    });
    const { session, exposes } = createAuthoringSession(proto);
    try {
      await session.mount();
      session.invokeInCallbackScope(() => exposes().probe());
      expect(exposes().tone.get()).toBe('neutral|neutral|neutral-updated|true');
    } finally {
      await session.dispose();
    }
  });

  it('reads and updates a consumed 0.4 ancestor through ActionContext.context on the real context module', async () => {
    const KEY = createContextKey<{ value: number }>('runtime-authoring-consumed');
    const outerToken = {};
    const innerToken = {};
    const getParent = (token: unknown) => (token === innerToken ? outerToken : null);
    const Outer = defineAuthoringPrototype({
      name: 'runtime-authoring-consumed-outer',
      setup(def) {
        const value = def.state.define<number>('value', { initialize: () => 1 });
        def.context.provide(KEY, (read) => ({ value: read.get(value) }));
        def.expose.state('value', value);
        return (r) => r.el('div');
      },
    });
    const Inner = defineAuthoringPrototype({
      name: 'runtime-authoring-consumed-inner',
      setup(def) {
        def.context.consumeOptional(KEY);
        const result = def.state.define<string>('result', { initialize: () => '' });
        def.expose.state('result', result);
        def.expose.action(
          'probe',
          def.action('probe', (run) => {
            const before = run.context.read(KEY);
            const optional = run.context.tryRead(KEY);
            run.context.update(KEY, (previous) => ({ value: previous.value + 1 }));
            const after = run.context.read(KEY);
            const updated = run.context.tryUpdate(KEY, { value: 5 });
            run.set(
              result,
              `${before.value}|${optional?.value ?? 'none'}|${after.value}|${updated}`
            );
          })
        );
        return (r) => r.el('div');
      },
    });
    const outer = createAuthoringSession(Outer, { token: outerToken, parent: null });
    const inner = createAuthoringSession(Inner, { token: innerToken, parent: outerToken });
    try {
      await outer.session.mount();
      await inner.session.mount();
      inner.session.invokeInCallbackScope(() => inner.exposes().probe());
      expect(inner.exposes().result.get()).toBe('1|1|2|true');
      expect(outer.exposes().value.get()).toBe(1);
    } finally {
      await disposeAll([inner.session, outer.session]);
    }
  });
});
