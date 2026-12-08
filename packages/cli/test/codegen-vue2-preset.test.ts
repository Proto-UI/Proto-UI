// @vitest-environment happy-dom
import { createRequire } from 'node:module';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

import { renderHostIndex } from '../src/services/codegen';

const requireFromVue2Adapter = createRequire(
  path.resolve(process.cwd(), 'packages/adapters/vue2/package.json')
);
const Vue2 = requireFromVue2Adapter('vue');

function evaluateGeneratedVue2SwitchPreset(RootComponent: any, ThumbComponent: any) {
  const source = renderHostIndex('vue2', ['shadcn-switch'], 'js');
  const start = source.indexOf('export const ShadcnSwitch = {');
  if (start < 0) throw new Error('Generated Vue 2 ShadcnSwitch preset not found');
  const presetBody = source.slice(start).replace('export const ShadcnSwitch = ', 'return ');
  const factory = new Function('ShadcnSwitchRoot', 'ShadcnSwitchThumb', presetBody);
  return factory(RootComponent, ThumbComponent);
}

describe('generated Vue 2 replaceable default-part presets', () => {
  it('clones $attrs and checks slot presence in both js and ts outputs', () => {
    for (const language of ['js', 'ts'] as const) {
      const source = renderHostIndex('vue2', ['shadcn-switch'], language);
      expect(source).toContain('attrs: { ...this.$attrs },');
      expect(source).not.toContain('attrs: this.$attrs,');
      expect(source).toContain(
        'const hasNamedDefaultPart = Boolean(this.$scopedSlots?.thumb || this.$slots.thumb);'
      );
      expect(source).toContain(
        'const namedDefaultPart = this.$scopedSlots?.thumb?.() ?? this.$slots.thumb ?? [];'
      );
    }
  });

  it('preserves matched root props across re-renders against real Vue 2.6.14', async () => {
    const receivedProps: Array<Record<string, unknown>> = [];
    const RootSpy = Vue2.extend({
      props: ['hostClass', 'surfaceClass', 'hostStyle', 'surfaceStyle', 'instanceAssociations'],
      render(this: any, h: any) {
        receivedProps.push({
          hostClass: this.hostClass,
          surfaceClass: this.surfaceClass,
          hostStyle: this.hostStyle,
          surfaceStyle: this.surfaceStyle,
          instanceAssociations: this.instanceAssociations,
        });
        return h('div', { class: this.hostClass }, this.$slots.default);
      },
    });
    const ThumbSpy = Vue2.extend({
      render(this: any, h: any) {
        return h('span', { class: 'default-thumb' });
      },
    });

    const ShadcnSwitch = evaluateGeneratedVue2SwitchPreset(RootSpy, ThumbSpy);
    const associations = [{ kind: 'label', target: 'x' }];
    const Host = Vue2.extend({
      data() {
        return { tick: 0 };
      },
      render(this: any, h: any) {
        return h(
          ShadcnSwitch,
          {
            attrs: {
              hostClass: 'retained-host',
              surfaceClass: 'retained-surface',
              hostStyle: 'color: red;',
              surfaceStyle: 'padding: 4px;',
              instanceAssociations: associations,
              'data-tick': String(this.tick),
            },
          },
          []
        );
      },
    });

    const vm = new Host().$mount();
    await Vue2.nextTick();
    expect(receivedProps).toHaveLength(1);
    expect(receivedProps[0]).toEqual({
      hostClass: 'retained-host',
      surfaceClass: 'retained-surface',
      hostStyle: 'color: red;',
      surfaceStyle: 'padding: 4px;',
      instanceAssociations: associations,
    });

    // Force the generated preset component itself to re-render without recreating parent $attrs.
    const switchVm = vm.$children[0];
    switchVm.$forceUpdate();
    await Vue2.nextTick();

    expect(receivedProps.length).toBeGreaterThanOrEqual(2);
    expect(receivedProps.at(-1)).toEqual({
      hostClass: 'retained-host',
      surfaceClass: 'retained-surface',
      hostStyle: 'color: red;',
      surfaceStyle: 'padding: 4px;',
      instanceAssociations: associations,
    });

    vm.$destroy();
  });

  it('omits the default part when an empty named slot is provided in Vue 2.6.14', async () => {
    const RootSpy = Vue2.extend({
      render(this: any, h: any) {
        return h('div', { class: 'switch-root' }, this.$slots.default);
      },
    });
    const ThumbSpy = Vue2.extend({
      render(this: any, h: any) {
        return h('span', { class: 'default-thumb' });
      },
    });
    const ShadcnSwitch = evaluateGeneratedVue2SwitchPreset(RootSpy, ThumbSpy);

    const mountWith = async (makeScopedSlots?: (h: any) => Record<string, () => unknown>) => {
      const Host = Vue2.extend({
        render(this: any, h: any) {
          return h(ShadcnSwitch, makeScopedSlots ? { scopedSlots: makeScopedSlots(h) } : undefined);
        },
      });
      const vm = new Host().$mount();
      await Vue2.nextTick();
      const html = vm.$el.outerHTML as string;
      vm.$destroy();
      return html;
    };

    // Omitting #thumb renders the default thumb.
    expect(await mountWith()).toContain('default-thumb');

    // Empty named slot (<template #thumb></template> -> returns undefined or []) omits default thumb.
    expect(await mountWith(() => ({ thumb: () => undefined }))).not.toContain('default-thumb');
    expect(await mountWith(() => ({ thumb: () => [] }))).not.toContain('default-thumb');

    // Custom named slot replaces the default thumb.
    const customHtml = await mountWith((h) => ({
      thumb: () => [h('span', { class: 'custom-thumb' })],
    }));
    expect(customHtml).toContain('custom-thumb');
    expect(customHtml).not.toContain('default-thumb');
  });
});
