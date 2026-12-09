import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { publicPackageSourceEntries } from '../../build/public-packages.mjs';

function packageFixture(t) {
  const directory = mkdtempSync(path.join(tmpdir(), 'proto-package-entries-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  for (const file of [
    'src/index.ts',
    'src/runtime.ts',
    'src/runtime.tsx',
    'src/types.ts',
    'src/nested/feature.tsx',
    'src/legacy.js',
  ]) {
    const full = path.join(directory, file);
    mkdirSync(path.dirname(full), { recursive: true });
    writeFileSync(full, 'export {};\n');
  }
  return (exports) => {
    const manifest = { name: '@proto.ui/entries-fixture', type: 'module', exports };
    const pkg = { name: manifest.name, dir: directory, manifest };
    return publicPackageSourceEntries(pkg)
      .map((entry) => path.relative(directory, entry).split(path.sep).join('/'))
      .sort();
  };
}

const expected = [
  'src/index.ts',
  'src/legacy.js',
  'src/nested/feature.tsx',
  'src/runtime.ts',
  'src/types.ts',
];

test('explicit export roots are collected through strings, conditions and nested arrays', (t) => {
  const entries = packageFixture(t);
  const trees = [
    {
      '.': './dist/index.js',
      './runtime': './dist/runtime.js',
      './types': './dist/types.d.ts',
      './feature': './dist/nested/feature.js',
      './legacy': './dist/legacy.js',
    },
    {
      '.': { types: './dist/index.d.ts', import: './dist/index.js' },
      './runtime': [{ import: './dist/runtime.js' }, { require: './dist/runtime.js' }],
      './types': { types: './dist/types.d.ts' },
      './feature': { import: './dist/nested/feature.js' },
      './legacy': { import: './dist/legacy.js' },
    },
    {
      '.': ['./dist/index.js', ['./dist/index.d.ts']],
      './runtime': { import: ['./dist/runtime.js'] },
      './types': [{ types: './dist/types.d.ts' }],
      './feature': './dist/nested/feature.js',
      './legacy': './dist/legacy.js',
    },
  ];
  for (const tree of trees) assert.deepEqual(entries(tree), expected);
});

test('wildcard, non-dist and unsupported targets do not add source roots', (t) => {
  const entries = packageFixture(t);
  assert.deepEqual(
    entries({
      '.': './dist/index.js',
      './wild': './dist/*.js',
      './source': './src/runtime.ts',
      './mjs': './dist/runtime.mjs',
      './cjs': './dist/runtime.cjs',
      './declaration': './dist/runtime.d.mts',
    }),
    ['src/index.ts']
  );
});

test('missing explicit sources and source-directory escapes fail closed', (t) => {
  const entries = packageFixture(t);
  assert.throws(
    () => entries({ '.': './dist/index.js', './absent': './dist/absent.js' }),
    /missing source for explicit export/
  );
  assert.throws(
    () => entries({ '.': './dist/index.js', './escape': './dist/../../escape.js' }),
    /export escapes its source directory/
  );
});
