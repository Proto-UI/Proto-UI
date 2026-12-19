// The native GPUI cohort is printed from the Rust syntax tree alone, and what it prints is
// already rustfmt output. The cargo suites (gpui-target, gpui-segments) run the same programs.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { readBaseline } from './golden/archive.mjs';
import { resolveRustTools } from './fixtures/rust-tools.mjs';

test('programs with compiled GPUI consumers print without CodeWriter', async (t) => {
  const writer = new URL('../src/emit/code-writer.ts', import.meta.url).href;
  const trap = (name, body) =>
    'data:text/javascript,' +
    encodeURIComponent(
      `export let calls = 0;\n${body.replace('TRAP', `calls++; throw new Error('unexpected ${name}');`)}`
    );
  const shims = new Map([
    [
      writer,
      trap(
        'CodeWriter',
        `export * from ${JSON.stringify(`${writer}?real`)};\nexport class CodeWriter { constructor() { TRAP } }`
      ),
    ],
  ]);
  const hooks = registerHooks({
    resolve(specifier, context, nextResolve) {
      const result = nextResolve(specifier, context);
      const shim = shims.get(result.url);
      if (shim && ![...shims.values()].includes(context.parentURL)) {
        return { url: shim, shortCircuit: true };
      }
      if (result.url === `${writer}?real`) return { ...result, url: writer, shortCircuit: true };
      return result;
    },
  });
  t.after(() => hooks.deregister());
  const { emitGpui } = await import('@proto.ui/compiler/targets/gpui');
  const { latchedVersion, localCounter, mixedLedger, readonlyBadge } =
    await import('./fixtures/gpui-v6-programs.ts');
  const { contextReader, lifecycleCounter, nativeTaskCounter } =
    await import('./fixtures/backend-programs.ts');
  const { authoredBadgeSource, authoredEqualsSource } =
    await import('./fixtures/authoring-source.mjs');
  const focused = readonlyBadge();
  focused.capabilities = [{ kind: 'focus', inputs: [], source: focused.source }];
  const equals = authoredEqualsSource();
  assert.equal(equals.status, 'produced', JSON.stringify(equals.diagnostics));
  // Buttons, press commits and disabled values.
  const { loadProgram } = await import('./golden/harness.mjs');
  const { MANIFEST } = await import('./golden/manifest.mjs');
  const buttons = [];
  for (const id of [
    'override/local-only-web/NativeLocal-d16d9049',
    'override/producer-fail-closed/Panel-08be8989',
    'override/producer-fail-closed/Panel-4351cbeb',
    'source/authoring-flutter-boundaries/boundaries.ControlledNumber',
    'source/authoring-flutter-boundaries/boundaries.ScopedEffects',
    'virtual/local-only-react/LocalCounter-106ce5ad',
    'virtual/middle-end/Panel-753c5a83',
    'virtual/producer/Panel-5d2ddeaa',
    'virtual/react-ast/Counter-f2dec403',
  ]) {
    const entry = MANIFEST.find((e) => e.id === id);
    buttons.push([entry.publicName, (await loadProgram(entry)).component]);
  }
  for (const [name, program] of [
    ...buttons,
    ['LocalCounter', localCounter()],
    ['LatchedVersion', latchedVersion()],
    ['DeliveryBadge', readonlyBadge()],
    ['DeliveryBadge', focused],
    ['AuthoringBadge', authoredBadgeSource().component],
    ['EqualsParity', equals.component],
    // Staged writes, signal effects, re-entry and element activation.
    ['Ledger', mixedLedger()],
    // Scoped mounts: a context reader, created/unmounted hooks, and owned async tasks.
    ['ContextReader', contextReader()],
    ['LifecycleCounter', lifecycleCounter()],
    ['NativeTaskCounter', nativeTaskCounter()],
  ]) {
    const rust = emitGpui(program);
    assert.ok(rust.startsWith('#[allow(\n'), `${name} did not print via rust-ast`);
    assert.ok(rust.includes(`pub struct ${name} {`), name);
  }
  // Task + unmounted hook lowers natively onto the orthogonal Rust AST backend.
  const taskWithUnmounted = structuredClone(nativeTaskCounter());
  taskWithUnmounted.unmounted = [taskWithUnmounted.actions[0].fn];
  const taskUnmountedRust = emitGpui(taskWithUnmounted);
  assert.ok(taskUnmountedRust.startsWith('#[allow(\n'));
  assert.ok(taskUnmountedRust.includes('view_epoch'));
  assert.ok(taskUnmountedRust.includes('cleanup_pending'));
});

test('every GPUI golden lowers natively and is rustfmt-stable', (t) => {
  const tools = resolveRustTools(
    t,
    ['rustfmt'],
    'cannot verify rustfmt stability of native GPUI goldens'
  );
  if (!tools) return;
  const goldens = [...readBaseline()].filter(([name]) => name.endsWith('/gpui.rs.golden'));
  // The native printer opens the module with a wrapped attribute; the old emitter cannot.
  const native = goldens.filter(([, text]) => text.startsWith('#[allow(\n'));
  const legacy = goldens.filter(([, text]) => !text.startsWith('#[allow(\n'));
  assert.ok(native.length > 0);
  assert.equal(
    legacy.length,
    0,
    `unexpected legacy GPUI goldens: ${legacy.map(([n]) => n).join(', ')}`
  );
  const dir = mkdtempSync(path.join(os.tmpdir(), 'gpui-native-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const check = (text, i) => {
    const file = path.join(dir, `m${i}.rs`);
    writeFileSync(file, text);
    return spawnSync(tools.rustfmt, ['--edition', '2021', '--check', file], { encoding: 'utf8' });
  };
  native.forEach(([name, text], i) => {
    const r = check(text, i);
    assert.equal(r.status, 0, `${name}\n${r.stdout}${r.stderr}`);
  });
  t.diagnostic(`${native.length} native GPUI goldens are rustfmt --check clean (0 legacy)`);
});
