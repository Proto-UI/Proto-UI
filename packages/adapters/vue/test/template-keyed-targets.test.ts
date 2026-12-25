import { describe, expect, it, vi } from 'vitest';
import { createAnatomyFamily, type OwnedDecorationTarget } from '@proto.ui/core';
import { createWebOwnedDecorationStage } from '@proto.ui/adapter-base';
import { renderTemplateToVue } from '../src/template';
import { VueAny as Vue, flushVue } from './utils/vue';

const settle = async (action: () => void) => {
  action();
  await flushVue();
  await new Promise((resolve) => setTimeout(resolve, 0));
  await flushVue();
};

describe('Vue3 template keyed decoration targets', () => {
  it('unmounts decoration cleanly without hijacking consumer span or leaking data-pui-style', async () => {
    const host = document.createElement('div');
    document.body.append(host);
    const leaf = Object.freeze({}) as OwnedDecorationTarget;
    const stage = createWebOwnedDecorationStage([leaf], () => {});
    const open = Vue.ref(true);

    const app = Vue.createApp({
      render() {
        const slotNodes = [
          Vue.h('span', { 'data-consumer': '1' }, [Vue.h('input', { value: 'draft' })]),
        ];
        const tree = open.value
          ? [
              { type: { kind: 'decoration', target: leaf } },
              { type: { kind: 'slot' } },
              { type: 'footer', children: ['tail'] },
            ]
          : null;
        return Vue.h(
          'div',
          { 'data-host': '1' },
          tree
            ? renderTemplateToVue({ h: Vue.h }, tree as any, { slot: slotNodes, decoration: stage })
            : slotNodes
        );
      },
    });

    try {
      await settle(() => app.mount(host));
      const rootEl = host.querySelector('[data-host="1"]') as HTMLElement;
      stage.bind(rootEl, (bindings) =>
        bindings[0].sink({ kind: 'tw', tokens: ['bg-black', 'opacity-50'] })
      );
      const dec = rootEl.querySelector('[data-pui-owned-decoration]') as HTMLElement;
      const consumerSpan = rootEl.querySelector('span[data-consumer="1"]') as HTMLElement;
      expect(dec).not.toBeNull();
      expect(dec.getAttribute('data-pui-style')).toContain('bg-black');
      expect(consumerSpan.getAttribute('data-pui-style')).toBeNull();

      await settle(() => {
        open.value = false;
      });
      expect(rootEl.querySelector('[data-pui-owned-decoration]')).toBeNull();
      const afterSpan = rootEl.querySelector('span[data-consumer="1"]') as HTMLElement;
      expect(afterSpan).not.toBeNull();
      expect(afterSpan).not.toBe(dec);
      expect(afterSpan.getAttribute('data-pui-style')).toBeNull();
    } finally {
      await settle(() => app.unmount());
      host.remove();
    }
  });

  it('ignores Object.prototype SVG attr names and assigns string keys to decoration targets', () => {
    const h = vi.fn((tag: any, props?: any, children?: any) => ({ tag, props, children }));
    const svgNode = {
      kind: 'svg-node',
      tag: 'svg',
      props: { strokeWidth: 2, toString: 'custom' },
      children: null,
    };
    const out = renderTemplateToVue({ h }, svgNode as any);
    expect(out.props['stroke-width']).toBe(2);
    expect(out.props.toString).toBe('custom');

    const leaf = Object.freeze({}) as OwnedDecorationTarget;
    const stage = createWebOwnedDecorationStage([leaf], vi.fn());
    const dec = renderTemplateToVue({ h }, { type: { kind: 'decoration', target: leaf } } as any, {
      decoration: stage,
    });
    expect(typeof dec.props.key).toBe('string');
  });
});
