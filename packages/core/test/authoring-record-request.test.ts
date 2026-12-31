import { expect, it } from 'vitest';
import { definePrototype } from '@proto.ui/core/authoring';
import { createTestHarness } from './helpers/authoring-harness';

it('isolates optional record inputs and rejects arrays and opaque values', () => {
  const part = definePrototype({
    name: 'record-input',
    setup(def) {
      const props = def.props.define({ record: { type: 'object', optional: true } });
      def.expose.state('record', props.record);
      return (r) => r.slot();
    },
  });
  const record = { nested: { value: 1 } };
  const harness = createTestHarness({ rawProps: { record } });
  harness.mount(part);
  record.nested.value = 2;
  expect((harness.exposes.get('record') as { get(): unknown }).get()).toEqual({
    kind: 'present',
    value: { nested: { value: 1 } },
  });
  for (const invalid of [[], new Date(), { fn() {} }]) {
    expect(() => createTestHarness({ rawProps: { record: invalid } }).mount(part)).toThrow(
      /expected a .*record/
    );
  }
});

it('finishes nested request observers before returning without draining the outer request', () => {
  const part = definePrototype({
    name: 'nested-request',
    setup(def) {
      const outer = def.state.define<number>('outer', { initialize: () => 0 });
      const inner = def.state.define<number>('inner', { initialize: () => 0 });
      const change = def.expose.event<void>('change');
      const outerDone = def.expose.event<void>('outerDone');
      const innerDone = def.expose.event<void>('innerDone');
      def.observe(
        outer,
        def.action('finishOuter', (run) => run.emit(outerDone, undefined))
      );
      def.observe(
        inner,
        def.action('finishInner', (run) => run.emit(innerDone, undefined))
      );
      def.expose.action(
        'request',
        def.action('request', (run, nested: boolean) => {
          if (nested) run.set(inner, 1);
          else {
            run.set(outer, 1);
            run.emit(change, undefined);
          }
          return true;
        }),
        { synchronous: true, disposed: false }
      );
      return (r) => r.slot();
    },
  });
  const order: string[] = [];
  const harness = createTestHarness({
    emit(name) {
      order.push(name);
      if (name === 'change') {
        request(true);
        order.push('returned');
      }
    },
  });
  const view = harness.mount(part);
  const request = harness.exposes.get('request') as (nested: boolean) => boolean;
  expect(request(false)).toBe(true);
  expect(order).toEqual(['change', 'innerDone', 'returned', 'outerDone']);
  view.dispose();
});

it('returns a synchronous request result inside an event and retires the request on disposal', () => {
  const part = definePrototype({
    name: 'sync-request',
    setup(def) {
      const event = def.expose.event<void>('change');
      def.expose.action(
        'notify',
        def.action('notify', (run) => run.emit(event, undefined))
      );
      def.expose.action(
        'request',
        def.action('request', () => true),
        {
          synchronous: true,
          disposed: false,
        }
      );
      return (r) => r.slot();
    },
  });
  const results: unknown[] = [];
  const harness = createTestHarness({ emit: () => results.push(request()) });
  const view = harness.mount(part);
  const request = harness.exposes.get('request') as () => boolean;
  (harness.exposes.get('notify') as () => void)();
  expect(results).toEqual([true]);
  view.dispose();
  expect(request()).toBe(false);
});
