import { mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { collectProtoStyleTokensFromFiles } from '../src/services/prototype-style-tokens';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const TABLE = "const TOKENS = { nova: 'bg-primary p-2', mira: 'bg-muted p-3' } as const;";
const expected = [
  'data-[profile=mira]:bg-muted',
  'data-[profile=mira]:p-3',
  'data-[profile=nova]:bg-primary',
  'data-[profile=nova]:p-2',
].sort();
type Fixture = {
  imports?: string;
  table?: string;
  extras?: string;
  before?: string;
  after?: string;
  argument?: string;
  files?: Record<string, string>;
  paths?: Record<string, string[]>;
};
async function observe({
  imports = "import { TOKENS } from './tokens';",
  table = '',
  extras = '',
  before = '',
  after = '',
  argument = 'TOKENS[profile]',
  files = { 'tokens.ts': 'export ' + TABLE },
  paths,
}: Fixture = {}) {
  const directory = await realpath(await mkdtemp(path.join(tmpdir(), 'pui-shared-token-map-')));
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
      `import { defineAsHook } from '@proto.ui/core';
      export const asProfile = defineAsHook({name:'shared-map-profile',setup(def){def.state.enum('profile','nova',{options:['nova','mira']});},projectHandle:result=>({profile:result.stateHandles.profile})});`
    );
    for (const [name, text] of Object.entries(files))
      await writeFile(path.join(directory, name), text);
    const file = path.join(directory, 'consumer.proto.ts');
    const source = `import {definePrototype,tw} from '@proto.ui/core';
      import {asProfile} from './producer';
      ${imports} ${table} ${extras}
      export default definePrototype({name:'shared-map-consumer',rootSurface:{resolution:{kind:'host'},layout:{kind:'explicit',targets:{react:'block',vue3:'block',vue2:'block','web-components':'block',gpui:'box',flutter:'box'}}},setup(def){
        const {profile:active}=asProfile(); ${before}
        for(const profile of ['nova','mira'] as const) {
          def.rule({when:w=>w.state(active).eq(profile),intent:i=>i.feedback.style.use(tw(${argument}))});
        }
        ${after}
      }});`;
    await writeFile(file, source);
    const parsed = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
    let target: ts.Expression | undefined;
    const visit = (node: ts.Node): void => {
      if (
        ts.isCallExpression(node) &&
        ts.isIdentifier(node.expression) &&
        node.expression.text === 'tw'
      )
        target = node.arguments[0];
      ts.forEachChild(node, visit);
    };
    visit(parsed);
    if (!target) throw new Error('Missing actual token argument');
    const tokens = await collectProtoStyleTokensFromFiles([file]);
    return {
      tokens: tokens.filter((token) => token.startsWith('data-[profile=')),
    };
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

describe.sequential('entry-aware own-string token maps retain mutable export boundaries', () => {
  for (const [name, extras] of [
    ['a private const table', ''],
    [
      'a private table with an exported primitive reader',
      'export function readPaint(){return TOKENS.nova;}',
    ],
  ]) {
    it('proves ' + name + ' without granting the owner to consumers', async () => {
      const result = await observe({ imports: '', table: TABLE, extras, files: {} });
      expect(result.tokens.sort()).toEqual(expected);
    });
  }
  for (const [name, fixture] of [
    ['ordinary relative named import', {}],
    [
      'named import alias',
      { imports: "import {TOKENS as PAINT} from './tokens';", argument: 'PAINT[profile]' },
    ],
    [
      'named relative re-export',
      {
        imports: "import {PAINT as TOKENS} from './barrel';",
        files: {
          'tokens.ts': 'export ' + TABLE,
          'barrel.ts': "export {TOKENS as PAINT} from './tokens';",
        },
      },
    ],
    [
      'module-local named forwarding',
      {
        imports: "import {TOKENS} from './barrel';",
        files: {
          'tokens.ts': 'export ' + TABLE,
          'barrel.ts': "import {TOKENS} from './tokens'; export {TOKENS};",
        },
      },
    ],
    ['same-entry exported data', { imports: '', table: 'export ' + TABLE, files: {} }],
    [
      'same-entry named export',
      { imports: '', table: TABLE, extras: 'export {TOKENS as sharedPaint};', files: {} },
    ],
    [
      'unrelated lexical owner with the same name',
      { extras: 'function unrelated(TOKENS){TOKENS.nova=unknown();}' },
    ],
    ['primitive leaves passed to a consumer', { after: 'consume(TOKENS.nova);' }],
  ] satisfies readonly (readonly [string, Fixture])[]) {
    it('withholds complete coverage for public mutable data through ' + name, async () => {
      const result = await observe(fixture);
      // Known CSS resources remain observable; an outgoing import graph does
      // not prove that all consumers of this exported object preserve it.
      expect(result.tokens.sort()).toEqual(expected);
    });
  }
});
