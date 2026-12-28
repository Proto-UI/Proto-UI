import { describe, expect, it } from 'vitest';
import type { AnatomyPartView } from '@proto.ui/core';
import {
  createAnatomyFamily,
  definePrototype,
  type PartRequestResult,
} from '@proto.ui/core/authoring';
import { createTestHarness } from './helpers/authoring-harness';

describe('scoped anatomy descendants', () => {
  it('projects safe descendants in supplied order and cancels queued commands on view replacement', async () => {
    const family = createAnatomyFamily('scope', {
      roles: {
        root: {},
        section: {},
        item: {
          actions: { mark: [] },
          requests: { accept: { params: [], result: 'boolean' } },
          focusSelf: true,
        },
      },
    });
    const trace: string[] = [];
    let accept: () => unknown = () => false;
    const raw = (role: string, id: string): AnatomyPartView => ({
      role,
      id,
      hasExpose: () => true,
      hasHook: () => false,
      getExpose: (key) => (key === 'accept' ? accept : () => trace.push(`${id}:${key}`)),
    });
    const section = raw('section', 'parent');
    const a = raw('item', 'a');
    const b = raw('item', 'b');
    let children = [b, a];
    let replace = () => {};
    const harness = createTestHarness({
      anatomyParts: { section: [section] },
      descendants: (f, parent, role) =>
        f === family && parent === section && role === 'item' ? children : [],
      emit(name) {
        trace.push(name);
        if (name === 'change') replace();
      },
    });
    const mounted = harness.mount(
      definePrototype({
        name: 'scoped-delivery',
        setup(def) {
          def.anatomy.claim(family, { role: 'root' });
          const change = def.expose.event<void>('change');
          const done = def.expose.event<void>('done');
          const reply = def.action<[PartRequestResult<boolean>], void>('reply', (_, result) => {
            trace.push(result.kind === 'ok' ? `reply:${result.value}` : result.kind);
          });
          const stop = def.anatomy.subscribeParts(family, 'section', (run, sections) => {
            const children = run.anatomy.order.descendantsOf(family, sections.at(0), 'item');
            children.at(0).request('accept', reply);
            trace.push('cancelled subscriber');
          });
          stop();
          def.anatomy.subscribeParts(family, 'section', (run, sections) => {
            const parent = sections.at(0);
            const order = run.anatomy.order;
            expect(order.descendantsOf(family, { ...parent }, 'item').length).toBe(0);
            const items = order.descendantsOf(family, parent, 'item');
            if (!items.length) return;
            items.at(0).call('mark');
            items.at(0).request('accept', reply);
            run.emit(change, undefined);
            items.at(1).call('mark');
            items.at(1).focusSelf();
            run.emit(done, undefined);
          });
          return (r) => r.el('div');
        },
      })
    );
    const update = () => {
      for (const cb of harness.partSubscribers.get('section') ?? []) cb(harness.run, [section]);
    };
    update();
    expect(trace).toEqual(['b:mark', 'change', 'a:mark', 'a:focusSelf', 'done', 'reply:false']);
    children = [a, b];
    trace.length = 0;
    replace = () => {
      mounted.unmount();
      mounted.remount();
    };
    update();
    expect(trace).toEqual(['a:mark', 'change', 'done']);
    replace = () => {};
    const completion = Promise.resolve({ status: 'committed', value: true });
    accept = () => ({ status: 'queued', completion });
    trace.length = 0;
    update();
    mounted.unmount();
    mounted.remount();
    await completion;
    expect(trace).toEqual(['a:mark', 'change', 'b:mark', 'b:focusSelf', 'done']);
    trace.length = 0;
    update();
    await completion;
    expect(trace).toEqual(['a:mark', 'change', 'b:mark', 'b:focusSelf', 'done', 'reply:true']);
    mounted.dispose();
  });
});
