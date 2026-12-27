import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { Window } from 'happy-dom';
import ts from 'typescript';

const require = createRequire(import.meta.url);
const cli = fileURLToPath(new URL('../src/cli-entry.mjs', import.meta.url));
const authoring = fileURLToPath(new URL('../prelude/authoring.d.ts', import.meta.url));
const arities = [0, 1, 2, 3];

function actionSource() {
  const lines = [
    "import { definePrototype } from '@proto.ui/core/authoring';",
    "const widget = definePrototype({ rootSurface: {resolution:{kind:'host'},layout:{kind:'neutral'}},",
    "  name: 'widget',",
    '  setup(def) {',
    "    const last = def.state.define<string>('last', { initialize: () => '' });",
  ];
  for (const arity of arities) {
    const params = Array.from(
      { length: arity },
      (_, index) => `input${index}: { p${index}: string }`
    ).join(', ');
    const callbackParams = Array.from({ length: arity }, (_, index) => `input${index}`).join(', ');
    const value = Array.from({ length: arity }, (_, index) => `input${index}.p${index}`).join(
      " + ',' + "
    );
    const valueExpression = arity ? `'act${arity}:' + ${value}` : `'act${arity}'`;
    lines.push(
      `    const act${arity} = def.action<[${params}], void>('act${arity}', (run${callbackParams ? `, ${callbackParams}` : ''}) => {`,
      `      run.set(last, ${valueExpression});`,
      '    });',
      `    def.expose.action('act${arity}', act${arity});`
    );
  }
  lines.push(
    "    def.expose.state('last', last);",
    "    return view => view.el('div');",
    '  },',
    '});',
    '',
    'export default widget;'
  );
  return lines.join('\n');
}

function argument(index, reads, value = `v${index}`, failure) {
  return {
    get [`p${index}`]() {
      reads.push(index);
      if (failure) throw failure;
      return value;
    },
  };
}

test('Web Component actions admit retired calls before reading any argument and read active arguments once in order', async (t) => {
  const cwd = mkdtempSync(path.join(tmpdir(), 'proto-wc-action-arity-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  writeFileSync(path.join(cwd, 'arity.proto.ts'), actionSource());
  writeFileSync(
    path.join(cwd, 'tsconfig.json'),
    JSON.stringify({ compilerOptions: { paths: { '@proto.ui/core/authoring': [authoring] } } })
  );
  const emitted = spawnSync(
    process.execPath,
    [
      cli,
      'compile',
      'arity.proto.ts',
      '--target',
      'web-components',
      '--name',
      'ActionArity',
      '--out',
      'ActionArity.ts',
    ],
    { cwd, encoding: 'utf8' }
  );
  assert.equal(emitted.status, 0, emitted.stderr);
  const { outputText } = ts.transpileModule(
    readFileSync(path.join(cwd, 'ActionArity.ts'), 'utf8'),
    {
      compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
    }
  );

  const window = new Window();
  t.after(() => window.happyDOM.close());
  const module = { exports: {} };
  new Function(
    'require',
    'module',
    'exports',
    'HTMLElement',
    'document',
    'CustomEvent',
    outputText
  )(require, module, module.exports, window.HTMLElement, window.document, window.CustomEvent);
  window.customElements.define('proto-action-arity', module.exports.ActionArity);
  const element = window.document.createElement('proto-action-arity');
  window.document.body.append(element);
  await new Promise((resolve) => queueMicrotask(resolve));

  for (const arity of arities) {
    const reads = [];
    const args = Array.from({ length: arity }, (_, index) => argument(index, reads));
    const result = element[`act${arity}`](...args);
    assert.equal(result.status, 'committed');
    assert.deepEqual(
      reads,
      Array.from({ length: arity }, (_, index) => index)
    );
    assert.equal(
      element.last,
      `act${arity}${arity ? `:${Array.from({ length: arity }, (_, index) => `v${index}`).join(',')}` : ''}`
    );
  }

  for (const arity of arities.slice(1)) {
    for (let failedAt = 0; failedAt < arity; failedAt += 1) {
      const reads = [];
      const failure = new Error(`invalid argument ${failedAt}`);
      const args = Array.from({ length: arity }, (_, index) =>
        argument(index, reads, `v${index}`, index === failedAt ? failure : undefined)
      );
      assert.throws(
        () => element[`act${arity}`](...args),
        (error) => error === failure
      );
      assert.deepEqual(
        reads,
        Array.from({ length: failedAt + 1 }, (_, index) => index)
      );
    }
  }

  element.remove();
  await new Promise((resolve) => queueMicrotask(resolve));
  for (const arity of arities) {
    const reads = [];
    const failure = new Error(`retired argument ${arity} must not be read`);
    const args = Array.from({ length: arity }, (_, index) =>
      argument(index, reads, `v${index}`, failure)
    );
    assert.deepEqual(element[`act${arity}`](...args), { status: 'disposed' });
    assert.deepEqual(reads, []);
  }
});
