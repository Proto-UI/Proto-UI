import { expect, it } from 'vitest';
import demo from '../../content/docs/zh-cn/demo-shadcn-select.demo';
import { assertDemoSpec, type DemoChild, type DemoNode } from './demo-types';
import { assertProjectionRecipeClosure } from './projection-composition';
import { prototypeModules } from './prototype-modules';
import { runtimePreviewRecipe } from './runtime-preview-surface';
const nodes = (node: DemoChild): DemoNode[] =>
  typeof node === 'string'
    ? []
    : [node, ...(node.kind === 'text' ? [] : (node.children ?? []).flatMap(nodes))];
it('feeds real grouped parts and six authored Items back into the source-pinned public demo', () => {
  assertDemoSpec(demo);
  const all = nodes(demo.root).filter((node) => node.kind === 'proto');
  const groups = all.filter((node) => node.prototypeId === 'shadcn-select-group');
  expect(groups).toHaveLength(2);
  for (const group of groups)
    expect((group.children?.[0] as any).prototypeId).toBe('shadcn-select-label');
  expect(all.filter((node) => node.prototypeId === 'shadcn-select-label')).toHaveLength(2);
  expect(all.filter((node) => node.prototypeId === 'shadcn-select-separator')).toHaveLength(1);
  expect(
    all.filter((node) => node.prototypeId === 'shadcn-select-item').map((node) => node.props?.value)
  ).toEqual(['apple', 'banana', 'blueberry', 'carrot', 'broccoli', 'spinach']);
  for (const family of ['base', 'shadcn'])
    for (const name of ['group', 'label', 'separator']) {
      const id = `${family}-select-${name}`;
      expect(Object.hasOwn(prototypeModules, id)).toBe(true);
      expect(typeof prototypeModules[id]).toBe('function');
    }
});

it('declares the actual grouped Select demo in the RuntimeBox projection recipe', () => {
  const recipe = runtimePreviewRecipe('shadcn', 'select');
  expect(() =>
    assertProjectionRecipeClosure(demo.root, recipe.prototypeIds, recipe.id)
  ).not.toThrow();
  for (const part of ['group', 'label', 'separator']) {
    const prototypeId = `shadcn-select-${part}`;
    expect(() =>
      assertProjectionRecipeClosure(
        demo.root,
        recipe.prototypeIds.filter((id) => id !== prototypeId),
        recipe.id
      )
    ).toThrow(`uses undeclared Prototype(s): ${prototypeId}.`);
  }
});
