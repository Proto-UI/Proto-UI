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

it('issues only immutable, identity-bound preview leases and revokes them before a new intent', async () => {
  const first = createCheckedStyleEditor(fixture(), 'web-components', field);
  const other = createCheckedStyleEditor(fixture(), 'web-components', field);
  const ready = await first.reset();
  const unrelated = await other.reset();
  if (ready.kind !== 'ready' || unrelated.kind !== 'ready')
    throw new Error('both independently checked editors must compile');
  const publication = ready.publication;
  const output = publication.output;
  const original = JSON.stringify(output);
  expect(
    [
      publication,
      output,
      output.parts,
      output.modules,
      ...output.parts,
      ...output.modules,
      ...output.parts.map((part) => part.warnings),
    ].every(Object.isFrozen)
  ).toBe(true);
  expect(Reflect.set(output.parts[0]!, 'code', 'replacement')).toBe(false);
  expect(Reflect.set(output.modules[0]!, 'text', 'replacement')).toBe(false);
  expect(Reflect.set(output.parts, 0, undefined)).toBe(false);
  expect(JSON.stringify(output)).toBe(original);

  const lease = first.preparePreview(publication)!;
  expect(first.canPublishPreview(lease)).toBe(true);
  expect(first.canPublishPreview({ ...lease })).toBe(false);
  expect(other.canPublishPreview(lease)).toBe(false);
  expect(other.preparePreview(publication)).toBeUndefined();
  expect(first.preparePreview(unrelated.publication)).toBeUndefined();
  expect(first.preparePreview({ ...publication })).toBeUndefined();
  const replacement = first.preparePreview(publication)!;
  expect(first.canPublishPreview(lease)).toBe(false);
  expect(first.canPublishPreview(replacement)).toBe(true);

  expect((await first.apply('invalid')).kind).toBe('rejected');
  expect(first.canPublishPreview(replacement)).toBe(false);
  expect(first.lastGood()).toBe(publication);
  const fallback = first.preparePreview(publication)!;
  const pending = first.apply('font-bold');
  expect(first.canPublishPreview(fallback)).toBe(false);
  const next = await pending;
  if (next.kind !== 'ready') throw new Error('the allowed update should compile');
  expect(first.preparePreview(publication)).toBeUndefined();
  const current = first.preparePreview(next.publication)!;
  expect(first.canPublishPreview(current)).toBe(true);
  first.dispose();
  expect(first.canPublishPreview(current)).toBe(false);
  expect(first.preparePreview(next.publication)).toBeUndefined();
  other.dispose();
});

it('reuses at most two frozen results within one editor without reusing a publication', async () => {
  const editor = createCheckedStyleEditor(fixture(), 'web-components', {
    ...field,
    choices: [...field.choices, 'font-black'],
  });
  const apply = async (choice: string) => {
    const result = await editor.apply(choice);
    if (result.kind !== 'ready') throw new Error('expected a checked result');
    return result;
  };
  const initial = await apply(field.original);
  const changed = await apply('font-bold');
  expect(initial.reused).toBe(false);
  expect(changed.reused).toBe(false);
  const lease = editor.preparePreview(changed.publication)!;
  const pending = apply(field.original);
  expect(editor.canPublishPreview(lease)).toBe(false);
  const repeated = await pending;
  expect(repeated.reused).toBe(true);
  expect(repeated.publication).not.toBe(initial.publication);
  expect(repeated.publication.output).toBe(initial.publication.output);
  expect(editor.preparePreview(initial.publication)).toBeUndefined();
  expect(editor.preparePreview(repeated.publication)!.generation).toBeGreaterThan(lease.generation);

  expect((await apply('font-black')).reused).toBe(false);
  const evicted = await apply('font-bold');
  expect(evicted.reused).toBe(false);
  expect(evicted.publication.output).toEqual(changed.publication.output);
  expect(evicted.publication.output).not.toBe(changed.publication.output);
  expect((await apply('font-bold')).reused).toBe(true);
  expect((await editor.apply('invalid')).kind).toBe('rejected');
  expect((await apply('font-bold')).reused).toBe(false);
  const canceled = editor.apply('font-bold');
  const latest = apply('font-bold');
  expect((await canceled).kind).toBe('superseded');
  expect((await latest).reused).toBe(false);
  expect((await apply('font-bold')).reused).toBe(true);
  editor.dispose();
  expect((await editor.reset()).kind).toBe('superseded');
});
