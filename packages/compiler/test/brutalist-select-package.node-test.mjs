import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import ts from 'typescript';
import { analyzeProtoProgram, createProtoProgram } from '../src/frontend.ts';
import { produceComponentIR } from '../src/producer.ts';

test('packed Brutalist Select exposes the default family and its explicit Web retained entry', (t) => {
  const root = path.resolve(import.meta.dirname, '../../..');
  const pkg = path.join(root, 'packages/prototypes/brutalist');
  const temp = mkdtempSync(path.join(tmpdir(), 'brutalist-select-'));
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
    'src/select/content.proto.ts',
    'src/select/index.ts',
    'src/select/item.proto.ts',
    'src/select/root.proto.ts',
    'src/select/trigger.proto.ts',
    'src/select/types.ts',
    'src/select/value.proto.ts',
    'src/style.ts',
  ];
  execFileSync('tar', [
    '-xzf',
    path.join(temp, packed.filename),
    '-C',
    stage,
    '--strip-components=1',
    'package/package.json',
    ...sources.map((file) => `package/${file}`),
  ]);
  const specifier = '@proto.ui/prototypes-brutalist/select';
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
  assert.equal(source, path.join(stage, 'src/select/index.ts'));
  assert.equal(resolveEntry(), path.join(stage, 'dist/select/index.js'));
  for (const file of sources)
    assert.deepEqual(readFileSync(path.join(stage, file)), readFileSync(path.join(pkg, file)));
  const resolved = ts.resolveModuleName(
    specifier,
    path.join(temp, 'consumer.ts'),
    { moduleResolution: ts.ModuleResolutionKind.Bundler, customConditions: ['proto'] },
    ts.sys
  );
  assert.equal(path.normalize(resolved.resolvedModule?.resolvedFileName ?? ''), source);

  const project = path.join(root, 'tsconfig.json');
  const program = createProtoProgram({ rootNames: [source], project, currentDirectory: root });
  assert.deepEqual(analyzeProtoProgram(program).diagnostics, []);
  const parts = new Map();
  for (const exportName of [
    'selectRoot',
    'selectTrigger',
    'selectItem',
    'selectValue',
    'selectContent',
    'webRetainedSelectContent',
  ]) {
    const result = produceComponentIR(program, {
      fileName: source,
      exportName,
      publicName: 'Part',
    });
    assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
    assert.deepEqual(result.diagnostics, []);
    parts.set(exportName, result.component);
  }
  const policy = (entry) =>
    parts.get(entry).capabilities.find((cap) => cap.kind === 'presence')?.policies?.content;
  assert.equal(policy('selectContent'), undefined);
  assert.equal(policy('webRetainedSelectContent'), 'retain');
});
