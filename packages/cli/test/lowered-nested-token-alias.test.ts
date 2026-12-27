import { mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { collectProtoStyleTokensFromFiles } from '../src/services/prototype-style-tokens';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const TABLE =
  "const TABLE={nova:{surface:'bg-primary p-2',focus:'ring-2'},mira:{surface:'bg-muted p-3',focus:'ring-1'}} as const;";
const expected = [
  'data-[profile=mira]:bg-muted',
  'data-[profile=mira]:p-3',
  'data-[profile=nova]:bg-primary',
  'data-[profile=nova]:p-2',
].sort();
type Fixture = {
  table?: string;
  imports?: string;
  beforeRule?: string;
  argument?: string;
  afterRule?: string;
  extras?: string;
  files?: Record<string, string>;
};

async function observe({
  table = TABLE,
  imports = '',
  beforeRule = 'const recipe=TABLE[profile];',
  argument = 'recipe.surface',
  afterRule = '',
  extras = '',
  files = {},
}: Fixture = {}) {
  const directory = await realpath(await mkdtemp(path.join(tmpdir(), 'pui-nested-token-alias-')));
  try {
    await writeFile(
      path.join(directory, 'tsconfig.json'),
      JSON.stringify({ extends: path.join(ROOT, 'tsconfig.json') })
    );
    await writeFile(
      path.join(directory, 'producer.ts'),
      `import{defineAsHook}from'@proto.ui/core';
      export const asProfile=defineAsHook({name:'nested-alias-profile',setup(def){def.state.enum('profile','nova',{options:['nova','mira']});},projectHandle:r=>({profile:r.stateHandles.profile})});`
    );
    for (const [name, text] of Object.entries(files))
      await writeFile(path.join(directory, name), text);
    const file = path.join(directory, 'consumer.proto.ts');
    const source = `import{definePrototype,tw}from'@proto.ui/core';import{asProfile}from'./producer';
      ${imports}${table}${extras}
      export default definePrototype({name:'nested-alias-consumer',rootSurface:{resolution:{kind:'host'},layout:{kind:'explicit',targets:{react:'block',vue3:'block',vue2:'block','web-components':'block',gpui:'box',flutter:'box'}}},setup(def){const{profile:active}=asProfile();
        for(const profile of ['nova','mira']as const){${beforeRule}
          def.rule({when:w=>w.state(active).eq(profile),intent:i=>i.feedback.style.use(tw(${argument}))});
          ${afterRule}
        }
      }});`;
    await writeFile(file, source);
    const tokens = await collectProtoStyleTokensFromFiles([file]);
    return {
      tokens: tokens.filter((t) => t.startsWith('data-[profile=')),
    };
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

describe.sequential('one closed private const subtree projection', () => {
  for (const [name, fixture] of [
    ['private nested strings', {}],
    ['a bracket own-leaf read', { argument: "recipe['surface']" }],
    [
      'a prior primitive leaf-key alias',
      { beforeRule: "const recipe=TABLE[profile];const leaf='surface';", argument: 'recipe[leaf]' },
    ],
    [
      'a deeper direct subtree projection',
      {
        table:
          "const TABLE={nova:{paint:{surface:'bg-primary p-2'}},mira:{paint:{surface:'bg-muted p-3'}}};",
        beforeRule: 'const recipe=TABLE[profile].paint;',
      },
    ],
    ['unrelated same-named consumer', { extras: 'function unrelated(recipe){opaque(recipe);}' }],
    [
      'a primitive consumer of the same subtree',
      { beforeRule: 'const recipe=TABLE[profile];consume(recipe.focus);' },
    ],
    [
      'deferred primitive-only reads',
      { beforeRule: 'const recipe=TABLE[profile];function read(){return recipe.focus;}' },
    ],
  ] satisfies readonly (readonly [string, Fixture])[]) {
    it('proves ' + name + ' without changing the two flat APIs', async () => {
      const result = await observe(fixture);
      expect(result.tokens.sort()).toEqual(expected);
    });
  }
  it('preserves exact profile selection through an actual imported helper replay', async () => {
    const directory = await realpath(
      await mkdtemp(path.join(tmpdir(), 'pui-nested-alias-helper-'))
    );
    try {
      await writeFile(
        path.join(directory, 'tsconfig.json'),
        JSON.stringify({ extends: path.join(ROOT, 'tsconfig.json') })
      );
      await writeFile(
        path.join(directory, 'producer.ts'),
        `import{defineAsHook}from'@proto.ui/core';export const asProfile=defineAsHook({name:'nested-alias-helper-profile',setup(def){def.state.enum('profile','nova',{options:['nova','mira']});},projectHandle:r=>({profile:r.stateHandles.profile})});`
      );
      const paint = path.join(directory, 'paint.ts');
      await writeFile(
        paint,
        `import{tw}from'@proto.ui/core';${TABLE}
        export function paint(def,active){for(const profile of ['nova','mira']as const){const recipe=TABLE[profile];def.rule({when:w=>w.state(active).eq(profile),intent:i=>i.feedback.style.use(tw(recipe.surface))});}}`
      );
      const entry = path.join(directory, 'consumer.proto.ts');
      await writeFile(
        entry,
        `import{definePrototype}from'@proto.ui/core';import{asProfile}from'./producer';import{paint}from'./paint';export default definePrototype({name:'nested-alias-helper',rootSurface:{resolution:{kind:'host'},layout:{kind:'explicit',targets:{react:'block',vue3:'block',vue2:'block','web-components':'block',gpui:'box',flutter:'box'}}},setup(def){const{profile:active}=asProfile();paint(def,active);}});`
      );
      const tokens = await collectProtoStyleTokensFromFiles([entry]);
      expect(tokens.filter((t) => t.startsWith('data-[profile=')).sort()).toEqual(expected);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
});
