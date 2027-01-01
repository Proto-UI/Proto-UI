// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';
import { button } from '@proto.ui/prototypes-base/button';
import {
  loadPrototype,
  prototypeModules,
} from '../../src/components/PrototypePreviewer/prototype-modules';
import { getPrototype } from '../../src/components/PrototypePreviewer/registry';
import { assertDemoSpec, type DemoChild } from '../../src/components/PrototypePreviewer/demo-types';
import { renderDemo } from '../../src/components/PrototypePreviewer/demo-renderer';
import recipe from '../../src/content/docs/zh-cn/demo-base-button.demo';

describe('Base Button documentation registration', () => {
  it('loads the actual public Base Button prototype lazily', async () => {
    expect(prototypeModules['base-button']).toBeTypeOf('function');
    await loadPrototype('base-button');
    expect(getPrototype('base-button')).toBe(button);
  });
  it('admits a Base-only declarative recipe with exactly two button protos', () => {
    assertDemoSpec(recipe);
    const root = recipe.root;
    expect(root.kind).toBe('box');
    let buttonCount = 0;
    const countButtons = (node: DemoChild) => {
      if (typeof node === 'string' || node.kind === 'text') return;
      if (node.kind === 'proto' && node.prototypeId === 'base-button') buttonCount += 1;
      for (const child of node.children ?? []) countButtons(child);
    };
    countButtons(root);
    expect(buttonCount).toBe(2);
  });
});

describe.each(['wc', 'react', 'vue', 'vue2'] as const)('Base Button preview in %s', (runtime) => {
  it.each(['adapter', 'compiler'] as const)(
    '%s: enabled actions are counted, disabled actions are not',
    async (engine) => {
      const host = document.createElement('div');
      document.body.append(host);
      const doc = document.documentElement;
      const originalLang = doc.lang;
      const zh = engine === 'compiler';
      doc.lang = zh ? 'zh-CN' : 'en';
      const mounted = await renderDemo({ host, runtime, engine, demo: recipe });
      try {
        const control = (ref: string) => {
          const node = host.querySelector<HTMLElement>(`[data-demo-ref="${ref}"]`);
          if (!node) throw new Error(`Missing button ${ref}`);
          return node;
        };
        const status = () => host.querySelector('[role=status]')?.textContent;
        const check = (n: number) =>
          vi.waitFor(() => {
            expect(status()).toBe(
              zh ? `已执行 ${n} 次` : `${n} ${n === 1 ? 'activation' : 'activations'}`
            );
          });
        await check(0);
        expect(control('blocked').getAttribute('aria-disabled')).toBe('true');
        control('run').click();
        await check(1);
        control('blocked').click();
        await Promise.resolve();
        await check(1);
        control('run').click();
        await check(2);
      } finally {
        doc.lang = originalLang;
        await mounted.destroy();
        host.remove();
      }
    },
    30_000
  );
});
