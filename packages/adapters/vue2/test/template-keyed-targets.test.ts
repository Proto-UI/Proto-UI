import { describe, expect, it, vi } from 'vitest';
import { createAnatomyFamily, type OwnedDecorationTarget } from '@proto.ui/core';
import { createWebOwnedDecorationStage } from '@proto.ui/adapter-base';
import { renderTemplateToVue2 } from '../src/template';
import { Vue2Any, flushVue2 } from './utils/vue2';

const settle = async (action: () => void) => {
  action();
  await flushVue2();
  await new Promise((resolve) => setTimeout(resolve, 0));
  await flushVue2();
};

describe('Vue2 template keyed decoration targets', () => {
  it('does not hijack consumer span or leak data-pui-style when decoration unmounts alongside slot', async () => {
    const host = document.createElement('div');
    document.body.append(host);
    const leaf = Object.freeze({}) as OwnedDecorationTarget;
    const stage = createWebOwnedDecorationStage([leaf], () => {});

    const App = Vue2Any.extend({
      data() {
        return { open: true };
      },
      render(h: any) {
        const slotNodes = [
          h('span', { attrs: { 'data-consumer': '1' } }, [
            h('input', { attrs: { value: 'draft' } }),
          ]),
        ];
        const tree = this.open
          ? [
              { type: { kind: 'decoration', target: leaf } },
              { type: { kind: 'slot' } },
              { type: 'footer', children: ['tail'] },
            ]
          : null;
        return h(
          'div',
          { attrs: { 'data-host': '1' } },
          tree
            ? renderTemplateToVue2({ h }, tree as any, { slot: slotNodes, decoration: stage })
            : slotNodes
        );
      },
    });

    const vm = new App().$mount();
    host.append(vm.$el);
    try {
      await settle(() => {});
      const rootEl = host.querySelector('[data-host="1"]') as HTMLElement;
      stage.bind(rootEl, (bindings) =>
        bindings[0].sink({ kind: 'tw', tokens: ['bg-black', 'opacity-50'] })
      );
      const dec = rootEl.querySelector('[data-pui-owned-decoration]') as HTMLElement;
      const consumerSpan = rootEl.querySelector('span[data-consumer="1"]') as HTMLElement;
      const input = consumerSpan.querySelector('input') as HTMLInputElement;
      expect(dec).not.toBeNull();
      expect(dec.getAttribute('data-pui-style')).toContain('bg-black');
      expect(consumerSpan.getAttribute('data-pui-style')).toBeNull();
      input.value = 'user-edited';

      await settle(() => {
        vm.open = false;
      });
      expect(rootEl.querySelector('[data-pui-owned-decoration]')).toBeNull();
      const afterSpan = rootEl.querySelector('span[data-consumer="1"]') as HTMLElement;
      expect(afterSpan).toBe(consumerSpan);
      expect(afterSpan.getAttribute('data-pui-style')).toBeNull();
      expect(afterSpan.querySelector('input')).toBe(input);
      expect(input.value).toBe('user-edited');
    } finally {
      await settle(() => vm.$destroy());
      host.remove();
    }
  });

  it('flattens SVG children with pushRendered and ignores Object.prototype SVG attr names', () => {
    const h = vi.fn((tag: any, data?: any, children?: any) => ({ tag, data, children }));
    const svgNode = {
      kind: 'svg-node',
      tag: 'g',
      props: { strokeWidth: 2, toString: 'custom' },
      children: [null, { type: { kind: 'slot' } }],
    };
    const out = renderTemplateToVue2({ h }, svgNode as any, { slot: ['a', 'b'] });
    expect(out.data.attrs['stroke-width']).toBe(2);
    expect(out.data.attrs.toString).toBe('custom');
    expect(out.children).toEqual(['a', 'b']);

    const leaf = Object.freeze({}) as OwnedDecorationTarget;
    const stage = createWebOwnedDecorationStage([leaf], vi.fn());
    const dec = renderTemplateToVue2({ h }, { type: { kind: 'decoration', target: leaf } } as any, {
      decoration: stage,
    });
    expect(typeof dec.data.key).toBe('string');
  });
});
