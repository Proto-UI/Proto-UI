import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import ts from 'typescript';
import { analyzeProtoProgram, createProtoProgram } from '../../../compiler/src/frontend.ts';
import { produceComponentIR } from '../../../compiler/src/producer.ts';

test('the packed Brutalist Tree barrel exposes all four actual compiler sources', (t) => {
  const pkg = path.resolve(import.meta.dirname, '..');
  const root = path.resolve(pkg, '../../..');
  const temp = mkdtempSync(path.join(tmpdir(), 'brutalist-tree-'));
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
  const sources = [
    'src/tree/index.ts',
    'src/tree/root.proto.ts',
    'src/tree/item.proto.ts',
    'src/tree/group.proto.ts',
    'src/tree/toggle.proto.ts',
    'src/tree/arrow.ts',
    'src/tree/types.ts',
    'src/style.ts',
  ];
  // Extract only the source condition's package closure, never the full
  // distribution or unrelated packages. The actual tar is produced by npm.
  execFileSync('tar', [
    '-xzf',
    path.join(temp, packed.filename),
    '-C',
    stage,
    '--strip-components=1',
    'package/package.json',
    ...sources.map((file) => `package/${file}`),
  ]);
  const specifier = '@proto.ui/prototypes-brutalist/tree';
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
  const source = resolveEntry('--conditions=proto');
  assert.equal(source, path.join(stage, 'src/tree/index.ts'));
  assert.equal(resolveEntry(), path.join(stage, 'dist/tree/index.js'));
  for (const file of sources)
    assert.deepEqual(readFileSync(path.join(stage, file)), readFileSync(path.join(pkg, file)));

  const project = path.join(root, 'tsconfig.json');
  const { config } = ts.readConfigFile(project, ts.sys.readFile);
  const { options } = ts.parseJsonConfigFileContent(config, ts.sys, root);
  const workspace = ts.resolveModuleName(
    specifier,
    path.join(root, 'consumer.ts'),
    options,
    ts.sys
  );
  assert.equal(workspace.resolvedModule?.resolvedFileName, path.join(pkg, 'src/tree/index.ts'));

  // Compile the actual extracted package barrel. Its dependency imports use
  // the authorized checkout's normal Base/Core paths; no network installation
  // and no private direct imports may substitute for the package's source.
  const program = createProtoProgram({ rootNames: [source], project, currentDirectory: root });
  assert.deepEqual(analyzeProtoProgram(program).diagnostics, []);
  for (const [part, exportName] of [
    ['Root', 'treeRoot'],
    ['Item', 'treeItem'],
    ['Group', 'treeGroup'],
    ['Toggle', 'treeToggle'],
  ]) {
    const result = produceComponentIR(program, {
      fileName: source,
      exportName,
      publicName: `BrutalistTree${part}`,
    });
    assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
    assert.deepEqual(result.diagnostics, []);
  }
});
