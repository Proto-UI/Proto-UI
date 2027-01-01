// What a compiled part takes from the compiler's support modules: only names that exist and that it
// uses, and in a bundle only the modules that its features need.
import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { build } from 'esbuild';
import ts from 'typescript';
import { emitGpui } from '../src/targets/gpui.ts';
import {
  authoredBadgeSource,
  authoredContextSource,
  authoredSource,
} from './fixtures/authoring-source.mjs';
import { createParts, webEmitters } from './fixtures/web-hosts.mjs';
import { readBaseline } from './golden/archive.mjs';

const here = fileURLToPath(new URL('.', import.meta.url));
const support = '@proto.ui/compiler/support/';

/** Each name that a generated module imports from support, as `[module, exported, local]`. */
function supportImports(code) {
  const file = ts.createSourceFile('generated.tsx', code, ts.ScriptTarget.ESNext);
  return file.statements.flatMap((statement) =>
    ts.isImportDeclaration(statement) && statement.moduleSpecifier.text.startsWith(support)
      ? (statement.importClause?.namedBindings?.elements ?? [])
          .filter((name) => !name.isTypeOnly && !statement.importClause.isTypeOnly)
          .map(({ name, propertyName }) => [
            statement.moduleSpecifier.text,
            (propertyName ?? name).text,
            name.text,
          ])
      : []
  );
}

async function bundle(code) {
  const result = await build({
    stdin: { contents: code, loader: 'tsx', resolveDir: here, sourcefile: 'part.tsx' },
    bundle: true,
    minify: true,
    format: 'esm',
    write: false,
    metafile: true,
    jsx: 'automatic',
    logLevel: 'silent',
    external: ['react', 'react-dom', 'vue', './loader.ts'],
  });
  const [{ inputs }] = Object.values(result.metafile.outputs);
  return {
    gzip: gzipSync(result.outputFiles[0].contents).byteLength,
    retained: Object.keys(inputs)
      .filter((file) => !file.endsWith('part.tsx') && inputs[file].bytesInOutput > 0)
      .map((file) => file.replace(/^.*?src\/(support\/)?/, '').replace(/\.\w+$/, ''))
      .sort(),
  };
}

test('every support name in the recorded output exists and is used', async () => {
  let checked = 0;
  for (const [file, code] of readBaseline()) {
    if (!/\.tsx?\.golden$/.test(file)) continue;
    for (const [module, exported, local] of supportImports(code)) {
      assert.ok(exported in (await import(module)), `${file}: ${module} has no ${exported}`);
      assert.ok(code.match(new RegExp(`\\b${local}\\b`, 'g')).length > 1, `${file}: ${local}`);
      checked += 1;
    }
  }
  assert.ok(checked > 1000, `${checked} names`);
});

const produced = (result) => {
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  return result.component;
};
const parts = createParts([], {
  'base/empty': `import { definePrototype } from '@proto.ui/core/authoring';
export default definePrototype({ name: 'empty', setup: () => (r) => r.el('span', {}, []) });`,
  'base/icon': `import { definePrototype } from '@proto.ui/core/authoring';
export default definePrototype({
  name: 'icon',
  setup(def) {
    const props = def.props.define({ size: { type: 'number', default: 24 } });
    return (r) =>
      r.svg.root({ viewBox: '0 0 24 24', width: r.get(props.size) }, r.svg.path({ d: 'M2 2h20' }));
  },
});`,
});
const components = {
  Empty: parts('base/empty'),
  Icon: parts('base/icon'),
  Badge: authoredBadgeSource().component,
  Toggle: produced(authoredSource('controlled-toggle.proto.ts.txt', 'ControlledToggle')),
  Context: produced(authoredContextSource()),
  Tasks: produced(authoredSource('context-owned-async-tabs.proto.ts.txt', 'TabsOwner')),
};
const bindings = { 'authoring.load-tab': { module: './loader.ts', export: 'loadTab' } };
const handle = {
  react: ['react/earlier', 'react/index', 'react/retained'],
  'web-components': ['elements'],
};
const context = { ...handle, vue3: ['context'], vue2: ['context'] };
/** The modules that a part needs on every target, and on one only. */
const needs = {
  Empty: { every: [] },
  Icon: { every: ['values'], 'web-components': ['elements'] },
  Badge: { every: ['value-domain', 'values', 'web/actions'], ...handle },
  Toggle: { every: ['values', 'web/actions'], ...handle },
  Context: { every: ['value-domain', 'values', 'web/actions', 'web/index'], ...context },
  Tasks: {
    every: ['value-domain', 'values', 'web/actions', 'web/index', 'web/tasks'],
    ...context,
  },
};

test('a bundle retains only the modules that the features of a part need', async () => {
  for (const [name, { every, ...own }] of Object.entries(needs))
    for (const [target, emit] of Object.entries(webEmitters)) {
      const code = emit(components[name], name === 'Tasks' ? { bindings } : {});
      const { retained } = await bundle(code);
      assert.deepEqual(retained, [...every, ...(own[target] ?? [])].sort(), `${name}, ${target}`);
    }
});

test('an empty part costs about as much as a handwritten one', async () => {
  const dormant = structuredClone(components.Empty);
  dormant.behaviors.push({
    binding: { id: 'fn:dormant', name: 'dormant', type: 'unit', source: dormant.source },
    phase: 'pure',
    params: [],
    dependencies: [],
    body: [{ kind: 'return', source: dormant.source }],
  });
  for (const [target, emit] of Object.entries(webEmitters)) {
    const file = `benchmarks/handwritten-${target}-empty.ts${target === 'react' ? 'x' : ''}.in`;
    const handwritten = await bundle(await readFile(path.join(here, file), 'utf8'));
    const code = emit(components.Empty);
    assert.equal(emit(dormant), code, `${target}: an unused behavior prints nothing`);
    const { gzip } = await bundle(code);
    assert.ok(gzip <= handwritten.gzip + 160, `${target}: ${gzip} over ${handwritten.gzip}`);
  }
  for (const ir of [components.Empty, dormant, components.Badge])
    assert.doesNotMatch(emitGpui(ir), /proto_ui_gpui_support/);
});

test('a bundle fails when support lacks a name that the part imports', async () => {
  for (const [target, emit] of Object.entries(webEmitters)) {
    const code = emit(components.Toggle);
    const [[, exported]] = supportImports(code);
    const missing = code.replace(
      new RegExp(`\\b${exported}\\b`),
      `${exported}Missing as ${exported}`
    );
    await assert.rejects(bundle(missing), /No matching export/);
  }
});

test('the GPUI support reads only a clock that a web page has', async () => {
  const sources = new URL('../support/gpui/src/', import.meta.url);
  for (const name of await readdir(sources)) {
    const code = await readFile(new URL(name, sources), 'utf8');
    assert.doesNotMatch(code, /\btime::(\{[^}]*)?\b(Instant|SystemTime)\b/, name);
  }
});
