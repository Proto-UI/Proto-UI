import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const cli = fileURLToPath(new URL('../src/cli-entry.mjs', import.meta.url));
const badge = fileURLToPath(
  new URL('../../../internal/compiler/examples/readonly-badge.proto.ts.txt', import.meta.url)
);
const toggle = new URL(
  '../../../internal/compiler/examples/controlled-toggle.proto.ts.txt',
  import.meta.url
);
const authoring = fileURLToPath(new URL('../prelude/authoring.d.ts', import.meta.url));

test('Web Components protect the native constructor and allocate valid private names', (t) => {
  const cwd = mkdtempSync(path.join(tmpdir(), 'proto-wc-constructor-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  writeFileSync(
    path.join(cwd, 'tsconfig.json'),
    JSON.stringify({
      compilerOptions: { paths: { '@proto.ui/core/authoring': [authoring] } },
    })
  );
  const source = readFileSync(
    new URL('../../../internal/compiler/examples/controlled-toggle.proto.ts.txt', import.meta.url),
    'utf8'
  );
  const file = 'toggle.proto.ts';
  const compile = (target, authored) => {
    writeFileSync(path.join(cwd, file), authored);
    return spawnSync(process.execPath, [cli, 'compile', file, '--target', target], {
      cwd,
      encoding: 'utf8',
    });
  };
  const action = source.replace("expose.action('activate'", "expose.action('constructor'");
  const projection = source.replace("expose.state('active'", "expose.state('constructor'");
  const prop = source
    .replace('defaultActive:', 'constructor:')
    .replace('props.defaultActive', 'props.constructor');
  for (const authored of [action, projection, prop]) {
    const refused = compile('web-components', authored);
    assert.equal(refused.status, 2, refused.stderr);
    assert.match(refused.stderr, /\[host-name\].*cannot expose "constructor"/);
    assert.equal(refused.stdout, '');
  }
  for (const authored of [action, projection]) {
    const vue = compile('vue3', authored);
    assert.equal(vue.status, 0, vue.stderr);
  }

  const safe = compile(
    'web-components',
    source
      .replace("define<boolean>('localActive'", "define<boolean>('constructor'")
      .replace("expose.action('activate'", "expose.action('Constructor'")
  );
  assert.equal(safe.status, 0, safe.stderr);
  assert.match(safe.stdout, /Constructor\(\): ActionDispatch/);
  assert.doesNotMatch(safe.stdout, /#constructor\b/);
  const generated = path.join(cwd, 'generated.ts');
  writeFileSync(generated, safe.stdout);
  const nativeSources = fileURLToPath(new URL('../src/*', import.meta.url));
  const diagnostics = ts.getPreEmitDiagnostics(
    ts.createProgram([generated], {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.ESNext,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
      strict: true,
      noEmit: true,
      allowImportingTsExtensions: true,
      types: [],
      paths: { '@proto.ui/compiler/*': [nativeSources] },
    })
  );
  assert.deepEqual(
    diagnostics.map((diagnostic) => ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n')),
    []
  );
});

test('compile emits the selected disk source and preserves published output on unavailable paths', (t) => {
  const cwd = mkdtempSync(path.join(tmpdir(), 'proto-source-cli-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const output = path.join(cwd, 'component.ts');
  const compile = (...args) =>
    spawnSync(process.execPath, [cli, 'compile', badge, ...args], { cwd, encoding: 'utf8' });
  const selected = ['--export', 'default', '--name', 'TransportBadge'];

  const printed = compile('--target', 'react', ...selected);
  assert.equal(printed.status, 0, printed.stderr);
  assert.equal(printed.stderr, '');
  const module = ts.createSourceFile(output, printed.stdout, ts.ScriptTarget.ESNext, true);
  const publicNames = module.statements
    .filter(ts.isExportDeclaration)
    .flatMap(({ exportClause }) =>
      exportClause && ts.isNamedExports(exportClause)
        ? exportClause.elements.map((item) => item.name.text)
        : []
    );
  assert.ok(publicNames.includes('TransportBadge'));

  writeFileSync(output, 'previous generation\n');
  const written = compile('--target', 'react', ...selected, '--out', output);
  assert.equal(written.status, 0, written.stderr);
  assert.equal(written.stdout, '');
  assert.equal(readFileSync(output, 'utf8'), printed.stdout);

  // Every target prints the same source in its own host's terms.
  const hosts = {
    vue2: /Vue\.extend\(/,
    vue3: /defineComponent\(/,
    'web-components': /class TransportBadge extends HTMLElement/,
  };
  for (const [target, native] of Object.entries(hosts)) {
    const other = compile('--target', target, ...selected);
    assert.equal(other.status, 0, other.stderr);
    assert.equal(other.stderr, '');
    assert.match(other.stdout, native);
    assert.equal(readFileSync(output, 'utf8'), printed.stdout);
  }

  // Equal declaration bytes at a different resolved module do not grant authoring authority.
  copyFileSync(authoring, path.join(cwd, 'alternate.d.ts'));
  const callerProject = 'tsconfig.json';
  for (const pattern of ['@proto.ui/core/authoring', '@proto.ui/*']) {
    writeFileSync(
      path.join(cwd, callerProject),
      JSON.stringify({
        compilerOptions: { paths: { [pattern]: ['./alternate.d.ts'] } },
      })
    );
    const unavailable = compile('--target', 'react', '--project', callerProject, '--out', output);
    assert.equal(unavailable.status, 2, unavailable.stderr);
    assert.match(unavailable.stderr, /compiler-missing/);
    assert.match(unavailable.stderr, /producer\/authoring-origin/);
    assert.equal(unavailable.stdout, '');
    assert.equal(readFileSync(output, 'utf8'), printed.stdout);
  }

  // Automatic discovery starts at the Badge source even with a conflicting caller tsconfig.
  const nearest = compile('--target', 'react', ...selected);
  assert.equal(nearest.status, 0, nearest.stderr);
  assert.equal(nearest.stderr, '');
  assert.equal(nearest.stdout, printed.stdout);

  const directory = path.join(cwd, 'existing-directory');
  mkdirSync(directory);
  const before = readdirSync(cwd).sort();
  const rejectedWrite = compile('--target', 'react', '--out', directory);
  assert.equal(rejectedWrite.status, 1, rejectedWrite.stderr);
  assert.equal(rejectedWrite.stdout, '');
  assert.deepEqual(readdirSync(cwd).sort(), before);
  assert.equal(readFileSync(output, 'utf8'), printed.stdout);
});

test('Web Components refuse to expose authored actions and projections as native lifecycle callbacks', (t) => {
  const cwd = mkdtempSync(path.join(tmpdir(), 'proto-wc-callbacks-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  writeFileSync(
    path.join(cwd, 'tsconfig.json'),
    JSON.stringify({
      compilerOptions: { paths: { '@proto.ui/core/authoring': [authoring] } },
    })
  );
  const file = 'toggle.proto.ts';
  const source = readFileSync(toggle, 'utf8');
  const compile = (target) =>
    spawnSync(process.execPath, [cli, 'compile', file, '--target', target], {
      cwd,
      encoding: 'utf8',
    });
  for (const [name, declaration, replacement] of [
    ['adoptedCallback', "expose.action('activate'", "expose.action('adoptedCallback'"],
    ['connectedCallback', "expose.action('activate'", "expose.action('connectedCallback'"],
    ['connectedMoveCallback', "expose.action('activate'", "expose.action('connectedMoveCallback'"],
    [
      'attributeChangedCallback',
      "expose.state('active'",
      "expose.state('attributeChangedCallback'",
    ],
  ]) {
    assert.ok(source.includes(declaration));
    writeFileSync(path.join(cwd, file), source.replace(declaration, replacement));
    const unavailable = compile('web-components');
    assert.equal(unavailable.status, 2, unavailable.stderr);
    assert.match(unavailable.stderr, /backend-missing/);
    assert.ok(unavailable.stderr.includes(`cannot expose ${JSON.stringify(name)}`));
    assert.equal(unavailable.stdout, '');
  }

  writeFileSync(
    path.join(cwd, file),
    source.replace("expose.action('activate'", "expose.action('adoptedCallback'")
  );
  const vue = compile('vue3');
  assert.equal(vue.status, 0, vue.stderr);
  assert.match(vue.stdout, /adoptedCallback\(/);
});

test('Web Components keep native globals visible with same-named public exports and helpers', (t) => {
  const cwd = mkdtempSync(path.join(tmpdir(), 'proto-wc-native-names-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  writeFileSync(
    path.join(cwd, 'tsconfig.json'),
    JSON.stringify({
      compilerOptions: { paths: { '@proto.ui/core/authoring': [authoring] } },
    })
  );
  const toggle = fileURLToPath(
    new URL('../../../internal/compiler/examples/controlled-toggle.proto.ts.txt', import.meta.url)
  );
  const compile = (entry, name) => {
    const output = path.join(cwd, `${name}.ts`);
    const emitted = spawnSync(
      process.execPath,
      [cli, 'compile', entry, '--target', 'web-components', '--name', name, '--out', output],
      { cwd, encoding: 'utf8' }
    );
    assert.equal(emitted.status, 0, emitted.stderr);
  };

  const names = [
    'HTMLElement',
    'document',
    'CustomEvent',
    'queueMicrotask',
    'AbortController',
    'OrdinaryToggle',
  ];
  for (const name of names) compile(toggle, name);

  const helper = path.join(cwd, 'helper.proto.ts');
  const source = readFileSync(badge, 'utf8');
  assert.match(source, /function badgeStyle\(/);
  writeFileSync(helper, source.replace(/\bbadgeStyle\b/g, 'document'));
  compile(helper, 'HelperBadge');
  names.push('HelperBadge');

  const consumer = path.join(cwd, 'consumer.ts');
  const bindings = names.map((_, index) => `Component${index}`);
  const imports = names.map(
    (name, index) => `import { ${name} as ${bindings[index]} } from './${name}';`
  );
  writeFileSync(
    consumer,
    [
      ...imports,
      `export const components: (typeof HTMLElement)[] = [${bindings.join(', ')}];`,
    ].join('\n')
  );
  const nativeSources = fileURLToPath(new URL('../src/*', import.meta.url));
  const diagnostics = ts.getPreEmitDiagnostics(
    ts.createProgram([consumer], {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.ESNext,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
      strict: true,
      noEmit: true,
      allowImportingTsExtensions: true,
      types: [],
      paths: { '@proto.ui/compiler/*': [nativeSources] },
    })
  );
  assert.deepEqual(
    diagnostics.map((diagnostic) => ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n')),
    []
  );
});
