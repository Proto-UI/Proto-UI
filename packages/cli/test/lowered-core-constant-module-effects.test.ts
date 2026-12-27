import { mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createContextKey } from '../../core/src/context';
import { definePrototype, type Prototype } from '../../core/src/prototype';
import { constantModuleHasUnmodeledEffects } from '../src/services/constant-module-effects';
import { collectProtoStyleTokensFromFiles } from '../src/services/prototype-style-tokens';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const sourceFile = (file: string, text: string) =>
  ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);

describe('the actual Core constructors used by constant-module admission', () => {
  it('creates a fresh frozen context key without changing caller data', () => {
    const first = createContextKey<{ value: string }>('constant-row-context');
    const second = createContextKey<{ value: string }>('constant-row-context');
    expect(first).not.toBe(second);
    expect(first).toEqual({ __brand: 'ContextKey', debugName: 'constant-row-context' });
    expect(Object.isFrozen(first)).toBe(true);
  });

  it('initializes only the fresh prototype config and never invokes its setup', () => {
    const sharedRows = ['left', 'right'];
    const setup = vi.fn(() => {
      sharedRows[0] = 'changed';
    });
    const config = {
      rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
      name: 'constant-row-prototype',
      setup,
    } satisfies Prototype;
    const prototype = definePrototype(config);
    expect(prototype).toBe(config);
    expect(setup).not.toHaveBeenCalled();
    expect(sharedRows).toEqual(['left', 'right']);
    expect(prototype.modules).toEqual([]);
    expect(Object.isFrozen(prototype.modules)).toBe(true);
  });
});

describe('finite rows beside narrowly modeled Core construction', () => {
  let directory = '';
  beforeEach(async () => {
    directory = await realpath(await mkdtemp(path.join(tmpdir(), 'pui-core-constant-rows-')));
    await writeFile(
      path.join(directory, 'tsconfig.json'),
      JSON.stringify({ extends: path.join(ROOT, 'tsconfig.json') })
    );
  });
  afterEach(async () => {
    await rm(directory, { recursive: true, force: true });
  });

  it('classifies the real style-scope context and passive prototype modules as modeled', async () => {
    for (const relative of ['context.ts', 'root.proto.ts']) {
      const file = path.join(ROOT, 'packages/prototypes/shadcn/src/style-scope', relative);
      const text = await readFile(file, 'utf8');
      expect(constantModuleHasUnmodeledEffects(sourceFile(file, text)), relative).toBe(false);
    }
  });

  const profiles = ['vega', 'nova', 'maia', 'lyra', 'mira', 'luma', 'sera', 'rhea', 'new-york-v4'];
  for (const [name, target] of [
    ['direct retained ids module', 'packages/prototypes/shadcn/src/style-scope/ids.ts'],
    ['real public style-scope barrel', 'packages/prototypes/shadcn/src/style-scope/index.ts'],
  ]) {
    it(`collects all nine complete finite profile variants through the ${name}`, async () => {
      const relative = path.relative(directory, path.join(ROOT, target));
      const specifier = relative.startsWith('.') ? relative : './' + relative;
      const source = `
        import { definePrototype, tw } from '@proto.ui/core';
        import { SHADCN_STYLE_IDS as IDS } from ${JSON.stringify(specifier)};
        const TOKENS = ${JSON.stringify(Object.fromEntries(profiles.map((profile, index) => [profile, 'p-' + (index + 1)])))};
        export default definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'explicit', targets: { react: 'block', vue3: 'block', vue2: 'block', 'web-components': 'block', gpui: 'box', flutter: 'box' } } }, name: 'real-finite-style-ids', setup(def) {
          const selected = def.state.enum('profile', 'vega', { options: ${JSON.stringify(profiles)} });
          def.expose.state('profile', selected);
          for (const profile of IDS) {
            def.rule({ when: w => w.state(selected).eq(profile),
              intent: i => i.feedback.style.use(tw(TOKENS[profile])) });
          }
        } });
      `;
      const file = path.join(directory, 'real-barrel-consumer.proto.ts');
      await writeFile(file, source);
      const tokens = await collectProtoStyleTokensFromFiles([file]);
      const variants = tokens.filter((token) => token.startsWith('data-[profile='));
      const expected = profiles
        .map((profile, index) => `data-[profile=${profile}]:p-${index + 1}`)
        .sort();
      expect(variants).toEqual(expected);
    });
  }
});
