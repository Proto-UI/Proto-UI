import { mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { collectProtoStyleTokensFromFiles } from '../src/services/prototype-style-tokens';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const selection = `
  function declareChoice(def) {
    const native = def;
    native.props.define({ choice: { type: 'string' } });
    native.props.setDefaults({ choice: 'one' });
  }
  export function select(def, compatibility = 'one', options = {}) {
    declareChoice(def);
    const selected = def.state.enum('choice', compatibility, { options: ['one', 'two'] });
    const sync = (run) => {
      const next = run.props.getRaw().choice ?? compatibility;
      selected.set(next, 'reason: choice');
    };
    def.props.watchRaw(['choice'], sync);
    def.lifecycle.onCreated(sync);
    def.lifecycle.onMounted(sync);
    return selected;
  }
`;
const visual = `
  import { tw } from '@proto.ui/core';
  import { choose } from './barrel';
  function setupStyle(def) { return choose(def, 'one'); }
  export function paint(def) {
    const selected = setupStyle(def);
    def.rule({ when: w => w.state(selected).eq('two'),
      intent: i => i.feedback.style.use(tw('bg-primary')) });
  }
`;
const entry = (body = 'paint(def);') => `
  import { definePrototype } from '@proto.ui/core';
  import { paint } from './visual';
  export default definePrototype({ name: 'returned-state', rootSurface:{resolution:{kind:'host'},layout:{kind:'explicit',targets:{react:'block',vue3:'block',vue2:'block','web-components':'block',gpui:'box',flutter:'box'}}}, setup(def) { ${body} } });
`;

describe('ordinary helper returns preserve invocation-owned local State', () => {
  let directory = '';
  beforeEach(async () => {
    directory = await realpath(await mkdtemp(path.join(tmpdir(), 'pui-returned-local-state-')));
    await writeFile(
      path.join(directory, 'tsconfig.json'),
      JSON.stringify({ extends: path.join(ROOT, 'tsconfig.json') })
    );
  });
  afterEach(async () => {
    await rm(directory, { recursive: true, force: true });
  });

  const scan = async (changes: Record<string, string> = {}) => {
    const texts = {
      'selection.ts': selection,
      'barrel.ts': "export { select as choose } from './selection';",
      'visual.ts': visual,
      'entry.proto.ts': entry(),
      ...changes,
    };
    const files: string[] = [];
    for (const [name, text] of Object.entries(texts)) {
      const file = path.join(directory, name);
      await writeFile(file, text);
      files.push(file);
    }
    return { files };
  };

  it('keeps an exposed return pending while the collector lacks its declared attribute name', async () => {
    const { files } = await scan({
      'entry.proto.ts': `
        import { definePrototype, tw } from '@proto.ui/core';
        import { choose } from './barrel';
        export default definePrototype({ name: 'exposed-choice', rootSurface:{resolution:{kind:'host'},layout:{kind:'explicit',targets:{react:'block',vue3:'block',vue2:'block','web-components':'block',gpui:'box',flutter:'box'}}}, setup(def) {
          const style = choose(def, 'one');
          def.expose.state('publicStyle', style);
          def.rule({ when: w => w.state(style).eq('two'),
            intent: i => i.feedback.style.use(tw('text-primary')) });
        } });
      `,
      'visual.ts': '',
    });
    const tokens = await collectProtoStyleTokensFromFiles(files);
    // This negative control exercises the production collector, whose fallback
    // exposure key is not the State's runtime declaration name. Do not certify
    // the source until both paths can prove the same `choice` attribute.
    expect(tokens.some((token) => token.endsWith('text-primary'))).toBe(true);
    expect(tokens).not.toContain('data-[choice=two]:text-primary');
  });

  it('keeps a const alias private when both bindings are only native WhenBuilder subjects', async () => {
    const { files } = await scan({
      'visual.ts': visual
        .replace(
          'const selected = setupStyle(def);',
          'const selected = setupStyle(def); const alias = selected;'
        )
        .replace('w.state(selected)', 'w.state(alias)'),
    });
    const tokens = await collectProtoStyleTokensFromFiles(files);
    expect(tokens.some((token) => token.endsWith('bg-primary'))).toBe(true);
  });
});
