import { expect, it } from 'vitest';
import type { DemoNode } from './demo-types';
import { planPreviewWc } from './wc-registry';

const part = (id: string, children: DemoNode[] = []): DemoNode => ({
  kind: 'proto',
  prototypeId: id,
  children,
});
const handle = part('duostrap-resizable-handle');
const panel = part('duostrap-resizable-panel');

it('links the Duostrap Resizable pieces only under a compatible compiled root', () => {
  const compiled = part('duostrap-resizable-root', [panel, handle]);
  const plan = planPreviewWc(compiled, false);
  expect([...plan.ids]).toEqual([]);
  expect([...plan.deferred].sort()).toEqual([
    'duostrap-resizable-handle',
    'duostrap-resizable-panel',
    'duostrap-resizable-root',
  ]);
  expect([...planPreviewWc(handle, false).ids]).toEqual(['duostrap-resizable-handle']);
  const mixed = part('duostrap-resizable-root', [handle, part('shadcn-resizable-panel')]);
  expect([...planPreviewWc(mixed, false).ids].sort()).toEqual([
    'duostrap-resizable-handle',
    'duostrap-resizable-root',
    'shadcn-resizable-panel',
  ]);
});
