import { mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { collectProtoStyleTokensFromFiles } from '../src/services/prototype-style-tokens';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const TABLE = "const TABLE = { nova: tw('bg-primary p-2'), mira: tw('bg-muted p-3') };";
const expected = [
  'data-[profile=mira]:bg-muted',
  'data-[profile=mira]:p-3',
  'data-[profile=nova]:bg-primary',
  'data-[profile=nova]:p-2',
].sort();
type Fixture = {
  table?: string;
  imports?: string;
  extras?: string;
  before?: string;
  body?: string;
  after?: string;
  suffix?: string;
  rows?: string;
  intent?: string;
  call?: string;
  entryPrefix?: string;
  entrySuffix?: string;
  helperSuffix?: string;
  imported?: boolean;
  localHelper?: boolean;
  helperExport?: 'declaration' | 'named' | 'aliased' | 'private';
  directDefaultCall?: boolean;
  privateState?: boolean;
  when?: string;
  exactVisits?: number;
  files?: Readonly<Record<string, string>>;
};

async function observe({
  table = TABLE,
  imports = '',
  extras = '',
  before = '',
  body = '',
  after = '',
  suffix = '',
  rows = "['nova', 'mira'] as const",
  intent = 'i => i.feedback.style.use(TABLE[profile])',
  call = 'paint(def);',
  entryPrefix = '',
  entrySuffix = '',
  helperSuffix = '',
  imported = true,
  localHelper = false,
  helperExport = 'declaration',
  directDefaultCall = false,
  privateState = false,
  when = 'w => w.state(active).eq(profile)',
  files = {},
}: Fixture = {}) {
  const directory = await realpath(await mkdtemp(path.join(tmpdir(), 'pui-private-style-map-')));
  try {
    await writeFile(
      path.join(directory, 'tsconfig.json'),
      JSON.stringify({
        extends: path.join(ROOT, 'tsconfig.json'),
      })
    );
    await writeFile(
      path.join(directory, 'producer.ts'),
      `
      import { defineAsHook } from '@proto.ui/core';
      export const asProfile = defineAsHook({name:'private-style-map-profile',
        setup(def){def.state.enum('profile','nova',{options:['nova','mira']});},
        projectHandle: result => ({profile: result.stateHandles.profile})});
    `
    );
    for (const [name, text] of Object.entries(files))
      await writeFile(path.join(directory, name), text);
    const modulePrefix = `import { definePrototype, tw } from '@proto.ui/core';
      import { asProfile } from './producer'; ${imports} ${table} ${extras}`;
    const state = privateState
      ? "const active=def.state.enum('profile','nova',{options:['nova','mira']});"
      : 'const {profile: active} = asProfile();';
    const paint = `${helperExport === 'declaration' ? 'export ' : ''}function paint(def) {
      ${state} ${before}
      for (const profile of ${rows}) { ${body}
        def.rule({when: ${when}, intent: ${intent}});
      }
      ${after}
    } ${helperSuffix}
      ${helperExport === 'named' ? 'export {paint};' : ''}
      ${helperExport === 'aliased' ? 'export {paint as palette};' : ''}`;
    const file = path.join(directory, 'entry.proto.ts');
    const source = localHelper
      ? `${modulePrefix} ${paint} ${entryPrefix}
          const entry = definePrototype({name:'private-style-map',rootSurface:{resolution:{kind:'host'},layout:{kind:'explicit',targets:{react:'block',vue3:'block',vue2:'block','web-components':'block',gpui:'box',flutter:'box'}}}, setup(def){${call}}});
          export default entry; ${entrySuffix} ${suffix}`
      : imported
        ? `import { definePrototype } from '@proto.ui/core'; import { ${helperExport === 'aliased' ? 'palette as paint' : 'paint'} } from './paint';
          ${entryPrefix}
          export default definePrototype({name:'private-style-map',rootSurface:{resolution:{kind:'host'},layout:{kind:'explicit',targets:{react:'block',vue3:'block',vue2:'block','web-components':'block',gpui:'box',flutter:'box'}}}, setup(def){${call}}});
          ${entrySuffix}`
        : `${modulePrefix}
          ${directDefaultCall ? 'export default' : 'const entry ='} definePrototype({name:'private-style-map',rootSurface:{resolution:{kind:'host'},layout:{kind:'explicit',targets:{react:'block',vue3:'block',vue2:'block','web-components':'block',gpui:'box',flutter:'box'}}},setup(def){
            ${state} ${before}
            for (const profile of ${rows}) { ${body}
              def.rule({when:${when},intent:${intent}});
            } ${after}
          }}); ${directDefaultCall ? '' : 'export default entry;'} ${suffix}`;
    if (imported && !localHelper)
      await writeFile(path.join(directory, 'paint.ts'), `${modulePrefix} ${paint} ${suffix}`);
    await writeFile(file, source);
    const tokens = await collectProtoStyleTokensFromFiles([file]);
    return {
      tokens: tokens.filter((token) => token.startsWith('data-[profile=')).sort(),
      allTokens: tokens.sort(),
    };
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

describe.sequential('private canonical Core StyleHandle maps', () => {
  for (const [name, fixture] of [
    ['a unique direct native setup consumer', { imported: false }],
    ['one directly imported synchronous native Def helper', {}],
    ['an equivalent helper-local named export', { helperExport: 'named' }],
    ['an equivalent helper-local aliased export', { helperExport: 'aliased' }],
    ['one private helper in the entry module', { localHelper: true, helperExport: 'private' }],
    ['literal dot access', { intent: 'i => i.feedback.style.use(TABLE.nova)' }],
    ['literal bracket access', { intent: "i => i.feedback.style.use(TABLE['nova'])" }],
    ['prior literal row binding', { extras: "const ROWS=['nova','mira'] as const;", rows: 'ROWS' }],
    [
      'named imported literal rows',
      {
        imports: "import {ROWS} from './rows';",
        rows: 'ROWS',
        files: { 'rows.ts': "export const ROWS=['nova','mira'] as const;" },
      },
    ],
    [
      'a same-named unrelated local binding',
      { extras: 'function unrelated(TABLE){TABLE.nova=foreign;}' },
    ],
    [
      'variadic literal Core tw initialization',
      {
        table: TABLE.replace("tw('bg-primary p-2')", "tw('bg-primary', 'p-2')"),
      },
    ],
  ] satisfies readonly (readonly [string, Fixture])[]) {
    it('proves ' + name + ' and retains actual producer prefixes', async () => {
      const result = await observe(fixture);
      const config: Fixture = fixture;
      const fixed =
        config.intent?.includes('TABLE.nova') || config.intent?.includes("TABLE['nova']");
      expect(result.tokens).toEqual(
        fixed
          ? [
              'data-[profile=mira]:bg-primary',
              'data-[profile=mira]:p-2',
              'data-[profile=nova]:bg-primary',
              'data-[profile=nova]:p-2',
            ].sort()
          : expected
      );
    });
  }

  for (const [name, fixture] of [
    ['a private runtime State', { privateState: true }],
    [
      'a private runtime State beside a real prop predicate',
      {
        privateState: true,
        when: "w => w.all(w.state(active).eq(profile),w.prop('active').eq(true))",
      },
    ],
  ] satisfies readonly (readonly [string, Fixture])[]) {
    it('collects the imported handles used by ' + name, async () => {
      const result = await observe(fixture);
      expect(result.allTokens).toEqual(['bg-muted', 'bg-primary', 'p-2', 'p-3']);
      expect(result.tokens).toEqual([]);
    });
  }
});
