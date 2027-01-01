import { expect, it } from 'vitest';
import {
  date,
  definePrototype,
  type ActionContext,
  type CallbackList,
} from '@proto.ui/core/authoring';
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
      def.expose.method(
        'request',
        def.action('request', (run, nested: boolean) => {
          if (nested) run.set(inner, 1);
          else {
            run.set(outer, 1);
            run.emit(change, undefined);
          }
          return true;
        })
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
      def.expose.method(
        'request',
        def.action('request', () => true)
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
  expect(request()).toBeUndefined();
});

it('formats strict civil days at UTC midnight and falls back for an invalid locale', () => {
  const options = { dateStyle: 'full' } as const;
  for (const day of ['0000-02-29', '0099-01-01', '2000-02-29', '9999-12-31']) {
    const instant = new Date(`${day}T00:00:00Z`);
    for (const locale of ['en-US', 'fr-FR', 'ja-JP', 'bad_locale']) {
      const expected = new Intl.DateTimeFormat(locale === 'bad_locale' ? 'en-US' : locale, {
        ...options,
        timeZone: 'UTC',
      }).format(instant);
      expect(date.format(day, locale, options)).toBe(expected);
    }
  }
  const overridden = { ...options, timeZone: 'Pacific/Honolulu' };
  expect(() => date.format('2024-02-29', 'en-US', overridden)).toThrow(/timeZone/);
  for (const day of ['1900-02-29', '2024-04-31', '2023-13-01', '2023-1-01', '2024-02-29Z', ''])
    expect(date.format(day, 'en-US', options)).toBe('');
});

it('owns subscriptions per setup and dispatches in order in the calling segment', () => {
  const calls: string[] = [];
  const lists: CallbackList<[number]>[] = [];
  let current: ActionContext;
  const part = definePrototype({
    name: 'callback-list',
    setup(def) {
      const list = def.callbacks<[number]>('updates');
      const total = def.state.define<number>('total', { initialize: () => 0 });
      const request = def.action('request', (run, delta: number) => {
        current = run;
        list.dispatch(run, delta);
        return run.get(total);
      });
      def.expose.method('request', request);
      const writer = (run: ActionContext, delta: number) => {
        expect(run).toBe(current);
        calls.push('write');
        run.set(total, run.get(total) + delta);
      };
      expect(def.callbacks<[number]>('updates')).toBe(list);
      expect(list.subscribe(null as never)).toBe(false);
      expect(list.subscribe(writer)).toBe(true);
      expect(list.subscribe(writer)).toBe(true);
      list.subscribe((run, delta) => {
        calls.push(String(run.get(total)));
        if (delta === 2) throw new Error('subscriber failed');
      });
      lists.push(list);
      return (r) => r.slot();
    },
  });
  const first = createTestHarness();
  const second = createTestHarness();
  const view = first.mount(part);
  const other = second.mount(part);
  expect(lists[0]).not.toBe(lists[1]);
  expect(() => lists[0]!.subscribe(() => {})).toThrow(/setup/);
  const request = first.exposes.get('request') as (delta: number) => number;
  expect(() => request(2)).toThrow('subscriber failed');
  expect(request(3)).toBe(3);
  view.dispose();
  lists[0]!.dispatch(current!, 4);
  expect((second.exposes.get('request') as (delta: number) => number)(1)).toBe(1);
  expect(calls).toEqual(['write', '2', 'write', '3', 'write', '1']);
  other.dispose();
});

it('freezes ordinary event data while isolating explicitly mutable legacy copies', () => {
  const part = definePrototype({
    name: 'event-copies',
    setup(def) {
      const frozen = def.expose.event<{ items: string[] }>('frozen');
      const copy = def.expose.event<{ items: string[] }>('copy', { legacyCopy: true });
      def.expose.method(
        'publish',
        def.action('publish', (run) => {
          const data = { items: ['one'] };
          run.emit(copy, data);
          run.emit(frozen, data);
        })
      );
      return (r) => r.slot();
    },
  });
  const seen: unknown[] = [];
  const harness = createTestHarness({
    emit(name, payload) {
      const detail = payload as { items: string[] };
      if (name === 'copy') detail.items.push('two');
      seen.push([Object.isFrozen(detail), Object.isFrozen(detail.items), detail.items]);
    },
  });
  const view = harness.mount(part);
  (harness.exposes.get('publish') as () => void)();
  expect(seen).toEqual([
    [false, false, ['one', 'two']],
    [true, true, ['one']],
  ]);
  view.dispose();
});

it('validates typed fields, preserves absence and freezes nested list values', () => {
  const part = definePrototype({
    name: 'typed-record',
    setup(def) {
      const props = def.props.define({
        selection: {
          type: 'object',
          optional: true,
          fields: {
            items: { type: 'string-list' },
            count: { type: 'number', optional: true },
          },
        },
      });
      def.expose.state('selection', props.selection);
      return (r) => r.slot();
    },
  });
  const items = ['first'];
  const harness = createTestHarness({ rawProps: { selection: { items } } });
  const view = harness.mount(part);
  items.push('second');
  const selected = (
    harness.exposes.get('selection') as { get(): { value: { items: readonly string[] } } }
  ).get();
  expect(Object.keys(selected.value)).toEqual(['items']);
  expect(selected.value.items).toEqual(['first']);
  expect(Object.isFrozen(selected.value.items)).toBe(true);
  view.dispose();
  for (const selection of [{}, { items: [1] }, { items, count: '1' }, { items, extra: 1 }])
    expect(() => createTestHarness({ rawProps: { selection } }).mount(part)).toThrow();
});

it('returns fresh method fallbacks during disposal and on later calls', () => {
  const part = definePrototype({
    name: 'method-fallback',
    setup(def) {
      const end = def.expose.event<void>('end');
      def.expose.method(
        'finish',
        def.action<[], boolean>('finish', (run) => {
          run.emit(end, undefined);
          return true;
        }),
        { disposed: false }
      );
      const read = def.action<[], { items: string[] }>('read', () => ({ items: ['live'] }));
      def.expose.method('read', read, { disposed: { items: [] } });
      def.expose.method('alternate', read, { disposed: { items: ['other'] } });
      return (r) => r.slot();
    },
  });
  const harness = createTestHarness({ emit: () => view.dispose() });
  const view = harness.mount(part);
  const finish = harness.exposes.get('finish') as () => boolean;
  const read = harness.exposes.get('read') as () => { items: string[] };
  const alternate = harness.exposes.get('alternate') as typeof read;
  expect(read().items).toEqual(['live']);
  expect(finish()).toBe(false);
  expect(finish()).toBe(false);
  read().items.push('edited');
  expect(read()).toEqual({ items: [] });
  expect(alternate()).toEqual({ items: ['other'] });
});

it.each(['created', 'mounted', 'remount'] as const)(
  'bounds method delivery to the initiating phase: %s',
  (phase) => {
    const part = definePrototype({
      name: 'method-lifetime',
      setup(def) {
        const first = def.expose.event<void>('first');
        const second = def.expose.event<void>('second');
        def.expose.method(
          'finish',
          def.action<[], boolean>('finish', (run) => {
            run.emit(first, undefined);
            run.emit(second, undefined);
            return true;
          }),
          { disposed: false }
        );
        return (r) => r.slot();
      },
    });
    const trace: string[] = [];
    const harness = createTestHarness({
      emit(name) {
        trace.push(name);
        if (phase === 'remount') {
          view.unmount();
          view.remount();
        } else view.dispose();
      },
    });
    const view = harness.mount(part, phase !== 'created');
    const finish = harness.exposes.get('finish') as () => boolean;
    expect(finish()).toBe(phase !== 'mounted');
    expect(trace).toEqual(['first']);
    if (phase === 'remount') view.dispose();
    expect(finish()).toBe(false);
  }
);
