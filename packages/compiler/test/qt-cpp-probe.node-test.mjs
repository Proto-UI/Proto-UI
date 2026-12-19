import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { emitQtCppProbe } from './consumers/qt-cpp/emit.ts';
import { contextReader, nativeTaskCounter, settledLedger } from './fixtures/backend-programs.ts';

const directory = fileURLToPath(new URL('./consumers/qt-cpp/', import.meta.url));
const ledgerTrace = JSON.parse(
  readFileSync(new URL('./fixtures/ledger-trace.json', import.meta.url), 'utf8')
);
const taskTrace = JSON.parse(
  readFileSync(new URL('./consumers/qt-cpp/task-trace.json', import.meta.url), 'utf8')
);

function delayedTaskCounter() {
  const ir = structuredClone(nativeTaskCounter());
  ir.id = 'qt-delayed-task-counter';
  ir.name = 'QtDelayedTaskCounter';
  const load = ir.behaviors.find((behavior) => behavior.binding.name === 'load');
  const suspend = load.body.find((statement) => statement.kind === 'await');
  suspend.args = [{ kind: 'lit', value: { kind: 'number', bits: '4034000000000000' } }];
  return ir;
}

test('the Qt C++ probe consumes checked commits and TaskPlan and refuses unsupported programs', () => {
  const ledger = emitQtCppProbe(settledLedger());
  assert.match(ledger, /#include "proto_support\.h"/);
  assert.match(ledger, /class Ledger : public QObject/);
  assert.match(ledger, /QPushButton/);
  assert.match(ledger, /state_\.f_value = next\.f_value;/);
  assert.match(ledger, /emit_signal_changed/);
  assert.match(ledger, /runtime_\.dispatch/);
  assert.match(ledger, /view_->setProperty\("tokens", QVariant::fromValue\(tokens\)\);/);

  const task = emitQtCppProbe(delayedTaskCounter());
  assert.match(task, /struct task_load_run/);
  assert.match(task, /QTimer::singleShot/);
  assert.match(task, /taskGroup_\.complete\(run->token\)/);
  assert.match(task, /runtime_\.dispatch/);

  assert.throws(
    () => emitQtCppProbe(contextReader()),
    (error) => error?.code === 'host-lowering' && /Context/.test(error.message)
  );
});

function runTrace(t, label, emitted, trace) {
  const work = mkdtempSync(path.join(tmpdir(), `proto-qt-cpp-${label}-`));
  t.after(() => rmSync(work, { recursive: true, force: true }));
  writeFileSync(path.join(work, 'generated_probe.h'), emitted);
  copyFileSync(path.join(directory, 'proto_support.h'), path.join(work, 'proto_support.h'));
  copyFileSync(path.join(directory, 'qt_harness.cpp'), path.join(work, 'qt_harness.cpp'));
  const tracePath = path.join(work, 'trace.json');
  writeFileSync(tracePath, JSON.stringify(trace));

  const flags = spawnSync('pkg-config', ['--cflags', '--libs', 'Qt6Widgets'], { encoding: 'utf8' });
  assert.equal(flags.status, 0, `${flags.stdout}\n${flags.stderr}`);
  const compile = spawnSync(
    'g++',
    [
      '-std=c++17',
      '-fPIC',
      '-O0',
      path.join(work, 'qt_harness.cpp'),
      '-I',
      work,
      '-o',
      path.join(work, 'qt_probe'),
      ...flags.stdout.trim().split(/\s+/),
    ],
    { encoding: 'utf8' }
  );
  assert.equal(compile.status, 0, `${compile.stdout}\n${compile.stderr}`);

  const replay = spawnSync(path.join(work, 'qt_probe'), [tracePath], {
    encoding: 'utf8',
    env: { ...process.env, QT_QPA_PLATFORM: 'offscreen' },
  });
  assert.equal(replay.status, 0, `${replay.stdout}\n${replay.stderr}`);
  const observed = JSON.parse(replay.stdout);
  assert.deepEqual(
    observed.warnings.filter(
      (warning) => warning !== 'This plugin does not support propagateSizeHints()'
    ),
    []
  );
  assert.deepEqual(observed.seen, trace.expected);
}

test(
  'the generated Qt C++ probe compiles with Qt6 and replays state, transaction and task traces',
  { skip: !process.env.PUI_QT_CXX },
  (t) => {
    runTrace(t, 'ledger', emitQtCppProbe(settledLedger()), ledgerTrace);
    runTrace(t, 'task', emitQtCppProbe(delayedTaskCounter()), taskTrace);
  }
);
