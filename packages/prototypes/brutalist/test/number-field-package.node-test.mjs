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

test('the packed Brutalist NumberField exposes all six actual compiler sources', (t) => {
  const pkg = path.resolve(import.meta.dirname, '..');
  const root = path.resolve(pkg, '../../..');
  const temp = mkdtempSync(path.join(tmpdir(), 'brutalist-number-field-'));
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
  const extract = (...files) =>
    execFileSync('tar', [
      '-xzf',
      path.join(temp, packed.filename),
      '-C',
      stage,
      '--strip-components=1',
      ...files.map((file) => `package/${file}`),
    ]);
  extract('package.json');
  const specifier = '@proto.ui/prototypes-brutalist/number-field';
  const resolveEntry = (entry, ...conditions) =>
    fileURLToPath(
      execFileSync(
        process.execPath,
        [
          ...conditions,
          '--input-type=module',
          '-e',
          'console.log(import.meta.resolve(process.argv[1]))',
          entry,
        ],
        { cwd: temp, encoding: 'utf8' }
      ).trim()
    );
  // The runtime barrel keeps its existing typed API, including international
  // number formatting types. Compiler consumers use concrete authored parts.
  const legacy = path.join(stage, 'dist/number-field/index.js');
  assert.equal(resolveEntry(specifier), legacy);
  assert.equal(resolveEntry(specifier, '--conditions=proto'), legacy);
  const parts = ['Root', 'Label', 'Input', 'Control', 'Increment', 'Decrement'];
  const sourceFiles = parts.map((part) => `src/number-field/${part.toLowerCase()}.proto.ts`);
  const runtimeFiles = parts.map((part) => `dist/number-field/${part.toLowerCase()}.proto.js`);
  const typeFiles = parts.map((part) => `dist/number-field/${part.toLowerCase()}.proto.d.ts`);
  const supportFiles = ['src/number-field/step-visual.ts', 'src/style.ts'];
  const project = path.join(root, 'tsconfig.json');
  const { config } = ts.readConfigFile(project, ts.sys.readFile);
  const { options } = ts.parseJsonConfigFileContent(config, ts.sys, root);

  const entries = parts.map((part, index) => {
    const entry = `${specifier}/${part.toLowerCase()}/proto`;
    const source = resolveEntry(entry, '--conditions=proto');
    assert.equal(source, path.join(stage, sourceFiles[index]));
    assert.equal(resolveEntry(entry), path.join(stage, runtimeFiles[index]));
    const workspace = ts.resolveModuleName(entry, path.join(root, 'consumer.ts'), options, ts.sys);
    assert.equal(workspace.resolvedModule?.resolvedFileName, path.join(pkg, sourceFiles[index]));
    return source;
  });
  extract(
    ...sourceFiles,
    ...supportFiles,
    ...runtimeFiles,
    ...typeFiles,
    'dist/number-field/index.js'
  );
  for (const file of [...sourceFiles, ...supportFiles])
    assert.deepEqual(readFileSync(path.join(stage, file)), readFileSync(path.join(pkg, file)));

  // Use the actual packed source endpoints, not private paths or a test wrapper.
  const program = createProtoProgram({ rootNames: entries, project, currentDirectory: root });
  assert.deepEqual(analyzeProtoProgram(program).diagnostics, []);
  for (const [index, part] of parts.entries()) {
    const result = produceComponentIR(program, {
      fileName: entries[index],
      exportName: 'default',
      publicName: `BrutalistNumberField${part}`,
    });
    assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
    assert.deepEqual(result.diagnostics, []);
  }
});
