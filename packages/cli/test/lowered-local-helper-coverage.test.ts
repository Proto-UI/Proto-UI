import { mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { collectProtoStyleTokensFromFiles } from '../src/services/prototype-style-tokens';

const paint = `function paint(def, facts) {
  def.rule({ when: w => w.state(facts.ready).eq(true),
    intent: i => i.feedback.style.use(tw('bg-primary')) });
}`;
const independent = `const independent = asC().ready;
def.rule({ when: w => w.state(independent).eq(true),
  intent: i => i.feedback.style.use(tw('underline')) });`;

async function observe({
  withRootSurface = false,
  helper = paint,
  setup = 'const facts = asA(); paint(def, facts);',
  tail = '',
  factory = 'definePrototype',
  declarations = '',
}: {
  withRootSurface?: boolean;
  helper?: string;
  setup?: string;
  tail?: string;
  factory?: string;
  declarations?: string;
} = {}) {
  const directory = await realpath(await mkdtemp(path.join(tmpdir(), 'lowered-local-helper-')));
  try {
    const producer = path.join(directory, 'producer.ts');
    await writeFile(
      producer,
      `import { defineAsHook } from '@proto.ui/core';
export const asA = defineAsHook({ name: 'a', setup(d) { d.state.bool('alpha', false); },
  projectHandle: result => ({ ready: result.stateHandles.alpha }) });
export const asB = defineAsHook({ name: 'b', setup(d) { d.state.bool('beta', false); },
  projectHandle: result => ({ ready: result.stateHandles.beta }) });
export const asC = defineAsHook({ name: 'c', setup(d) { d.state.bool('gamma', false); },
  projectHandle: result => ({ ready: result.stateHandles.gamma }) });`
    );
    const source = `import { definePrototype, tw } from '@proto.ui/core';
import { asA, asB, asC } from './producer';
${declarations}
${helper}
export default ${factory}({ name: 'helper-consumer', ${withRootSurface ? "rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'explicit', targets: { react: 'block', vue3: 'block', vue2: 'block', 'web-components': 'block', gpui: 'box', flutter: 'box' } } }, " : ''}setup(def) {
  ${setup}
} });
${tail}
const separateOwner = definePrototype({ name: 'independent', rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'explicit', targets: { react: 'block', vue3: 'block', vue2: 'block', 'web-components': 'block', gpui: 'box', flutter: 'box' } } }, setup(def) {
  ${independent}
} });`;
    const file = path.join(directory, 'consumer.proto.ts');
    await writeFile(file, source);
    return {
      tokens: await collectProtoStyleTokensFromFiles([file]),
      producer,
    };
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

describe('closed local rule helper invocation', () => {
  it('proves the helper parameter from its actual source-backed argument', async () => {
    const { tokens } = await observe({ withRootSurface: true });
    expect(tokens).toContain('data-[alpha]:bg-primary');
    expect(tokens).toContain('data-[gamma]:underline');
    expect(tokens).not.toContain('data-[beta]:bg-primary');
  });

  it('replays distinct call arguments without caching the first helper invocation', async () => {
    const { tokens } = await observe({
      withRootSurface: true,
      setup: 'paint(def, asA()); paint(def, asB());',
    });
    expect(tokens).toContain('data-[alpha]:bg-primary');
    expect(tokens).toContain('data-[beta]:bg-primary');
  });

  it('captures the value of a caller-created literal container in the caller scope', async () => {
    const { tokens } = await observe({
      withRootSurface: true,
      setup: 'const ready = asA().ready; paint(def, { ready });',
    });
    expect(tokens).toContain('data-[alpha]:bg-primary');
  });

  it('binds a direct borrowed State without using the parameter name or annotation', async () => {
    const { tokens } = await observe({
      withRootSurface: true,
      helper: paint.replaceAll('facts.ready', 'facts'),
      setup: 'paint(def, asA().ready);',
    });
    expect(tokens).toContain('data-[alpha]:bg-primary');
  });

  it('retains an unknown invocation beside a separately proven invocation', async () => {
    const { tokens } = await observe({
      withRootSurface: true,
      setup: 'paint(def, asA()); paint(def, opaque);',
    });
    expect(tokens).toContain('data-[alpha]:bg-primary');
    expect(tokens).toContain('data-[gamma]:underline');
  });

  it('captures an earlier argument before a later argument rebinds its identifier', async () => {
    const { tokens } = await observe({
      withRootSurface: true,
      helper: paint.replace('def, facts)', 'def, facts, ignored)'),
      setup: 'let facts = asA(); paint(def, facts, (facts = asB()));',
    });
    expect(tokens).toContain('data-[alpha]:bg-primary');
    expect(tokens).not.toContain('data-[beta]:bg-primary');
  });

  it('observes a later argument mutating the same borrowed container', async () => {
    const { tokens } = await observe({
      withRootSurface: true,
      helper: paint.replace('def, facts)', 'def, facts, ignored)'),
      setup: 'const facts = asA(); paint(def, facts, Object.assign(facts, asB()));',
    });
    expect(tokens).toContain('data-[beta]:bg-primary');
    expect(tokens).not.toContain('data-[alpha]:bg-primary');
  });

  it('preserves a direct identifier assignment as the argument value', async () => {
    const { tokens } = await observe({
      withRootSurface: true,
      setup: 'let facts = asA(); paint(def, (facts = asB()));',
    });
    expect(tokens).toContain('data-[beta]:bg-primary');
    expect(tokens).not.toContain('data-[alpha]:bg-primary');
  });

  it('captures a scalar after the earlier argument rebinds its owner', async () => {
    const { tokens } = await observe({
      withRootSurface: true,
      helper: paint
        .replace('def, facts)', 'def, ignored, facts)')
        .replaceAll('facts.ready', 'facts'),
      setup: 'let facts = asA(); paint(def, (facts = asB()), facts.ready);',
    });
    expect(tokens).toContain('data-[beta]:bg-primary');
    expect(tokens).not.toContain('data-[alpha]:bg-primary');
  });

  for (const [name, argument, read] of [
    ['a scalar', 'facts.ready', 'facts'],
    ['a literal copy', '{ ready: facts.ready }', 'facts.ready'],
    ['a spread copy', '{ ...facts }', 'facts.ready'],
  ] as const) {
    it(`keeps ${name} captured before a later argument writes the original container`, async () => {
      const { tokens } = await observe({
        withRootSurface: true,
        helper: paint
          .replace('def, facts)', 'def, facts, ignored)')
          .replaceAll('facts.ready', read),
        setup: `const facts = asA(); paint(def, ${argument}, Object.assign(facts, asB()));`,
      });
      expect(tokens).toContain('data-[alpha]:bg-primary');
      expect(tokens).not.toContain('data-[beta]:bg-primary');
    });
  }

  it('keeps a passive conditional whose two branches capture the same State', async () => {
    const { tokens } = await observe({
      withRootSurface: true,
      helper: paint.replaceAll('facts.ready', 'facts'),
      setup: 'const facts = asA(); paint(def, flag ? facts.ready : facts.ready);',
    });
    expect(tokens).toContain('data-[alpha]:bg-primary');
  });

  for (const argument of [
    '{ ...facts, ready: replacement.ready }',
    '{ ready: facts.ready, ...replacement }',
  ]) {
    it(`preserves source-backed object overwrite order in ${argument}`, async () => {
      const { tokens } = await observe({
        withRootSurface: true,
        setup: `const facts = asA(); const replacement = asB(); paint(def, ${argument});`,
      });
      expect(tokens).toContain('data-[beta]:bg-primary');
      expect(tokens).not.toContain('data-[alpha]:bg-primary');
    });
  }

  for (const argument of [
    '{ ...facts, ...opaque }',
    '{ ...facts, ready: opaque }',
    '{ ...opaque, ready: facts.ready }',
  ]) {
    it(`does not certify the partial object spread ${argument}`, async () => {
      const { tokens } = await observe({
        setup: `const facts = asA(); paint(def, ${argument});`,
      });
      expect(tokens).not.toContain('data-[alpha]:bg-primary');
      expect(tokens).toContain('data-[gamma]:underline');
    });
  }

  for (const [name, argument, read] of [
    ['a truthy condition rebind', '(facts = asB()) ? facts.ready : facts.ready', 'facts'],
    [
      'a false condition after rebind',
      '(facts = asB(), false) ? facts.ready : facts.ready',
      'facts',
    ],
    [
      'a nested literal value',
      '{ ready: (facts = asB()) ? facts.ready : facts.ready }',
      'facts.ready',
    ],
    ['a nested spread value', '{ ...((facts = asB()) ? facts : facts) }', 'facts.ready'],
    ['a member receiver', '((facts = asB()) ? facts : facts).ready', 'facts'],
    ['a computed member key', "facts[(facts = asB(), 'ready')]", 'facts'],
    ['a condition call', '(mutate(facts), flag) ? facts.ready : facts.ready', 'facts'],
    ['an object getter condition', 'opaque.flag ? facts.ready : facts.ready', 'facts'],
    ['an earlier object getter', '{ noise: opaque.value, ready: facts.ready }', 'facts.ready'],
    ['an earlier unknown spread', '{ ...opaque, ready: facts.ready }', 'facts.ready'],
  ] as const) {
    it(`keeps ${name} unresolved instead of capturing a stale earlier State`, async () => {
      const { tokens } = await observe({
        helper: paint.replaceAll('facts.ready', read),
        setup: `let facts = asA(); paint(def, ${argument});`,
      });
      expect(tokens).toContain('data-[gamma]:underline');
    });
  }

  for (const [name, options] of [
    ['an unknown actual argument', { setup: 'paint(def, opaque);' }],
    ['an escaped helper', { tail: 'consume(paint);' }],
    ['a reassigned helper', { tail: 'paint = replacement;' }],
    ['an exported helper', { helper: 'export ' + paint }],
    ['a named export of the helper', { tail: 'export { paint as exposedPaint };' }],
    [
      'a default function alias escaping to unknown code',
      { tail: 'const alias = paint; consume(alias);' },
    ],
    ['an independent uncalled helper declaration', { setup: '' }],
    ['an unproved spread invocation', { setup: 'paint(...argumentsFromElsewhere);' }],
    ['an incomplete argument list', { setup: 'paint(def);' }],
    ['a shadowed callee', { setup: 'const paint = opaque; paint(def, asA());' }],
    ['a call before the helper declaration', { helper: '', tail: paint }],
    [
      'a recursive helper call',
      { helper: paint.replace('\n}', '\n  if (again) paint(def, facts);\n}') },
    ],
    [
      'a non-Core caller',
      { factory: 'fakeFactory', declarations: 'const fakeFactory = value => value;' },
    ],
    ['dynamic lexical execution', { tail: 'eval("consume(paint)");' }],
  ] as const) {
    it(`retains the independent rule and leaves ${name} unresolved`, async () => {
      const { tokens } = await observe(options);
      expect(tokens).toContain('data-[gamma]:underline');
    });
  }
});

describe('closed helper producer definition lifetime', () => {
  it.each([
    [
      'a direct projectHandle replacement',
      `asA.definition.projectHandle = () => ({
  ready: { get __stateId() { external(); return 'hostile-state'; } }
});`,
    ],
    [
      'a definition alias write',
      `const heldDefinition = asA.definition;
heldDefinition.projectHandle = () => ({
  ready: { get __stateId() { external(); return 'aliased-hostile-state'; } }
});`,
    ],
    [
      'an unknown definition mutator',
      `declare const mutateDefinition: (definition: unknown) => void;
mutateDefinition(asA.definition);`,
    ],
  ])('retains the original subject gap after %s', async (_name, declarations) => {
    const { tokens } = await observe({
      declarations,
      setup: 'paint(def, asA());',
    });
    expect(tokens).toContain('data-[gamma]:underline');
  });
});

describe('closed helper namespace producer lifetime', () => {
  it('keeps a source-backed namespace member without namespace escape', async () => {
    const { tokens } = await observe({
      withRootSurface: true,
      declarations: "import * as factsNamespace from './producer';",
      setup: 'paint(def, factsNamespace.asA());',
    });
    expect(tokens).toContain('data-[alpha]:bg-primary');
    expect(tokens).toContain('data-[gamma]:underline');
  });

  it('retains the subject gap when another canonical entry exposes the namespace', async () => {
    const { tokens } = await observe({
      declarations: [
        "import * as factsNamespace from './producer';",
        'declare const external: (...values: unknown[]) => unknown;',
        'export const mutatingOwner = definePrototype({',
        "  name: 'closed-helper-mutating-owner',",
        '  setup(def) { external(factsNamespace); },',
        '});',
      ].join('\n'),
      setup: 'paint(def, asA());',
    });
    expect(tokens).toContain('data-[gamma]:underline');
  });
});

describe('closed helper namespace member resolution boundaries', () => {
  it('keeps the subject gap after an unmodeled wrapped member escapes', async () => {
    const { tokens } = await observe({
      declarations: [
        "import * as factsNamespace from './producer';",
        'declare const external: (...values: unknown[]) => unknown;',
        'export const mutatingOwner = definePrototype({',
        "  name: 'wrapped-member-closed-helper-owner',",
        "  setup(def) { external(factsNamespace[('asA' as const)]); },",
        '});',
      ].join('\n'),
      setup: 'paint(def, asA());',
    });
    expect(tokens).toContain('data-[gamma]:underline');
  });
});

describe('closed helper dynamic namespace producer lifetime', () => {
  it('keeps a type-only import query inert', async () => {
    const { tokens } = await observe({
      withRootSurface: true,
      declarations: "type FactsNamespace = typeof import('./producer');",
    });
    expect(tokens).toContain('data-[alpha]:bg-primary');
    expect(tokens).toContain('data-[gamma]:underline');
  });

  it('keeps the subject gap for an unmodeled dynamic namespace escape', async () => {
    const { tokens } = await observe({
      declarations: [
        'declare const external: (...values: unknown[]) => unknown;',
        'export const mutatingOwner = definePrototype({',
        "  name: 'dynamic-namespace-closed-helper-owner',",
        '  async setup(def) {',
        "    const namespace = await import('./producer');",
        '    external(namespace);',
        '  },',
        '});',
      ].join('\n'),
    });
    expect(tokens).toContain('data-[gamma]:underline');
  });
});
