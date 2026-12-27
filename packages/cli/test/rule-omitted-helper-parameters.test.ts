import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { collectProtoStyleTokensFromFiles } from '../src/services/prototype-style-tokens';

describe('actual omitted immutable helper parameters', () => {
  const directories: string[] = [];
  afterEach(async () => {
    await Promise.all(
      directories.splice(0).map((directory) => rm(directory, { recursive: true, force: true }))
    );
  });

  async function fixture(
    options: {
      parameter?: string;
      condition?: string;
      prefix?: string;
      suffix?: string;
      caller?: string;
      callbackParameter?: string;
      declarations?: string;
      forwarder?: string;
      positiveStandalone?: boolean;
    } = {}
  ) {
    const directory = await mkdtemp(path.join(tmpdir(), 'pui-omitted-rule-parameter-'));
    directories.push(directory);
    const condition =
      options.condition ??
      'optional ? w.state(state.pressed).eq(true) : w.state(state.checked).eq(true)';
    const files = {
      'paint.ts': `import { tw } from '@proto.ui/core';
        ${options.declarations ?? ''}
        export function paint(def, state, ${options.parameter ?? 'optional'}) {
          ${options.prefix ?? ''}
          def.rule({ when: ${options.callbackParameter ?? 'w'} => ${condition}, intent: i => i.feedback.style.use(tw('bg-lime-500')) });
          ${options.suffix ?? ''}
        }
        ${options.forwarder ?? ''}`,
      'state.ts': `import { defineAsHook } from '@proto.ui/core';
        export const asChecked = defineAsHook({ name:'as-checked', setup(def) {
          const checked=def.state.bool('checked', false); const pressed=def.state.bool('pressed', false);
          def.expose.state('checked', checked); def.expose.state('pressed', pressed);
          return { stateHandles: { checked, pressed } };
        } });`,
      'entry.proto.ts': `import { definePrototype } from '@proto.ui/core'; import { asChecked } from './state'; import { paint${options.forwarder ? ', forward' : ''} } from './paint';
        export default definePrototype({${options.positiveStandalone ? "rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'explicit', targets: { react: 'block', vue3: 'block', vue2: 'block', 'web-components': 'block' } } }," : ''} name:'omitted-consumer', setup(def) {
          const state=asChecked().stateHandles;
          ${options.caller ?? (options.forwarder ? 'forward(def, state);' : 'paint(def, state);')}
        } });`,
    };
    for (const [name, source] of Object.entries(files))
      await writeFile(path.join(directory, name), source);
    const file = path.join(directory, 'entry.proto.ts');
    return {
      tokens: await collectProtoStyleTokensFromFiles([file]),
    };
  }

  it.each([
    ['false branch', undefined],
    [
      'negated true branch',
      '!optional ? w.state(state.checked).eq(true) : w.state(state.pressed).eq(true)',
    ],
    ['unreached helper branch', 'optional ? unknownCondition(w) : w.state(state.checked).eq(true)'],
  ])('uses only the reached %s for a genuinely omitted value', async (_label, condition) => {
    const { tokens } = await fixture({ condition, positiveStandalone: true });
    expect(tokens).toContain('data-[checked]:bg-lime-500');
    expect(tokens.some((token) => token.includes('pressed'))).toBe(false);
  });

  it('selects the false branch for an actual captured false primitive without treating it as omitted', async () => {
    const { tokens } = await fixture({
      caller: 'paint(def, state, false);',
      positiveStandalone: true,
    });
    expect(tokens).toContain('data-[checked]:bg-lime-500');
    expect(tokens.some((token) => token.includes('pressed'))).toBe(false);
  });
  it.each([
    ['third parameter after a spread', 'optional', '...unknownArgs, optional'],
    ['fourth parameter after a spread', 'unused, optional', '...unknownArgs, optional'],
    ['parameter before a trailing spread', 'optional', 'optional, ...unknownArgs'],
  ])(
    'does not transport a captured omission through a %s',
    async (_label, parameter, arguments_) => {
      const { tokens } = await fixture({
        parameter,
        forwarder: `export function forward(def, state, optional) { paint(def, state, ${arguments_}); }`,
      });
      // Token collection already refuses the entire spread call. It must not
      // publish an apparently precise checked-only selector for this invocation.
      expect(tokens).toEqual([]);
    }
  );

  it('transports an immutable captured omission through a call without spread', async () => {
    const { tokens } = await fixture({
      forwarder: 'export function forward(def, state, optional) { paint(def, state, optional); }',
      positiveStandalone: true,
    });
    expect(tokens).toContain('data-[checked]:bg-lime-500');
    expect(tokens.some((token) => token.includes('pressed'))).toBe(false);
  });
});
