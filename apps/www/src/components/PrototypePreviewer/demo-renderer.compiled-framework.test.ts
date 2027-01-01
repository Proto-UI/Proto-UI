import { groupedTriggerIds } from './renderers/compiled-framework';
import { previewSources } from './preview-sources';
import duostrapButtonDemo from '../../content/docs/demo_components/duostrap/demo-duostrap-button.demo';
import { readFileSync } from 'node:fs';
import {
  duostrapButtonRestFill,
  duostrapButtonInteractiveFill,
  duostrapButtonFlatFill,
  duostrapButtonPressedFill,
} from '../../../../../packages/prototypes/duostrap/src/button/paint';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderDemo } from './demo-renderer';
import type { DemoRenderResult, DemoSetupContext } from './demo-types';
import { runtimeLoaders } from './runtimes/registry';
import { frameworkEntries } from '../../../scripts/compiled-framework-hosts-manifest.mjs';

// Keep actual framework imports, DOM commits and generated modules. No prototypes
// are registered for the compiled IDs; loading any adapter fails the test.
const unexpected = vi.hoisted(() => () => {
  throw new Error('Unexpected adapter for compiled host');
});
vi.mock('@proto.ui/adapter-react', unexpected);
vi.mock('@proto.ui/adapter-vue', unexpected);
vi.mock('@proto.ui/adapter-vue2', unexpected);
const views: DemoRenderResult[] = [];
afterEach(async () => {
  for (const view of views.splice(0)) await view.destroy();
  document.body.replaceChildren();
});

for (const runtime of ['react', 'vue', 'vue2'] as const)
  describe(`${runtime} compiled previews`, () => {
    it('counts Continue once and ignores the disabled Duostrap example', async () => {
      const host = document.createElement('div');
      document.body.append(host);
      views.push(await renderDemo({ runtime, host, demo: duostrapButtonDemo }));
      await new Promise((resolve) => requestAnimationFrame(resolve));
      const count = host.querySelector('[data-demo-ref="count"]')!;
      const primary = host.querySelector<HTMLElement>('[data-demo-ref="primary"]')!;
      expect(primary.textContent).toBe('Continue');
      primary.click();
      expect(count.textContent).toBe('1 activations');
      host.querySelector<HTMLElement>('[data-demo-ref="unavailable"]')!.click();
      expect(count.textContent).toBe('1 activations');
    });

    it('treats a box-only recipe as compiled-only', async () => {
      const pureBox = await previewSources({ kind: 'box', children: ['Plain box'] }, runtime);
      expect(pureBox.compiledOnly).toBe(true);
      expect(pureBox.ids.size).toBe(0);
    });

    it('loads no sources for a compiled demo and groups the triggers of a mixed one', async () => {
      const slot = {
        kind: 'box' as const,
        ref: 'actions',
        dynamicChildren: { prototypeIds: ['brutalist-button', 'lucide-arrow-right-icon'] },
      };
      const standalone = await previewSources(slot, runtime);
      expect(standalone.compiledOnly).toBe(true);
      expect([...standalone.ids]).toEqual([]);

      // A demo is drawn whole by the compiler, or its grouped triggers share one Adapter owner.
      const inside = (prototypeId: string, ...others: string[]) =>
        previewSources(
          {
            kind: 'box',
            children: [
              { kind: 'proto', prototypeId, children: [slot] },
              ...others.map((id) => ({ kind: 'proto' as const, prototypeId: id })),
            ],
          },
          runtime
        );
      for (const part of ['brutalist-tooltip-trigger', 'brutalist-dialog-close']) {
        const whole = await inside(part);
        expect(whole.compiledOnly).toBe(true);
        expect([...whole.ids]).toEqual([]);
      }
      const observed = await inside('brutalist-tooltip-trigger', 'not-compiled');
      expect([...observed.ids]).toEqual(['brutalist-tooltip-trigger', 'not-compiled']);
      const grouped = await inside('brutalist-dialog-close', 'not-compiled');
      expect(grouped.compiledOnly).toBe(false);
      expect([...grouped.ids]).toEqual([
        'brutalist-dialog-close',
        'brutalist-button',
        'not-compiled',
      ]);
    });

    it('names compound backgrounds that the site can draw', async () => {
      const host = document.createElement('div');
      document.body.append(host);
      const entries = Object.entries(duostrapButtonRestFill);
      const css = readFileSync(
        process.cwd() + '/apps/www/src/styles/proto-ui-tokens.generated.css',
        'utf8'
      );
      views.push(
        await renderDemo({
          runtime,
          host,
          demo: {
            type: 'demo',
            root: {
              kind: 'box',
              children: entries.map(([variant]) => ({
                kind: 'proto',
                prototypeId: 'duostrap-button',
                ref: variant,
                props: { variant },
              })),
            },
          },
        })
      );
      for (const [variant, fill] of entries) {
        const button = host.querySelector(`[data-demo-ref="${variant}"]`)!;
        expect(button.getAttribute('data-pui-style')?.split(' ')).toContain(fill);
        for (const recipe of [
          duostrapButtonRestFill,
          duostrapButtonInteractiveFill,
          duostrapButtonFlatFill,
          duostrapButtonPressedFill,
        ]) {
          const token = recipe[variant as keyof typeof recipe];
          const rule = css.split(`[data-pui-style~="${token}"]`)[1]?.split('}')[0];
          const [color, image, , offset] = token.slice(4, -1).split('_');
          expect(rule, token).toContain(`background-color: ${color};`);
          expect(rule, token).toContain(`background-position: 0 ${offset};`);
          expect(rule, token).toContain(
            `background-image: ${image.replace('linear-gradient(', 'linear-gradient(to bottom,').replaceAll(',', ', ')};`
          );
        }
      }
    });
    it('mounts every manifest entry on its native root with owned refs and styles', async () => {
      const host = document.createElement('div');
      document.body.append(host);
      let context!: DemoSetupContext;
      views.push(
        await renderDemo({
          runtime,
          host,
          automaticMaterialScene: false,
          demo: {
            type: 'demo',
            root: {
              kind: 'box',
              children: frameworkEntries.map(({ id }) => ({
                kind: 'proto',
                prototypeId: id,
                ref: id,
                className: 'surface-test',
                surfaceStyle: { '--demo-color': 'red' },
              })),
            },
            setup(ctx) {
              context = ctx;
            },
          },
        })
      );
      expect(Object.keys(context.refs).sort()).toEqual(frameworkEntries.map((e) => e.id).sort());
      for (const { id } of frameworkEntries) {
        const root = context.refs[id]!;
        expect(root.classList.contains('surface-test'), id).toBe(true);
        expect(root.style.getPropertyValue('--demo-color'), id).toBe('red');
        expect(root.hasAttribute('data-pui-root'), id).toBe(true);
      }
      expect(context.refs['base-input-root']!.localName).toBe('input');
      expect(context.refs['base-textarea-root']!.localName).toBe('textarea');
      expect(context.refs['lucide-search-icon']!.querySelector('path')).toBeTruthy();
    }, 60000);

    it('sees the parts that the framework attached first', async () => {
      const host = document.createElement('div');
      document.body.append(host);
      const part = (prototypeId: string, ref: string, props = {}, children: any[] = []) => ({
        kind: 'proto' as const,
        prototypeId,
        ref,
        props,
        children,
      });
      let refs!: DemoSetupContext['refs'];
      const demo = {
        type: 'demo' as const,
        root: {
          kind: 'box' as const,
          children: [
            part('liquid-glass-toggle-group-root', 'group', { defaultValue: ['day'] }, [
              part('liquid-glass-toggle-group-indicator', 'mark'),
              part('liquid-glass-toggle-group-item', 'day', { value: 'day' }, ['Day']),
              part('liquid-glass-toggle-group-item', 'week', { value: 'week' }, ['Week']),
            ]),
            part('base-popover-root', 'popover', { open: true, a11yLabel: 'Fallback' }, [
              part('base-popover-content', 'panel', {}, [
                part('base-popover-title', 'title', {}, ['Share']),
              ]),
            ]),
          ],
        },
        setup: (context: DemoSetupContext) => void ({ refs } = context),
      };
      views.push(await renderDemo({ runtime, host, automaticMaterialScene: false, demo }));
      // The segment leaves its fill to the mark, and the title names the panel alone.
      await vi.waitFor(() => {
        const tokens = refs.day!.getAttribute('data-pui-style')?.split(' ');
        expect(tokens).toContain('text-primary-foreground');
        expect(tokens).toContain('bg-transparent');
        expect(refs.panel!.getAttribute('aria-labelledby')).toBe(refs.title!.id);
        expect(refs.panel!.hasAttribute('aria-label')).toBe(false);
      });
    });

    it('commits props, projected style and events without replacing a public handle', async () => {
      const host = document.createElement('div');
      document.body.append(host);
      let context!: DemoSetupContext;
      const changed = vi.fn();
      views.push(
        await renderDemo({
          runtime,
          host,
          demo: {
            type: 'demo',
            root: {
              kind: 'proto',
              prototypeId: 'base-toggle',
              ref: 'toggle',
              children: ['Bold'],
            },
            setup(ctx) {
              context = ctx;
            },
          },
        })
      );
      const { api, refs } = context;
      api.setProps('toggle', { onActiveChange: changed });
      await new Promise((resolve) => requestAnimationFrame(resolve));
      const toggle = refs.toggle!;
      expect(toggle.textContent).toBe('Bold');
      expect(toggle.getAttribute('aria-pressed')).toBe('false');
      const instance = api.getPublicInstance!('toggle');
      const active = instance!.getExposes()!.active as {
        get(): boolean;
        subscribe(fn: (event: unknown) => void): () => void;
      };
      const events = vi.fn();
      active.subscribe(events);
      // A pair of commits in one framework tick must survive render batching.
      toggle.click();
      toggle.click();
      expect(active.get()).toBe(false);
      expect(changed.mock.calls).toEqual([[{ active: true }], [{ active: false }]]);
      expect(events.mock.calls).toEqual([
        [{ type: 'next', prev: false, next: true }],
        [{ type: 'next', prev: true, next: false }],
      ]);
      await new Promise((resolve) => requestAnimationFrame(resolve));
      expect(events).toHaveBeenCalledTimes(2);
      toggle.click();
      await vi.waitFor(() => expect(toggle.getAttribute('aria-pressed')).toBe('true'));
      expect(changed).toHaveBeenLastCalledWith({ active: true });
      expect(active.get()).toBe(true);
      expect(events).toHaveBeenLastCalledWith({ type: 'next', prev: false, next: true });
      api.setProps('toggle', { disabled: true });
      api.setSurfaceStyle!('toggle', { 'background-color': 'red' });
      await vi.waitFor(() => {
        expect(toggle.getAttribute('aria-disabled')).toBe('true');
        expect(toggle.style.backgroundColor).toBe('red');
      });
      expect(api.getPublicInstance!('toggle')).toBe(instance);
      toggle.click();
      expect(changed).toHaveBeenCalledTimes(3);
      await views.pop()!.destroy();
      expect(events).toHaveBeenLastCalledWith({ type: 'disconnect', reason: 'unmount' });
      expect(host.childElementCount).toBe(0);
    }, 15000);

    it('preloads declared dynamic hosts and renders newly inserted children', async () => {
      const host = document.createElement('div');
      document.body.append(host);
      let context!: DemoSetupContext;
      views.push(
        await renderDemo({
          runtime,
          host,
          demo: {
            type: 'demo',
            root: {
              kind: 'box',
              ref: 'slot',
              dynamicChildren: { prototypeIds: ['lucide-search-icon'] },
            },
            setup(ctx) {
              context = ctx;
            },
          },
        })
      );
      await context.api.setChildren!('slot', [
        {
          key: 'icon',
          node: {
            kind: 'proto',
            prototypeId: 'lucide-search-icon',
            ref: 'search',
            props: { size: 19 },
          },
        },
      ]);
      expect(context.refs.search!.getAttribute('width')).toBe('19');
    });
    it('also bypasses the adapter on direct runtime mounts', async () => {
      const host = document.createElement('div');
      document.body.append(host);
      const target = await runtimeLoaders[runtime]();
      try {
        await target.mount(host, { name: 'base-async-region-root' }, { props: { busy: true } });
        await vi.waitFor(() => expect(host.querySelector('[aria-busy="true"]')).toBeTruthy());
      } finally {
        await target.unmount(host);
      }
      expect(host.childElementCount).toBe(0);
    });
  });

it('uses capabilities across boxes and declared slots regardless of prototype names', () => {
  const registry = new Map([
    ['plain-close', { trigger: false }],
    ['unknown-name', { trigger: true }],
    ['leaf', { trigger: true }],
    ['label', { trigger: false }],
    ['base-button', { trigger: true }],
  ]);
  const ids = groupedTriggerIds(
    {
      kind: 'box',
      children: [
        {
          kind: 'proto',
          prototypeId: 'adapter-a',
          children: [{ kind: 'box', children: [{ kind: 'proto', prototypeId: 'unknown-name' }] }],
        },
        {
          kind: 'proto',
          prototypeId: 'adapter-b',
          children: [
            { kind: 'box', ref: 'slot', dynamicChildren: { prototypeIds: ['leaf', 'label'] } },
          ],
        },
        {
          kind: 'proto',
          prototypeId: 'plain-close',
          children: [{ kind: 'proto', prototypeId: 'base-button' }],
        },
      ],
    },
    registry
  );
  expect([...ids]).toEqual(['unknown-name', 'leaf']);
});
