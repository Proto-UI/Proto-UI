// @vitest-environment node
import { expect, it } from 'vitest';
import type { ComponentIR, MultiPartInput } from '@proto.ui/compiler/browser';
import {
  readonlyBadge,
  contextReader,
  contextProvider,
} from '../../../../../packages/compiler/test/fixtures/backend-programs';
import { createCheckedStyleEditor } from './checked-style-editor';

function fixture(): readonly MultiPartInput[] {
  const badge = readonlyBadge();
  const source = badge.source;
  const styled: ComponentIR = {
    ...badge,
    capabilities: [
      {
        kind: 'style-rule',
        source,
        inputs: [
          { name: 'when', fn: 'styleWhen', source },
          { name: 'style', fn: 'styleTokens', source },
        ],
      },
    ],
    behaviors: [
      ...badge.behaviors,
      {
        binding: { id: 'styleWhen', name: 'styleWhen', type: 'bool', source },
        phase: 'pure',
        params: [],
        dependencies: [],
        body: [
          { kind: 'return', source, value: { kind: 'lit', value: { kind: 'bool', value: true } } },
        ],
      },
      {
        binding: { id: 'styleTokens', name: 'styleTokens', type: 'tokens', source },
        phase: 'pure',
        params: [],
        dependencies: [],
        body: [
          {
            kind: 'return',
            source,
            value: {
              kind: 'lit',
              value: { kind: 'tokens', values: ['text-sm', 'font-medium', 'text-foreground'] },
            },
          },
        ],
      },
    ],
  };
  return [styled, contextReader(), contextProvider()].map((component) => ({
    component,
    declarations: new Map(
      component.keys.map((key) => [
        key.binding.id,
        { fileName: '/fixture/keys.ts', name: key.binding.name },
      ])
    ),
  }));
}
const field = {
  componentId: 'delivery-badge',
  behaviorId: 'styleTokens',
  original: 'font-medium',
  choices: ['font-medium', 'font-bold'],
};

it('recompiles a checked sibling batch, rejects an unlisted token, and rolls back by recompiling', async () => {
  const inputs = fixture();
  const before = structuredClone(inputs);
  const editor = createCheckedStyleEditor(inputs, 'web-components', field);
  const initial = await editor.reset();
  if (initial.kind !== 'ready')
    throw new Error('initial compilation failed', {
      cause: initial.kind === 'rejected' ? initial.error : undefined,
    });
  expect(initial.publication.output.parts).toHaveLength(3);
  expect(initial.publication.output.modules.length).toBeGreaterThan(0);
  expect(initial.publication.output.parts[0]!.code).toContain('font-medium');

  const updated = await editor.apply('font-bold');
  if (updated.kind !== 'ready')
    throw new Error('edit compilation failed', {
      cause: updated.kind === 'rejected' ? updated.error : undefined,
    });
  expect(updated.publication.output.parts[0]!.code).toContain('font-bold');
  expect(updated.publication.output.parts[0]!.code).not.toContain('font-medium');
  expect(updated.publication.output.parts[0]!.code).toContain('text-sm');
  expect(updated.publication.output.parts[0]!.code).toContain('text-foreground');
  expect(updated.publication.output.parts.slice(1)).toEqual(
    initial.publication.output.parts.slice(1)
  );
  expect(updated.publication.output.modules).toEqual(initial.publication.output.modules);
  expect(inputs).toEqual(before);
  expect((await editor.apply('unlisted-token')).kind).toBe('rejected');
  expect((await editor.apply({ value: 'font-medium' })).kind).toBe('rejected');
  expect(editor.lastGood()).toBe(updated.publication);
  const reset = await editor.reset();
  expect(reset).toEqual(initial);
});

it('keeps the latest intent, including rejected input, and clears a disposed session', async () => {
  const editor = createCheckedStyleEditor(fixture(), 'web-components', field);
  const first = editor.apply('font-bold');
  const second = editor.reset();
  const results = await Promise.all([first, second]);
  expect(results[0].kind).toBe('superseded');
  expect(results[1].kind).toBe('ready');
  const good = editor.lastGood();
  const pending = editor.apply('font-bold');
  expect((await editor.apply('invalid')).kind).toBe('rejected');
  expect((await pending).kind).toBe('superseded');
  expect(editor.lastGood()).toBe(good);
  const closing = editor.apply('font-bold');
  editor.dispose();
  expect((await closing).kind).toBe('superseded');
  expect(editor.lastGood()).toBeUndefined();
  expect((await editor.reset()).kind).toBe('superseded');
});

it('rejects a stale field identity, an ambiguous choice, and exposes the real compiler diagnostic for an invalid declaration', async () => {
  const inputs = fixture();
  expect(() =>
    createCheckedStyleEditor(inputs, 'web-components', { ...field, behaviorId: 'missing' })
  ).toThrow('static style-rule literal');
  expect(() =>
    createCheckedStyleEditor(inputs, 'web-components', {
      ...field,
      choices: ['font-medium', 'text-sm'],
    })
  ).toThrow('original token list');
  const broken = [
    {
      ...inputs[0]!,
      declarations: new Map([['ghost', { fileName: '/fixture/keys.ts', name: 'Ghost' }]]),
    },
    ...inputs.slice(1),
  ];
  const editor = createCheckedStyleEditor(broken, 'web-components', field);
  const result = await editor.reset();
  expect(result.kind).toBe('rejected');
  if (result.kind === 'rejected')
    expect(result.error).toMatchObject({
      name: 'ComponentIRDiagnostic',
      category: 'invalid-ir',
      bindings: ['ghost'],
    });
  expect(editor.lastGood()).toBeUndefined();
});
