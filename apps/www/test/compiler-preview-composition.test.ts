import { expect, it, vi } from 'vitest';
import { renderDemo } from '../src/components/PrototypePreviewer/demo-renderer';
import type { DemoSetupContext } from '../src/components/PrototypePreviewer/demo-types';

// 只切换测试使用的清单，真实工厂、框架、实例和宿主卸载均由站点执行。
vi.mock(import('../src/generated/compiled/react/index.mjs'), async (original) => {
  const { compilerHosts } = await import('../src/generated/compiled/react/compiler.mjs');
  return { default: compilerHosts((await original()).default) };
});
vi.mock(import('../src/generated/compiled/vue/index.mjs'), async (original) => {
  const { compilerHosts } = await import('../src/generated/compiled/vue/compiler.mjs');
  return { default: compilerHosts((await original()).default) };
});
vi.mock(import('../src/generated/compiled/vue2/index.mjs'), async (original) => {
  const { compilerHosts } = await import('../src/generated/compiled/vue2/compiler.mjs');
  return { default: compilerHosts((await original()).default) };
});
const unexpected = vi.hoisted(() => () => {
  throw new Error('意外加载 Adapter');
});
vi.mock('@proto.ui/adapter-react', unexpected);
vi.mock('@proto.ui/adapter-vue', unexpected);
vi.mock('@proto.ui/adapter-vue2', unexpected);

for (const runtime of ['react', 'vue', 'vue2'] as const) {
  it(`${runtime} 跨模块共享 Fieldset 的 Context 和 anatomy，卸载时退订`, async () => {
    const host = document.createElement('div');
    document.body.append(host);
    let context!: DemoSetupContext;
    const view = await renderDemo({
      runtime,
      host,
      automaticMaterialScene: false,
      demo: {
        type: 'demo',
        root: {
          kind: 'proto',
          prototypeId: 'base-fieldset-root',
          ref: 'group',
          children: [
            {
              kind: 'proto',
              prototypeId: 'base-fieldset-legend',
              ref: 'legend',
              children: ['Title'],
            },
          ],
        },
        setup(ctx) {
          context = ctx;
        },
      },
    });
    const listener = vi.fn();
    try {
      const { api, refs } = context;
      const disabled = api.getPublicInstance!('legend')!.getExposes()!.disabled as {
        get(): boolean;
        subscribe(listener: (event: unknown) => void): () => void;
      };
      expect(disabled.get()).toBe(false);
      disabled.subscribe(listener);
      await vi.waitFor(() => {
        expect(refs.legend!.id).toBeTruthy();
        expect(refs.group!.getAttribute('aria-labelledby')).toBe(refs.legend!.id);
      });
      api.setProps('group', { disabled: true });
      await vi.waitFor(() => expect(disabled.get()).toBe(true));
      api.setProps('group', { disabled: false });
      await vi.waitFor(() => expect(disabled.get()).toBe(false));
    } finally {
      await view.destroy();
      host.remove();
    }
    expect(listener).toHaveBeenLastCalledWith({ type: 'disconnect', reason: 'unmount' });
  }, 45000);
  it(`${runtime} 两种 Surface 均保留嵌套子项`, async () => {
    const host = document.createElement('div');
    document.body.append(host);
    const view = await renderDemo({
      runtime,
      host,
      automaticMaterialScene: false,
      demo: {
        type: 'demo',
        root: {
          kind: 'box',
          children: ['base', 'liquid-glass'].map((family) => ({
            kind: 'proto',
            prototypeId: `${family}-surface-root`,
            children: [{ kind: 'proto', prototypeId: 'base-button', children: [family] }],
          })),
        },
      },
    });
    try {
      expect([...host.querySelectorAll('[role=button]')].map((b) => b.textContent)).toEqual([
        'base',
        'liquid-glass',
      ]);
    } finally {
      await view.destroy();
      host.remove();
    }
  }, 45000);
}
