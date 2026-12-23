import { describe, expect, it } from 'vitest';
import { getDemoSourcePath, loadDemo } from './demo-modules';
import { loadPrototype } from './prototype-modules';
import { getPrototype } from './registry';
import { assertDemoSpec, type DemoChild } from './demo-types';
import { WORKSPACE_DELIVERY_COMPONENT_ENTRIES } from '../../../../../packages/cli/src/registry/workspace-delivery-entries';
import chevronLeft from '../../../../../packages/prototypes/lucide/src/icons/chevron-left';
import chevronRight from '../../../../../packages/prototypes/lucide/src/icons/chevron-right';

// Bind the workspace delivery entries to the current docs recipes, including those whose IDs
// differ from the CLI entry ID. Keep the exact checked-in source-path assertion.
const dropdownRecipes: Readonly<Record<string, readonly [id: string, relativePath: string]>> = {
  'base-dropdown-composition': ['demo-base-dropdown-menu', 'zh-cn/demo-base-dropdown-menu.demo.ts'],
  'shadcn-dropdown-composition': [
    'demo-shadcn-dropdown-menu',
    'zh-cn/demo-shadcn-dropdown-menu.demo.ts',
  ],
  'brutalist-dropdown-composition': [
    'demo-brutalist-dropdown-menu',
    'zh-cn/demo-brutalist-dropdown-menu.demo.ts',
  ],
  'duostrap-dropdown': ['demo-duostrap-dropdown-menu', 'demo-duostrap-dropdown-menu.demo.ts'],
  'liquid-glass-dropdown': [
    'demo-liquid-glass-dropdown-menu',
    'demo-liquid-glass-dropdown-menu.demo.ts',
  ],
};

function prototypeIds(node: DemoChild): string[] {
  if (typeof node === 'string' || node.kind === 'text') return [];
  return [
    ...(node.kind === 'proto' ? [node.prototypeId] : []),
    ...(node.children ?? []).flatMap(prototypeIds),
  ];
}

describe('Workspace delivery source-only batch entry points', () => {
  it.each([
    ['lucide-chevron-left-icon', chevronLeft],
    ['lucide-chevron-right-icon', chevronRight],
  ] as const)('loads the actual Calendar navigation icon export %s', async (id, prototype) => {
    await loadPrototype(id);
    expect(prototype.name).toBe(id);
    expect(getPrototype(id)).toBe(prototype);
  });

  for (const entry of Object.values(WORKSPACE_DELIVERY_COMPONENT_ENTRIES)) {
    it(`${entry.id} resolves the actual demo and every registered atom`, async () => {
      const [demoId, relativePath] = dropdownRecipes[entry.id] ?? [`demo-${entry.id}`];
      const demo = await loadDemo(demoId);
      if (relativePath) {
        expect(getDemoSourcePath(demoId)).toBe(`apps/www/src/content/docs/${relativePath}`);
      }
      assertDemoSpec(demo);
      const ids = [...new Set(prototypeIds(demo.root))];
      expect(ids.length).toBeGreaterThan(0);
      for (const id of ids) {
        await loadPrototype(id);
        expect(getPrototype(id).name).toBe(id);
      }
      for (const atom of entry.items) {
        const id = atom.elementName.slice('proto-ui-'.length);
        await loadPrototype(id);
        expect(getPrototype(id).name).toBe(id);
      }
    });
  }
});
