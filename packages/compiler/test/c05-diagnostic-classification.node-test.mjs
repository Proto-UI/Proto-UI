// C05 diagnostic classification: unsupported authoring semantics, authoring value domains,
// externs and host capabilities must be classified explicitly and must never produce legacy
// output on refusal. Static inspection only:
// node --test packages/compiler/test/c05-diagnostic-classification.node-test.mjs
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { runCompileCli } from '../src/compile-cli.mjs';
import {
  AUTHORING_DECLARATIONS,
  analyzeProtoProgram,
  createProtoProgram,
  PROTO_TARGETS,
} from '../src/frontend.ts';
import { analyzeComponent } from '../src/middle.ts';
import { produceComponentIR } from '../src/producer.ts';
import { requireExternBinding } from '../src/targets/extern-bindings.ts';
import { emitFlutter } from '../src/targets/flutter.ts';
import { emitGpui } from '../src/targets/gpui.ts';
import { emitReact } from '../src/targets/react.ts';
import { ComponentIRDiagnostic, validateComponent } from '../src/targets/validate.ts';
import { emitVue2 } from '../src/targets/vue2.ts';
import { emitVue3 } from '../src/targets/vue3.ts';
import { emitWebComponents } from '../src/targets/web-components.ts';

const TARGETS = ['react', 'vue3', 'vue2', 'web-components', 'gpui', 'flutter'];
assert.deepEqual([...PROTO_TARGETS].sort(), [...TARGETS].sort());

const EMITTERS = {
  react: emitReact,
  vue3: emitVue3,
  vue2: emitVue2,
  'web-components': emitWebComponents,
  gpui: emitGpui,
  flutter: emitFlutter,
};

const probeFile = fileURLToPath(
  new URL('./fixtures/c05-diagnostic-classification.proto.ts', import.meta.url)
);

function compileSource(source) {
  const program = createProtoProgram({
    rootNames: [probeFile],
    sourceOverrides: { [probeFile]: source },
    compilerOptions: { paths: { '@proto.ui/core/authoring': [AUTHORING_DECLARATIONS] } },
  });
  return {
    analysis: analyzeProtoProgram(program),
    production: produceComponentIR(program, { fileName: probeFile, publicName: 'C05Probe' }),
  };
}

function assertCategory(error, expected, label = '') {
  assert.ok(error instanceof ComponentIRDiagnostic, `${label}: ${error}`);
  assert.equal(error.category, expected, label);
  return error;
}

function tempProject(t, source) {
  const cwd = mkdtempSync(path.join(tmpdir(), 'proto-c05-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const entry = path.join(cwd, 'entry.proto.ts');
  const project = path.join(cwd, 'tsconfig.json');
  const output = path.join(cwd, 'component.out');
  writeFileSync(entry, source);
  writeFileSync(
    project,
    JSON.stringify({
      compilerOptions: { paths: { '@proto.ui/core/authoring': [AUTHORING_DECLARATIONS] } },
      files: ['entry.proto.ts'],
    })
  );
  return {
    entry,
    project,
    output,
    async compile(target) {
      const sentinel = 'published output before compile\n';
      writeFileSync(output, sentinel);
      let stdout = '';
      let stderr = '';
      const code = await runCompileCli(
        [entry, '--project', project, '--target', target, '--out', output],
        {
          stdout: {
            write: (text) => {
              stdout += text;
            },
          },
          stderr: {
            write: (text) => {
              stderr += text;
            },
          },
        }
      );
      assert.equal(stdout, '', `${target} wrote stdout on an unavailable source`);
      assert.equal(readFileSync(output, 'utf8'), sentinel, `${target} replaced published output`);
      return { code, stderr };
    },
  };
}

const sourceInvalid = `
import { definePrototype } from '@proto.ui/core/authoring';
export default definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } }, name: 'c05-source-invalid', setup(def) {
  const count = def.state.define<number>('count', { initialize: () => 0 });
  const label = def.derive('label', read => read.get(count) ? 'on' : 'off');
  return view => view.el('span', {}, [view.get(label)]);
} });
`;

test('unsupported authoring semantics classify every target as source-invalid and write no output', async (t) => {
  const direct = compileSource(sourceInvalid);
  const invalid = direct.analysis.diagnostics.find(
    (item) => item.category === 'source-invalid' && item.code === 'PUI_BOOL_CONDITION'
  );
  assert.ok(invalid, JSON.stringify(direct.analysis.diagnostics));
  assert.equal(direct.analysis.sourceValid, false);
  for (const target of TARGETS) {
    assert.deepEqual(
      direct.analysis.targets[target],
      { compilable: false, reason: 'source-invalid' },
      target
    );
  }
  assert.equal(direct.production.status, 'unavailable');
  assert.equal(direct.production.component, undefined);
  assert.ok(
    direct.production.diagnostics.length > 0 &&
      direct.production.diagnostics.every((item) => item.category === 'source-invalid'),
    JSON.stringify(direct.production.diagnostics)
  );

  const project = tempProject(t, sourceInvalid);
  for (const target of TARGETS) {
    const result = await project.compile(target);
    assert.equal(result.code, 1, `${target}: ${result.stderr}`);
    assert.match(result.stderr, /\[PUI_BOOL_CONDITION\] \(source-invalid\)/, target);
    assert.doesNotMatch(
      result.stderr,
      /\(compiler-missing|\(backend-missing|\(extern-unbound/,
      target
    );
  }

  // Negative control: an explicit boolean predicate in the same component compiles normally.
  const control = compileSource(
    sourceInvalid.replace('read.get(count) ?', 'read.get(count) > 0 ?')
  );
  assert.equal(control.analysis.sourceValid, true, JSON.stringify(control.analysis.diagnostics));
  assert.equal(
    control.production.status,
    'produced',
    JSON.stringify(control.production.diagnostics)
  );
});

const compilerMissing = `
import { definePrototype } from '@proto.ui/core/authoring';
type Domain = 1 | 2;
export default definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } }, name: 'c05-compiler-missing', setup(def) {
  const value = def.state.define<Domain>('value', { initialize: () => 1 });
  def.expose.state('value', value);
  return view => view.el('span', {}, ['visible']);
} });
`;

test('unsupported authoring value domains classify every target as compiler-missing without output', async (t) => {
  const direct = compileSource(compilerMissing);
  assert.equal(direct.production.status, 'unavailable');
  assert.equal(direct.production.component, undefined);
  assert.ok(
    direct.production.diagnostics.length > 0 &&
      direct.production.diagnostics.every((item) => item.category === 'compiler-missing'),
    JSON.stringify(direct.production.diagnostics)
  );
  assert.ok(
    direct.production.diagnostics.some((item) => item.capabilityKey === 'producer/value-type'),
    JSON.stringify(direct.production.diagnostics)
  );
  assert.ok(!direct.analysis.diagnostics.some((item) => item.category === 'source-invalid'));

  const project = tempProject(t, compilerMissing);
  for (const target of TARGETS) {
    const result = await project.compile(target);
    assert.equal(result.code, 2, `${target}: ${result.stderr}`);
    assert.match(
      result.stderr,
      /\[PUI_COMPILER_MISSING\] \(compiler-missing: producer\/value-type\)/,
      target
    );
    assert.doesNotMatch(
      result.stderr,
      /\(source-invalid|\(backend-missing|\(extern-unbound/,
      target
    );
  }

  // Negative control: widening the same state to number compiles and validates.
  const control = compileSource(
    compilerMissing.replace('type Domain = 1 | 2;', 'type Domain = number;')
  );
  assert.equal(
    control.production.status,
    'produced',
    JSON.stringify(control.production.diagnostics)
  );
  assert.deepEqual(validateComponent(control.production.component), []);
});

const irSource = { file: 'c05-diagnostic-classification.proto.ts', start: 12, end: 24 };
const irBinding = (id, type) => ({ id, name: id, type, source: irSource });

function styleRuleComponent(root) {
  return {
    version: 6,
    rootSurface: {
      resolution: { kind: 'host' },
      layout: {
        kind: 'explicit',
        targets: {
          react: 'block',
          vue3: 'block',
          vue2: 'block',
          'web-components': 'block',
          gpui: 'box',
          flutter: 'box',
        },
      },
      source: irSource,
    },
    id: 'c05-style-rule',
    name: 'C05StyleRule',
    source: irSource,
    types: [],
    keys: [],
    externs: [],
    components: [],
    props: [],
    consumes: [],
    provides: [],
    signals: [],
    fields: [],
    tasks: [],
    created: [],
    projections: [],
    actions: [],
    capabilities: [
      {
        kind: 'style-rule',
        inputs: [
          { name: 'when', fn: 'enabled', source: irSource },
          { name: 'style', fn: 'tokens', source: irSource },
        ],
        source: irSource,
      },
    ],
    behaviors: [
      {
        binding: irBinding('enabled', 'bool'),
        phase: 'pure',
        params: [],
        dependencies: [],
        body: [
          {
            kind: 'return',
            value: { kind: 'lit', value: { kind: 'bool', value: true } },
            source: irSource,
          },
        ],
      },
      {
        binding: irBinding('tokens', 'tokens'),
        phase: 'pure',
        params: [],
        dependencies: [],
        body: [
          {
            kind: 'return',
            value: { kind: 'lit', value: { kind: 'tokens', values: ['active'] } },
            source: irSource,
          },
        ],
      },
    ],
    view:
      root === 'slot'
        ? { kind: 'slot', source: irSource }
        : { kind: 'element', tag: root, children: [], source: irSource },
  };
}

test('missing explicit root layout mappings are backend-missing before host realization', () => {
  const rejected = styleRuleComponent('slot');
  rejected.rootSurface.layout = { kind: 'explicit', targets: { 'web-components': 'block' } };
  validateComponent(rejected);

  for (const target of TARGETS) {
    if (target === 'web-components') {
      const unit = analyzeComponent(rejected, target);
      assert.ok(unit.bodies.get(rejected.id)?.realizations.has('style-rule'), target);
      assert.ok(EMITTERS[target](rejected).length > 0, target);
      continue;
    }
    assert.throws(
      () => EMITTERS[target](rejected),
      (error) => {
        assertCategory(error, 'backend-missing', target);
        assert.equal(error.code, 'host-lowering', target);
        assert.deepEqual(error.source, irSource, target);
        assert.deepEqual(error.bindings, [rejected.id], target);
        assert.match(error.message, /has no explicit layout mapping/, target);
        return true;
      },
      target
    );
  }

  // Negative control: the same portable capability on a supported root is admitted everywhere.
  const supported = styleRuleComponent('slot');
  validateComponent(supported);
  for (const target of TARGETS) {
    const unit = analyzeComponent(supported, target);
    assert.ok(unit.bodies.get(supported.id)?.realizations.has('style-rule'), target);
  }

  // Negative control: a real backend-missing diagnostic is rejected under every other category.
  let diagnostic;
  try {
    emitReact(rejected);
  } catch (error) {
    diagnostic = error;
  }
  assert.ok(diagnostic instanceof ComponentIRDiagnostic);
  assert.equal(assertCategory(diagnostic, 'backend-missing').code, 'host-lowering');
  for (const wrong of ['source-invalid', 'compiler-missing', 'extern-unbound']) {
    assert.throws(
      () => assertCategory(diagnostic, wrong),
      (error) => error instanceof assert.AssertionError,
      wrong
    );
  }
});

const externSource = `
import { declareExtern, definePrototype } from '@proto.ui/core/authoring';
const readLabel = declareExtern<[key: string], string>({
  name: 'c05.load',
  effect: 'after-state-commit',
  lifetime: 'task',
  async: true,
  targets: ['react', 'gpui', 'vue2', 'vue3', 'web-components', 'flutter'],
});
export default definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } }, name: 'c05-extern', setup(def) {
  const label = def.state.define<string>('label', { initialize: () => '' });
  const load = def.task('load', { policy: 'latest' }, async task => {
    const value = await task.await(readLabel, 'main');
    task.set(label, value);
  });
  const refresh = def.action('refresh', run => { run.start(load); });
  def.lifecycle.onCreated(refresh);
  return view => view.el('span', {}, [view.get(label)]);
} });
`;

const BINDINGS = {
  react: { module: './c05-extern', export: 'readLabel' },
  vue3: { module: './c05-extern', export: 'readLabel' },
  vue2: { module: './c05-extern', export: 'readLabel' },
  'web-components': { module: './c05-extern', export: 'readLabel' },
  gpui: { path: 'crate::c05::read_label' },
  flutter: { import: 'package:c05/load.dart', name: 'readLabel' },
};

test('missing extern bindings stay extern-unbound on every target instead of falling back', () => {
  const direct = compileSource(externSource);
  assert.equal(direct.analysis.sourceValid, true, JSON.stringify(direct.analysis.diagnostics));
  assert.equal(direct.production.status, 'produced', JSON.stringify(direct.production.diagnostics));
  const component = direct.production.component;
  const reached = validateComponent(component);
  assert.equal(reached.length, 1);
  const [external] = reached;
  assert.equal(external.extern.name, 'c05.load');
  assert.deepEqual([...external.extern.targets].sort(), [...TARGETS].sort());

  for (const target of TARGETS) {
    assert.throws(
      () => EMITTERS[target](component),
      (error) => {
        assertCategory(error, 'extern-unbound', target);
        assert.equal(error.code, 'extern-unbound', target);
        assert.ok(
          error.message.includes(`Register extern "c05.load" for target ${target}`),
          `${target}: ${error.message}`
        );
        assert.ok(error.bindings.length > 0, target);
        return true;
      },
      target
    );

    const undeclared = structuredClone(component);
    undeclared.externs[0].targets = TARGETS.filter((candidate) => candidate !== target);
    assert.throws(
      () => EMITTERS[target](undeclared),
      (error) => {
        assertCategory(error, 'extern-unbound', target);
        assert.equal(error.code, 'extern-unbound', target);
        assert.ok(
          error.message.includes(`Extern c05.load does not declare target ${target}`),
          `${target}: ${error.message}`
        );
        return true;
      },
      target
    );

    // Negative control: a valid binding resolves for the target instead of rejecting.
    const binding = BINDINGS[target];
    assert.deepEqual(
      requireExternBinding(
        external.extern,
        target,
        { 'c05.load': binding },
        external.source,
        external.callPath
      ),
      binding,
      target
    );
    assert.throws(
      () =>
        requireExternBinding(
          external.extern,
          target,
          { 'c05.load': { wrong: 'shape' } },
          external.source,
          external.callPath
        ),
      (error) => {
        assertCategory(error, 'extern-unbound', target);
        return true;
      },
      target
    );
  }
});
