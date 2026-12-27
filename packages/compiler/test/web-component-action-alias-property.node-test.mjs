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

function authoredSource(arity, publicNames) {
  const params = Array.from({ length: arity }, (_, index) => `a${index}: string`);
  const values = params.map((_, index) => `a${index}`).join(', ');
  const result = arity === 0 ? "'called'" : params.map((_, index) => `a${index}`).join(" + '|' + ");
  const action =
    arity === 0
      ? `const act = def.action<[], void>('act', run => { run.set(phase, ${result}); });`
      : `const act = def.action<[${params.join(', ')}], void>('act', (run, ${values}) => { run.set(phase, ${result}); });`;
  const exposures = publicNames
    .map((name) => `    def.expose.action(${JSON.stringify(name)}, act);`)
    .join('\n');
  return `import { definePrototype } from '@proto.ui/core/authoring';

export default definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
  name: 'action-alias-property',
  setup(def) {
    const phase = def.state.define<string>('phase', { initialize: () => 'idle' });
    ${action}
${exposures}
    def.expose.state('phase', phase);
    return renderer => renderer.get(phase);
  },
});
`;
}

function parse(source) {
  return ts.createSourceFile('Created.ts', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
}

function collect(file, predicate) {
  const found = [];
  const visit = (node) => {
    if (predicate(node)) found.push(node);
    ts.forEachChild(node, visit);
  };
  visit(file);
  return found;
}

/** An action implementation guards its public owner before it runs. */
function hasOwnerGuard(fn) {
  return (
    collect(
      fn.body,
      (node) =>
        ts.isCallExpression(node) &&
        ts.isPropertyAccessExpression(node.expression) &&
        node.expression.name.text === 'active'
    ).length > 0
  );
}

/** `name(...args) { return <view>.handle.name(...args); }` */
function assertForwardingMember(method, name) {
  assert.equal(method.body?.statements.length, 1, `${name} must forward to the handle`);
  const statement = method.body.statements[0];
  assert.ok(ts.isReturnStatement(statement) && ts.isCallExpression(statement.expression));
  const { expression: callee, arguments: args } = statement.expression;
  assert.ok(ts.isPropertyAccessExpression(callee) && callee.name.text === name);
  assert.ok(ts.isPropertyAccessExpression(callee.expression));
  assert.equal(callee.expression.name.text, 'handle');
  assert.equal(method.parameters.length, 1);
  assert.ok(method.parameters[0].dotDotDotToken, `${name} must accept every argument`);
  assert.equal(args.length, 1);
  assert.ok(ts.isSpreadElement(args[0]), `${name} must forward every argument`);
}

async function settle(result) {
  if (result.status === 'queued') {
    assert.deepEqual(await result.completion, { status: 'committed' });
  } else {
    assert.deepEqual(result, { status: 'committed' });
  }
}

test('Web Component action aliases share one implementation and forward every argument', async (t) => {
  for (let arity = 0; arity <= 3; arity += 1) {
    for (let publicCount = 1; publicCount <= 4; publicCount += 1) {
      const publicNames = Array.from({ length: publicCount }, (_, index) =>
        index === 0 ? 'canonical' : `alias${index}`
      );
      const cwd = mkdtempSync(path.join(tmpdir(), 'proto-wc-action-alias-'));
      t.after(() => rmSync(cwd, { recursive: true, force: true }));
      writeFileSync(path.join(cwd, 'created.proto.ts'), authoredSource(arity, publicNames));
      writeFileSync(
        path.join(cwd, 'tsconfig.json'),
        JSON.stringify({ compilerOptions: { paths: { '@proto.ui/core/authoring': [authoring] } } })
      );
      const emitted = spawnSync(
        process.execPath,
        [
          cli,
          'compile',
          'created.proto.ts',
          '--target',
          'web-components',
          '--name',
          'Created',
          '--out',
          'Created.ts',
        ],
        { cwd, encoding: 'utf8' }
      );
      assert.equal(emitted.status, 0, emitted.stderr);
      const source = readFileSync(path.join(cwd, 'Created.ts'), 'utf8');
      // One implementation serves every public name; each element member forwards to it.
      const file = parse(source);
      const implementations = collect(
        file,
        (node) =>
          ts.isFunctionDeclaration(node) &&
          node.type?.getText().startsWith('ActionDispatch') &&
          hasOwnerGuard(node)
      );
      assert.equal(implementations.length, 1, `arity ${arity}, ${publicCount} public names`);
      const implementation = implementations[0].name.text;
      const handle = collect(
        file,
        (node) => ts.isPropertyAssignment(node) && node.name.getText() === 'handle'
      )[0];
      assert.ok(handle, 'the view carries its handle');
      for (const name of publicNames) {
        const entry = collect(
          handle,
          (node) => ts.isPropertyAssignment(node) && node.name.getText() === name
        )[0];
        assert.equal(entry?.initializer.getText(), implementation, `${name} names the action`);
        const member = collect(
          file,
          (node) => ts.isMethodDeclaration(node) && node.name.getText() === name
        )[0];
        assert.ok(member, `missing alias ${name}`);
        assertForwardingMember(member, name);
      }

      const { outputText } = ts.transpileModule(source, {
        compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
      });
      const window = new Window();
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
      const tag = `proto-action-alias-${arity}-${publicCount}`;
      window.customElements.define(tag, module.exports.Created);
      const element = window.document.createElement(tag);
      window.document.body.append(element);
      for (let index = 0; index < publicNames.length; index += 1) {
        const name = publicNames[index];
        assert.equal(typeof element[name], 'function', `missing public action ${name}`);
        const args = Array.from({ length: arity }, (_, argument) => `${name}-${argument}`);
        await settle(element[name](...args));
        assert.equal(element.phase, arity === 0 ? 'called' : args.join('|'));
      }
      element.remove();
      await new Promise((resolve) => queueMicrotask(resolve));
      window.happyDOM.close();
    }
  }
});
