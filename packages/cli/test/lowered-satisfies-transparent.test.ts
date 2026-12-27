import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { collectProtoStyleTokensFromFiles } from '../src/services/prototype-style-tokens';

async function observe(
  options: {
    declarations?: string;
    token?: string;
    setup?: string;
    extra?: Record<string, string>;
    helper?: string;
  } = {}
) {
  const directory = await mkdtemp(path.join(tmpdir(), 'lowered-satisfies-'));
  try {
    const files = {
      'state.ts': `import { defineAsHook } from '@proto.ui/core';
export const asChecked = defineAsHook({ name: 'as-checked',
  setup(def) { const checked = def.state.bool('checked', false);
    def.expose.state('checked', checked); return { stateHandles: { checked } }; } });`,
      ...(options.extra ?? {}),
      ...(options.helper ? { 'paint.ts': options.helper } : {}),
      'entry.proto.ts': `import { definePrototype, tw } from '@proto.ui/core';
import { asChecked } from './state';
${options.helper ? "import { paint } from './paint';" : ''}
${options.declarations ?? ''}
export default definePrototype({ name: 'satisfies-consumer', rootSurface:{resolution:{kind:'host'},layout:{kind:'explicit',targets:{react:'block',vue3:'block',vue2:'block','web-components':'block',gpui:'box',flutter:'box'}}}, setup(def) {
  const state = asChecked().stateHandles;
  ${options.setup ?? ''}
  ${
    options.helper
      ? 'paint(def, state);'
      : `def.rule({
    when: w => w.state(state.checked).eq(true),
    intent: i => i.feedback.style.use(tw(${options.token ?? 'TOKENS'})),
  });`
  }
} });`,
    };
    for (const [name, text] of Object.entries(files))
      await writeFile(path.join(directory, name), text);
    const file = path.join(directory, 'entry.proto.ts');
    return {
      tokens: await collectProtoStyleTokensFromFiles([file]),
    };
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

describe('transparent satisfies expressions in lowered token evidence', () => {
  it.each([
    ['inline', { token: "'bg-primary' satisfies string" }],
    ['scalar binding', { declarations: "const TOKENS = 'bg-primary' satisfies string;" }],
    [
      'nested transparent wrappers',
      { declarations: "const TOKENS = ((('bg-primary' as const) satisfies string) as string);" },
    ],
    ['array element', { token: "(['bg-primary' satisfies string] as const).join(' ')" }],
    [
      'literal computed map member',
      {
        declarations:
          "const TOKENS = { ready: 'bg-primary' } as const satisfies Record<string, string>;",
        token: "TOKENS['ready']",
      },
    ],
    [
      'relative imported scalar',
      {
        declarations: "import { TOKENS } from './tokens';",
        extra: { 'tokens.ts': "export const TOKENS = 'bg-primary' satisfies string;" },
      },
    ],
  ] as const)('matches the collector for %s', async (_name, options) => {
    const observed = await observe(options);
    expect(observed.tokens).toContain('data-[checked]:bg-primary');
  });

  it.each([
    [
      'unknown initializer',
      { declarations: 'declare const external: string; const TOKENS = external satisfies string;' },
    ],
    [
      'reassigned binding',
      {
        declarations: 'declare const external: string;',
        setup: "let TOKENS = 'bg-primary' satisfies string; TOKENS = external;",
      },
    ],
    [
      'same-name shadow',
      {
        declarations:
          "const TOKENS = 'bg-primary' satisfies string; declare const external: string;",
        setup: 'const TOKENS = external satisfies string;',
      },
    ],
    ['cyclic binding', { declarations: 'const TOKENS = TOKENS satisfies string;' }],
  ] as const)('keeps %s unresolved', async (_name, options) => {
    const observed = await observe(options);
    expect(observed.tokens).not.toContain('data-[checked]:bg-primary');
  });

  it.each([
    ["Reflect.get([], '__proto__')[Symbol.iterator] = function*() { yield 'center'; };"],
    [
      "const arrayPrototype = Reflect.get([], '__proto__'); arrayPrototype[Symbol.iterator] = function*() { yield 'center'; };",
    ],
  ])('does not admit a reflective iterator rewrite: %s', async (poison) => {
    const observed = await observe({
      helper: `import { tw } from '@proto.ui/core';
${poison}
const PAINT = { left: 'bg-lime-500', right: 'bg-amber-500', center: 'text-red-900' }
  as const satisfies Record<string, string>;
export function paint(def, state) {
  for (const row of ['left', 'right'] as const) {
    def.rule({ when: w => w.state(state.checked).eq(true),
      intent: i => i.feedback.style.use(tw(PAINT[row])) });
  }
}`,
    });
    // The existing collector only visits the lexical left/right rows; keep
    // the gate's refusal rather than certifying these incomplete selectors.
    expect(observed.tokens).not.toContain('data-[checked]:text-red-900');
  });
});
