import { expect, it } from 'vitest';
import { bindAuthoring, definePrototype } from '../src/authoring';

it('generic authoring construction and host binding preserve the declared surface', () => {
  const prototype = definePrototype({
    name: 'bound-declared-surface',
    rootSurface: {
      resolution: { kind: 'declared', tag: 'button' },
      layout: { kind: 'explicit', targets: { react: 'inline-block' } },
    },
    setup: () => () => 'Action',
  });
  const bound = bindAuthoring(prototype, { target: 'react' });
  expect(bound).not.toBe(prototype);
  expect(bound.rootSurface).toBe(prototype.rootSurface);
  expect(bound.rootSurface?.resolution).toEqual({ kind: 'declared', tag: 'button' });
});
