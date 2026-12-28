import { expect, it } from 'vitest';
import { bindAuthoring, definePrototype } from '@proto.ui/core/authoring';
import { EXPOSES_RECORD_SINK_CAP } from '@proto.ui/module-expose-state';
import { createRuntimeSession } from '../src';

function makeSession(proto: ReturnType<typeof definePrototype>, props = {}) {
  let api!: Record<string, unknown>;
  const session = createRuntimeSession(bindAuthoring(proto, { target: 'react' }), {
    prototypeName: proto.name,
    getRawProps: () => props,
    schedule: queueMicrotask,
    commit: (_, signal) => signal?.done(),
    onRuntimeReady(wiring) {
      wiring.attach('expose-state', [
        [
          EXPOSES_RECORD_SINK_CAP,
          (record: Record<string, unknown>) => {
            api = record;
          },
        ],
      ]);
    },
  });
  return {
    session,
    state: (key: string) =>
      api[key] as {
        spec?: { kind: string };
        get(): unknown;
        subscribe(fn: (event: { type: string; next: unknown }) => void): () => void;
      },
    invoke: (key: string) => (api[key] as () => void)(),
  };
}

it('projects a shared derivation as a number and tracks its leaves across render and remount', async () => {
  const proto = definePrototype({
    name: 'shared-derivations',
    setup(def) {
      const count = def.state.define<number>('count', { initialize: () => 1 });
      const doubled = def.derive('doubled', (read) => read.get(count) + read.get(count));
      const total = def.derive('total', (read) => read.get(doubled) + read.get(doubled));
      def.expose.state('total', total);
      def.expose.action(
        'bump',
        def.action('bump', (run) => run.set(count, run.get(count) + 1))
      );
      return (r) => r.el('div', {}, [String(r.get(total))]);
    },
  });
  const { session, state, invoke } = makeSession(proto);
  try {
    await session.mount();
    expect(state('total').spec?.kind).toBe('number.discrete');
    expect(state('total').get()).toBe(4);
    expect(session.children).toBe('4');
    invoke('bump');
    expect(session.children).toBe('8');
    await session.unmount();
    await session.mount();
    expect(state('total').get()).toBe(8);
    invoke('bump');
    expect(session.children).toBe('12');
  } finally {
    await session.dispose();
  }
});

it('does not narrow a shared computation to the values guessed before props arrive', async () => {
  const proto = definePrototype({
    name: 'shared-numeric-domain',
    setup(def) {
      const { n } = def.props.define({ n: { type: 'number' } });
      const ratio = def.derive('ratio', (read) => read.get(n) / read.get(n));
      const ratios = def.derive('ratios', (read) => [read.get(ratio)]);
      const initial = def.state.define<readonly number[]>('initial', {
        initialize: (read) => [read.get(n) / read.get(n)],
        constraints: { min: 0 },
      });
      def.expose.state('ratio', ratio);
      def.expose.state('ratios', ratios);
      def.expose.state('initial', initial);
      return (r) => r.el('div');
    },
  });
  const props = { n: 3 };
  const { session, state } = makeSession(proto, props);
  try {
    await session.mount();
    expect(state('ratio').get()).toBe(1);
    expect(state('ratios').get()).toEqual([1]);
    props.n = 0;
    session.controller.applyRawProps(props);
    expect(state('ratio').get()).toBeNaN();
    expect(state('ratios').get()).toEqual([NaN]);
    expect(state('initial').get()).toEqual([1]);
  } finally {
    await session.dispose();
  }
});

it('publishes signed-zero changes in derived lists to subscribers and the rendered view', async () => {
  const proto = definePrototype({
    name: 'shared-signed-zero',
    setup(def) {
      const n = def.state.define<number>('n', { initialize: () => 0 });
      const pair = def.derive('pair', (read) => [read.get(n), read.get(n)]);
      def.expose.state('pair', pair);
      def.expose.action(
        'flip',
        def.action('flip', (run) => run.set(n, -0))
      );
      return (r) => r.el('div', {}, [String(1 / r.get(pair)[0]!)]);
    },
  });
  const { session, state, invoke } = makeSession(proto);
  try {
    await session.mount();
    expect(session.children).toBe('Infinity');
    const seen: unknown[] = [];
    state('pair').subscribe((event) => {
      if (event.type === 'next') seen.push(event.next);
    });
    invoke('flip');
    invoke('flip');
    expect(state('pair').get()).toEqual([-0, -0]);
    expect(seen).toEqual([[-0, -0]]);
    expect(session.children).toBe('-Infinity');
  } finally {
    await session.dispose();
  }
});
