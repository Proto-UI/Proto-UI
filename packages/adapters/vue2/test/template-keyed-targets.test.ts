import { describe, expect, it, vi } from 'vitest';
import { createAnatomyFamily, type OwnedDecorationTarget } from '@proto.ui/core';
import { createWebOwnedDecorationStage } from '@proto.ui/adapter-base';
import { MaterialPaintReservationRegistry } from '../../../modules/feedback/src/material/paint-reservation';
import { renderTemplateToVue2 } from '../src/template';
import { Vue2Any, flushVue2 } from './utils/vue2';

const settle = async (action: () => void) => {
  action();
  await flushVue2();
  await new Promise((resolve) => setTimeout(resolve, 0));
  await flushVue2();
};

function makeReservationRegistry(targets: Record<string, HTMLElement>) {
  const family = createAnatomyFamily('vue2-keyed-reservation', {
    roles: {
      root: { cardinality: { min: 1, max: 1 } },
      ...Object.fromEntries(
        Object.keys(targets).map((role) => [role, { cardinality: { min: 0, max: 1 } }])
      ),
    },
    relations: Object.keys(targets).map((role) => ({
      kind: 'contains' as const,
      parent: 'root',
      child: role,
    })),
  });
  const self = {};
  const partEntries = Object.entries(targets).map(([role, el]) => ({ role, el }));
  const targetListeners: (() => void)[] = [];
  const anatomy = {
    resolveSelfInstance: () => self,
    resolveSelfRole: () => 'root',
    parts: () => partEntries,
    isCurrentPart: () => true,
    resolveAncestorInstance: () => self,
    resolvePartTarget: (part: { el: HTMLElement }) => part.el,
    subscribeOrder: () => () => {},
    subscribeTargets: (_family: unknown, cb: () => void) => {
      targetListeners.push(cb);
      return () => {
        const idx = targetListeners.indexOf(cb);
        if (idx >= 0) targetListeners.splice(idx, 1);
      };
    },
  };
  const registry = new MaterialPaintReservationRegistry(() => anatomy as any);
  return {
    family,
    registry,
    notifyTargets: () => {
      for (const cb of [...targetListeners]) cb();
    },
  };
}

describe('Vue2 template keyed paint-reservation and decoration targets', () => {
  it('tears down paint-reservation binding and inline styles when replaced by an ordinary div', async () => {
    const host = document.createElement('div');
    const physicalTarget = document.createElement('div');
    document.body.append(host, physicalTarget);

    const { family, registry, notifyTargets } = makeReservationRegistry({ target: physicalTarget });
    const res = registry.declare({ family, targetRole: 'target' });
    registry.setActive(true);

    const App = Vue2Any.extend({
      data() {
        return { reserved: true };
      },
      render(h: any) {
        const tree = this.reserved
          ? { type: { kind: 'paint-reservation', target: res }, children: ['inside'] }
          : { type: 'div', children: ['plain'] };
        return h('section', {}, [renderTemplateToVue2({ h }, tree as any)]);
      },
    });

    const vm = new App().$mount();
    host.append(vm.$el);
    try {
      await settle(() => {});
      const firstDiv = host.querySelector('[data-pui-material-reservation]') as HTMLDivElement;
      expect(firstDiv).not.toBeNull();
      expect(firstDiv.style.boxSizing).toBe('content-box');

      await settle(() => {
        vm.reserved = false;
      });
      expect(host.querySelector('[data-pui-material-reservation]')).toBeNull();
      const plainDiv = host.querySelector('section > div') as HTMLDivElement;
      expect(plainDiv).not.toBeNull();
      expect(plainDiv).not.toBe(firstDiv);
      expect(plainDiv.style.boxSizing).toBe('');
      expect(firstDiv.style.boxSizing).toBe('');

      // Refreshing / target notifications after unmount must not revive styles on either element.
      registry.refresh();
      notifyTargets();
      expect(firstDiv.style.boxSizing).toBe('');
      expect(plainDiv.style.boxSizing).toBe('');
    } finally {
      await settle(() => vm.$destroy());
      registry.dispose();
      host.remove();
      physicalTarget.remove();
    }
  });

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
