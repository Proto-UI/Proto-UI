import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { gzipSync } from 'node:zlib';
import { build } from 'esbuild';
import ts from 'typescript';
import { createProtoProgram } from '@proto.ui/compiler/frontend';
import { produceComponentIR } from '@proto.ui/compiler/producer';
import { emitReact } from '@proto.ui/compiler/targets/react';

const require = createRequire(import.meta.url);
const compilerRoot = fileURLToPath(new URL('../', import.meta.url));
const badgeSource = fileURLToPath(
  new URL('../../../internal/compiler/examples/readonly-badge.proto.ts.txt', import.meta.url)
);
const toggleSource = fileURLToPath(
  new URL('../../../internal/compiler/examples/controlled-toggle.proto.ts.txt', import.meta.url)
);
const tabsSource = fileURLToPath(
  new URL(
    '../../../internal/compiler/examples/context-owned-async-tabs.proto.ts.txt',
    import.meta.url
  )
);
const contextOwnerSource = fileURLToPath(
  new URL('./fixtures/authoring-context/owner.proto.ts.txt', import.meta.url)
);

function parseSupportImports(sourceText) {
  const sf = ts.createSourceFile('generated.tsx', sourceText, ts.ScriptTarget.ESNext, true);
  const byModule = new Map();
  for (const stmt of sf.statements) {
    if (!ts.isImportDeclaration(stmt) || !ts.isStringLiteral(stmt.moduleSpecifier)) continue;
    const mod = stmt.moduleSpecifier.text;
    if (!mod.startsWith('@proto.ui/compiler/support/')) continue;
    const names = [];
    const bindings = stmt.importClause?.namedBindings;
    if (bindings && ts.isNamedImports(bindings)) {
      for (const el of bindings.elements) {
        names.push((el.propertyName ?? el.name).text);
      }
    }
    byModule.set(mod, names.sort());
  }
  return byModule;
}

function allImportedSupportSymbols(sourceText) {
  const all = new Set();
  for (const names of parseSupportImports(sourceText).values()) {
    for (const name of names) all.add(name);
  }
  return all;
}

function emptyComponentIR(name = 'EmptyBox') {
  const source = { file: 'empty.proto.ts', start: 0, end: 1 };
  return {
    version: 5,
    id: `empty:${name}`,
    name,
    source,
    types: [],
    keys: [],
    externs: [],
    components: [],
    props: [],
    consumes: [],
    provides: [],
    fields: [],
    signals: [],
    behaviors: [],
    tasks: [],
    created: [],
    projections: [],
    actions: [],
    view: { kind: 'element', tag: 'span', source, children: [] },
  };
}

function produce(fileName, publicName, exportName = 'default') {
  const program = createProtoProgram({ rootNames: [fileName] });
  const result = produceComponentIR(program, { fileName, exportName, publicName });
  assert.equal(result.status, 'produced', `Expected produced IR for ${fileName}`);
  return result.component;
}

async function bundleReactComponent(t, files, entryFile) {
  const dir = await mkdtemp(path.join(tmpdir(), 'proto-cap-closure-'));
  t.after(() => rm(dir, { force: true, recursive: true }));
  const link = async (name, target) => {
    const dest = path.join(dir, 'node_modules', name);
    await mkdir(path.dirname(dest), { recursive: true });
    await symlink(target, dest, 'dir');
  };
  await link('@proto.ui/compiler', compilerRoot);
  for (const pkg of ['react', 'react-dom']) {
    await link(pkg, path.dirname(require.resolve(`${pkg}/package.json`)));
  }
  for (const [rel, content] of Object.entries(files)) {
    const full = path.join(dir, rel);
    await mkdir(path.dirname(full), { recursive: true });
    await writeFile(full, content);
  }
  const result = await build({
    entryPoints: [path.join(dir, entryFile)],
    bundle: true,
    minify: true,
    format: 'esm',
    external: ['react', 'react-dom'],
    write: false,
    jsx: 'automatic',
  });
  const text = result.outputFiles[0].text;
  return {
    bytes: Buffer.byteLength(text, 'utf8'),
    gzipBytes: gzipSync(text).byteLength,
    text,
  };
}

test('empty component and dormant unreached behaviors pull zero compiler support modules', async (t) => {
  const emitted = emitReact(emptyComponentIR('EmptyBox'));
  assert.equal(parseSupportImports(emitted).size, 0);

  // Dormant unreached action/state behavior must not pull transaction/store support.
  const source = { file: 'dormant.proto.ts', start: 0, end: 1 };
  const withDormant = {
    ...emptyComponentIR('DormantBox'),
    behaviors: [
      {
        binding: { id: 'fn:dormant', name: 'dormant', type: 'unit', source },
        phase: 'pure',
        params: [],
        dependencies: [],
        entry: 'b0',
        blocks: [
          {
            id: 'b0',
            params: [],
            instructions: [],
            end: { kind: 'return', source },
          },
        ],
      },
    ],
  };
  const dormantEmitted = emitReact(withDormant);
  assert.equal(parseSupportImports(dormantEmitted).size, 0);
  assert.equal(dormantEmitted.includes('function dormant'), false);

  const generated = await bundleReactComponent(t, { 'EmptyBox.tsx': emitted }, 'EmptyBox.tsx');
  const handwritten = await bundleReactComponent(
    t,
    {
      'EmptyBox.tsx': `import { createElement } from 'react'; export function EmptyBox() { return createElement('span', null); }\n`,
    },
    'EmptyBox.tsx'
  );
  assert.equal(generated.text.includes('FieldStore'), false);
  assert.equal(generated.text.includes('OwnedTaskGroup'), false);
  assert.equal(generated.text.includes('MissingProviderError'), false);
  assert.ok(generated.gzipBytes <= handwritten.gzipBytes + 128);
});

test('reached capability closure scales strictly with authored features and is invariant to renaming', async (t) => {
  const badgeIr = produce(badgeSource, 'StatusBadge');
  const badgeRenamedIr = produce(badgeSource, 'RenamedStatusChip');
  const badgeCode = emitReact(badgeIr);
  const badgeRenamedCode = emitReact(badgeRenamedIr);

  // Rename invariance: public binding name does not alter reached support closure.
  assert.deepEqual(
    [...allImportedSupportSymbols(badgeCode)].sort(),
    [...allImportedSupportSymbols(badgeRenamedCode)].sort()
  );

  // Readonly badge: no state store, no action dispatcher, no Context, no owned tasks.
  const badgeSymbols = allImportedSupportSymbols(badgeCode);
  for (const unreached of [
    'FieldStore',
    'FieldDraft',
    'SignalQueue',
    'dispatchAction',
    'finishAction',
    'createNativeContext',
    'useRequiredContext',
    'useProvidedContext',
    'OwnedTaskGroup',
    'useTaskLifetime',
    'useCreatedActions',
  ]) {
    assert.equal(badgeSymbols.has(unreached), false, `Badge must not import ${unreached}`);
  }

  // Controlled toggle: native host state needs action dispatch and fixed inputs,
  // without the reference lowering's store or transaction support.
  const toggleCode = emitReact(produce(toggleSource, 'ControlledToggle'));
  const toggleSymbols = allImportedSupportSymbols(toggleCode);
  for (const needed of ['dispatchAction', 'useFixedInputs']) {
    assert.equal(toggleSymbols.has(needed), true, `Toggle must import ${needed}`);
  }
  for (const unreached of [
    'FieldStore',
    'FieldDraft',
    'SignalQueue',
    'finishAction',
    'createNativeContext',
    'useRequiredContext',
    'OwnedTaskGroup',
    'useTaskLifetime',
  ]) {
    assert.equal(toggleSymbols.has(unreached), false, `Toggle must not import ${unreached}`);
  }

  // Context owner/reader: reaches nominal Context, but NOT owned tasks.
  const contextCode = emitReact(produce(contextOwnerSource, 'LevelOwner'));
  const contextSymbols = allImportedSupportSymbols(contextCode);
  for (const needed of [
    'createNativeContext',
    'useProvidedContext',
    'useRequiredContext',
    'useContextSnapshot',
  ]) {
    assert.equal(contextSymbols.has(needed), true, `Context unit must import ${needed}`);
  }
  assert.equal(contextSymbols.has('OwnedTaskGroup'), false);
  assert.equal(contextSymbols.has('useTaskLifetime'), false);

  // Async tabs: reaches Context AND owned async tasks.
  const tabsCode = emitReact(produce(tabsSource, 'TabsOwner'), {
    bindings: {
      'authoring.load-tab': { module: './loader.ts', export: 'loadTab' },
    },
  });
  const tabsSymbols = allImportedSupportSymbols(tabsCode);
  for (const needed of [
    'createNativeContext',
    'useRequiredContext',
    'OwnedTaskGroup',
    'useTaskLifetime',
    'useCreatedActions',
    'checkTaskResult',
    'observeNativeTask',
  ]) {
    assert.equal(tabsSymbols.has(needed), true, `Async tabs must import ${needed}`);
  }

  // Measure tree-shaken retained bundle bytes (excluding React) for Badge vs Toggle vs handwritten Badge.
  const badgeBundle = await bundleReactComponent(t, { 'Badge.tsx': badgeCode }, 'Badge.tsx');
  const toggleBundle = await bundleReactComponent(t, { 'Toggle.tsx': toggleCode }, 'Toggle.tsx');
  assert.equal(badgeBundle.text.includes('OwnedTaskGroup'), false);
  assert.equal(badgeBundle.text.includes('MissingProviderError'), false);
  assert.equal(toggleBundle.text.includes('OwnedTaskGroup'), false);
  assert.ok(
    badgeBundle.bytes < toggleBundle.bytes,
    'Readonly badge bundle must stay smaller than stateful toggle'
  );
});

test('negative control: removing a genuinely reached support export fails bundling', async (t) => {
  const toggleCode = emitReact(produce(toggleSource, 'ControlledToggle'));
  const dir = await mkdtemp(path.join(tmpdir(), 'proto-cap-neg-'));
  t.after(() => rm(dir, { force: true, recursive: true }));

  // Remove an export the current generated component actually imports. Resolve
  // its owning module so moving shared support does not revive obsolete stores.
  const removed = 'useFixedInputs';
  const reached = [...parseSupportImports(toggleCode)].find(([, names]) => names.includes(removed));
  assert.ok(reached, `Toggle must reach ${removed}`);
  const [supportModule, names] = reached;
  const retained = names.filter((name) => name !== removed);
  const stripped = `export { ${retained.join(', ')} } from ${JSON.stringify(require.resolve(supportModule))};\n`;

  await writeFile(
    path.join(dir, 'Toggle.tsx'),
    toggleCode.replace(JSON.stringify(supportModule), '"./stripped-support.ts"')
  );
  await writeFile(path.join(dir, 'stripped-support.ts'), stripped);
  const link = async (name, target) => {
    const dest = path.join(dir, 'node_modules', name);
    await mkdir(path.dirname(dest), { recursive: true });
    await symlink(target, dest, 'dir');
  };
  await link('@proto.ui/compiler', compilerRoot);
  for (const pkg of ['react', 'react-dom']) {
    await link(pkg, path.dirname(require.resolve(`${pkg}/package.json`)));
  }

  await assert.rejects(
    () =>
      build({
        entryPoints: [path.join(dir, 'Toggle.tsx')],
        bundle: true,
        write: false,
        logLevel: 'silent',
        external: ['react', 'react-dom'],
        jsx: 'automatic',
      }),
    /No matching export.*useFixedInputs/
  );
});
