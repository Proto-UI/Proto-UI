import { expect, it } from 'vitest';
import { definePrototype, tw } from '@proto.ui/core';
import { definePrototype as author, asAccessible } from '@proto.ui/core/authoring';
import { asOverlay } from '@proto.ui/hooks';
import { createVueAdapter } from '../src';
import { VueAny as Vue, flushVue } from './utils/vue';
const surface = {
  resolution: { kind: 'host' },
  layout: { kind: 'explicit', targets: { vue3: 'block' } },
} as const;
it('retains projected option nodes and semantics when a decorated popup surface changes style', async () => {
  const Popup = definePrototype({
    name: 'popup',
    rootSurface: surface,
    setup() {
      asOverlay().configure({ defaultOpen: true, portal: true, entry: 'manual', restore: 'none' });
      return (r) => r.slot();
    },
  });
  const Paint = definePrototype({
    name: 'paint',
    rootSurface: surface,
    setup(def) {
      def.props.define({ tone: { type: 'string' } });
      const color = def.state.string('color', 'white');
      def.props.watchAll((_run, p) => color.set(String(p.tone)));
      const leaf = def.feedback.style.declareDecoration();
      def.feedback.style.to(leaf).use(tw('bg-black'));
      def.rule({
        when: (w) => w.state(color).eq('white'),
        intent: (i) => i.feedback.style.use(tw('p-2')),
      });
      return (r) => [r.decoration(leaf), r.slot()];
    },
  });
  const Viewport = author({ name: 'viewport', rootSurface: surface, setup: () => (r) => r.slot() });
  const Option = author({
    name: 'option',
    rootSurface: surface,
    setup() {
      asAccessible().role('option');
      return (r) => r.slot();
    },
  });
  const adapt = createVueAdapter(Vue);
  const [P, S, V, O] = [Popup, Paint, Viewport, Option].map((p) => adapt(p));
  const tone = Vue.ref('white');
  const container = document.body.appendChild(document.createElement('main'));
  const app = Vue.createApp({
    render: () =>
      Vue.h(P, null, () => [
        Vue.h(S, { tone: tone.value }, () => [
          Vue.h(V, null, () => ['one', 'two', 'three'].map((n) => Vue.h(O, { key: n }, () => [n]))),
        ]),
      ]),
  });
  try {
    app.mount(container);
    await flushVue();
    await new Promise((r) => setTimeout(r, 0));
    const options = [...document.querySelectorAll('[role=option]')];
    expect(options).toHaveLength(3);
    const popup = options[0].parentElement!.parentElement!.parentElement!;
    popup.style.display = 'flex';
    popup.style.position = 'fixed';
    popup.style.top = '12px';
    tone.value = 'black';
    await flushVue();
    await new Promise((r) => setTimeout(r, 0));
    expect([...document.querySelectorAll('[role=option]')]).toEqual(options);
    expect(popup.style.display).toBe('flex');
    expect(popup.style.top).toBe('12px');
  } finally {
    app.unmount();
    await flushVue();
    container.remove();
  }
});
