import { afterEach, expect, it } from 'vitest';
import { AdaptToWebComponent } from '@proto.ui/adapter-web-component';
import { createAnatomyFamily, definePrototype, text } from '@proto.ui/core/authoring';

const family = createAnatomyFamily('stale-probe', { roles: { root: {} } });
const field = (name: string, own: boolean) =>
  definePrototype({
    name,
    setup(def) {
      def.anatomy.claim(family, { role: 'root' });
      const request = def.state.define<string>('request', { initialize: () => '' });
      const sequence = def.state.define<number>('sequence', { initialize: () => 0 });
      const accepted = def.state.define<number>('accepted', { initialize: () => 0 });
      def.expose.action(
        'validate',
        def.action('validate', (run) => {
          const next = run.get(sequence) + 1;
          run.set(sequence, next);
          run.set(
            request,
            (own ? run.anatomy.order.idOfSelf(family) + '-' : '') + text.fromNumber(next)
          );
        })
      );
      def.expose.action(
        'resolve',
        def.action('resolve', (run, id: string) => {
          if (id === '' || id !== run.get(request)) return;
          run.set(request, '');
          run.set(accepted, run.get(accepted) + 1);
        })
      );
      def.expose.state('request', request);
      def.expose.state('accepted', accepted);
      return (r) => r.el('div', {}, [r.slot()]);
    },
  });
AdaptToWebComponent(field('stale-plain', false) as any);
AdaptToWebComponent(field('stale-own', true) as any);
const flush = async () => {
  for (let i = 0; i < 35; i++) await Promise.resolve();
};
afterEach(() => document.body.replaceChildren());
for (const [tag, stale] of [
  ['stale-plain', 1],
  ['stale-own', 0],
] as const)
  it(`${tag}: an answer to a removed field counts ${stale} times`, async () => {
    let ref = document.createElement(tag) as any;
    document.body.append(ref);
    await flush();
    const read = (key: string) => {
      const h = ref.getExposes()[key];
      return typeof h === 'object' && h ? h.get() : h;
    };
    ref.getExposes().validate();
    await flush();
    const old = read('request');
    ref.remove();
    ref = document.createElement(tag);
    document.body.append(ref);
    await flush();
    ref.getExposes().validate();
    await flush();
    ref.getExposes().resolve(old);
    await flush();
    expect(read('accepted')).toBe(stale);
  });
