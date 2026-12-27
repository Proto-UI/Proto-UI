import { expect, it } from 'vitest';
import { definePrototype, type Prototype } from '@proto.ui/core';
import { asAccessible } from '@proto.ui/hooks';
import { PUI_VIEW_DETACHED_ATTR, PUI_VIEW_PENDING_ATTR } from '../../src';

type Mounted = {
  root: HTMLElement;
  getExposes(): { setLevel(value: number): void };
  act(callback: () => void): Promise<void>;
  unmount(): void | Promise<void>;
};

export function viewReadinessA11yConformance(
  adapter: string,
  mount: (proto: Prototype) => Promise<Mounted>
) {
  it(`${adapter}: committed A11y updates ignore pending reveal but respect detached views`, async () => {
    const proto = definePrototype({
      rootSurface: {
        resolution: { kind: 'host' },
        layout: {
          kind: 'explicit',
          targets: { react: 'block', vue3: 'block', vue2: 'block', 'web-components': 'block' },
        },
      },
      name: `view-readiness-a11y-${adapter}`,
      setup(def) {
        const level = def.state.numberDiscrete('heading.level', 2);
        asAccessible().role('heading');
        asAccessible().level(level);
        def.expose.method('setLevel', (value: number) =>
          level.set(value, 'reason: update heading level')
        );
        return (renderer) => renderer.el('div', 'Heading');
      },
    });
    // A committed view's physical/A11y projection is independent of
    // acquisition readiness. Pending reveal must not suppress updates;
    // detached views still do. Each combination starts from a real commit.
    for (const pending of [false, true]) {
      for (const detached of [false, true]) {
        const mounted = await mount(proto);
        try {
          const root = mounted.root;
          expect(root.getAttribute('role')).toBe('heading');
          expect(root.getAttribute('aria-level')).toBe('2');
          if (pending) root.setAttribute(PUI_VIEW_PENDING_ATTR, '');
          if (detached) root.setAttribute(PUI_VIEW_DETACHED_ATTR, '');
          const next = 3 + Number(pending) * 2 + Number(detached);
          await mounted.act(() => mounted.getExposes().setLevel(next));
          expect(root.getAttribute('aria-level'), JSON.stringify({ pending, detached })).toBe(
            detached ? null : String(next)
          );
          if (!detached) expect(root.getAttribute('role')).toBe('heading');
        } finally {
          await mounted.unmount();
        }
      }
    }
  });
}
