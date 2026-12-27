import { afterEach, describe, expect, it, vi } from 'vitest';
import { definePrototype, type TemplateChildren } from '@proto.ui/core';
import { AdaptToWebComponent } from '../src/adapt';
import { commitChildren } from '../src/commit';
import { isWebComponentOwnedRelocating } from '../src/owned-relocation';

let tagSeq = 0;
const nextTag = (name: string) => `pui-w7c-${name}-${++tagSeq}`;

afterEach(() => {
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

describe('adapter-web-component: Light-DOM slot validation & staging relocation', () => {
  it.each([
    {
      label: 'named slot',
      expected: 'slot:named',
      make: () => ({ type: { kind: 'slot', name: 'header' } }) as unknown as TemplateChildren,
    },
    {
      label: 'slot with children',
      expected: 'slot:children',
      make: () =>
        ({ type: { kind: 'slot' }, children: ['fallback'] }) as unknown as TemplateChildren,
    },
    {
      label: 'styled slot',
      expected: 'slot:style',
      make: () =>
        ({
          type: { kind: 'slot' },
          style: { kind: 'tw', tokens: ['p-2'] },
        }) as unknown as TemplateChildren,
    },
  ])(
    'rejects invalid top-level $label in Light DOM on initial mount and preserves live DOM on failed update',
    async ({ expected, make }) => {
      // 1. Initial mount rejection
      const initTag = nextTag('init');
      AdaptToWebComponent(
        definePrototype({
          rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
          name: initTag,
          setup() {
            return () => make();
          },
        }),
        { shadow: false, schedule: (task) => task() }
      );

      const el1 = document.createElement(initTag) as any;
      let initError: unknown;
      try {
        document.body.append(el1);
        await Promise.resolve();
      } catch (error) {
        initError = error;
      }
      expect(String(initError)).toContain(expected);

      // 2. Update transition from valid wrapper to invalid top-level slot rejects atomically
      let emitInvalid = false;
      const updTag = nextTag('upd');
      AdaptToWebComponent(
        definePrototype({
          rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
          name: updTag,
          setup() {
            return (r) => (emitInvalid ? make() : r.el('section', r.slot()));
          },
        }),
        { shadow: false, schedule: (task) => task() }
      );

      const el2 = document.createElement(updTag) as any;
      const callerSpan = document.createElement('span');
      callerSpan.textContent = 'caller-content';
      el2.append(callerSpan);
      document.body.append(el2);
      await Promise.resolve();

      expect(el2.querySelector('section')?.contains(callerSpan)).toBe(true);

      emitInvalid = true;
      expect(() => el2.update()).toThrow(expected);
      // Live DOM and slotted caller child must remain intact after the rejected update.
      expect(el2.querySelector('section')?.contains(callerSpan)).toBe(true);
      expect(callerSpan.isConnected).toBe(true);
    }
  );

  it('keeps slotted nodes inside an active owned-relocation window during Light-DOM staging insertBefore', () => {
    const hostRoot = document.createElement('div');
    const slotted = document.createElement('div');
    const descendant = document.createElement('span');
    slotted.append(descendant);
    hostRoot.append(slotted);
    document.body.append(hostRoot);

    const observations: Array<{ slotted: boolean; descendant: boolean }> = [];
    const origInsertBefore = Node.prototype.insertBefore;
    vi.spyOn(Node.prototype, 'insertBefore').mockImplementation(function (
      this: Node,
      node: Node,
      child: Node | null
    ) {
      const result = origInsertBefore.call(this, node, child);
      // Mirror standard browser [CEReactions] disconnectedCallback timing:
      // fires right after insertBefore updates node.parentNode to the staged slotParent.
      if (node === slotted) {
        observations.push({
          slotted: isWebComponentOwnedRelocating(slotted),
          descendant: isWebComponentOwnedRelocating(descendant),
        });
      }
      return result;
    });

    commitChildren(
      hostRoot,
      {
        type: 'section',
        children: [{ type: { kind: 'slot' } }],
      } as unknown as TemplateChildren,
      {
        mode: 'light',
        slotPool: [slotted],
        owned: new Set(),
        bindDecorations: () => {},
      }
    );

    expect(observations).toEqual([{ slotted: true, descendant: true }]);
    expect(hostRoot.querySelector('section')?.contains(slotted)).toBe(true);
    expect(slotted.contains(descendant)).toBe(true);
  });
});
