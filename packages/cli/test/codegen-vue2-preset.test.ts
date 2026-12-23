// @vitest-environment happy-dom
import { createRequire } from 'node:module';
import path from 'node:path';
import { transformSync } from 'esbuild';
import { describe, expect, it } from 'vitest';

import { renderHostIndex } from '../src/services/codegen';

const requireFromVue2Adapter = createRequire(
  path.resolve(process.cwd(), 'packages/adapters/vue2/package.json')
);
const Vue2 = requireFromVue2Adapter('vue');

interface EvaluatedVue2Preset {
  name?: string;
  render: (this: unknown, ...args: unknown[]) => { children: unknown[] };
}

function evaluateGeneratedVue2SwitchPreset(
  RootComponent: any,
  ThumbComponent: any
): EvaluatedVue2Preset {
  const source = renderHostIndex('vue2', ['shadcn-switch'], 'js');
  const { code } = transformSync(source, { loader: 'js', format: 'cjs' });
  const module = { exports: {} as { ShadcnSwitch?: EvaluatedVue2Preset } };
  const require = (id: string): unknown => {
    if (id === '@proto.ui/adapter-vue2') {
      return { createVue2Adapter: () => (component: unknown) => component };
    }
    if (id === 'vue') return Vue2;
    if (id === '@proto.ui/prototypes-shadcn/switch') {
      return { shadcnSwitchRoot: RootComponent, shadcnSwitchThumb: ThumbComponent };
    }
    throw new Error(`Unexpected generated Switch import: ${id}`);
  };
  new Function('require', 'module', 'exports', code)(require, module, module.exports);
  const preset = module.exports.ShadcnSwitch;
  if (!preset) throw new Error('Generated Vue 2 ShadcnSwitch preset export missing');
  return preset;
}

describe('generated Vue 2 replaceable default-part presets', () => {
  it('clones $attrs and checks slot presence in both js and ts outputs', () => {
    for (const language of ['js', 'ts'] as const) {
      const source = renderHostIndex('vue2', ['shadcn-switch'], language);
      expect(source).toContain('attrs: { ...this.$attrs },');
      expect(source).not.toContain('attrs: this.$attrs,');
      expect(source).toContain(
        'const rawChildren = this.$scopedSlots?.default?.() ?? this.$slots.default;'
      );
      expect(source).toContain(
        'const hasNamedDefaultPart = Boolean(this.$scopedSlots?.thumb || this.$slots.thumb);'
      );
      expect(source).toContain(
        'const rawNamedDefaultPart = this.$scopedSlots?.thumb?.() ?? this.$slots.thumb;'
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

  it('preserves $scopedSlots.default children and detects direct default parts inside default scoped slots in Vue 2.6.14', async () => {
    let thumbRenders = 0;
    const RootSpy = Vue2.extend({
      render(this: any, h: any) {
        return h('div', { class: 'switch-root' }, this.$slots.default);
      },
    });
    const ThumbSpy = Vue2.extend({
      render(this: any, h: any) {
        thumbRenders += 1;
        return h('span', { class: 'default-thumb' }, this.$attrs['data-origin'] ?? 'injected');
      },
    });
    const ShadcnSwitch = evaluateGeneratedVue2SwitchPreset(RootSpy, ThumbSpy);

    const mountWith = async (makeScopedSlots: (h: any) => Record<string, () => unknown>) => {
      const Host = Vue2.extend({
        render(this: any, h: any) {
          return h(ShadcnSwitch, { scopedSlots: makeScopedSlots(h) });
        },
      });
      const vm = new Host().$mount();
      await Vue2.nextTick();
      const html = vm.$el.outerHTML as string;
      vm.$destroy();
      return html;
    };

    // Array default scoped slot with direct ThumbSpy must preserve label and not inject a second thumb.
    thumbRenders = 0;
    const arrayDefaultHtml = await mountWith((h) => ({
      default: () => [
        h(ThumbSpy, { attrs: { 'data-origin': 'direct' } }),
        h('em', { class: 'scoped-label' }, 'Label'),
      ],
    }));
    expect(arrayDefaultHtml).toContain('scoped-label');
    expect(arrayDefaultHtml).toContain('direct');
    expect(arrayDefaultHtml).not.toContain('injected');
    expect(thumbRenders).toBe(1);

    // Single-VNode default scoped slot must preserve the child and still inject the default thumb.
    thumbRenders = 0;
    const singleDefaultHtml = await mountWith((h) => ({
      default: () => h('em', { class: 'single-default-child' }, 'Only'),
    }));
    expect(singleDefaultHtml).toContain('single-default-child');
    expect(singleDefaultHtml).toContain('injected');
    expect(thumbRenders).toBe(1);

    // Empty default scoped slot must inject the default thumb cleanly without throwing.
    thumbRenders = 0;
    const emptyDefaultHtml = await mountWith(() => ({
      default: () => undefined,
    }));
    expect(emptyDefaultHtml).toContain('injected');
    expect(thumbRenders).toBe(1);
  });

  it('normalizes non-array $scopedSlots returns and nullish slot entries without crashing', () => {
    const RootStub = { name: 'RootStub' };
    const ThumbStub = { name: 'ThumbStub' };
    const ShadcnSwitch = evaluateGeneratedVue2SwitchPreset(RootStub, ThumbStub);
    const h = (tag: unknown, data?: unknown, children?: unknown) => ({ tag, data, children });

    const singleNamed = { tag: 'span', class: 'single-custom-thumb' };
    const singleChild = { tag: 'em', text: 'only' };

    const rendered = ShadcnSwitch.render.call(
      {
        $attrs: {},
        $listeners: {},
        $slots: {},
        $scopedSlots: {
          default: () => singleChild,
          thumb: () => singleNamed,
        },
      },
      h
    );
    expect(rendered.children).toEqual([singleChild, singleNamed]);

    const withNullishChild = ShadcnSwitch.render.call(
      {
        $attrs: {},
        $listeners: {},
        $slots: {
          default: [null, { componentOptions: { Ctor: ThumbStub } }],
        },
        $scopedSlots: {},
      },
      h
    );
    expect(withNullishChild.children).toHaveLength(2);
  });
});
