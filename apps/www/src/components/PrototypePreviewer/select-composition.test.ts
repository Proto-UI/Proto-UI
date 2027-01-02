import { describe, expect, it } from 'vitest';
import glassDemo from '../../content/docs/demo-liquid-glass-select.demo';
import duoDemo from '../../content/docs/demo-duostrap-select.demo';
import brutalDemo from '../../content/docs/demo-brutalist-select-input.demo';
import shadcnLegacyDemo from '../../content/docs/demo-shadcn-select-input.demo';
import fieldDemo from '../../content/docs/demo_components/field/demo-liquid-glass-field-select.demo';
import { completeSelectGroup, selectAdapterIds, selectPart } from './select-composition';
import type { DemoChild, DemoNode } from './demo-types';
import { planPreviewWc } from './wc-registry';
import { planCompiledHosts } from './renderers/compiled-framework';
import {
  COMPILED_WC_ENTRIES,
  IR_ONLY_PROTOTYPE_ENTRIES,
  VIRTUAL_PREVIEW_ENTRIES,
} from '../../../scripts/compiled-components-manifest.mjs';

type Proto = Extract<DemoNode, { kind: 'proto' }>;
const proto = (prototypeId: string, children: DemoChild[] = []): Proto => ({
  kind: 'proto',
  prototypeId,
  children,
});
const box = (...children: DemoChild[]): DemoNode => ({ kind: 'box', children });
const findRoot = (root: DemoChild, owner?: string): Proto | undefined => {
  if (typeof root === 'string' || root.kind === 'text') return;
  if (
    root.kind === 'proto' &&
    selectPart(root.prototypeId)?.role === 'root' &&
    (!owner || selectPart(root.prototypeId)?.owner === owner)
  )
    return root;
  for (const child of root.children ?? []) {
    const found = findRoot(child, owner);
    if (found) return found;
  }
};
const ids = (root: DemoChild): string[] => {
  const values = new Set<string>();
  function visit(node: DemoChild) {
    if (typeof node === 'string' || node.kind === 'text') return;
    if (node.kind === 'proto') values.add(node.prototypeId);
    else for (const id of node.dynamicChildren?.prototypeIds ?? []) values.add(id);
    for (const child of node.children ?? []) visit(child);
  }
  visit(root);
  return [...values];
};
const selectionIds = (root: DemoChild) => ids(root).filter((id) => selectPart(id));
const trigger = (id: string) => /-(?:button|trigger)$/.test(id);
const glass = findRoot(glassDemo.root)!;
const duo = findRoot(duoDemo.root)!;
const brutal = findRoot(brutalDemo.root)!;
// The explicit Web-only Shadcn variant has a different owner from the existing legacy full Surface demo.
const shadcnWeb = proto('shadcn-select-web-root', [
  proto('shadcn-select-web-trigger', [proto('shadcn-select-value')]),
  proto('shadcn-select-web-content', [proto('shadcn-select-web-item', ['Theme'])]),
]);
const known = new Set([glass, duo, brutal, shadcnWeb].flatMap(ids));
const available = (id: string) => known.has(id);
const blocked = (root: DemoChild) => selectAdapterIds(root, ids(root), available, trigger);
function expectAllAdapter(root: DemoChild) {
  expect([...blocked(root)].sort()).toEqual(selectionIds(root).sort());
}

describe('Select admission, nearest author owner and real composition', () => {
  it('admits the three actual complete documented groups and explicit five-part Web group only when all their artifacts exist', () => {
    for (const root of [glass, duo, brutal, shadcnWeb]) {
      expect(completeSelectGroup(root, available), root.prototypeId).toBe(true);
      expect(blocked(root).size, root.prototypeId).toBe(0);
    }
    const owner = 'liquid-glass-select-';
    expect(completeSelectGroup(glass, (id) => available(id) && id !== owner + 'separator')).toBe(
      false
    );
    expect(completeSelectGroup(findRoot(shadcnLegacyDemo.root)!, () => true)).toBe(false);
  });

  it('reuses one canonical Shadcn Value binding only under the explicit Web owner', () => {
    const binding = [
      ...COMPILED_WC_ENTRIES,
      ...IR_ONLY_PROTOTYPE_ENTRIES,
      ...VIRTUAL_PREVIEW_ENTRIES,
    ].filter(
      (entry) =>
        entry.source === 'packages/prototypes/shadcn/src/select/value.proto.ts' &&
        entry.exportName === 'default'
    );
    expect(binding.map((entry) => entry.id)).toEqual(['shadcn-select-value']);
    expect(completeSelectGroup(shadcnWeb, available)).toBe(true);
    expect(blocked(shadcnWeb).size).toBe(0);
    expect(completeSelectGroup(shadcnWeb, (id) => id !== 'shadcn-select-value')).toBe(false);
    const duplicate = proto(shadcnWeb.prototypeId, [
      proto('shadcn-select-web-trigger', [proto('shadcn-select-web-value')]),
      shadcnWeb.children![1]!,
    ]);
    expect(completeSelectGroup(duplicate, () => true)).toBe(false);
    expectAllAdapter(duplicate);
    expectAllAdapter(proto('shadcn-select-value'));
    expect(selectionIds(shadcnLegacyDemo.root)).toContain('shadcn-select-value');
    expectAllAdapter(shadcnLegacyDemo.root);
    // A framework render binds factories by ID. Sharing the Value with a
    // legacy sibling must not create a half-compiled explicit group.
    expectAllAdapter(box(shadcnWeb, shadcnLegacyDemo.root));
  });

  it('does not borrow roles from a nested root, but allows two independent complete roots', () => {
    const incomplete = proto(glass.prototypeId, [glass.children![0]!, duo]);
    expect(completeSelectGroup(incomplete, available)).toBe(false);
    expect([...blocked(incomplete)]).toEqual(
      expect.arrayContaining(
        ids(glass).filter(
          (id) => ids(incomplete).includes(id) && selectPart(id)?.owner === 'liquid-glass-select-'
        )
      )
    );
    const separate = box(glass, duo);
    expect(blocked(separate).size).toBe(0);
    const nested = proto(glass.prototypeId, [...glass.children!, duo]);
    expect(completeSelectGroup(nested, available)).toBe(true);
    expect(blocked(nested).size).toBe(0);
  });

  it('keeps orphan, incomplete, duplicate, wrong nesting and mixed owner groups entirely on Adapter', () => {
    expectAllAdapter(proto('liquid-glass-select-trigger', [proto('liquid-glass-select-value')]));
    expect([...selectAdapterIds(glass, ['liquid-glass-select-value'], available, trigger)]).toEqual(
      ['liquid-glass-select-value']
    );
    expect(
      [
        ...selectAdapterIds(
          glass,
          ids(glass),
          (id) => available(id) && id !== 'liquid-glass-select-trigger',
          trigger
        ),
      ].sort()
    ).toEqual(selectionIds(glass).sort());
    expectAllAdapter(proto(glass.prototypeId, [glass.children![0]!]));
    expectAllAdapter(proto(glass.prototypeId, [...glass.children!, glass.children![0]!]));
    const wrong = proto(glass.prototypeId, [
      proto('liquid-glass-select-trigger'),
      proto('liquid-glass-select-value'),
      glass.children![1]!,
    ]);
    expectAllAdapter(wrong);
    const crossed = proto(glass.prototypeId, [duo.children![0]!, glass.children![1]!]);
    expectAllAdapter(crossed);
    // A framework binding is by id rather than occurrence. A foreign part
    // must not accidentally enable matching ids in an otherwise safe sibling.
    const mixed = box(crossed, glass, duo);
    expectAllAdapter(mixed);
  });

  it('keeps actual Field bridges, parent triggers, legacy Surface and dynamic topology on Adapter', () => {
    expectAllAdapter(fieldDemo.root);
    expectAllAdapter(proto('liquid-glass-button', [box(glass)]));
    expectAllAdapter(proto('shadcn-command-root', [box(glass)]));
    expectAllAdapter(shadcnLegacyDemo.root);
    const legacyMixed = proto(shadcnWeb.prototypeId, [
      ...shadcnWeb.children!,
      proto('shadcn-select-surface'),
    ]);
    expectAllAdapter(legacyMixed);
    const dynamic = proto(glass.prototypeId, [
      ...glass.children!,
      {
        kind: 'box',
        ref: 'unverified',
        dynamicChildren: { prototypeIds: ['liquid-glass-select-item'] },
      },
    ]);
    expectAllAdapter(dynamic);
    expectAllAdapter({
      kind: 'box',
      ref: 'slot',
      dynamicChildren: { prototypeIds: ['duostrap-select-root', 'duostrap-select-item'] },
    });
    expect(selectPart('liquid-glass-surface-root')).toBeUndefined();
  });

  it('keeps real legacy Surface/Field and malformed groups on Adapter in all four hosted plans', async () => {
    const orphan = proto('liquid-glass-select-trigger', [proto('liquid-glass-select-value')]);
    const incomplete = proto(glass.prototypeId, [glass.children![0]!]);
    for (const root of [fieldDemo.root, shadcnLegacyDemo.root, orphan, incomplete]) {
      const expected = selectionIds(root);
      for (const id of expected) expect(planPreviewWc(root, true).ids.has(id), id).toBe(true);
      for (const host of ['react', 'vue', 'vue2'] as const) {
        const plan = await planCompiledHosts(host, ids(root), root, true);
        for (const id of expected) expect(plan.adapterIds.has(id), `${host} ${id}`).toBe(true);
      }
    }
    // Explicit Adapter preference is independent of which complete groups have been registered.
    for (const root of [glassDemo.root, duoDemo.root]) {
      expect([...planPreviewWc(root, true, true).ids].sort()).toEqual(ids(root).sort());
      for (const host of ['react', 'vue', 'vue2'] as const) {
        const plan = await planCompiledHosts(host, ids(root), root, true, true);
        expect([...plan.adapterIds].sort()).toEqual(ids(root).sort());
      }
    }
  });
});
