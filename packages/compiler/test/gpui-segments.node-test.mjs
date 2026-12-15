import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { analyzeComponent } from '@proto.ui/compiler/middle';
import { walkStmts } from '@proto.ui/compiler/ir';
import { emitGpui } from '@proto.ui/compiler/targets/gpui';
import {
  latchedVersion,
  localCounter,
  mixedLedger,
  settledLedger,
} from './fixtures/gpui-v6-programs.ts';

const support = fileURLToPath(new URL('../support/gpui', import.meta.url));
const revision = '62e5991dd0f0c8a3af8d5e7e9c4652490d468db8';

function scratch(t) {
  const dir = mkdtempSync(join(tmpdir(), 'gpui-segments-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('middle-end resolves publication boundaries before linked GPUI bodies are printed', () => {
  const root = mixedLedger();
  const { version, types, externs, keys, components, ...child } = localCounter();
  child.id = '__proto__';
  root.components.push(child);
  root.view.children.push({
    kind: 'child',
    component: child.id,
    key: 'currentValue',
    props: [],
    source: root.source,
  });
  const lowered = analyzeComponent(root, 'gpui');
  assert.equal(lowered.ir.version, version);
  const ledger = lowered.bodies.get(root.id);
  assert.ok(ledger, 'root body analysis must be present');
  assert.ok(ledger.behaviors.get('mixed').reads.has('count'));
  assert.ok(ledger.writtenFields.has('shadow'));
  assert.deepEqual(ledger.emittedSignals, new Set(['changed', 'audit']));
  assert.equal(ledger.behaviors.get('mixed').execution.resolved, true);
  const commits = [];
  walkStmts(lowered.ir.behaviors.find((fn) => fn.binding.id === 'mixed').body, (stmt) => {
    if (stmt.kind === 'commit') commits.push(stmt);
  });
  assert.ok(commits.length > 0);
  assert.ok(commits.some((commit) => commit.effects.some((effect) => effect.kind === 'emit')));
  const rust = emitGpui(root);
  assert.match(rust, /pub struct Ledger/);
  assert.match(rust, /pub struct LocalCounter/);
});

test('resolved actions print native writes and only the queue their body needs', () => {
  const direct = emitGpui(localCounter());
  assert.match(direct, /self\.field_0 = /);
  assert.match(direct, /cx\.notify\(\)/);
  assert.doesNotMatch(direct, /PendingWrite|PublicationQueue|__pui_submit|SegmentFailure/);
  const failure = emitGpui(latchedVersion());
  assert.match(failure, /ActionOutcome::Failed\(/);
  assert.doesNotMatch(failure, /PublicationQueue|PendingWrite|__pui_submit/);
  const ledger = emitGpui(settledLedger());
  assert.match(ledger, /PublicationQueue/);
  assert.match(ledger, /cx\.emit\(LedgerSignal::changed\(/);
  const fallback = emitGpui(mixedLedger());
  assert.match(fallback, /PendingWrite/);
  assert.match(fallback, /cx\.emit\(LedgerSignal::changed\(/);
  assert.doesNotMatch(fallback, /signals\.push|let mut signals = Vec::new/);
});

test('a generated Rust consumer replays the shared ledger trace and mixed action calls', (t) => {
  const dir = scratch(t);
  mkdirSync(join(dir, 'src'));
  mkdirSync(join(dir, 'tests'));
  writeFileSync(
    join(dir, 'Cargo.toml'),
    `[package]
name = "gpui-segment-consumer"
version = "0.1.0"
edition = "2021"
[dependencies]
gpui = { version = "0.2.2", git = "https://github.com/zed-industries/zed", rev = "${revision}", default-features = false, features = ["test-support"] }
proto-ui-gpui-support = { path = ${JSON.stringify(support)} }
[dev-dependencies]
serde_json = "1"
`
  );
  copyFileSync(
    new URL('../../../native/gpui/Cargo.lock', import.meta.url),
    join(dir, 'Cargo.lock')
  );
  copyFileSync(
    new URL('./fixtures/ledger-trace.json', import.meta.url),
    join(dir, 'tests/ledger-trace.json')
  );
  copyFileSync(
    new URL('./fixtures/gpui-segments.rs', import.meta.url),
    join(dir, 'tests/segments.rs')
  );
  const counter = localCounter();
  const increment = counter.behaviors.find((fn) => fn.binding.id === 'increment');
  const first = increment.body[0];
  counter.actions.push({ name: 'restore', fn: 'restore' });
  counter.behaviors.push({
    ...increment,
    binding: { ...increment.binding, id: 'restore', name: 'restore' },
    body: [
      {
        kind: 'let',
        binding: { ...counter.fields[0].binding, id: 'before' },
        value: { kind: 'state', id: 'count' },
        source: counter.source,
      },
      first,
      { ...first, value: { kind: 'ref', id: 'before' } },
    ],
  });
  const modules = { counter, version: latchedVersion(), ledger: mixedLedger() };
  // Required fields retain their public names even when an imported unit variant
  // would capture a same-named constructor parameter. The Rust trace calls new by position.
  modules.ledger.props.find((p) => p.id === 'allowed').name = 'Queued';
  modules.ledger.props.find((p) => p.id === 'initial').name = 'Disposed';
  // Public argument names must not capture the generated dispatch closure's parameters.
  modules.version.behaviors.find((fn) => fn.binding.id === 'verify').params[0].name = 'cx';
  modules.ledger.behaviors.find((fn) => fn.binding.id === 'rename').params[0].name = 'view';
  for (const [name, ir] of Object.entries(modules))
    writeFileSync(join(dir, `src/${name}.rs`), emitGpui(ir));
  writeFileSync(
    join(dir, 'src/lib.rs'),
    Object.keys(modules)
      .map((name) => `pub mod ${name};\n`)
      .join('')
  );
  const result = spawnSync('cargo', ['test', '--test', 'segments'], { cwd: dir, encoding: 'utf8' });
  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stderr + result.stdout);
  assert.match(result.stdout, /test result: ok\. 4 passed; 0 failed; 0 ignored/);
  t.diagnostic(result.stdout.trim());
});
