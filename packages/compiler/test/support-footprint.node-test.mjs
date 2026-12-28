// What a compiled part takes from the compiler's support modules: only names that exist and that it
// uses, and in a bundle only the modules that its features need.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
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
export default definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } }, name: 'empty', setup: () => (r) => r.el('span', {}, []) });`,
  'base/icon': `import { definePrototype } from '@proto.ui/core/authoring';
export default definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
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
  Empty: { every: [], 'web-components': ['elements'] },
  Icon: { every: ['values'], 'web-components': ['elements'] },
  Badge: { every: ['value-domain', 'values', 'web/actions'], ...handle },
  Toggle: {
    every: ['values', 'web/actions'],
    ...handle,
    'web-components': ['elements'],
  },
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
      assert.deepEqual(
        retained,
        [
          ...every,
          'root-surface',
          'web/host-display',
          ...(own[target] ?? []),
          ...(target === 'web-components'
            ? ['packages/adapters/base/dist/platform/portal-relocation']
            : []),
        ].sort(),
        `${name}, ${target}`
      );
    }
});

test('an empty part stays within its measured explicit Root Surface envelope', async (t) => {
  const dormant = structuredClone(components.Empty);
  dormant.behaviors.push({
    binding: { id: 'fn:dormant', name: 'dormant', type: 'unit', source: dormant.source },
    phase: 'pure',
    params: [],
    dependencies: [],
    body: [{ kind: 'return', source: dormant.source }],
  });
  // Exact explicit-root delta plus the clean-main headroom (160 B cap minus the
  // measured main delta) for each target. These remain small absolute ceilings.
  const rootSurfaceBudget = { react: 783, vue3: 789, vue2: 811, 'web-components': 2575 };
  for (const [target, emit] of Object.entries(webEmitters)) {
    const file = `benchmarks/handwritten-${target}-empty.ts${target === 'react' ? 'x' : ''}.in`;
    const handwritten = await bundle(await readFile(path.join(here, file), 'utf8'));
    const code = emit(components.Empty);
    assert.equal(emit(dormant), code, `${target}: an unused behavior prints nothing`);
    const { gzip } = await bundle(code);
    const delta = gzip - handwritten.gzip;
    t.diagnostic(
      `${target}: handwritten=${handwritten.gzip} B, explicit-root=${gzip} B, delta=${delta} B`
    );
    assert.ok(
      delta <= rootSurfaceBudget[target],
      `${target}: explicit Root Surface delta=${delta} B exceeds measured budget ${rootSurfaceBudget[target]} B`
    );
  }
  for (const ir of [components.Empty, dormant]) {
    const code = emitGpui(ir);
    assert.match(code, /p::carrier_neutral/, `${ir.name}: explicit native Root Surface carrier`);
    assert.doesNotMatch(
      code,
      /p::style_rules|p::view_geometry/,
      `${ir.name}: no unrelated support`
    );
  }
  assert.match(
    emitGpui(components.Badge),
    /p::style_rules/,
    'Badge retains authored style-rule support'
  );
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
