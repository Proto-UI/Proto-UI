import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFile, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { emitQtQuick } from '../src/probes/qt-quick.ts';
import { authoredSource } from './fixtures/authoring-source.mjs';
import { resumedFailure, settledLedger } from './fixtures/backend-programs.ts';

const compiler = fileURLToPath(new URL('../', import.meta.url));
const trace = JSON.parse(
  await readFile(new URL('./fixtures/ledger-trace.json', import.meta.url), 'utf8')
);
const badge = () => authoredSource('readonly-badge.proto.ts.txt', 'TransportBadge').component;

test('the Qt Quick probe prints QML from resolved segments and refuses what it does not cover', () => {
  const ledger = emitQtQuick(settledLedger());
  // Inputs and projections are properties of the item; state is private to it.
  assert.match(ledger, /\nrequired property string allowed\n/);
  assert.match(ledger, /\nreadonly property string value: d\.value\n/);
  assert.match(ledger, /\nsignal changed\(value: string\)\n/);
  // A commit is its writes in order, then the signal.
  assert.match(ledger, /\nd\.value = value;\nd\.count = count;\nroot\.changed\(value\);\n/);
  // Each view value is a binding, so nothing decides what to update.
  assert.match(ledger, /\nText \{\ntext: d\.value\n\}/);
  // A stateless component needs no support at all.
  const printed = emitQtQuick(badge());
  assert.doesNotMatch(printed, /Actions|QtObject \{\nid: d\n\n\}/);
  assert.match(printed, /function badgeStyle\(tone: string\): list<string> \{\nif \(tone === "online"\) \{/);
  // One QML property cannot be both the owner's input and the actual value.
  assert.throws(
    () => emitQtQuick(authoredSource('controlled-toggle.proto.ts.txt', 'ControlledToggle').component),
    (error) => error.code === 'host-name' && /cannot expose "active"\. An input already has/.test(error.message)
  );
  // Every Item already has `state`.
  const ir = settledLedger();
  const renamed = { ...ir, projections: [{ ...ir.projections[0], name: 'state' }, ir.projections[1]] };
  assert.throws(
    () => emitQtQuick(renamed),
    (error) => error.code === 'host-name' && /cannot expose "state"\. Every Item already has/.test(error.message)
  );
  assert.throws(
    () => emitQtQuick(resumedFailure()),
    (error) => error.category === 'backend-missing' && /it declares a task/.test(error.message)
  );
});

test('the printed ledger passes qmllint and replays the shared ledger trace in a Qt Quick window', async (t) => {
  const python = process.env.PUI_QT_PYTHON;
  if (!python) {
    t.skip('Set PUI_QT_PYTHON to a Python with PySide6 to run this probe.');
    return;
  }
  const tool = (name) => path.join(path.dirname(python), name);
  const directory = await mkdtemp(path.join(tmpdir(), 'proto-probe-qt-quick-'));
  t.after(() => rm(directory, { force: true, recursive: true }));
  const run = (command, ...args) => {
    const result = spawnSync(command, args, { cwd: directory, encoding: 'utf8' });
    assert.equal(result.status, 0, `${command} ${args.join(' ')}\n${result.stdout}\n${result.stderr}`);
    return result;
  };
  await writeFile(path.join(directory, 'Ledger.qml'), emitQtQuick(settledLedger()));
  await writeFile(path.join(directory, 'TransportBadge.qml'), emitQtQuick(badge()));
  await writeFile(path.join(directory, 'ledger_trace.json'), JSON.stringify(trace));
  // QML runs the action queue every JavaScript host runs, compiled for Qt's engine.
  await build({
    stdin: {
      contents: 'export { dispatchAction, observeNativeAction } from "./src/support/actions.ts";',
      resolveDir: compiler,
      loader: 'ts',
    },
    bundle: true,
    format: 'esm',
    target: 'es2016',
    outfile: path.join(directory, 'actions.mjs'),
    logLevel: 'error',
  });

  // The host's formatter lays the files out, and its linter must have nothing to say.
  run(tool('pyside6-qmlformat'), '-i', 'Ledger.qml', 'TransportBadge.qml');
  const lint = run(tool('pyside6-qmllint'), 'Ledger.qml', 'TransportBadge.qml');
  assert.doesNotMatch(lint.stdout + lint.stderr, /Warning|Error/);
  const harness = path.join(directory, 'trace.py');
  await copyFile(new URL('./consumers/qt-quick/trace.py', import.meta.url), harness);
  const replay = run(python, harness, directory);
  assert.equal(replay.stderr, '');
  const observed = JSON.parse(await readFile(path.join(directory, 'ledger_seen.json'), 'utf8'));
  assert.deepEqual(observed.warnings, []);
  assert.deepEqual(observed.seen, trace.expected);
});
