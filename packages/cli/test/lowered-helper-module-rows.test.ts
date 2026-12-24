import { mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { collectProtoStyleTokensFromFiles } from '../src/services/prototype-style-tokens';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const rows = "export const ROWS = ['left', 'right'] as const;";
const rule = `for (const profile of ROWS) {
  def.rule({ when: w => w.state(direction).eq(profile),
    intent: i => i.feedback.style.use(tw('bg-primary')) });
}`;
const state = `const direction = def.state.string('direction', 'left');
  def.expose.state('direction', direction);`;
const entry = `import { definePrototype, tw } from '@proto.ui/core';
  import { ROWS } from './rows';
  export default definePrototype({ name: 'finite-rows', setup(def) { ${state} ${rule} } });`;
const helperEntry = `import { definePrototype } from '@proto.ui/core';
  import { paint } from './visual';
  export default definePrototype({ name: 'finite-rows', setup(def) { paint(def); } });`;

describe('helper module rows retain their proven initialization and ownership', () => {
  let directory = '';
  beforeEach(async () => {
    directory = await realpath(await mkdtemp(path.join(tmpdir(), 'pui-finite-module-rows-')));
    await writeFile(
      path.join(directory, 'tsconfig.json'),
      JSON.stringify({ extends: path.join(ROOT, 'tsconfig.json') })
    );
  });
  afterEach(async () => {
    await rm(directory, { recursive: true, force: true });
  });

  const observe = async (changes: Record<string, string> = {}) => {
    const texts = { 'rows.ts': rows, 'entry.proto.ts': entry, ...changes };
    const files: string[] = [];
    for (const [file, text] of Object.entries(texts)) {
      const absolute = path.join(directory, file);
      await writeFile(absolute, text);
      files.push(absolute);
    }
    const tokens = await collectProtoStyleTokensFromFiles([path.join(directory, 'entry.proto.ts')]);
    return {
      variants: tokens.filter((token) => token.includes('data-[') && token.endsWith(':bg-primary')),
    };
  };
  const unresolved = (result: Awaited<ReturnType<typeof observe>>) => {};

  const visual = (declarations = 'export const ALIAS = ROWS;', before = '', after = '') =>
    `import { tw } from '@proto.ui/core'; import { ROWS } from './rows';
      ${declarations}
      export function paint(def) { ${state} ${before}
        ${rule.replace('of ROWS', 'of ALIAS')} ${after} }`;

  it('does not certify an alias after a no-argument imported helper mutates the same rows', async () => {
    const result = await observe({
      'mutator.ts': `import { ROWS } from './rows';
        export function mutateRows() { ROWS[0] = unknown(); }`,
      'visual.ts':
        `import { mutateRows } from './mutator';\n` +
        visual('export const ALIAS = ROWS;', 'mutateRows();'),
      'entry.proto.ts': helperEntry,
    });
    unresolved(result);
    expect(result.variants).not.toContain('data-[direction=left]:bg-primary');
  });
});
