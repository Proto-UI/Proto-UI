import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { emitGpui } from '@proto.ui/compiler/targets/gpui';
import { latchedVersion, localCounter, orderedSignalLedger, settledLedger } from './fixtures/backend-programs.ts';

const options = { generator: process.env.PROTO_UI_GPUI_GENERATOR };
const generatorManifest = fileURLToPath(new URL('../targets/gpui/Cargo.toml', import.meta.url));
const support = fileURLToPath(new URL('../support/gpui', import.meta.url));
const revision = '62e5991dd0f0c8a3af8d5e7e9c4652490d468db8';

function scratch(t) {
  const dir = mkdtempSync(join(tmpdir(), 'gpui-segments-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function mixedLedger() {
  const ledger = orderedSignalLedger();
  const apply = ledger.behaviors.find((fn) => fn.binding.id === 'apply');
  const { source } = ledger;
  ledger.actions.push({ name: 'mixed', fn: 'mixed' });
  ledger.behaviors.push({ ...apply, binding: { ...apply.binding, id: 'mixed', name: 'mixed' }, blocks: [{
    id: apply.entry, params: [], instructions: [
      { kind: 'emit', target: 'changed', value: { kind: 'text', value: 'first' }, source },
      { kind: 'invoke', fn: 'apply', args: [], source },
      { kind: 'invoke', fn: 'silent', args: [], source },
    ], end: { kind: 'return', source },
  }] });
  return ledger;
}

test('the versioned GPUI input carries independent forms, facts and reentry for linked bodies', async (t) => {
  const dir = scratch(t);
  const capture = join(dir, 'capture');
  writeFileSync(capture, '#!/usr/bin/env node\nprocess.stdin.pipe(process.stdout);\n', { mode: 0o755 });
  const root = mixedLedger();
  const { version, types, externs, keys, components, ...child } = localCounter();
  child.id = '__proto__';
  root.components.push(child);
  root.view.children.push({ kind: 'child', component: child.id, key: 'currentValue', props: [], source: root.source });
  const wire = JSON.parse(await emitGpui(root, { generator: capture }));
  assert.equal(wire.wireVersion, 1);
  assert.equal(wire.ir.version, version);
  const ledger = wire.bodies[root.id];
  assert.deepEqual(ledger.segments.apply.segment.staged, ['value', 'count']);
  assert.equal(ledger.segments.mixed.kind, 'blocked');
  assert.equal(ledger.segments.ordered.kind, 'ordered-effects');
  assert.deepEqual(ledger.behaviors.currentValue.inline, { kind: 'state', id: 'value' });
  assert.ok(ledger.behaviors.apply.structured.statements.length);
  assert.deepEqual(ledger.facts.behaviors.mixed.calls, ['apply', 'silent']);
  assert.ok(ledger.facts.behaviors.mixed.reads.includes('count'));
  assert.ok(ledger.facts.written.includes('shadow'));
  assert.deepEqual(new Set(ledger.facts.emitted), new Set(['changed', 'audit']));
  assert.ok(ledger.reentry.mayReenter.includes('apply'));
  assert.ok(!ledger.reentry.mayReenter.includes('silent'));
  assert.equal(ledger.reentry.needsQueue, true);
  assert.deepEqual(wire.bodies[child.id].reentry, { mayReenter: [], needsQueue: false });

  function generate(input) {
    return spawnSync(options.generator ?? 'cargo', options.generator ? [] : ['run', '--quiet', '--locked', '--manifest-path', generatorManifest], {
      encoding: 'utf8', input: JSON.stringify(input),
    });
  }
  const rejected = generate({ ...wire, wireVersion: 2 });
  assert.equal(rejected.status, 1);
  assert.match(rejected.stderr, /unsupported GPUI wire version 2/);
  assert.equal(rejected.stdout, '');
  delete wire.bodies[child.id];
  assert.match(generate(wire).stderr, /missing lowering for "__proto__"/);
});

test('resolved actions print native writes and only the queue their body needs', async () => {
  const direct = await emitGpui(localCounter(), options);
  assert.match(direct, /self\.field_0 = /);
  assert.match(direct, /cx\.notify\(\)/);
  assert.doesNotMatch(direct, /PendingWrite|PublicationQueue|__pui_submit|__pui_f\d+_b\d+|SegmentFailure/);
  const failure = await emitGpui(latchedVersion(), options);
  assert.match(failure, /ActionOutcome::Failed\(/);
  assert.doesNotMatch(failure, /PublicationQueue|PendingWrite|__pui_submit/);
  const ledger = await emitGpui(settledLedger(), options);
  assert.match(ledger, /PublicationQueue/);
  assert.match(ledger, /cx\.emit\(signal\)/);
  assert.doesNotMatch(ledger, /PendingWrite|signals\.push|__pui_f\d+_b\d+/);
  const fallback = await emitGpui(mixedLedger(), options);
  assert.match(fallback, /PendingWrite/);
  assert.match(fallback, /signals\.push/);
});

test('a generated Rust consumer replays the shared ledger trace and mixed action calls', async (t) => {
  const dir = scratch(t);
  mkdirSync(join(dir, 'src'));
  mkdirSync(join(dir, 'tests'));
  writeFileSync(join(dir, 'Cargo.toml'), `[package]
name = "gpui-segment-consumer"
version = "0.1.0"
edition = "2021"
[dependencies]
gpui = { version = "0.2.2", git = "https://github.com/zed-industries/zed", rev = "${revision}", default-features = false, features = ["test-support"] }
proto-ui-gpui-support = { path = ${JSON.stringify(support)} }
[dev-dependencies]
serde_json = "1"
`);
  copyFileSync(new URL('../../../native/gpui/Cargo.lock', import.meta.url), join(dir, 'Cargo.lock'));
  copyFileSync(new URL('./fixtures/ledger-trace.json', import.meta.url), join(dir, 'tests/ledger-trace.json'));
  copyFileSync(new URL('../targets/gpui/tests/consumer/segments.rs', import.meta.url), join(dir, 'tests/segments.rs'));
  const counter = localCounter();
  const increment = counter.behaviors.find((fn) => fn.binding.id === 'increment');
  const first = increment.blocks[0].instructions[0];
  counter.actions.push({ name: 'restore', fn: 'restore' });
  counter.behaviors.push({ ...increment, binding: { ...increment.binding, id: 'restore', name: 'restore' },
    blocks: [{ ...increment.blocks[0], instructions: [
      { kind: 'let', binding: { ...counter.fields[0].binding, id: 'before' }, value: { kind: 'state', id: 'count' }, source: counter.source },
      first, { ...first, value: { kind: 'local', id: 'before' } },
    ] }],
  });
  const modules = { counter, version: latchedVersion(), ledger: mixedLedger() };
  // Public argument names must not capture the generated dispatch closure's parameters.
  modules.version.behaviors.find((fn) => fn.binding.id === 'verify').params[0].name = 'cx';
  modules.ledger.behaviors.find((fn) => fn.binding.id === 'rename').params[0].name = 'view';
  for (const [name, ir] of Object.entries(modules)) writeFileSync(join(dir, `src/${name}.rs`), await emitGpui(ir, options));
  writeFileSync(join(dir, 'src/lib.rs'), Object.keys(modules).map((name) => `pub mod ${name};\n`).join(''));
  const result = spawnSync('cargo', ['test', '--test', 'segments'], { cwd: dir, encoding: 'utf8' });
  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stderr + result.stdout);
  assert.match(result.stdout, /test result: ok\. 4 passed; 0 failed; 0 ignored/);
  t.diagnostic(result.stdout.trim());
});
