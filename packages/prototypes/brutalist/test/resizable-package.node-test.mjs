import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import ts from 'typescript';

test('the packed compiler endpoint resolves the actual Resizable source and its style import', (t) => {
  const pkg = path.resolve(import.meta.dirname, '..');
  const root = path.resolve(pkg, '../../..');
  const temp = mkdtempSync(path.join(tmpdir(), 'brutalist-resizable-'));
  t.after(() => rmSync(temp, { recursive: true, force: true }));
  const stage = path.join(temp, 'node_modules/@proto.ui/prototypes-brutalist');
  mkdirSync(stage, { recursive: true });
  const [packed] = JSON.parse(
    execFileSync(
      process.execPath,
      [
        path.join(root, 'node_modules/npm/bin/npm-cli.js'),
        'pack',
        '--offline',
        '--ignore-scripts',
        '--json',
        '--pack-destination',
        temp,
      ],
      { cwd: pkg, encoding: 'utf8' }
    )
  );
  execFileSync('tar', [
    '-xzf',
    path.join(temp, packed.filename),
    '-C',
    stage,
    '--strip-components=1',
  ]);
  const specifier = '@proto.ui/prototypes-brutalist/resizable/proto';
  const source = 'src/resizable/resizable.proto.ts';
  const resolveEntry = (...conditions) =>
    fileURLToPath(
      execFileSync(
        process.execPath,
        [
          ...conditions,
          '--input-type=module',
          '-e',
          'console.log(import.meta.resolve(process.argv[1]))',
          specifier,
        ],
        { cwd: temp, encoding: 'utf8' }
      ).trim()
    );
  assert.equal(resolveEntry('--conditions=proto'), path.join(stage, source));
  assert.equal(resolveEntry(), path.join(stage, 'dist/resizable/resizable.proto.js'));
  for (const file of [source, 'src/style.ts'])
    assert.deepEqual(readFileSync(path.join(stage, file)), readFileSync(path.join(pkg, file)));
  const { config } = ts.readConfigFile(path.join(root, 'tsconfig.json'), ts.sys.readFile);
  const { options } = ts.parseJsonConfigFileContent(config, ts.sys, root);
  const entry = ts.resolveModuleName(specifier, path.join(root, 'consumer.ts'), options, ts.sys);
  assert.equal(entry.resolvedModule?.resolvedFileName, path.join(pkg, source));
});
