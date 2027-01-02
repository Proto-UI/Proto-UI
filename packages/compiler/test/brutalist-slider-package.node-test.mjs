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

test('the packed Brutalist Slider barrel exposes all thirteen actual compiler sources', (t) => {
  const root = path.resolve(import.meta.dirname, '../../..');
  const pkg = path.resolve(root, 'packages/prototypes/brutalist');
  const temp = mkdtempSync(path.join(tmpdir(), 'brutalist-slider-'));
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
    'src/slider/index.ts',
    'src/slider/field-thumb.proto.ts',
    'src/slider/indicator.proto.ts',
    'src/slider/label.proto.ts',
    'src/slider/root.proto.ts',
    'src/slider/thumb.proto.ts',
    'src/slider/track.proto.ts',
    'src/slider/value.proto.ts',
    'src/slider/values-indicator.proto.ts',
    'src/slider/values-label.proto.ts',
    'src/slider/values-root.proto.ts',
    'src/slider/values-thumb.proto.ts',
    'src/slider/values-track.proto.ts',
    'src/slider/values-value.proto.ts',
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
  const specifier = '@proto.ui/prototypes-brutalist/slider';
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
  assert.equal(source, path.join(stage, 'src/slider/index.ts'));
  assert.equal(resolveEntry(), path.join(stage, 'dist/slider/index.js'));
  for (const file of sources)
    assert.deepEqual(readFileSync(path.join(stage, file)), readFileSync(path.join(pkg, file)));

  const packedResolution = ts.resolveModuleName(
    specifier,
    path.join(temp, 'consumer.ts'),
    { moduleResolution: ts.ModuleResolutionKind.Bundler, customConditions: ['proto'] },
    ts.sys
  );
  assert.equal(
    path.normalize(packedResolution.resolvedModule?.resolvedFileName ?? ''),
    path.join(stage, 'src/slider/index.ts')
  );

  const project = path.join(root, 'tsconfig.json');
  const { config } = ts.readConfigFile(project, ts.sys.readFile);
  const { options } = ts.parseJsonConfigFileContent(config, ts.sys, root);
  const workspace = ts.resolveModuleName(
    specifier,
    path.join(root, 'consumer.ts'),
    options,
    ts.sys
  );
  assert.equal(workspace.resolvedModule?.resolvedFileName, path.join(pkg, 'src/slider/index.ts'));

  // Compile the actual extracted package barrel. Its dependency imports use
  // the authorized checkout's normal Base/Core paths; no network installation
  // and no private direct imports may substitute for the package's source.
  const program = createProtoProgram({ rootNames: [source], project, currentDirectory: root });
  assert.deepEqual(analyzeProtoProgram(program).diagnostics, []);
  for (const [part, exportName] of [
    ['Root', 'sliderRoot'],
    ['Label', 'sliderLabel'],
    ['Track', 'sliderTrack'],
    ['Indicator', 'sliderIndicator'],
    ['Thumb', 'sliderThumb'],
    ['Value', 'sliderValue'],
    ['FieldThumb', 'sliderFieldThumb'],
    ['ValuesRoot', 'sliderValuesRoot'],
    ['ValuesTrack', 'sliderValuesTrack'],
    ['ValuesThumb', 'sliderValuesThumb'],
    ['ValuesIndicator', 'sliderValuesIndicator'],
    ['ValuesLabel', 'sliderValuesLabel'],
    ['ValuesValue', 'sliderValuesValue'],
  ]) {
    const result = produceComponentIR(program, {
      fileName: source,
      exportName,
      publicName: `BrutalistSlider${part}`,
    });
    assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
    assert.deepEqual(result.diagnostics, []);
  }
});
