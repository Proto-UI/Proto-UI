import { mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { collectProtoStyleTokensFromFiles } from '../src/services/prototype-style-tokens';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const selection = `
  export function select(def) {
    const selected = def.state.enum('privateChoice', 'one', { options: ['one', 'two'] });
    const sync = run => selected.set(run.props.getRaw().choice ?? 'one', 'choice');
    def.props.watchRaw(['choice'], sync);
    def.lifecycle.onCreated(sync);
    return selected;
  }
`;
const visual = `
  import { tw } from '@proto.ui/core';
  import { select } from './selection';
  export function paint(def) {
    const selected = select(def);
    def.rule({ when: w => w.state(selected).eq('two'),
      intent: i => i.feedback.style.use(tw('bg-primary')) });
    return selected;
  }
`;
const entry = (prefix = '', suffix = '', initializer = 'paint(def)') => `
  import { definePrototype, tw } from '@proto.ui/core';
  import { paint } from './visual';
  export default definePrototype({ name: 'private-consumer', rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'explicit', targets: { react: 'block', vue3: 'block', vue2: 'block', 'web-components': 'block', gpui: 'box', flutter: 'box' } } }, setup(def) {
    ${prefix}
    const selected = ${initializer};
    def.rule({ when: w => w.state(selected).eq('two'),
      intent: i => i.feedback.style.use(tw('text-primary')) });
    ${suffix}
  } });
`;

describe('private returned State consumed by the exact native setup', () => {
  let directory = '';
  beforeEach(async () => {
    directory = await realpath(await mkdtemp(path.join(tmpdir(), 'pui-private-consumer-')));
    await writeFile(
      path.join(directory, 'tsconfig.json'),
      JSON.stringify({ extends: path.join(ROOT, 'tsconfig.json') })
    );
  });
  afterEach(async () => {
    await rm(directory, { recursive: true, force: true });
  });
  const scan = async (changes: Record<string, string> = {}) => {
    const files = [];
    for (const [name, text] of Object.entries({
      'selection.ts': selection,
      'visual.ts': visual,
      'entry.proto.ts': entry(),
      ...changes,
    })) {
      const file = path.join(directory, name);
      await writeFile(file, text);
      files.push(file);
    }
    return { files };
  };
  it('retains both actual Rule identities and raw paint without exposing the private handle', async () => {
    const { files } = await scan();
    const tokens = await collectProtoStyleTokensFromFiles(files);
    expect(tokens).toEqual(expect.arrayContaining(['bg-primary', 'text-primary']));
    expect(tokens.filter((token) => token.includes('data-[private-choice'))).toEqual([]);
  });
});
