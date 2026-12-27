import { mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { collectProtoStyleTokensFromFiles } from '../src/services/prototype-style-tokens';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const TABLE = `const TABLE = {
  nova: { surface: 'bg-primary p-2', focus: 'ring-2' },
  mira: { surface: 'bg-muted p-3', focus: 'ring-1' },
} as const;`;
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
  beforeRule?: string;
  argument?: string;
  afterRule?: string;
  after?: string;
  suffix?: string;
  files?: Readonly<Record<string, string>>;
  paths?: Record<string, string[]>;
};

async function observe({
  table = TABLE,
  imports = '',
  extras = '',
  before = '',
  beforeRule = '',
  argument = 'TABLE[profile].surface',
  afterRule = '',
  after = '',
  suffix = '',
  files = {},
  paths,
}: Fixture = {}) {
  const directory = await realpath(await mkdtemp(path.join(tmpdir(), 'pui-nested-token-map-')));
  try {
    await writeFile(
      path.join(directory, 'tsconfig.json'),
      JSON.stringify({
        extends: path.join(ROOT, 'tsconfig.json'),
        ...(paths ? { compilerOptions: { baseUrl: '.', paths } } : {}),
      })
    );
    await writeFile(
      path.join(directory, 'producer.ts'),
      `import {defineAsHook} from '@proto.ui/core';
      export const asProfile = defineAsHook({name:'nested-map-profile',
        setup(def){def.state.enum('profile','nova',{options:['nova','mira']});},
        projectHandle:result=>({profile:result.stateHandles.profile})});`
    );
    for (const [name, text] of Object.entries(files))
      await writeFile(path.join(directory, name), text);
    const file = path.join(directory, 'consumer.proto.ts');
    const source = `import {definePrototype,tw} from '@proto.ui/core';
      import {asProfile} from './producer';
      ${imports} ${table} ${extras}
      export default definePrototype({name:'nested-map-consumer',rootSurface:{resolution:{kind:'host'},layout:{kind:'explicit',targets:{react:'block',vue3:'block',vue2:'block','web-components':'block',gpui:'box',flutter:'box'}}},setup(def){
        const {profile:active}=asProfile(); ${before}
        for(const profile of ['nova','mira'] as const){
          ${beforeRule}
          def.rule({when:w=>w.state(active).eq(profile),intent:i=>i.feedback.style.use(tw(${argument}))});
          ${afterRule}
        }
        ${after}
      }});
      ${suffix}`;
    await writeFile(file, source);
    const tokens = await collectProtoStyleTokensFromFiles([file]);
    return {
      tokens: tokens.filter((token) => token.startsWith('data-[profile=')),
    };
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

describe.sequential('entry-bound direct nested token-map paths', () => {
  for (const [name, fixture] of [
    ['private literal tree', {}],
    ['bracket leaf read', { argument: "TABLE[profile]['surface']" }],
    [
      'prior primitive leaf-key alias',
      { beforeRule: "const key='surface';", argument: 'TABLE[profile][key]' },
    ],
    [
      'finite template leaf key',
      { beforeRule: "const tail='face';", argument: 'TABLE[profile][`sur${tail}`]' },
    ],
    [
      'a deeper string-only tree',
      {
        table:
          "const TABLE={nova:{paint:{surface:'bg-primary p-2'}},mira:{paint:{surface:'bg-muted p-3'}}};",
        argument: 'TABLE[profile].paint.surface',
      },
    ],
    ['a separate primitive consumer', { after: 'consume(TABLE.nova.surface);' }],
    [
      'a read-only sibling projection',
      { beforeRule: 'const recipe=TABLE[profile]; consume(recipe.focus);' },
    ],
    [
      'a deferred primitive read from a projection',
      { beforeRule: 'const recipe=TABLE[profile]; function read(){return recipe.focus;}' },
    ],
    [
      'an unrelated lexical name',
      { extras: 'function unrelated(TABLE){TABLE.nova.surface=unknown();}' },
    ],
  ] satisfies readonly (readonly [string, Fixture])[]) {
    it('proves ' + name + ' with exact producer profile prefixes', async () => {
      const result = await observe(fixture);
      expect(result.tokens.sort()).toEqual(expected);
    });
  }

  // The original flat APIs keep rejecting this derived bag. This separately
  // reviewed path-capability expansion now proves its complete private lifetime.
  it('preserves the flat-proof boundary while proving a private subtree projection target', async () => {
    const result = await observe({
      beforeRule: 'const recipe=TABLE[profile];',
      argument: 'recipe.surface',
    });
    expect(result.tokens.sort()).toEqual(expected);
  });

  it('binds the direct nested proof to an actual imported helper replay and the same producer prefixes', async () => {
    const directory = await realpath(await mkdtemp(path.join(tmpdir(), 'pui-nested-helper-')));
    try {
      await writeFile(
        path.join(directory, 'tsconfig.json'),
        JSON.stringify({ extends: path.join(ROOT, 'tsconfig.json') })
      );
      await writeFile(
        path.join(directory, 'producer.ts'),
        `import{defineAsHook}from'@proto.ui/core';
        export const asProfile=defineAsHook({name:'nested-helper-profile',setup(def){def.state.enum('profile','nova',{options:['nova','mira']});},projectHandle:r=>({profile:r.stateHandles.profile})});`
      );
      const paint = path.join(directory, 'paint.ts');
      await writeFile(
        paint,
        `import{tw}from'@proto.ui/core';${TABLE}
        export function paint(def,active){for(const profile of ['nova','mira']as const){
          const recipe=TABLE[profile];void recipe.focus;
          def.rule({when:w=>w.state(active).eq(profile),intent:i=>i.feedback.style.use(tw(TABLE[profile].surface))});
        }}`
      );
      const entry = path.join(directory, 'consumer.proto.ts');
      await writeFile(
        entry,
        `import{definePrototype}from'@proto.ui/core';import{asProfile}from'./producer';import{paint}from'./paint';
        export default definePrototype({name:'nested-helper-consumer',rootSurface:{resolution:{kind:'host'},layout:{kind:'explicit',targets:{react:'block',vue3:'block',vue2:'block','web-components':'block',gpui:'box',flutter:'box'}}},setup(def){const{profile:active}=asProfile();paint(def,active);}});`
      );
      const tokens = await collectProtoStyleTokensFromFiles([entry]);
      expect(tokens.filter((token) => token.startsWith('data-[profile=')).sort()).toEqual(expected);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
});
