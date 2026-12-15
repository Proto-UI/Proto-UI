import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { checkBoundary } from '../architecture-boundary.mjs';

const emit = 'packages/compiler/src/emit/module.ts';
const target = 'packages/compiler/src/targets/host.ts';
const hidden = 'packages/compiler/src/.internal/.helper.ts';
const allowlist = 'internal/compiler/boundary-allowlist.json';
const exception = {
  path: hidden,
  pattern: 'value = input as never',
  reason: '等待输入校验迁移',
  owner: 'maintainer',
  removal: '#2519',
  expires: '2027-02-13',
};

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'proto-boundary-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const write = (path, text) => {
    mkdirSync(join(root, path, '..'), { recursive: true });
    writeFileSync(join(root, path), text);
  };
  write('packages/prototypes/shadcn/package.json', '{}');
  write('packages/prototypes/shadcn/src/index.ts', '');
  write(
    'packages/compiler/src/index.ts',
    "const status = { targets: Object.freeze({ react: 'partial' }) };"
  );
  write(emit, '');
  write(target, '');
  return {
    write,
    blocked(entries = []) {
      if (entries !== null) write(allowlist, JSON.stringify(entries));
      return checkBoundary(root, '2026-12-15').filter((f) => !f.allowlistedBy);
    },
  };
}

test('名称分派只检查公开边界，断言检查也覆盖未导出函数和隐藏源码', (t) => {
  const { write, blocked } = fixture(t);
  write(emit, "export function pick(name) { return name === 'react'; }");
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

test('检查两种断言语法、透明包装及模板插值，保留正常收窄和类型边界', (t) => {
  const { write, blocked } = fixture(t);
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

test('一条例外只允许同一路径下的一处精确断言，不能授权同一行的第二处', (t) => {
  const { write, blocked } = fixture(t);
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

test('名称和断言共用例外校验，按 UTC 日期最多 60 天，过期或失配即失败', (t) => {
  const { write, blocked } = fixture(t);
  write(hidden, 'const value = input as never;');
  write(emit, "export function select(t) { return t === 'react'; }");
  const name = { ...exception, path: emit, pattern: 'react' };
  assert.deepEqual(blocked([name, exception]), []);
  assert.deepEqual(blocked([name, { ...exception, expires: '2026-12-15' }]), []);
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
    [{ pattern: 'input as never' }, 'allowlist-unused'],
  ]) {
    assert.deepEqual(
      blocked([name, { ...exception, ...patch }]).map((f) => f.rule),
      [rule, 'unsafe-assertion'],
      JSON.stringify(patch)
    );
  }
  write(hidden, 'const value: unknown = input;');
  assert.deepEqual(blocked([name, exception]).map((f) => f.rule), ['allowlist-unused']);
});

test('重复身份、重复字段、缺失或损坏的清单和无法解析的源码都阻断检查', (t) => {
  const { write, blocked } = fixture(t);
  assert.equal(blocked(null)[0].rule, 'allowlist-missing');
  write(hidden, 'const value = input as never;');
  assert.match(
    blocked([exception, { ...exception, reason: '另一个理由' }])[0].text,
    /duplicate exception/
  );
  write(allowlist, JSON.stringify([exception]).replace('{', '{"owner":"other",'));
  assert.match(blocked(null)[0].text, /duplicate entry field/);
  write(allowlist, '[');
  assert.equal(blocked(null)[0].rule, 'allowlist-malformed');
  write(hidden, 'const broken = ;');
  assert.deepEqual(blocked().map((f) => f.rule), ['source-malformed']);
});
