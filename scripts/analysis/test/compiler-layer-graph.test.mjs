import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import {
  ALLOWED_LAYER_DIRECTIONS,
  AUDIT_RULES,
  CANONICAL_LAYERS,
  LAYER_MAPPING_DOC,
  REMEDIATION_TASK_KINDS,
  SOURCE_EXTENSIONS,
  analyzeLayerGraph,
  assignLayer,
  buildLayerGraph,
  buildRemediationRegister,
  collectCompilerSources,
  escapeMermaidLabel,
  findStronglyConnectedComponents,
  getLayerAssignment,
  renderJson,
  renderMarkdown,
  renderMermaid,
} from '../compiler-layer-graph.mjs';

const REPO_ROOT = fileURLToPath(new URL('../../../', import.meta.url));
const SCRIPT_PATH = fileURLToPath(new URL('../compiler-layer-graph.mjs', import.meta.url));
const REAL_SRC = path.join(REPO_ROOT, 'packages/compiler/src');

function makeFixture(t, files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'compiler-layer-graph-'));
  t.after(() => {
    fs.rmSync(dir, { recursive: true, force: true });
    assert.equal(fs.existsSync(dir), false, `fixture dir must be removed: ${dir}`);
  });
  for (const [rel, content] of Object.entries(files)) {
    const full = path.join(dir, rel);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, content, 'utf8');
  }
  return dir;
}

function runCliProcess(args, cwd = REPO_ROOT) {
  return spawnSync(process.execPath, [SCRIPT_PATH, ...args], {
    cwd,
    encoding: 'utf8',
    timeout: 60_000,
  });
}

test('resolves .js -> .ts, extensionless, and directory index.ts; explains unresolved imports', (t) => {
  const dir = makeFixture(t, {
    'src/main.ts': [
      "import { a } from './lib/foo.js';",
      "import { b } from './lib/sub';",
      "import { c } from './lib/';",
      "import { d } from './lib/sub/index.js';",
      "import { out } from '../shared/outside.js';",
      "import { missing } from './does-not-exist.js';",
      "import './native.mjs';",
      'export const sum = a + b + c + d + out + missing;',
    ].join('\n'),
    'src/lib/foo.ts': 'export const a = 1;\n',
    'src/lib/sub/index.ts': 'export const b = 2;\n',
    'src/lib/index.ts': "export const c = 3;\nexport { b as d } from './sub/index.js';\n",
    'src/native.mjs': 'export const m = 1;\n',
    'shared/outside.ts': 'export const out = 4;\n',
  });
  const srcRoot = path.join(dir, 'src');
  const sources = collectCompilerSources(srcRoot);
  assert.deepEqual(
    sources.map((s) => s.path),
    ['lib/foo.ts', 'lib/index.ts', 'lib/sub/index.ts', 'main.ts']
  );
  for (const s of sources) {
    assert.ok(s.lines >= 1 && s.bytes > 0 && s.nonBlankLines >= 1);
  }

  const graph = buildLayerGraph(srcRoot);
  const mainEdges = graph.edges.filter((e) => e.from === 'main.ts');
  assert.equal(mainEdges.length, 4);
  assert.deepEqual(
    mainEdges.map((e) => e.to),
    ['lib/foo.ts', 'lib/sub/index.ts', 'lib/index.ts', 'lib/sub/index.ts']
  );
  // Re-export inside lib/index.ts also resolves .js -> .ts internally.
  assert.ok(graph.edges.some((e) => e.from === 'lib/index.ts' && e.to === 'lib/sub/index.ts'));

  assert.equal(graph.unresolvedImports.length, 3);
  const reasons = graph.unresolvedImports.map((u) => u.reason).sort();
  assert.deepEqual(reasons, ['missing-target', 'non-scanned-extension', 'outside-root']);
  for (const u of graph.unresolvedImports) {
    assert.equal(u.path, 'main.ts');
    assert.equal(typeof u.explanation, 'string');
    assert.ok(u.explanation.length > 20, 'unresolved explanation is substantive');
  }
  const outside = graph.unresolvedImports.find((u) => u.reason === 'outside-root');
  assert.equal(outside.specifier, '../shared/outside.js');
  assert.ok(outside.resolvedPath.endsWith('shared/outside.ts'));

  const analyzed = analyzeLayerGraph(srcRoot);
  assert.equal(analyzed.unresolvedSummary.total, 3);
  assert.equal(analyzed.unresolvedSummary.reasonsExplained.length, 3);
  assert.equal(
    Object.values(analyzed.unresolvedSummary.byReason).reduce((a, b) => a + b, 0),
    3
  );
});

test('classifies type-only vs value edges across import/export forms and dynamic import/require', (t) => {
  const expectedTypeOnly = {
    'import-type-default.ts': true,
    'import-inline-all-types.ts': true,
    'import-mixed.ts': false,
    'import-value.ts': false,
    'import-default-value.ts': false,
    'export-type.ts': true,
    'export-inline-all-types.ts': true,
    'export-mixed.ts': false,
    'export-star.ts': false,
    'side-effect.ts': false,
    'dynamic-import.ts': false,
    'require-call.ts': false,
  };
  const files = {
    'types.ts':
      'export interface A { x: number }\nexport type B = string;\nexport const valA = 1;\nexport default valA;\n',
  };
  for (const name of Object.keys(expectedTypeOnly)) {
    const statements = {
      'import-type-default.ts': "import type D from './types.ts';\nexport const x: unknown = D;",
      'import-inline-all-types.ts':
        "import { type A, type B } from './types.ts';\nexport type Z = A | B;",
      'import-mixed.ts': "import { type A, valA } from './types.ts';\nexport const x = valA;",
      'import-value.ts': "import { valA } from './types.ts';\nexport const x = valA;",
      'import-default-value.ts': "import def from './types.ts';\nexport const x = def;",
      'export-type.ts': "export type { A } from './types.ts';",
      'export-inline-all-types.ts': "export { type A, type B } from './types.ts';",
      'export-mixed.ts': "export { type A, valA } from './types.ts';",
      'export-star.ts': "export * from './types.ts';",
      'side-effect.ts': "import './types.ts';\nexport const x = 1;",
      'dynamic-import.ts': "export const p = import('./types.ts');",
      'require-call.ts': "export const m = require('./types.ts');",
    };
    files[name] = `${statements[name]}\n`;
  }
  const dir = makeFixture(t, files);
  const result = analyzeLayerGraph(dir);
  for (const [file, typeOnly] of Object.entries(expectedTypeOnly)) {
    const edges = result.edges.filter((e) => e.from === file && e.to === 'types.ts');
    assert.equal(edges.length, 1, `one edge expected from ${file}`);
    assert.equal(edges[0].typeOnly, typeOnly, `typeOnly mismatch for ${file}`);
    assert.equal(edges[0].kind, typeOnly ? 'type-only' : 'value');
  }
  assert.equal(result.totals.valueEdges + result.totals.typeOnlyEdges, result.totals.internalEdges);
  const dyn = result.edges.find((e) => e.from === 'dynamic-import.ts');
  assert.equal(dyn.syntax, 'dynamic-import');
  const req = result.edges.find((e) => e.from === 'require-call.ts');
  assert.equal(req.syntax, 'require');
});

test('assigns 100% of scanned files to canonical layers with no other/unknown bucket', (t) => {
  const files = {
    'index.ts': 'export const pub = 1;\n',
    'compile-cli.ts': 'export const cli = 1;\n',
    'cli-entry.mjs': 'export const mjs = 1;\n', // not in SOURCE_EXTENSIONS, must not be scanned
    'random-root-thing.ts': 'export const r = 1;\n',
    'Weird.CAPS.name.ts': 'export const w = 1;\n',
    'mystery-dir/deep-unknown-module.ts': 'export const m = 1;\n',
    'support/focus-entry.ts': "export { FocusEntryTarget } from './focus-helper.ts';\n",
    'support/focus-helper.ts': 'export const FocusEntryTarget = 1;\n',
    'emit/gen.ts': 'export const g = 1;\n',
    'targets/react-like.ts': 'export const t = 1;\n',
    'hosts/host-a.ts': 'export const h = 1;\n',
    'targets/validate.ts': 'export const v = 1;\n',
    'parser/parse-main.ts': 'export const p = 1;\n',
    'semantic/typecheck-a.ts': 'export const s = 1;\n',
    'ir/schema-a.ts': 'export const i = 1;\n',
    'lowering/pass-a.ts': 'export const l = 1;\n',
    'producer/prod-a.ts': 'export const pr = 1;\n',
    'support/bridge-a.ts': 'export const b = 1;\n',
    'runtime-bridge/rt.ts': 'export const rt = 1;\n',
  };
  const dir = makeFixture(t, files);
  const result = analyzeLayerGraph(dir);

  const expectedScanned = Object.keys(files).filter((f) =>
    SOURCE_EXTENSIONS.includes(path.extname(f))
  ).length;
  assert.equal(result.totals.files, expectedScanned);
  assert.equal(result.totals.assignedFiles, expectedScanned);
  assert.equal(result.layerAssignment.scannedFiles, expectedScanned);
  assert.equal(result.layerAssignment.assignedFiles, expectedScanned);
  assert.equal(result.layerAssignment.assignmentComplete, true);
  assert.equal(result.layerAssignment.otherBucketFiles, 0);
  assert.ok(!Object.hasOwn(result.layerAssignment.byLayer, 'other'));
  assert.ok(!Object.hasOwn(result.layerAssignment.byLayer, 'unknown'));
  assert.equal(
    Object.values(result.layerAssignment.byLayer).reduce((a, b) => a + b, 0),
    expectedScanned
  );
  assert.equal(
    result.layers.reduce((sum, l) => sum + l.files, 0),
    expectedScanned
  );

  for (const f of result.files) {
    assert.ok(CANONICAL_LAYERS.includes(f.layer), `${f.path} layer ${f.layer} is canonical`);
    assert.notEqual(f.layer, 'other');
    assert.notEqual(f.layer, 'unknown');
    assert.equal(typeof f.subLayer, 'string');
    assert.ok(f.subLayer.length > 0);
  }

  assert.equal(assignLayer('emit/gen.ts'), 'backend');
  assert.equal(getLayerAssignment('emit/gen.ts').subLayer, 'emit');
  assert.equal(getLayerAssignment('hosts/host-a.ts').subLayer, 'hosts');
  assert.equal(getLayerAssignment('targets/react-like.ts').subLayer, 'targets');
  assert.equal(assignLayer('targets/validate.ts'), 'semantic');
  assert.equal(assignLayer('index.ts'), 'entry');
  assert.equal(assignLayer('compile-cli.ts'), 'entry');
  assert.equal(assignLayer('support/focus-entry.ts'), 'runtime-bridge');
  assert.ok(CANONICAL_LAYERS.includes(assignLayer('odd-root-file.ts')));
  assert.ok(CANONICAL_LAYERS.includes(assignLayer('mystery-dir/odd-root-file.ts')));
  assert.ok(CANONICAL_LAYERS.includes(assignLayer('totally/unlisted/path/thing.tsx')));

  const backend = result.layers.find((l) => l.layer === 'backend');
  assert.ok(backend.subLayers.emit >= 1);
  assert.ok(backend.subLayers.targets >= 1);
  assert.ok(backend.subLayers.hosts >= 1);
});

test('detects cross-layer direction violations separately for value and type-only edges', (t) => {
  const dir = makeFixture(t, {
    'ir/types.ts': 'export const IR = 1;\n',
    'ir/bad-value.ts':
      "import { printIt } from '../backend/printer.ts';\nexport const b = printIt;\n",
    'ir/bad-type.ts':
      "import type { PrintShape } from '../backend/printer.ts';\nexport type T = PrintShape;\n",
    'backend/printer.ts': [
      "import { IR } from '../ir/types.ts';",
      "import { lower } from '../lowering/lower.ts';",
      'export interface PrintShape { x: number }',
      'export const printIt = `${IR}:${lower}`;',
    ].join('\n'),
    'lowering/lower.ts': [
      "import { validateIt } from '../semantic/check.ts';",
      "import { IR } from '../ir/types.ts';",
      'export const lower = validateIt + IR;',
    ].join('\n'),
    'semantic/check.ts': [
      "import { IR } from '../ir/types.ts';",
      "import { parseIt } from '../parser/parse.ts';",
      'export const validateIt = IR + parseIt;',
    ].join('\n'),
    'parser/parse.ts': "import { IR } from '../ir/types.ts';\nexport const parseIt = IR;\n",
  });
  const result = analyzeLayerGraph(dir);

  assert.equal(result.violations.value.length, 1);
  assert.equal(result.violations.value[0].from, 'ir/bad-value.ts');
  assert.equal(result.violations.value[0].to, 'backend/printer.ts');
  assert.equal(result.violations.value[0].kind, 'cross-layer');
  assert.equal(result.violations.value[0].typeOnly, false);
  assert.equal(result.violations.value[0].edgeKind, 'value');
  assert.ok(result.violations.value[0].line >= 1);

  assert.equal(result.violations.typeOnly.length, 1);
  assert.equal(result.violations.typeOnly[0].from, 'ir/bad-type.ts');
  assert.equal(result.violations.typeOnly[0].typeOnly, true);
  assert.equal(result.violations.typeOnly[0].edgeKind, 'type-only');

  assert.equal(result.violations.all.length, 2);
  assert.equal(result.violations.summary.total, 2);
  assert.equal(result.violations.summary.value, 1);
  assert.equal(result.violations.summary.typeOnly, 1);
  assert.deepEqual(result.violations.summary.byDirection, [
    { fromLayer: 'ir', toLayer: 'backend', value: 1, typeOnly: 1, total: 2 },
  ]);
  assert.ok(
    result.violations.all.every((v) => v.kind === 'cross-layer' && v.fromLayer !== v.toLayer)
  );
  assert.ok(
    !result.violations.all.some((v) => v.fromLayer === 'backend' || v.fromLayer === 'lowering')
  );
  assert.equal(result.cycles.value.length, 0);
  assert.equal(result.cycles.all.length, 0);

  assert.deepEqual(
    result.allowedLayerDirections,
    JSON.parse(JSON.stringify(ALLOWED_LAYER_DIRECTIONS))
  );
});

test('Tarjan SCC cycles: type-only-closed cycle appears in all-edge cycles, never value-only cycles', (t) => {
  const dir = makeFixture(t, {
    'parser/a.ts': "import { b } from '../lowering/b.ts';\nexport const a = 1;\n",
    'lowering/b.ts': "import { a } from '../parser/a.ts';\nexport const b = 2;\n",
    'semantic/c.ts':
      "import { d } from '../ir/d.ts';\nexport interface CShape { x: number }\nexport const c = 3;\n",
    'ir/d.ts':
      "import type { CShape } from '../semantic/c.ts';\nexport interface DShape { c?: CShape }\n",
  });
  const result = analyzeLayerGraph(dir);

  assert.equal(result.cycles.value.length, 1);
  assert.deepEqual([...result.cycles.value[0].layers].sort(), ['lowering', 'parser']);
  assert.ok(
    !result.cycles.value.some((c) => c.layers.includes('ir') || c.layers.includes('semantic'))
  );

  assert.equal(result.cycles.all.length, 2);
  const typeClosed = result.cycles.all.find((c) => c.layers.includes('ir'));
  assert.ok(typeClosed, 'ir/semantic SCC must appear in all-edge cycles');
  assert.deepEqual([...typeClosed.layers].sort(), ['ir', 'semantic']);
  assert.ok(typeClosed.exampleEdges.length > 0);
  assert.ok(typeClosed.witnessEdges.length > 0);
  for (const e of typeClosed.witnessEdges) {
    assert.equal(typeof e.from, 'string');
    assert.equal(typeof e.to, 'string');
    assert.ok(Number.isInteger(e.line) && e.line >= 1, 'witness edge carries import line number');
  }
  assert.ok(
    typeClosed.witnessEdges.some(
      (e) => e.from === 'ir/d.ts' && e.to === 'semantic/c.ts' && e.typeOnly
    )
  );
  assert.ok(typeClosed.typeOnlyWitnessEdgeCount >= 1);

  // Direct SCC helper unit checks: size > 1, self-loops included, plain DAG singletons excluded.
  assert.deepEqual(findStronglyConnectedComponents(['b', 'a'], { a: ['b'], b: ['a'] }), [
    ['a', 'b'],
  ]);
  assert.deepEqual(findStronglyConnectedComponents(['a', 'b'], { a: ['a'], b: [] }), [['a']]);
  assert.deepEqual(findStronglyConnectedComponents(['a', 'b'], { a: ['b'], b: [] }), []);
});

test('Tarjan SCC handles larger iterative graph without recursion and preserves self-loop semantics', () => {
  const nodes = [];
  const adj = new Map();
  for (let i = 0; i < 2000; i += 1) {
    const name = `n${i}`;
    nodes.push(name);
    adj.set(name, i < 1999 ? [`n${i + 1}`] : ['n0']);
  }
  const sccs = findStronglyConnectedComponents(nodes, adj);
  assert.equal(sccs.length, 1);
  assert.equal(sccs[0].length, 2000);
});

test('heuristic audits detect string codegen, component dispatch, backend reparse, and adapter imports in scope', (t) => {
  const dir = makeFixture(t, {
    'packages/adapters/acme/package.json': JSON.stringify({ name: 'acme-compiler-bridge' }),
    'src/emit/gen.ts': [
      "import ts from 'typescript';",
      'declare const name: string, value: string, other: string;',
      'declare const componentName: string, prototypeName: string, tag: string;',
      'export function build(): string {',
      '  const header = `import { x } from "m"; export const ${name} = 1;`;',
      "  const concat = 'const a = ' + value + ';' + other;",
      "  const joined = [header, concat].join('\\n');",
      "  const replaced = joined.replace(/foo/g, 'bar').replaceAll('x', 'y');",
      "  let buf = '';",
      '  buf += `line ${name}\\n`;',
      "  console.error('failed for ' + name);",
      '  switch (componentName) {',
      "    case 'Button': return replaced;",
      "    case 'TextField': return header;",
      "    default: return '';",
      '  }',
      '}',
      'export function check(proto: { componentName: string }) {',
      "  if (prototypeName === 'Toggle') return 1;",
      "  if (proto.componentName === 'Dialog') return 2;",
      "  if (tag === 'x-card') return 3;",
      "  if (tag === 'ordinary lowercase text') return 4;",
      "  ts.createSourceFile('probe.ts', 'const x = 1;', ts.ScriptTarget.Latest);",
      '  return 0;',
      '}',
    ].join('\n'),
    'src/hosts/h.ts': [
      "import ts from 'typescript';",
      'export const host = ts.createCompilerHost({});',
    ].join('\n'),
    'src/semantic/reparse-here.ts': [
      "import ts from 'typescript';",
      "export const sf = ts.createSourceFile('a.ts', 'let a = 1;', ts.ScriptTarget.Latest);",
    ].join('\n'),
    'src/semantic/adapter-consumer.ts': [
      "import { mount } from '@proto.ui/adapter-react';",
      "import type { B } from '@proto.ui/adapter-base/web';",
      'export const a = 1;',
    ].join('\n'),
    'src/lowering/adapter-rel.ts': [
      "import { thing } from '../../adapters/vue/src/index.ts';",
      "export const q = import('@proto.ui/adapter-web-component');",
    ].join('\n'),
    'src/semantic/custom-adapter.ts':
      "import { q } from 'acme-compiler-bridge/sub';\nexport const z = 1;\n",
    'src/backend/adapter-ok.ts': [
      "import { mount } from '@proto.ui/adapter-react';",
      'export const ok = 1;',
    ].join('\n'),
  });
  const srcRoot = path.join(dir, 'src');
  const result = analyzeLayerGraph(srcRoot);

  // Rule 1: string codegen
  const strFindings = result.findings.filter((f) => f.rule === 'string-codegen-candidate');
  assert.ok(strFindings.length >= 6, `expected several string findings, got ${strFindings.length}`);
  const strKinds = new Set(strFindings.map((f) => f.kind));
  for (const kind of ['template-literal', 'string-concat', 'join-newline', 'string-replace']) {
    assert.ok(strKinds.has(kind), `missing string codegen kind ${kind}`);
  }
  assert.ok(
    strFindings.some(
      (f) =>
        f.kind === 'string-concat' &&
        f.likelyDiagnostic === true &&
        f.context === 'diagnostic-or-log'
    ),
    'diagnostic console.error concat tagged as likelyDiagnostic'
  );
  assert.ok(
    strFindings.some(
      (f) =>
        f.kind === 'string-concat' && f.likelyDiagnostic === false && f.context === 'code-emission'
    )
  );
  strFindings.forEach((f, i) => {
    assert.match(f.id, /^CG-STR-\d{4}$/);
    assert.equal(f.id, `CG-STR-${String(i + 1).padStart(4, '0')}`);
    assert.equal(f.rule, 'string-codegen-candidate');
    assert.equal(f.layer, 'backend');
    assert.equal(f.subLayer, 'emit');
    assert.equal(f.path, 'emit/gen.ts');
    assert.ok(Number.isInteger(f.line) && f.line >= 1);
    assert.equal(typeof f.kind, 'string');
    assert.ok(typeof f.evidence === 'string' && f.evidence.length > 0 && f.evidence.length <= 140);
  });
  const strSummary = result.audit.byRule['string-codegen-candidate'];
  assert.equal(strSummary.count, strFindings.length);
  assert.deepEqual(strSummary.byFile, [{ path: 'emit/gen.ts', count: strFindings.length }]);
  assert.ok(strSummary.topFiles.length <= 20);
  assert.equal(strSummary.topFiles[0].path, 'emit/gen.ts');
  assert.equal(strSummary.topFiles[0].count, strFindings.length);

  // Rule 2: component name dispatch
  const cmp = result.findings.filter((f) => f.rule === 'component-name-dispatch-candidate');
  assert.ok(cmp.some((f) => f.kind === 'switch-dispatch' && f.path === 'emit/gen.ts'));
  assert.ok(cmp.filter((f) => f.kind === 'property-literal-compare').length >= 2);
  assert.ok(cmp.some((f) => f.kind === 'component-name-literal' && f.literal === 'x-card'));
  assert.ok(!cmp.some((f) => f.evidence.includes('ordinary lowercase text')));
  assert.ok(cmp.every((f) => f.id.startsWith('CG-CMP-')));

  // Rule 3: backend reparse scope
  const reparse = result.findings.filter((f) => f.rule === 'backend-reparse-candidate');
  assert.equal(reparse.length, 2);
  assert.ok(reparse.some((f) => f.path === 'emit/gen.ts' && f.kind === 'createSourceFile'));
  assert.ok(reparse.some((f) => f.path === 'hosts/h.ts' && f.kind === 'createCompilerHost'));
  assert.ok(!reparse.some((f) => f.path === 'semantic/reparse-here.ts'));
  assert.ok(reparse.every((f) => f.layer === 'backend'));

  // Rule 4: adapter imports in semantic/lowering only, including discovered package.json names
  const adp = result.findings.filter((f) => f.rule === 'adapter-in-semantic-candidate');
  assert.equal(adp.length, 5);
  assert.ok(adp.every((f) => f.layer === 'semantic' || f.layer === 'lowering'));
  assert.ok(!adp.some((f) => f.path === 'backend/adapter-ok.ts'));
  assert.ok(
    adp.some(
      (f) => f.path === 'semantic/custom-adapter.ts' && f.specifier === 'acme-compiler-bridge/sub'
    )
  );
  assert.ok(
    adp.some((f) => f.path === 'lowering/adapter-rel.ts' && f.kind === 'adapter-path-import')
  );
  assert.ok(
    adp.some((f) => f.path === 'lowering/adapter-rel.ts' && f.kind === 'adapter-package-import')
  );

  // Every finding has the required keys and globally unique stable IDs.
  const ids = new Set();
  for (const f of result.findings) {
    for (const key of ['id', 'rule', 'layer', 'subLayer', 'path', 'line', 'kind', 'evidence']) {
      assert.ok(Object.hasOwn(f, key), `finding missing key ${key}`);
    }
    assert.ok(AUDIT_RULES.includes(f.rule));
    assert.ok(!ids.has(f.id), `duplicate id ${f.id}`);
    ids.add(f.id);
  }
});

test('deterministic sorted JSON, Markdown, and Mermaid across repeated runs', (t) => {
  const dir = makeFixture(t, {
    'ir/a.ts': "import { b } from '../backend/b.ts';\nexport const a = `x${b}`;\n",
    'backend/b.ts': "import type { A } from '../ir/a.ts';\nexport const b = 'b' + 'c';\n",
    'semantic/c.ts': "import { mount } from '@proto.ui/adapter-vue';\nexport const c = mount;\n",
  });
  const r1 = analyzeLayerGraph(dir);
  const r2 = analyzeLayerGraph(dir);
  assert.deepEqual(r1, r2);
  const j1 = renderJson(r1);
  assert.equal(j1, renderJson(r2));
  assert.deepEqual(JSON.parse(j1), r1);
  assert.equal(renderMarkdown(r1), renderMarkdown(r2));
  assert.equal(renderMermaid(r1), renderMermaid(r2));
  assert.ok(!j1.includes('generatedAt'));

  // Files and edges sorted deterministically by path.
  const filePaths = r1.files.map((f) => f.path);
  assert.deepEqual(filePaths, [...filePaths].sort());
  for (const rule of AUDIT_RULES) {
    const list = r1.findings.filter((f) => f.rule === rule);
    const positions = list.map((f) => `${f.path}\u0000${String(f.line).padStart(8, '0')}`);
    assert.deepEqual(positions, [...positions].sort(), `findings for ${rule} ordered by path/line`);
  }
});

test('CLI formats, atomic --out, --fail-on-violations, and exit 64 on invalid usage', (t) => {
  const dir = makeFixture(t, {
    'ir/bad.ts': "import { p } from '../backend/p.ts';\nexport const x = p;\n",
    'ir/base.ts': 'export const base = 1;\n',
    'backend/p.ts': 'export const p = 1;\n',
    'parser/ok.ts': "import { base } from '../ir/base.ts';\nexport const ok = base;\n",
  });
  // Clean root without cross-layer violations or cycles.
  const cleanDir = makeFixture(t, {
    'ir/a.ts': 'export const a = 1;\n',
    'backend/b.ts': "import { a } from '../ir/a.ts';\nexport const b = a;\n",
  });

  const md = runCliProcess(['--root', dir]);
  assert.equal(md.status, 0, md.stderr);
  assert.ok(md.stdout.includes('# Compiler Layer Dependency & Violation Graph'));
  assert.ok(md.stdout.includes('```mermaid\nflowchart LR'));
  assert.ok(md.stdout.includes('Per-layer metrics'));

  const mmd = runCliProcess(['--root', dir, '--format', 'mermaid']);
  assert.equal(mmd.status, 0, mmd.stderr);
  assert.ok(mmd.stdout.startsWith('flowchart LR\n'));

  const js = runCliProcess(['--root', dir, '--format', 'json']);
  assert.equal(js.status, 0, js.stderr);
  assert.equal(JSON.parse(js.stdout).totals.files, 4);

  const outFile = path.join(dir, 'out-dir', 'report.json');
  const outRun = runCliProcess(['--root', dir, '--format', 'json', '--out', outFile]);
  assert.equal(outRun.status, 0, outRun.stderr);
  assert.equal(outRun.stdout, '');
  assert.equal(fs.existsSync(outFile), true);
  assert.equal(JSON.parse(fs.readFileSync(outFile, 'utf8')).totals.files, 4);
  assert.ok(!fs.readdirSync(path.dirname(outFile)).some((n) => n.includes('.tmp-')));

  // Default exit 0 without --fail-on-violations; exit 1 with flag when violations > 0.
  const defaultViol = runCliProcess(['--root', dir, '--format', 'json']);
  assert.equal(defaultViol.status, 0);
  const flagViol = runCliProcess(['--root', dir, '--format', 'json', '--fail-on-violations']);
  assert.equal(flagViol.status, 1);
  assert.equal(JSON.parse(flagViol.stdout).violations.all.length, 1);
  const flagClean = runCliProcess(['--root', cleanDir, '--fail-on-violations']);
  assert.equal(flagClean.status, 0, flagClean.stderr);
  assert.equal(runCliProcess(['--root', cleanDir]).status, 0);

  for (const badArgs of [
    ['--format', 'yaml'],
    ['--format=bogus'],
    ['--unknown-flag'],
    ['--root'],
    ['--out'],
    ['--format', '--root'],
    ['positional-arg'],
    ['--root', path.join(dir, 'does-not-exist-dir')],
  ]) {
    const res = runCliProcess(badArgs);
    assert.equal(res.status, 64, `args ${JSON.stringify(badArgs)} must exit 64: ${res.stderr}`);
    assert.ok(res.stderr.length > 0 && res.stderr.length < 3000, 'concise stderr message');
  }
});

test('escapeMermaidLabel escapes HTML-significant characters and quotes', () => {
  const escaped = escapeMermaidLabel('a"b<c>&d\ne');
  assert.ok(!escaped.includes('"'));
  assert.ok(!escaped.includes('<'));
  assert.ok(!escaped.includes('>'));
  assert.ok(!escaped.includes('\n'));
  assert.ok(
    escaped.includes('#quot;') &&
      escaped.includes('#lt;') &&
      escaped.includes('#gt;') &&
      escaped.includes('&amp;')
  );
});

test('integration on real packages/compiler/src: full assignment, deterministic output, canonical Mermaid', () => {
  assert.ok(fs.statSync(REAL_SRC).isDirectory(), `real compiler src exists: ${REAL_SRC}`);
  const r = analyzeLayerGraph(REAL_SRC);
  const r2 = analyzeLayerGraph(); // default root resolves to same packages/compiler/src

  assert.ok(r.totals.files > 0);
  assert.equal(r.totals.files, r.totals.assignedFiles);
  assert.equal(r.layerAssignment.scannedFiles, r.totals.files);
  assert.equal(r.layerAssignment.assignedFiles, r.totals.files);
  assert.equal(r.layerAssignment.assignmentComplete, true);
  assert.equal(r.layerAssignment.otherBucketFiles, 0);
  assert.equal(r.layers.length, CANONICAL_LAYERS.length);
  assert.equal(
    r.layers.reduce((sum, l) => sum + l.files, 0),
    r.totals.files
  );
  assert.equal(Object.keys(r.layerAssignment.byLayer).length, CANONICAL_LAYERS.length);

  for (const f of r.files) {
    assert.ok(CANONICAL_LAYERS.includes(f.layer), `${f.path} -> ${f.layer}`);
    assert.notEqual(f.layer, 'other');
    assert.notEqual(f.layer, 'unknown');
  }

  const byPath = new Map(r.files.map((f) => [f.path, f]));
  assert.equal(byPath.get('frontend.ts').layer, 'parser');
  assert.equal(byPath.get('ir.ts').layer, 'ir');
  assert.equal(byPath.get('producer.ts').layer, 'lowering');
  assert.equal(byPath.get('support/actions.ts').layer, 'runtime-bridge');
  assert.equal(byPath.get('index.ts').layer, 'entry');
  assert.equal(byPath.get('emit/rust-ast.ts').layer, 'backend');
  assert.equal(byPath.get('emit/rust-ast.ts').subLayer, 'emit');
  const backendLayer = r.layers.find((l) => l.layer === 'backend');
  for (const sub of ['emit', 'targets', 'hosts']) {
    assert.ok(backendLayer.subLayers[sub] > 0, `backend subLayer ${sub} populated`);
  }

  // Invariant: incoming/outgoing cross-layer sums equal total cross-layer edges.
  assert.equal(
    r.layers.reduce((s, l) => s + l.incomingTotal, 0),
    r.totals.crossLayerEdges
  );
  assert.equal(
    r.layers.reduce((s, l) => s + l.outgoingTotal, 0),
    r.totals.crossLayerEdges
  );
  assert.equal(r.violations.value.length + r.violations.typeOnly.length, r.violations.all.length);
  assert.ok(r.unresolvedImports.every((u) => u.reason && u.explanation));

  assert.deepEqual(r, r2);
  assert.equal(renderJson(r), renderJson(r2));

  const mermaid = renderMermaid(r);
  assert.ok(mermaid.includes('flowchart LR'));
  assert.ok(mermaid.startsWith('flowchart LR\n'));
  for (const layer of CANONICAL_LAYERS) {
    assert.ok(mermaid.includes(layer), `Mermaid contains canonical layer id ${layer}`);
  }
  assert.match(mermaid, /L_[A-Za-z0-9_]+ -->\|"[^"]+"\| L_[A-Za-z0-9_]+/);

  const md = renderMarkdown(r);
  assert.ok(md.includes('```mermaid\nflowchart LR'));
  assert.ok(md.includes('## Per-layer metrics'));
  assert.ok(md.includes('## Cross-layer direction analysis'));
  assert.ok(md.includes('## Layer dependency cycles'));
  assert.ok(md.includes('## Heuristic audit findings'));
  assert.ok(md.includes(r.commit));
});

test('explicit documented rules cover decomposed compiler directories and reclassify contracts with evidence', () => {
  // Direct rule unit checks on decomposed paths and disputed modules.
  assert.deepEqual(getLayerAssignment('frontend/program.ts'), {
    layer: 'parser',
    subLayer: 'frontend',
    rule: 'parser-frontend-modules',
  });
  for (const sub of [
    'analyze.ts',
    'ast-utils.ts',
    'captures.ts',
    'closure.ts',
    'program.ts',
    'purity.ts',
    'types.ts',
  ]) {
    const a = getLayerAssignment(`frontend/${sub}`);
    assert.equal(
      a.layer,
      assignLayer('frontend.ts'),
      `frontend/${sub} shares layer with frontend.ts`
    );
    assert.equal(a.layer, 'parser');
    assert.equal(a.rule, 'parser-frontend-modules');
  }
  assert.deepEqual(getLayerAssignment('emit/typescript-local/views.ts'), {
    layer: 'backend',
    subLayer: 'emit',
    rule: 'backend-emit',
  });
  assert.deepEqual(getLayerAssignment('hosts/vue/ast.ts'), {
    layer: 'backend',
    subLayer: 'hosts',
    rule: 'backend-hosts',
  });
  assert.deepEqual(getLayerAssignment('hosts/flutter/ast.ts'), {
    layer: 'backend',
    subLayer: 'hosts',
    rule: 'backend-hosts',
  });
  assert.deepEqual(getLayerAssignment('targets/validation/literal.ts'), {
    layer: 'semantic',
    subLayer: 'validation',
    rule: 'semantic-validation',
  });
  assert.deepEqual(getLayerAssignment('targets/validate.ts'), {
    layer: 'semantic',
    subLayer: 'validation',
    rule: 'semantic-validation',
  });
  assert.deepEqual(getLayerAssignment('browser.ts'), {
    layer: 'entry',
    subLayer: 'public-api',
    rule: 'entry-public-api',
  });
  assert.deepEqual(getLayerAssignment('source-map.ts'), {
    layer: 'ir',
    subLayer: 'shared-schema',
    rule: 'ir-shared-schema',
  });
  for (const p of [
    'target-emit-bindings.ts',
    'multi-part.ts',
    'multi-part-planner.ts',
    'shared-functions.ts',
  ]) {
    assert.deepEqual(getLayerAssignment(p), {
      layer: 'backend',
      subLayer: 'targets',
      rule: 'backend-targets',
    });
  }
  assert.deepEqual(getLayerAssignment('target-description.ts'), {
    layer: 'ir',
    subLayer: 'target-description',
    rule: 'ir-target-description',
  });
  assert.equal(getLayerAssignment('support/values.ts').layer, 'runtime-bridge');
  assert.deepEqual(getLayerAssignment('support/typescript-lib-members.ts'), {
    layer: 'parser',
    subLayer: 'parser',
    rule: 'parser-typescript-lib-query',
  });
  assert.equal(getLayerAssignment('support/actions.ts').layer, 'runtime-bridge');
  assert.ok(
    !getLayerAssignment('support/typescript-lib-members.ts').rule.startsWith('runtime'),
    'TS program lib-member lookup is not a runtime bridge'
  );
  // Fallback remains an explicit canonical rule (rule id `fallback`) for unknown future paths only.
  const fb = getLayerAssignment('brand-new-unknown-dir/future-thing.ts');
  assert.equal(fb.rule, 'fallback');
  assert.ok(CANONICAL_LAYERS.includes(fb.layer));
  assert.notEqual(fb.layer, 'other');
  assert.notEqual(fb.layer, 'unknown');

  // LAYER_MAPPING_DOC is unique, complete and consistent with executable rule assignments.
  const docByRule = new Map();
  for (const r of LAYER_MAPPING_DOC.rules) {
    assert.ok(!docByRule.has(r.rule), `duplicate mapping rule doc ${r.rule}`);
    assert.ok(CANONICAL_LAYERS.includes(r.layer));
    assert.ok(typeof r.description === 'string' && r.description.length > 10);
    docByRule.set(r.rule, r);
  }
  assert.ok(docByRule.has('fallback'));

  // ALLOWED_LAYER_DIRECTIONS unchanged in strength and provably a DAG under canonical ranks.
  assert.deepEqual(ALLOWED_LAYER_DIRECTIONS.ir, []);
  assert.deepEqual(ALLOWED_LAYER_DIRECTIONS['runtime-bridge'], []);
  assert.deepEqual(ALLOWED_LAYER_DIRECTIONS.parser, ['ir']);
  assert.deepEqual(ALLOWED_LAYER_DIRECTIONS.lowering, ['parser', 'semantic', 'ir']);
  const dagRank = {
    ir: 0,
    'runtime-bridge': 0,
    parser: 1,
    semantic: 2,
    lowering: 3,
    backend: 4,
    entry: 5,
  };
  for (const [fromLayer, targets] of Object.entries(ALLOWED_LAYER_DIRECTIONS)) {
    for (const toLayer of targets) {
      assert.ok(
        dagRank[fromLayer] > dagRank[toLayer],
        `allowed edge ${fromLayer}->${toLayer} is acyclic`
      );
    }
  }

  // Real packages/compiler/src: explicit mapping everywhere, zero accidental fallback.
  const r = analyzeLayerGraph(REAL_SRC);
  assert.equal(r.layerAssignment.fallbackFiles, 0);
  assert.deepEqual(r.layerAssignment.fallbackPaths, []);
  for (const f of r.files) {
    assert.notEqual(f.rule, 'fallback', `${f.path} must not use generic fallback`);
    assert.ok(docByRule.has(f.rule), `${f.path} rule ${f.rule} documented in LAYER_MAPPING_DOC`);
    assert.equal(
      docByRule.get(f.rule).layer,
      f.layer,
      `${f.path} doc layer matches assigned layer`
    );
  }
  const checkPrefix = (prefix, expected) => {
    const matched = r.files.filter((f) => f.path.startsWith(prefix));
    assert.ok(matched.length > 0, `real files exist under ${prefix}`);
    for (const f of matched) {
      assert.equal(f.layer, expected.layer, `${f.path} layer`);
      assert.equal(f.subLayer, expected.subLayer, `${f.path} subLayer`);
      assert.equal(f.rule, expected.rule, `${f.path} rule`);
    }
    return matched;
  };
  assert.equal(
    checkPrefix('frontend/', {
      layer: 'parser',
      subLayer: 'frontend',
      rule: 'parser-frontend-modules',
    }).length,
    7
  );
  checkPrefix('emit/typescript-local/', {
    layer: 'backend',
    subLayer: 'emit',
    rule: 'backend-emit',
  });
  checkPrefix('hosts/vue/', { layer: 'backend', subLayer: 'hosts', rule: 'backend-hosts' });
  checkPrefix('hosts/flutter/', { layer: 'backend', subLayer: 'hosts', rule: 'backend-hosts' });
  checkPrefix('targets/validation/', {
    layer: 'semantic',
    subLayer: 'validation',
    rule: 'semantic-validation',
  });
  checkPrefix('producer/', { layer: 'lowering', subLayer: 'producer', rule: 'lowering-producer' });
  const tsLibMembers = r.files.find((f) => f.path === 'support/typescript-lib-members.ts');
  assert.ok(tsLibMembers, 'support/typescript-lib-members.ts scanned on latest main');
  assert.equal(tsLibMembers.layer, 'parser');
  assert.equal(tsLibMembers.rule, 'parser-typescript-lib-query');

  // Layering inversions closed without weakening rules:
  // 1. Target descriptor contract no longer imports the backend GPUI role table;
  //    the portable role vocabulary lives in the ir layer for both consumers.
  const gpuiRoles = r.files.find((file) => file.path === 'ir/gpui-roles.ts');
  assert.ok(gpuiRoles, 'ir/gpui-roles.ts scanned on latest main');
  assert.equal(gpuiRoles.layer, 'ir');
  assert.ok(
    !r.violations.value.some(
      (v) => v.from === 'target-description.ts' || v.to === 'targets/gpui-roles.ts'
    ),
    'target-description.ts has no value leak to targets/gpui-roles.ts'
  );
  // 2. Target descriptor contract no longer derives DOM factory names from the
  //    runtime bridge with keyof typeof.
  assert.ok(
    !r.violations.typeOnly.some(
      (v) => v.from === 'target-description.ts' || v.to === 'support/native-controls.ts'
    ),
    'target-description.ts has no type-only leak to support/native-controls.ts'
  );
  // 3. Host runtime value reader no longer imports semantic value-domain predicates:
  // canonical predicates come from @proto.ui/core/internal (outside compiler/src), so
  // support/values.ts has no cross-layer violations and runtime-bridge has zero outgoing ones.
  assert.ok(
    !r.files.some((f) => f.path === 'support/value-domain.ts'),
    'special-case support/value-domain.ts module is removed from compiler/src'
  );
  assert.ok(
    !r.violations.all.some((v) => v.from === 'support/values.ts' || v.to === 'support/values.ts'),
    'support/values.ts is absent as a cross-layer violation endpoint'
  );
  assert.ok(
    !r.violations.all.some((v) => v.fromLayer === 'runtime-bridge'),
    'runtime-bridge has zero outgoing cross-layer violations'
  );
  assert.ok(
    !r.unresolvedImports.some((u) => u.reason === 'missing-target'),
    'no unresolved relative imports with missing-target reason'
  );

  // Accidental violations caused by mislabeling are gone:
  // frontend.ts -> frontend/* no longer parser -> lowering; parser has no outgoing violations.
  assert.ok(
    !r.violations.all.some((v) => v.fromLayer === 'parser'),
    'parser has no cross-layer violations'
  );
  assert.ok(
    !r.violations.all.some((v) => v.to === 'target-description.ts'),
    'middle.ts / capabilities.ts reading target descriptor contract is canonical, not a violation'
  );
  assert.ok(
    !r.violations.all.some((v) => v.fromLayer === 'semantic' && v.toLayer === 'runtime-bridge'),
    'semantic validators never import runtime-bridge support modules'
  );
  assert.equal(
    r.cycles.value.length,
    0,
    'no value cross-layer file cycles after descriptor mapping fix'
  );
  assert.equal(
    r.cycles.all.length,
    0,
    'no all-edge cross-layer file cycles after descriptor mapping fix'
  );
});

test('remediation register partitions synthetic multi-cluster violations and cycles deterministically', (t) => {
  const dir = makeFixture(t, {
    'ir/bad-a1.ts': "import { p } from '../backend/p1.ts';\nexport const a1 = p;\n",
    'backend/p1.ts':
      "import { a1 } from '../ir/bad-a1.ts';\nexport const p = 1;\nexport const pEcho = a1;\n",
    'ir/bad-a2.ts': "import { q } from '../backend/q.ts';\nexport const a2 = q;\n",
    'backend/q.ts': 'export const q = 7;\n',
    'ir/bad-type.ts':
      "import type { RtShape } from '../support/rt.ts';\nexport type X = RtShape;\n",
    'semantic/s1.ts': "import { rt } from '../support/rt.ts';\nexport const s1 = rt;\n",
    'semantic/s2.ts': "import { rt } from '../support/rt.ts';\nexport const s2 = rt + 1;\n",
    'lowering/l1.ts': "import { q } from '../backend/q.ts';\nexport const l1 = q;\n",
    'support/rt.ts': 'export const rt = 42;\nexport interface RtShape { a: number }\n',
    'ir/loop-ir.ts':
      "import type { S3 } from '../semantic/s3.ts';\nexport interface II { s?: S3 }\nexport const iv = 5;\n",
    'semantic/s3.ts':
      "import { iv } from '../ir/loop-ir.ts';\nexport type S3 = number;\nexport const s3 = iv;\n",
    'middle.ts': 'export const planTask = (x: number): number => x + 1;\n',
    'emit/uses-middle.ts':
      "import { planTask } from '../middle.ts';\nexport const u = planTask(1);\n",
    'emit/gen.ts': [
      'declare const name: string;',
      'declare const componentName: string;',
      'export function gen(): string {',
      '  const code = `const ${name} = 1;`;',
      '  switch (componentName) {',
      "    case 'Button': return code;",
      "    case 'TextField': return name;",
      '  }',
      "  return '';",
      '}',
    ].join('\n'),
  });

  const r1 = analyzeLayerGraph(dir);
  const r2 = analyzeLayerGraph(dir);
  assert.deepEqual(r1.remediationTasks, r2.remediationTasks);
  assert.deepEqual(r1.registerSummary, r2.registerSummary);
  assert.deepEqual(r1.deletionTasks, r1.remediationTasks);
  assert.equal(renderJson(r1), renderJson(r2));

  // Fixture ground truth: 7 disallowed edges across 5 distinct boundary directions.
  assert.equal(r1.violations.all.length, 7);
  assert.equal(r1.violations.value.length, 5);
  assert.equal(r1.violations.typeOnly.length, 2);
  assert.equal(r1.cycles.value.length, 1);
  assert.ok(r1.cycles.all.length >= 2 && r1.cycles.all.length > r1.cycles.value.length);

  // Register summary contract.
  const s = r1.registerSummary;
  assert.deepEqual(Object.keys(s), [
    'violationCount',
    'cycleCount',
    'taskCount',
    'assignedViolationCount',
    'unassignedViolationCount',
    'unregisteredCycleEdgeCount',
  ]);
  assert.equal(s.violationCount, r1.violations.all.length);
  assert.equal(s.cycleCount, r1.cycles.all.length);
  assert.equal(s.taskCount, r1.remediationTasks.length);
  assert.equal(s.assignedViolationCount, s.violationCount);
  assert.equal(s.unassignedViolationCount, 0);
  assert.equal(s.unregisteredCycleEdgeCount, 0);

  // Exact 1-partition: each violation record's id appears in EXACTLY ONE task's violationIds.
  const tasks = r1.remediationTasks;
  const violById = new Map(r1.violations.all.map((v) => [v.id, v]));
  assert.equal(violById.size, r1.violations.all.length);
  for (const v of r1.violations.all) {
    assert.match(v.id, /^L99-VIO-\d{4}$/);
    const holders = tasks.filter((task) => task.violationIds.includes(v.id));
    assert.equal(holders.length, 1, `violation ${v.id} in exactly one task`);
    assert.equal(holders[0].kind, 'cross-layer-violation');
  }
  const flatIds = tasks.flatMap((task) => task.violationIds);
  assert.equal(flatIds.length, r1.violations.all.length);
  assert.equal(new Set(flatIds).size, r1.violations.all.length);

  // Task schema, deterministic sequential IDs, bounded cluster sizes and cross-links.
  const byKind = new Set(tasks.map((task) => task.kind));
  for (const k of REMEDIATION_TASK_KINDS)
    assert.ok(byKind.has(k), `fixture exercises task kind ${k}`);
  tasks.forEach((task, i) => {
    assert.equal(task.taskId, `L99-1-TASK-${String(i + 1).padStart(2, '0')}`);
    assert.ok(REMEDIATION_TASK_KINDS.includes(task.kind));
    assert.ok(CANONICAL_LAYERS.includes(task.fromLayer) && CANONICAL_LAYERS.includes(task.toLayer));
    assert.equal(typeof task.title, 'string');
    assert.ok(task.title.length > 0);
    assert.ok(Array.isArray(task.violationIds));
    assert.equal(task.violationCount, task.violationIds.length);
    assert.ok(Array.isArray(task.files) && task.files.length > 0);
    assert.deepEqual(task.files, [...new Set(task.files)].sort());
    assert.equal(typeof task.evidenceSummary, 'string');
    assert.ok(task.evidenceSummary.length > 20);
    assert.equal(typeof task.proposedAction, 'string');
    assert.ok(task.proposedAction.length > 40);
    assert.equal(task.trackedAs, 'registered-in-report-and-Life-baseline');
    if (task.kind === 'cross-layer-violation') {
      assert.ok(task.violationCount > 0 && task.violationCount <= 20);
      for (const id of task.violationIds) {
        const v = violById.get(id);
        assert.equal(v.fromLayer, task.fromLayer);
        assert.equal(v.toLayer, task.toLayer);
      }
    } else {
      assert.deepEqual(task.violationIds, []);
      assert.equal(task.violationCount, 0);
    }
  });

  // Multi-violation clusters really group >1 violation into one task (not 1 task per edge).
  assert.ok(
    tasks.some((task) => task.kind === 'cross-layer-violation' && task.violationCount >= 2)
  );

  // Cycle coverage: every reported file SCC has a matching layer-cycle task with witness edges listed.
  r1.cycles.all.forEach((cycle, idx) => {
    const matches = tasks.filter(
      (task) =>
        task.kind === 'layer-cycle' &&
        task.cycleScope === 'file-scc' &&
        task.cycleEdgeKind === 'all' &&
        task.cycleIndex === idx
    );
    assert.equal(matches.length, 1, `file cycle ${idx} has one all-edge cycle task`);
    const ct = matches[0];
    assert.deepEqual(ct.files, [...cycle.files].sort());
    for (const we of cycle.witnessEdges) {
      assert.ok(
        ct.cycleEdges.some(
          (ce) =>
            ce.from === we.from &&
            ce.to === we.to &&
            ce.line === we.line &&
            ce.typeOnly === we.typeOnly
        ),
        `witness edge ${we.from}:${we.line}->${we.to} registered in ${ct.taskId}`
      );
    }
  });

  // Cycles with allowed back-edges are NOT all violation-covered, yet zero cycle edges are unregistered
  // because layer-cycle tasks explicitly register their non-violating cycleEdges.
  const nonPureCycles = tasks.filter(
    (task) => task.kind === 'layer-cycle' && !task.allCycleEdgesCoveredByViolations
  );
  assert.ok(nonPureCycles.length > 0, 'fixture has cycles with non-violating allowed back-edges');
  assert.ok(nonPureCycles.every((task) => task.nonViolationCycleEdgeCount > 0));
  assert.ok(
    nonPureCycles.every(
      (task) =>
        task.nonViolationCycleEdgeCount + task.violationCoveredCycleEdgeCount ===
        task.cycleEdges.length
    )
  );

  // Bidirectional taskId linkage between cycle tasks and violation tasks.
  const taskById = new Map(tasks.map((task) => [task.taskId, task]));
  for (const ct of tasks.filter((task) => task.kind === 'layer-cycle')) {
    for (const vtId of ct.coveredByViolationTaskIds) {
      const vt = taskById.get(vtId);
      assert.ok(vt && vt.kind === 'cross-layer-violation');
      assert.ok(vt.cycleTaskIds.includes(ct.taskId));
    }
  }

  // Markdown contains compact register table; renderMarkdown also works on legacy-shaped objects.
  const md = renderMarkdown(r1);
  assert.ok(md.includes('## Remediation task register'));
  assert.ok(md.includes('unassignedViolationCount=0'));
  assert.ok(md.includes('unregisteredCycleEdgeCount=0'));
  for (const task of tasks) assert.ok(md.includes(task.taskId));
  const { remediationTasks, deletionTasks, registerSummary, ...legacy } = r1;
  assert.ok(remediationTasks && deletionTasks && registerSummary);
  const legacyMd = renderMarkdown(legacy);
  assert.ok(legacyMd.includes('## Remediation task register'));
  assert.ok(legacyMd.includes('unassignedViolationCount=0'));
  // Round-trip through serialized JSON (which carries remediationTasks) is byte-identical.
  assert.equal(renderMarkdown(JSON.parse(renderJson(r1))), md);

  // Direct buildRemediationRegister works on plain objects lacking preassigned violation ids.
  const plainInput = {
    violations: {
      all: [
        {
          from: 'x1.ts',
          to: 'y1.ts',
          fromLayer: 'ir',
          toLayer: 'backend',
          toSubLayer: 'emit',
          line: 1,
          typeOnly: false,
        },
        {
          from: 'x2.ts',
          to: 'y2.ts',
          fromLayer: 'ir',
          toLayer: 'backend',
          toSubLayer: 'emit',
          line: 2,
          typeOnly: false,
        },
        {
          from: 'm1.ts',
          to: 'n1.ts',
          fromLayer: 'parser',
          toLayer: 'lowering',
          toSubLayer: 'middle',
          line: 3,
          typeOnly: true,
        },
      ],
    },
    cycles: { value: [], all: [] },
  };
  const b1 = buildRemediationRegister(plainInput);
  const b2 = buildRemediationRegister(plainInput);
  assert.deepEqual(b1, b2);
  assert.equal(b1.registerSummary.violationCount, 3);
  assert.equal(b1.registerSummary.assignedViolationCount, 3);
  assert.equal(b1.registerSummary.unassignedViolationCount, 0);
  assert.equal(b1.registerSummary.unregisteredCycleEdgeCount, 0);
});

test('real packages/compiler/src register has zero unassigned violations and unregistered cycle edges', () => {
  const r = analyzeLayerGraph(REAL_SRC);
  const { registerSummary, remediationTasks } = r;
  assert.equal(registerSummary.unassignedViolationCount, 0);
  assert.equal(registerSummary.unregisteredCycleEdgeCount, 0);
  assert.equal(registerSummary.assignedViolationCount, registerSummary.violationCount);
  assert.equal(registerSummary.violationCount, r.violations.all.length);
  assert.equal(registerSummary.cycleCount, r.cycles.all.length);
  assert.equal(registerSummary.taskCount, remediationTasks.length);
  assert.ok(remediationTasks.length > 0);

  for (const v of r.violations.all) {
    const count = remediationTasks.filter((task) => task.violationIds.includes(v.id)).length;
    assert.equal(
      count,
      1,
      `real violation ${v.id} (${v.from}:${v.line}->${v.to}) in exactly one task`
    );
  }
  assert.deepEqual(r.deletionTasks, remediationTasks);

  // Every reported file and layer-projection cycle is registered by at least one layer-cycle task.
  const cycleTasks = remediationTasks.filter((task) => task.kind === 'layer-cycle');
  assert.equal(
    cycleTasks.filter((t) => t.cycleScope === 'file-scc' && t.cycleEdgeKind === 'all').length,
    r.cycles.all.length
  );
  assert.equal(
    cycleTasks.filter((t) => t.cycleScope === 'file-scc' && t.cycleEdgeKind === 'value').length,
    r.cycles.value.length
  );
  assert.equal(
    cycleTasks.filter((t) => t.cycleScope === 'layer-projection' && t.cycleEdgeKind === 'all')
      .length,
    r.cycles.layerProjection.all.length
  );
  assert.equal(
    cycleTasks.filter((t) => t.cycleScope === 'layer-projection' && t.cycleEdgeKind === 'value')
      .length,
    r.cycles.layerProjection.value.length
  );

  // Pure middle-end helpers live outside middle.ts, so emit modules no longer import it at runtime.
  const emitMiddleValueEdges = r.crossLayerEdges.filter(
    (e) =>
      e.fromLayer === 'backend' &&
      e.toLayer === 'lowering' &&
      e.to === 'middle.ts' &&
      !e.typeOnly &&
      typeof e.from === 'string' &&
      e.from.startsWith('emit/')
  );
  assert.equal(
    emitMiddleValueEdges.length,
    0,
    'emit modules have no value coupling to lowering middle.ts'
  );

  const md = renderMarkdown(r);
  assert.ok(md.includes('## Remediation task register'));
  assert.ok(md.includes('unassignedViolationCount=0'));
  assert.ok(md.includes('unregisteredCycleEdgeCount=0'));
  assert.ok(md.includes('| Task ID | Kind | Layers | Violations | Title / proposed action |'));
  for (const t of remediationTasks) assert.ok(md.includes(t.taskId), `Markdown lists ${t.taskId}`);
  const mdBytes = Buffer.byteLength(md, 'utf8');
  assert.ok(
    mdBytes >= 18_000 && mdBytes <= 40_000,
    `Markdown stays compact (got ${mdBytes} bytes)`
  );
});
