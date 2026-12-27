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
const tick = () => new Promise((resolve) => queueMicrotask(resolve));

test('Web Components establish action-only fixed inputs on first connection', async (t) => {
  const cwd = mkdtempSync(path.join(tmpdir(), 'proto-wc-first-fixed-input-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  writeFileSync(
    path.join(cwd, 'tsconfig.json'),
    JSON.stringify({
      compilerOptions: { paths: { '@proto.ui/core/authoring': [authoring] } },
    })
  );
  writeFileSync(
    path.join(cwd, 'toggle.proto.ts'),
    `
    import { definePrototype } from '@proto.ui/core/authoring';
    export default definePrototype({ rootSurface: { resolution: { kind: 'declared', tag: 'button' }, layout: { kind: 'explicit', targets: { react: 'inline-block', vue3: 'inline-block', vue2: 'inline-block', 'web-components': 'inline-block', gpui: 'box', flutter: 'box' } } }, name: 'request-toggle', setup(def) {
      const props = def.props.define({
        active: { type: 'boolean', optional: true, controlMode: 'fixed-instance' },
      });
      const activeChange = def.expose.event<{ active: boolean }>('activeChange');
      const activate = def.action('activate', run => {
        const active = run.get(props.active);
        run.emit(activeChange, { active: active.kind === 'present' ? !active.value : true });
      });
      def.expose.action('activate', activate);
      def.event.on('press.commit', activate);
      return view => 'Toggle';
    } });
  `
  );
  const compiled = spawnSync(
    process.execPath,
    [
      cli,
      'compile',
      'toggle.proto.ts',
      '--target',
      'web-components',
      '--name',
      'Toggle',
      '--out',
      'Toggle.ts',
    ],
    { cwd, encoding: 'utf8' }
  );
  assert.equal(compiled.status, 0, compiled.stderr);
  const { outputText } = ts.transpileModule(readFileSync(path.join(cwd, 'Toggle.ts'), 'utf8'), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  });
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
    'AbortController',
    outputText
  )(
    require,
    module,
    module.exports,
    window.HTMLElement,
    window.document,
    window.CustomEvent,
    window.AbortController
  );
  window.customElements.define('proto-fixed-toggle', module.exports.Toggle);
  const toggle = window.document.createElement('proto-fixed-toggle');
  const requests = [];
  const reports = t.mock.method(console, 'error', () => {});
  toggle.addEventListener('activeChange', (event) => requests.push(event.detail.active));
  toggle.active = true;
  window.document.body.append(toggle);
  const button = toggle.querySelector('button');

  toggle.active = undefined;
  await tick();
  button.click();
  assert.deepEqual(requests, [false]);
  assert.equal(reports.mock.callCount(), 1);
  assert.equal(reports.mock.calls[0].arguments[0].name, 'HostValueError');

  toggle.remove();
  window.document.body.append(toggle);
  await tick();
  assert.equal(toggle.querySelector('button'), button);
  button.click();
  assert.deepEqual(requests, [false, false]);
  assert.equal(reports.mock.callCount(), 1);

  toggle.active = false;
  assert.equal(toggle.activate().status, 'committed');
  assert.deepEqual(requests, [false, false, true]);

  toggle.remove();
  await tick();
  toggle.active = undefined;
  window.document.body.append(toggle);
  assert.notEqual(toggle.querySelector('button'), button);
  assert.equal(toggle.activate().status, 'committed');
  assert.deepEqual(requests, [false, false, true, true]);
  assert.equal(reports.mock.callCount(), 1);

  toggle.active = true;
  assert.equal(toggle.activate().status, 'committed');
  assert.deepEqual(requests, [false, false, true, true, true]);
  assert.equal(reports.mock.callCount(), 2);
});
