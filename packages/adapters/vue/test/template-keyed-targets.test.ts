import { describe, expect, it, vi } from 'vitest';
import { createAnatomyFamily, type OwnedDecorationTarget } from '@proto.ui/core';
import { createWebOwnedDecorationStage } from '@proto.ui/adapter-base';
import { MaterialPaintReservationRegistry } from '../../../modules/feedback/src/material/paint-reservation';
import { renderTemplateToVue } from '../src/template';
import { VueAny as Vue, flushVue } from './utils/vue';

const settle = async (action: () => void) => {
  action();
  await flushVue();
  await new Promise((resolve) => setTimeout(resolve, 0));
  await flushVue();
};

function makeReservationRegistry(targets: Record<string, HTMLElement>) {
  const family = createAnatomyFamily('vue3-keyed-reservation', {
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

describe('Vue3 template keyed paint-reservation and decoration targets', () => {
  it('detaches the previous paint-reservation ref when switching targets and prevents post-unmount revival', async () => {
    const host = document.createElement('div');
    const physicalA = document.createElement('div');
    const physicalB = document.createElement('div');
    document.body.append(host, physicalA, physicalB);

    const { family, registry, notifyTargets } = makeReservationRegistry({
      targetA: physicalA,
      targetB: physicalB,
    });
    const resA = registry.declare({ family, targetRole: 'targetA' });
    const resB = registry.declare({ family, targetRole: 'targetB' });
    registry.setActive(true);

    const which = Vue.ref('a');
    const app = Vue.createApp({
      render() {
        const target = which.value === 'a' ? resA : resB;
        return Vue.h('section', null, [
          renderTemplateToVue({ h: Vue.h }, {
            type: { kind: 'paint-reservation', target },
            children: ['body'],
          } as any),
        ]);
      },
    });

    try {
      await settle(() => app.mount(host));
      const divA = host.querySelector('[data-pui-material-reservation]') as HTMLDivElement;
      expect(divA).not.toBeNull();
      expect(divA.style.boxSizing).toBe('content-box');

      await settle(() => {
        which.value = 'b';
      });
      const divB = host.querySelector('[data-pui-material-reservation]') as HTMLDivElement;
      expect(divB).not.toBeNull();
      expect(divB).not.toBe(divA);
      expect(divA.style.boxSizing).toBe('');
      expect(divB.style.boxSizing).toBe('content-box');

      await settle(() => app.unmount());
      expect(divB.style.boxSizing).toBe('');

      // Subsequent Anatomy refresh / target notification must not revive a stale lease on either detached element.
      registry.refresh();
      notifyTargets();
      expect(divA.style.boxSizing).toBe('');
      expect(divB.style.boxSizing).toBe('');
    } finally {
      registry.dispose();
      host.remove();
      physicalA.remove();
      physicalB.remove();
    }
  });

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
