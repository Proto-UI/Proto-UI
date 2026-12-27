import { realpathSync } from 'node:fs';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import ts from 'typescript';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  createHookSourceSummaryContext,
  projectStandardRuntimeRootStyleTokens,
} from '../src/services/hook-source-summary';

const localRule = `
  const hidden = def.state.bool('hidden', false);
  def.expose.state('hidden', hidden);
  def.rule({ when: w => w.state(hidden).eq(true),
    intent: i => i.feedback.style.use(tw('hidden')) });
`;

const fixture = (
  owner: string,
  options: { imports?: string; capture?: string; setupHead?: string; body?: string } = {}
) => `
  ${options.imports ?? "import { defineAsHook, definePrototype, tw } from '@proto.ui/core';"}
  declare const foreignDef: unknown;
  declare const foreignState: unknown;
  declare function external(...values: unknown[]): unknown;
  ${options.setupHead ?? 'function setupBody(def)'} { ${options.body ?? localRule} }
  export const asExample = ${options.capture ?? 'defineAsHook'}({
    name: 'example-hook', setup: setupBody
  });
  ${owner}
`;

describe('configured setup references with a first native Def invocation', () => {
  let directory = '';

  beforeEach(async () => {
    directory = await mkdtemp(path.join(realpathSync(tmpdir()), 'pui-first-setup-call-'));
  });

  afterEach(async () => {
    await rm(directory, { recursive: true, force: true });
  });

  const inspect = async (text: string) => {
    const file = path.join(directory, 'entry.proto.ts');
    await writeFile(file, text);
    const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
    const summary = createHookSourceSummaryContext();
    summary.registerSource(source);
    return {
      file,
      source,
    };
  };

  it('does not give the shared setup a fresh Runtime style projection', async () => {
    await writeFile(
      path.join(directory, 'facts.ts'),
      `import { defineAsHook } from '@proto.ui/core';
       export const asFacts = defineAsHook({ name: 'facts',
         setup(def) { def.state.bool('selected', false); } });`
    );
    const text = fixture(
      `export default definePrototype({ name: 'selected', rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'explicit', targets: { react: 'block', vue3: 'block', vue2: 'block', 'web-components': 'block', gpui: 'box', flutter: 'box' } } }, setup: setupBody });`,
      {
        imports: `import { defineAsHook, definePrototype, tw } from '@proto.ui/core';
          import { asFacts } from './facts';`,
        body: `def.props.define({});
          const { selected } = asFacts().stateHandles!;
          def.rule({ when: w => w.state(selected).eq(true),
            intent: i => i.feedback.style.use(tw('bg-accent')) });`,
      }
    );
    let collected = 0;
    const project = (source: ts.SourceFile) =>
      projectStandardRuntimeRootStyleTokens(source, async ({ summary }) => {
        let call: ts.CallExpression | undefined;
        const visit = (node: ts.Node): void => {
          if (
            ts.isCallExpression(node) &&
            ts.isIdentifier(node.expression) &&
            node.expression.text === 'asFacts'
          )
            call = node;
          ts.forEachChild(node, visit);
        };
        visit(source);
        if (!call) throw new Error('The projection control must capture its actual asFacts.');
        expect(summary.resolveCall(call, source).value.kind).toBe('result');
        collected += 1;
        return [];
      });
    const control = await inspect(text);
    expect((await project(control.source))?.kind).toBe('standard-runtime-root-style-tokens');
    expect(collected).toBe(1);

    const shared = await inspect(
      `${text}\ndefinePrototype({ name: 'caller', setup(def) { setupBody(def); } });`
    );
    const projection = await project(shared.source);
    expect(projection).toBeNull();
    expect(collected).toBe(1);
  });
});
