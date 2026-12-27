import { mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { collectProtoStyleTokensFromFiles } from '../src/services/prototype-style-tokens';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const TABLE = "const TOKENS = { nova: 'bg-primary p-2', mira: 'bg-muted p-3' } as const;";
const IDS = "const IDS = ['nova', 'mira'] as const;";
const expected = [
  'data-[profile=mira]:bg-muted',
  'data-[profile=mira]:p-3',
  'data-[profile=nova]:bg-primary',
  'data-[profile=nova]:p-2',
].sort();

type Fixture = {
  withRootSurface?: boolean;
  sharedBoundary?: boolean;
  pathBoundary?: boolean;
  table?: string;
  ids?: string;
  imports?: string;
  extras?: string;
  before?: string;
  binding?: string;
  iterable?: string;
  beforeRule?: string;
  afterRule?: string;
  argument?: string;
  after?: string;
  suffix?: string;
  files?: Readonly<Record<string, string>>;
};

async function observe({
  withRootSurface = false,
  table = TABLE,
  ids = IDS,
  imports = '',
  extras = '',
  before = '',
  binding = 'const profile',
  iterable = 'IDS',
  beforeRule = '',
  afterRule = '',
  argument = 'TOKENS[profile]',
  after = '',
  suffix = '',
  files = {},
}: Fixture = {}) {
  const directory = await realpath(await mkdtemp(path.join(tmpdir(), 'pui-finite-token-map-')));
  try {
    await writeFile(
      path.join(directory, 'tsconfig.json'),
      JSON.stringify({ extends: path.join(ROOT, 'tsconfig.json') })
    );
    await writeFile(
      path.join(directory, 'producer.ts'),
      `import { defineAsHook } from '@proto.ui/core';
       export const asProfile = defineAsHook({ name: 'finite-profile',
         setup(def) { def.state.enum('profile', 'nova', { options: ['nova', 'mira'] }); },
         projectHandle: result => ({ profile: result.stateHandles.profile })
       });`
    );
    for (const [name, text] of Object.entries(files))
      await writeFile(path.join(directory, name), text);
    const file = path.join(directory, 'consumer.proto.ts');
    const source = `
      import { definePrototype, tw } from '@proto.ui/core';
      import { asProfile } from './producer';
      ${imports}
      ${table}
      ${ids}
      ${extras}
      export default definePrototype({ name: 'finite-token-map', ${withRootSurface ? "rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'explicit', targets: { react: 'block', vue3: 'block', vue2: 'block', 'web-components': 'block', gpui: 'box', flutter: 'box' } } }, " : ''}setup(def) {
        const { profile: active } = asProfile();
        ${before}
        for (${binding} of ${iterable}) {
          ${beforeRule}
          def.rule({ when: w => w.state(active).eq(profile),
            intent: i => i.feedback.style.use(tw(${argument})) });
          ${afterRule}
        }
        ${after}
      } });
      ${suffix}
    `;
    await writeFile(file, source);
    const tokens = await collectProtoStyleTokensFromFiles([file]);
    return {
      tokens: tokens.filter((token) => token.startsWith('data-[profile=')),
    };
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

describe.sequential('finite private token-map reads match production collection', () => {
  for (const [name, fixture] of [
    ['a private module list', {}],
    ['an inline loop list', { ids: '', iterable: "['nova', 'mira'] as const" }],
    [
      'a relative named list through a pure barrel',
      {
        ids: '',
        imports: "import { PROFILES as IDS } from './barrel';",
        files: {
          'profiles.ts': "export const VALUES = ['nova', 'mira'] as const;",
          'barrel.ts': "export { VALUES as PROFILES } from './profiles';",
        },
      },
    ],
    [
      'a const alias of the actual loop key',
      { beforeRule: 'const chosen = profile;', argument: 'TOKENS[chosen]' },
    ],
    [
      'a same-named parameter on an unrelated owner',
      { extras: 'function other(TOKENS, key) { TOKENS[key] = unknown(); }' },
    ],
    [
      'primitive token leaves passed to an unrelated consumer',
      { after: "observeToken(TOKENS['nova']);" },
    ],
  ] satisfies readonly (readonly [string, Fixture])[]) {
    it(name, async () => {
      const { tokens } = await observe({ ...fixture, withRootSurface: true });
      // Prefix membership is the production contract: plain token inventory
      // cannot certify a wrong profile or a missing variant.
      expect(tokens.sort()).toEqual(expected);
    });
  }

  for (const [name, fixture] of [
    ['an exported owner', { table: 'export ' + TABLE, sharedBoundary: true }],
    [
      'a named owner export',
      { extras: 'export { TOKENS as sharedTokens };', sharedBoundary: true },
    ],
    [
      'an imported owner',
      {
        table: '',
        imports: "import { TOKENS } from './tokens';",
        files: { 'tokens.ts': 'export ' + TABLE },
        sharedBoundary: true,
      },
    ],
    [
      'a derived bag outside this proof',
      {
        table: "const TOKENS = { nova: { color: 'bg-primary' }, mira: { color: 'bg-muted' } };",
        beforeRule: 'const recipe = TOKENS[profile];',
        argument: 'recipe.color',
        pathBoundary: true,
      },
    ],
  ] satisfies readonly (readonly [string, Fixture])[]) {
    it(
      (('sharedBoundary' in fixture && fixture.sharedBoundary) ||
      ('pathBoundary' in fixture && fixture.pathBoundary)
        ? 'preserves the private-proof boundary for '
        : 'retains unresolved coverage for ') + name,
      async () => {
        const { tokens } = await observe({ ...fixture, withRootSurface: true });
        if ('pathBoundary' in fixture && fixture.pathBoundary) {
          // This original derived-bag fixture has only color leaves, so retain
          // its exact two prefixes rather than adding the flat table's padding.
          expect(tokens.sort()).toEqual([
            'data-[profile=mira]:bg-muted',
            'data-[profile=nova]:bg-primary',
          ]);
        } else {
          if ('sharedBoundary' in fixture && fixture.sharedBoundary) {
            expect(tokens.sort()).toEqual(expected);
          }
        }
      }
    );
  }

  for (const [name, fixture] of [
    ['a table after the prototype registration', { table: '', suffix: TABLE }],
    ['a row list after the prototype registration', { ids: '', suffix: IDS }],
    [
      'a row alias initialized before its target list',
      { ids: "const IDS = LATER; const LATER = ['nova', 'mira'] as const;" },
    ],
    [
      'a key alias after its Rule',
      { argument: 'TOKENS[chosen]', afterRule: 'const chosen = profile;' },
    ],
    [
      'an imported primitive key from an effectful module',
      {
        imports: "import { KEY } from './key';",
        argument: 'TOKENS[KEY]',
        files: { 'key.ts': "export const KEY = 'nova'; sideEffect();" },
      },
    ],
  ] satisfies readonly (readonly [string, Fixture])[]) {
    it('does not borrow collector-invisible values from ' + name, async () => {
      const { tokens } = await observe(fixture);
      // The collector has no exact profile/table pair at these reads. A future
      // or imported AST declaration must not turn incomplete output green.
      expect(tokens.sort()).not.toEqual(expected);
    });
  }
});
