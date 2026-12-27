import { mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { collectProtoStyleTokensFromFiles } from '../src/services/prototype-style-tokens';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const returned = 'flag ? w.state(state.ready).eq(true) : w.state(state.focused).eq(true)';
const producer = `
  import { defineAsHook } from '@proto.ui/core';
  export const asFacts = defineAsHook({
    name: 'closed-condition-facts',
    setup(def) { def.state.bool('ready', false); def.state.bool('focused', false); },
    projectHandle: result => ({ ready: result.stateHandles.ready, focused: result.stateHandles.focused }),
  });
`;

describe('all closed condition proofs require a pure returned When callback', () => {
  let directory = '';
  beforeEach(async () => {
    directory = await realpath(await mkdtemp(path.join(tmpdir(), 'pui-when-callback-')));
    await writeFile(
      path.join(directory, 'tsconfig.json'),
      JSON.stringify({ extends: path.join(ROOT, 'tsconfig.json') })
    );
    await writeFile(path.join(directory, 'producer.ts'), producer);
  });
  afterEach(async () => {
    await rm(directory, { recursive: true, force: true });
  });

  const observe = async (
    mode: 'scalar' | 'omitted',
    callback: string,
    positiveStandalone = false
  ) => {
    const file = path.join(directory, 'entry.proto.ts');
    const helper = path.join(directory, 'paint.ts');
    await writeFile(
      file,
      `
      import { definePrototype } from '@proto.ui/core';
      import { asFacts } from './producer';
      import { paint } from './paint';
      export default definePrototype({${positiveStandalone ? "rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'explicit', targets: { react: 'block', vue3: 'block', vue2: 'block', 'web-components': 'block' } } }," : ''} name: 'closed-callback', setup(def) {
        const state = asFacts();
        paint(def, state${mode === 'scalar' ? ', true' : ''});
      } });
    `
    );
    await writeFile(
      helper,
      `
      import { tw } from '@proto.ui/core';
      function poison(builder) { builder.state = foreign; }
      function erase(bag) { bag.ready = undefined; return true; }
      export function paint(def, state, flag) {
        def.rule({ when: ${callback}, intent: i => i.feedback.style.use(tw('bg-primary')) });
      }
    `
    );
    const files = [file, helper];
    const tokens = (await collectProtoStyleTokensFromFiles(files)).filter((token) =>
      token.endsWith('bg-primary')
    );
    return { tokens };
  };

  for (const mode of ['scalar', 'omitted'] as const) {
    it(`${mode}: keeps the actual native DSL branch as a positive control`, async () => {
      const { tokens } = await observe(mode, `w => ${returned}`, true);
      expect(tokens).toEqual([
        'bg-primary',
        `data-[${mode === 'scalar' ? 'ready' : 'focused'}]:bg-primary`,
      ]);
    });

    it.each([
      ['builder escape', `w => { poison(w); return ${returned}; }`],
      ['builder method write', `w => { w.state = foreign; return ${returned}; }`],
      ['extra parameter initializer', `(w, extra = erase(state)) => ${returned}`],
      [
        'getter prefix',
        `w => { const holder = { get value() { w.state = foreign; return true; } }; const ignored = holder.value; return ${returned}; }`,
      ],
      ['asynchronous callback', `async w => ${returned}`],
    ])(`${mode}: refuses to prune through %s`, async (_label, callback) => {
      const { tokens } = await observe(mode, callback);
      expect(tokens).toEqual(['bg-primary']);
    });
  }
});
