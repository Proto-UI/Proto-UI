import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { expect, it } from 'vitest';
import { collectProtoStyleTokensFromFiles } from '../src/services/prototype-style-tokens';
import { withTempDir } from './utils/temp-dir';

/**
 * Two producers share one hook name but declare different states. The runtime registers a hook
 * once per name and the first registration wins, so a later call reads the winner's state.
 */
const PRODUCERS = [
  "import { defineAsHook } from '@proto.ui/core';",
  "export const asA = defineAsHook({ name: 'shared', setup(d) { d.state.bool('alpha', false); }, projectHandle: (r) => ({ ready: r.stateHandles.alpha }) });",
  "export const asB = defineAsHook({ name: 'shared', setup(d) { d.state.bool('beta', false); }, projectHandle: (r) => ({ ready: r.stateHandles.beta }) });",
];
const child = (setup: string) =>
  `export const asParent = defineAsHook({ name: 'parent', setup() { ${setup} } });`;

it.each([
  ['reads the only registration', [], 'const bag = asA();', ['alpha']],
  ['withholds a later registration of the name', [], 'asA(); const bag = asB();', []],
  [
    'reads the winner that a parent registered',
    [child('asA();')],
    'asParent(); const bag = asB();',
    ['alpha'],
  ],
  [
    'keeps a registration after a parent with another child',
    ["const asC = defineAsHook({ name: 'other', setup() {} });", child('asC();')],
    'asParent(); const bag = asB();',
    ['beta'],
  ],
  [
    'withholds a registration after a parent that may register',
    ['declare const choose: boolean;', child('if (choose) asA();')],
    'asParent(); const bag = asB();',
    [],
  ],
])('%s', async (_name, declarations, calls, states) => {
  await withTempDir('hook-collision-', async (dir) => {
    await writeFile(path.join(dir, 'producers.ts'), [...PRODUCERS, ...declarations].join('\n'));
    const file = path.join(dir, 'consumer.proto.ts');
    await writeFile(
      file,
      `import { asA, asB${declarations.length ? ', asParent' : ''} } from './producers';
      function setup(def) {
        ${calls}
        def.rule({ when: (w) => w.state(bag.ready).eq(true), intent: (i) => i.feedback.style.use(tw('bg-primary')) });
      }
      setup(def);`
    );
    const tokens = await collectProtoStyleTokensFromFiles([file]);
    expect(tokens.filter((token) => token.startsWith('data-['))).toEqual(
      states.map((state) => `data-[${state}]:bg-primary`)
    );
  });
});
