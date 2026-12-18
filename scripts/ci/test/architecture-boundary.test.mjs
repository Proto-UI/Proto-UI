import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { checkBoundary } from '../architecture-boundary.mjs';

const emit = 'packages/compiler/src/emit/module.ts';
const target = 'packages/compiler/src/targets/host.ts';
function fixture(t, code) {
  const root = mkdtempSync(join(tmpdir(), 'proto-boundary-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const write = (file, text) => {
    mkdirSync(join(root, file, '..'), { recursive: true });
    writeFileSync(join(root, file), text);
  };
  write('packages/prototypes/shadcn/package.json', '{}');
  write('packages/prototypes/shadcn/src/index.ts', '');
  write('packages/prototypes/lucide/package.json', '{}');
  write('packages/prototypes/lucide/src/index.ts', '');
  write(emit, code);
  write(target, '');
  return {
    write,
    blocked(entries = []) {
      write('internal/compiler/boundary-allowlist.json', JSON.stringify(entries));
      return checkBoundary(root, '2026-12-15').filter((f) => !f.allowlistedBy);
    },
  };
}

test('the emit boundary follows local bindings and checks target exports at the literal', (t) => {
  const { write, blocked } = fixture(
    t,
    `
    const hidden = (x) => x === 'vue2';
    function rule(x) { return (
      'vue3' as const) !== x; }
    const callback = rule;
    export const choose = (ids) => ids.filter(callback);
    function pick(family) { switch (family) { case 'shadcn': return 1; } }
    export { pick as selected };
    const sample = "x === 'react'";
    export const inert = (hidden) => hidden(sample);
  `
  );
  write(
    target,
    `
    function internal(name) { return name === 'react'; }
    export function host(name) { return name ===
      'lucide'; }
    export function other(name) { switch (name) { case 'flutter': return 1; } }
  `
  );
  write(
    'packages/compiler/src/targets/validation/internal.ts',
    "export const ok = x => x === 'react'"
  );
  assert.deepEqual(
    blocked().map(({ path, line, rule, pattern }) => [path, line, rule, pattern]),
    [
      [emit, 4, 'target-name-equality', 'vue3'],
      [emit, 7, 'component-library-switch', 'shadcn'],
      [target, 4, 'component-library-equality', 'lucide'],
      [target, 5, 'target-name-switch', 'flutter'],
    ]
  );
});

test('a temporary exception needs an owner and a removal issue and lasts at most 60 UTC days', (t) => {
  const { blocked } = fixture(t, "export function select(t) { return t === 'vue3'; }");
  const entry = {
    path: emit,
    pattern: 'vue3',
    reason: 'replace direct selection',
    owner: 'maintainer',
    removal: '#2603',
    expires: '2027-02-13',
  };
  assert.deepEqual(blocked([entry]), []);
  assert.deepEqual(blocked([{ ...entry, expires: '2026-12-15' }]), []);
  for (const [patch, rule] of [
    [{ expires: '2026-12-14' }, 'allowlist-expired'],
    [{ expires: '2027-02-14' }, 'allowlist-too-long'],
    [{ expires: '2027-02-29' }, 'allowlist-malformed'],
    [{ expires: '2026-13-01' }, 'allowlist-malformed'],
    [{ removal: undefined }, 'allowlist-malformed'],
    [{ removal: 'later' }, 'allowlist-malformed'],
    [{ owner: ' ' }, 'allowlist-malformed'],
    [{ reason: '' }, 'allowlist-malformed'],
    [{ extra: true }, 'allowlist-unknown-field'],
    [{ path: 'unknown.ts' }, 'allowlist-unknown-path'],
    [{ pattern: 'react' }, 'allowlist-unused'],
  ]) {
    assert.deepEqual(
      blocked([{ ...entry, ...patch }]).map((f) => f.rule),
      [rule, 'target-name-equality'],
      JSON.stringify(patch)
    );
  }
});

const hidden = 'packages/compiler/src/.internal/.helper.ts';
const exception = {
  path: hidden,
  pattern: 'value = input as never',
  reason: 'temporary fixture exception',
  owner: 'maintainer',
  removal: '#2519',
  expires: '2027-02-13',
};

test('assertions cover hidden and private sources without widening the name boundary', (t) => {
  const { write, blocked } = fixture(t, '');
  write(emit, "export function pick(name) { return name === 'vue3'; }");
  write(target, "function local(name) { return name === 'shadcn' && (name as any); }");
  write(hidden, 'const x = <never>input;');
  write(
    'packages/compiler/src/targets/validation/view.tsx',
    'const v = <View ok={x as unknown} />;'
  );
  assert.deepEqual(
    blocked().map(({ path, line, rule }) => [path, line, rule]),
    [
      [hidden, 1, 'unsafe-assertion'],
      [emit, 1, 'target-name-equality'],
      [target, 1, 'unsafe-assertion'],
      ['packages/compiler/src/targets/validation/view.tsx', 1, 'unsafe-assertion'],
    ]
  );
});

test('both assertion syntaxes and transparent wrappers are checked without false positives', (t) => {
  const { write, blocked } = fixture(t, '');
  const bad = [
    'x as any',
    '<unknown[]>x',
    'x as readonly (string | never)[]',
    'x as string & unknown',
    'x as [string, any?]',
    'x as [head: string, ...rest: never[]]',
    'x as [...unknown[]]',
    '`text ${x as any}`',
    '(x as unknown) as Checked',
  ];
  write(hidden, bad.map((expr) => `${expr};`).join('\n'));
  write('packages/compiler/src/view.tsx', 'const view = <View label="as any" />;');
  write(
    emit,
    `import { input as x } from './input';
     export { x as sample };
     const input: unknown = x; // x as never
     const values = [x] as const;
     const literal = "x as any";
     const regex = /as unknown/;
     const checked = x as Checked;
     const data = x as { value: never };
     const result = x as Promise<unknown>;`
  );
  assert.deepEqual(
    blocked().map(({ path, line, rule }) => [path, line, rule]),
    bad.map((_, i) => [hidden, i + 1, 'unsafe-assertion'])
  );
});

test('an exception matches only a single exact assertion in its file', (t) => {
  const { write, blocked } = fixture(t, '');
  write(hidden, 'const value = input as never, other = input as never;');
  write(emit, 'const value = input as never;');
  assert.deepEqual(
    blocked([exception]).map(({ path, pattern }) => [path, pattern]),
    [
      [hidden, 'other = input as never'],
      [emit, exception.pattern],
    ]
  );
  write(emit, '');
  write(hidden, '{ const value = input as never; } { const value = input as never; }');
  const findings = blocked([exception]);
  assert.match(findings[0].text, /ambiguous assertion context/);
  assert.equal(findings.filter((f) => f.rule === 'unsafe-assertion').length, 2);
});

test('module TypeScript syntax is scanned and parse errors fail closed', (t) => {
  const { write, blocked } = fixture(t, '');
  const cts = 'packages/compiler/src/legacy.cts';
  const mts = 'packages/compiler/src/module.mts';
  write(cts, 'const x = input as any;');
  write(mts, 'const broken = ;');
  assert.deepEqual(
    blocked().map(({ path, rule }) => [path, rule]),
    [
      [cts, 'unsafe-assertion'],
      [mts, 'source-malformed'],
    ]
  );
});
