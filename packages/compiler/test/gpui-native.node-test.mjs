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

test('programs with compiled GPUI consumers print without the old emitter or CodeWriter', async (t) => {
  const legacy = new URL('../src/emit/gpui.ts', import.meta.url).href;
  const writer = new URL('../src/emit/code-writer.ts', import.meta.url).href;
  const target = new URL('../src/targets/gpui.ts', import.meta.url).href;
  let targetWired = false;
  const trap = (name, body) =>
    'data:text/javascript,' +
    encodeURIComponent(
      `export let calls = 0;\n${body.replace('TRAP', `calls++; throw new Error('unexpected ${name}');`)}`
    );
  const shims = new Map([
    [legacy, trap('legacy GPUI emission', 'export function emitGpuiModule() { TRAP }')],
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
        if (context.parentURL === target) targetWired = true;
        return { url: shim, shortCircuit: true };
      }
      if (result.url === `${writer}?real`) return { ...result, url: writer, shortCircuit: true };
      return result;
    },
  });
  t.after(() => hooks.deregister());
  const old = await import(legacy);
  const { emitGpui } = await import('@proto.ui/compiler/targets/gpui');
  assert.ok(targetWired, 'the guard intercepts the GPUI target import');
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
    assert.ok(emitGpui(program).includes(`pub struct ${name} {`), name);
    assert.equal(old.calls, 0, `${name} reached the old emitter`);
  }
  // Control: a program outside the cohort (task + unmounted hook) still takes the old emitter, so the trap is live.
  const taskWithUnmounted = structuredClone(nativeTaskCounter());
  taskWithUnmounted.unmounted = [taskWithUnmounted.actions[0].fn];
  assert.throws(() => emitGpui(taskWithUnmounted), /unexpected legacy GPUI emission/);
  assert.equal(old.calls, 1);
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
