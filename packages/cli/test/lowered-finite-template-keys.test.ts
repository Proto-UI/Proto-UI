import { mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { collectProtoStyleTokensFromFiles } from '../src/services/prototype-style-tokens';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const TABLE =
  "const TOKENS = { 'nova-surface': 'bg-primary p-2', 'mira-surface': 'bg-muted p-3' } as const;";
const expected = [
  'data-[profile=mira]:bg-muted',
  'data-[profile=mira]:p-3',
  'data-[profile=nova]:bg-primary',
  'data-[profile=nova]:p-2',
].sort();
type Fixture = {
  privateOwner?: boolean;
  profiles?: readonly string[];
  table?: string;
  extras?: string;
  beforeLoop?: string;
  inLoop?: string;
  afterLoop?: string;
  argument?: string;
};
async function observe({
  privateOwner = false,
  profiles = ['nova', 'mira'],
  table = TABLE,
  extras = '',
  beforeLoop = '',
  inLoop = '',
  afterLoop = '',
  argument = 'TOKENS[`${profile}-surface`]',
}: Fixture = {}) {
  const directory = await realpath(await mkdtemp(path.join(tmpdir(), 'pui-template-token-map-')));
  try {
    await writeFile(
      path.join(directory, 'tsconfig.json'),
      JSON.stringify({ extends: path.join(ROOT, 'tsconfig.json') })
    );
    await writeFile(
      path.join(directory, 'producer.ts'),
      `import { defineAsHook } from '@proto.ui/core';
      export const asProfile = defineAsHook({name:'template-key-profile', setup(def){def.state.enum('profile',${JSON.stringify(profiles[0])},{options:${JSON.stringify(profiles)}});}, projectHandle:result=>({profile:result.stateHandles.profile})});`
    );
    if (!privateOwner) await writeFile(path.join(directory, 'tokens.ts'), 'export ' + table);
    const file = path.join(directory, 'consumer.proto.ts');
    const source = `import {definePrototype,tw} from '@proto.ui/core';
      import {asProfile} from './producer';
      ${privateOwner ? table : "import {TOKENS} from './tokens';"}
      ${extras}
      export default definePrototype({name:'template-map-consumer', rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'explicit', targets: { react: 'block', vue3: 'block', vue2: 'block', 'web-components': 'block', gpui: 'box', flutter: 'box' } } }, setup(def){
        const {profile:active}=asProfile();
        ${beforeLoop}
        for(const profile of ${JSON.stringify(profiles)} as const){
          ${inLoop}
          def.rule({when:w=>w.state(active).eq(profile), intent:i=>i.feedback.style.use(tw(${argument}))});
        }
        ${afterLoop}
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
      tokens: tokens.filter((token) => token.startsWith('data-[profile=')).sort(),
    };
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

describe.sequential('finite primitive template keys retain exact production tokens', () => {
  for (const [name, fixture] of [
    ['literal suffix', {}],
    [
      'constant primitive interpolation',
      { beforeLoop: "const suffix = '-surface';", argument: 'TOKENS[`${profile}${suffix}`]' },
    ],
    [
      'lexically bound template alias',
      { inLoop: 'const chosen = `${profile}-surface`;', argument: 'TOKENS[chosen]' },
    ],
    ['nested primitive template', { argument: 'TOKENS[`${`${profile}`}-surface`]' }],
    [
      'same-named key in an unrelated function',
      { extras: 'function unrelated(profile){ return profile; }' },
    ],
  ] satisfies readonly (readonly [string, Fixture])[]) {
    it('resolves a private owner with ' + name, async () => {
      const result = await observe({ ...fixture, privateOwner: true });
      expect(result.tokens).toEqual(expected);
    });
    it('withholds an exported mutable owner with ' + name, async () => {
      const result = await observe(fixture);
      // Source token inventory does not prove that an exported object is
      // immutable when a different runtime consumer can retain and write it.
      expect(result.tokens).toEqual(expected);
    });
  }
  const combinations: Fixture = {
    table:
      "const TOKENS={'nova-surface':'bg-primary p-2','mira-surface':'bg-muted p-3','nova-border':'border-primary','mira-border':'border-muted'};",
    beforeLoop: "for(const part of ['surface','border'] as const){",
    afterLoop: '}',
    argument: 'TOKENS[`${profile}-${part}`]',
  };
  const combinedTokens = [
    ...expected,
    'data-[profile=mira]:border-muted',
    'data-[profile=nova]:border-primary',
  ].sort();
  it('resolves every combination of two independent finite loop keys', async () => {
    const result = await observe({ ...combinations, privateOwner: true });
    expect(result.tokens).toEqual(combinedTokens);
  });
  it('withholds an exported mutable owner with two independent finite loop keys', async () => {
    const result = await observe(combinations);
    expect(result.tokens).toEqual(combinedTokens);
  });
});
