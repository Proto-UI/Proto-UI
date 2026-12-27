import { expect, it } from 'vitest';
import { createContextKey, definePrototype, tw, type RunHandle } from '@proto.ui/core';
import { declareTextControl } from '@proto.ui/module-text-control';
import { renderProtoShadowSplitStyleArtifact } from '../../../cli/src/services/proto-style-css';
import { AdaptToWebComponent, setElementProps } from '../src';

let seq = 0;
const flush = async () => {
  for (let i = 0; i < 30; i++) await Promise.resolve();
};
it.each([
  false,
  true,
  {
    mode: 'open',
    presentation: 'split',
    styleArtifact: renderProtoShadowSplitStyleArtifact(['h-9', 'h-12']),
  },
] as const)(
  'refreshes context-derived native carrier paint when its ancestor moves between providers (profile %#)',
  async (shadow) => {
    const rows = createContextKey<{ rows: boolean }>('carrier-rows');
    const Row = AdaptToWebComponent(
      definePrototype({
        name: 'carrier-rows',
        rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
        setup(def) {
          def.context.provide(rows, { rows: true });
          return (r) => r.slot();
        },
      }),
      { registerAs: `carrier-rows-${++seq}` }
    );
    const Group = AdaptToWebComponent(
      definePrototype({
        name: 'carrier-group',
        rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
        setup() {
          return (r) => r.slot();
        },
      }),
      { registerAs: `carrier-group-${++seq}` }
    );
    let updates = 0;
    let tokens: readonly string[] = [];
    const Input = AdaptToWebComponent(
      definePrototype({
        name: 'carrier-context-input',
        rootSurface: {
          resolution: { kind: 'declared', tag: 'input' },
          layout: { kind: 'explicit', targets: {} },
        },
        modules: [
          declareTextControl({ content: 'plain-text', lineMode: 'single', engine: 'host' }),
        ],
        setup(def) {
          const row = def.state.bool('row', false);
          def.expose.method('readRow', () => row.get());
          const sync = (run: RunHandle<any>) => {
            updates++;
            row.set(run.context.tryRead(rows) !== null);
          };
          def.context.trySubscribe(rows, sync);
          def.lifecycle.onCreated(sync);
          def.lifecycle.onMounted(sync);
          def.lifecycle.onUpdated(sync);
          def.feedback.style.use(tw('h-12'));
          def.rule({
            when: (w) => w.state(row).eq(true),
            intent: (i) => i.feedback.style.use(tw('h-9')),
          });
          return () => null;
        },
      }),
      {
        registerAs: `carrier-context-input-${++seq}`,
        shadow,
        createVisualSink: () => ({
          commit(frame) {
            tokens = frame.style.tokens;
          },
          release() {},
        }),
      }
    );
    const rowsA = new Row(),
      rowsB = new Row(),
      outside = document.createElement('section');
    const group = new Group(),
      host = new Input();
    group.append(host);
    rowsA.append(group);
    document.body.append(rowsA, rowsB, outside);
    try {
      await flush();
      const input = (host.shadowRoot ?? host).querySelector('input')!;
      expect(tokens.includes('h-9')).toBe(true);
      for (const target of [outside, rowsB, outside]) {
        const before = updates;
        target.append(group);
        setElementProps(group, {});
        setElementProps(host, {});
        await flush();
        expect(updates).toBeGreaterThan(before);
        expect((host.getExposes() as any).readRow()).toBe(target !== outside);
        expect((host.shadowRoot ?? host).querySelector('input')).toBe(input);
        expect(tokens.includes('h-9')).toBe(target !== outside);
        expect(tokens.includes('h-12')).toBe(target === outside);
      }
    } finally {
      rowsA.remove();
      rowsB.remove();
      outside.remove();
      await flush();
    }
  }
);
