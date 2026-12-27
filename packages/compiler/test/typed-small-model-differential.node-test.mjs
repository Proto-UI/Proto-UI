import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createProtoProgram } from '@proto.ui/compiler/frontend';
import { AUTHORING_DECLARATIONS, produceComponentIR } from '@proto.ui/compiler/producer';
import { validateComponent } from '@proto.ui/compiler/targets/validate';
import { emitReact } from '@proto.ui/compiler/targets/react';
import { emitVue3 } from '@proto.ui/compiler/targets/vue3';
import { emitVue2 } from '@proto.ui/compiler/targets/vue2';
import { emitWebComponents } from '@proto.ui/compiler/targets/web-components';
import { emitGpui } from '@proto.ui/compiler/targets/gpui';
import { emitFlutter } from '@proto.ui/compiler/targets/flutter';
import { lowerReference } from './reference/lower.mjs';

const CASE_COUNT = 12;

const COMPARISONS = [
  ['===', (left, right) => left === right],
  ['>', (left, right) => left > right],
  ['>=', (left, right) => left >= right],
  ['<', (left, right) => left < right],
  ['<=', (left, right) => left <= right],
];

const TYPESCRIPT_TARGETS = [
  ['react', emitReact, '.tsx'],
  ['vue3', emitVue3, '.ts'],
  ['vue2', emitVue2, '.ts'],
  ['web-components', emitWebComponents, '.ts'],
];

const OTHER_TARGETS = [
  ['gpui', emitGpui],
  ['flutter', emitFlutter],
];

function xorshift32(seed) {
  let state = seed >>> 0;
  return (bound) => {
    state ^= state << 13;
    state >>>= 0;
    state ^= state >>> 17;
    state >>>= 0;
    state ^= state << 5;
    state >>>= 0;
    return state % bound;
  };
}

function numberExpression(rng, depth, receiver) {
  if (depth <= 0 || rng(3) === 0) {
    if (rng(2) === 0)
      return {
        source: `${receiver}.get(count)`,
        evaluate: (count) => count,
      };
    const value = rng(7) - 3;
    return {
      source: value < 0 ? `(${value})` : String(value),
      evaluate: () => value,
    };
  }
  const left = numberExpression(rng, depth - 1, receiver);
  const right = numberExpression(rng, depth - 1, receiver);
  const op = ['+', '-', '*'][rng(3)];
  const evaluate =
    op === '+'
      ? (count) => left.evaluate(count) + right.evaluate(count)
      : op === '-'
        ? (count) => left.evaluate(count) - right.evaluate(count)
        : (count) => left.evaluate(count) * right.evaluate(count);
  return { source: `(${left.source} ${op} ${right.source})`, evaluate };
}

function caseSpecs() {
  const rng = xorshift32(0x5eed1731);
  const cases = [];
  for (let index = 0; index < CASE_COUNT; index += 1) {
    const template = index % 2;
    const initial = rng(7) - 3;
    const step = [-3, -2, -1, 1, 2, 3][rng(6)];
    const initialOverride = initial + 1 + rng(3);
    const stepOverride = [-2, -1, 1, 2][rng(4)];
    const low = `below-${index}`;
    const high = `above-${index}`;
    const [comparison, compare] = COMPARISONS[rng(COMPARISONS.length)];
    const receiver = template === 0 ? 'read' : 'view';
    const left = numberExpression(rng, 2, receiver);
    const right = numberExpression(rng, 1, receiver);
    const predicate = `${left.source} ${comparison} ${right.source}`;
    const publicName = `SmallCase${index}`;
    const source =
      template === 0
        ? `import { definePrototype } from '@proto.ui/core/authoring';

export default definePrototype({
  rootSurface: {resolution:{kind:'declared',tag:'span'},layout:{kind:'explicit',targets:{}}}, name: 'small-model-${index}',
  setup(def) {
    const props = def.props.define({
      initial: { type: 'number', default: ${initial} },
      step: { type: 'number', default: ${step} },
    });
    const count = def.state.define<number>('count', { initialize: read => read.get(props.initial) });
    const label = def.derive('label', read => (${predicate}) ? '${high}' : '${low}');
    const advance = def.action('advance', run => {
      run.set(count, run.get(count) + run.get(props.step));
    });
    def.expose.state('count', count);
    def.expose.state('label', label);
    def.expose.action('advance', advance);
    return view => view.get(label);
  },
});
`
        : `import { definePrototype } from '@proto.ui/core/authoring';

export default definePrototype({
  rootSurface: {resolution:{kind:'declared',tag:'button'},layout:{kind:'explicit',targets:{}}}, name: 'small-model-${index}',
  setup(def) {
    const count = def.state.define<number>('count', { initialize: () => ${initial} });
    const advance = def.action('advance', run => {
      run.set(count, run.get(count) + (${step}));
    });
    def.expose.state('count', count);
    def.expose.action('advance', advance);
    def.event.on('press.commit', advance);
    return view => (${predicate}) ? '${high}' : '${low}';
  },
});
`;
    cases.push({
      index,
      template,
      publicName,
      initial,
      step,
      initialOverride,
      stepOverride,
      low,
      high,
      left,
      right,
      compare,
      source,
    });
  }
  return cases;
}

const CASES = caseSpecs();

function expectedText(spec, count) {
  return spec.compare(spec.left.evaluate(count), spec.right.evaluate(count)) ? spec.high : spec.low;
}

function assertionLabel(spec, suffix) {
  return `case ${spec.index} (template ${spec.template}, ${suffix})`;
}

function propIds(ir) {
  const byName = new Map(ir.props.map((prop) => [prop.name, prop.id]));
  return {
    initial: byName.get('initial'),
    step: byName.get('step'),
  };
}

function assertProjection(root, spec, count, label) {
  assert.equal(root.handle.count, count, `${label}: exposed count`);
  assert.equal(root.text, expectedText(spec, count), `${label}: rendered text`);
  if (spec.template === 0)
    assert.equal(root.handle.label, expectedText(spec, count), `${label}: exposed label`);
}

function handleDrive(root) {
  return root.handle.advance();
}

function eventDrive(root) {
  const receipt = root.dispatch('press.commit');
  assert.equal(receipt.status, 'delivered');
  assert.equal(receipt.actions.length, 1);
  return receipt.actions[0];
}

function assertReferenceSequence(root, spec, initial, step, drive, label) {
  let count = initial;
  assertProjection(root, spec, count, label);
  for (let turn = 1; turn <= 3; turn += 1) {
    assert.deepEqual(drive(root), { status: 'committed' }, `${label}: action ${turn}`);
    count += step;
    assertProjection(root, spec, count, label);
  }
  return count;
}

function assertSourceParses(label, target, source, extension) {
  const file = ts.createSourceFile(
    `small-model-${target}${extension}`,
    source,
    ts.ScriptTarget.ES2022,
    true,
    extension === '.tsx' ? ts.ScriptKind.TSX : ts.ScriptKind.TS
  );
  assert.deepEqual(file.parseDiagnostics, [], `${label}: ${target} emitted invalid TypeScript`);
}

function markupText(markup, label) {
  const match = /^<[a-z]+(?:\s[^>]*)?>([^<]*)<\/[a-z]+>$/.exec(markup);
  assert.ok(match, `${label}: unexpected rendered markup ${JSON.stringify(markup)}`);
  return match[1];
}

async function compileCase(programs, spec) {
  const fileName = `case${spec.index}.ts`;
  await writeFile(path.join(programs, fileName), spec.source);
  const program = createProtoProgram({
    currentDirectory: programs,
    rootNames: [fileName],
    compilerOptions: { paths: { '@proto.ui/core/authoring': [AUTHORING_DECLARATIONS] } },
  });
  const produced = produceComponentIR(program, { fileName, publicName: spec.publicName });
  assert.equal(
    produced.status,
    'produced',
    `${assertionLabel(spec, 'produce')}: ${JSON.stringify(produced.diagnostics)}`
  );
  return produced.component;
}

async function workspace(t) {
  const directory = await mkdtemp(path.join(tmpdir(), 'proto-typed-small-model-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const modules = path.join(directory, 'node_modules');
  await mkdir(path.join(modules, '@proto.ui'), { recursive: true });
  await symlink(
    fileURLToPath(new URL('../', import.meta.url)),
    path.join(modules, '@proto.ui', 'compiler'),
    'dir'
  );
  await symlink(
    path.dirname(createRequire(import.meta.url).resolve('react/package.json')),
    path.join(modules, 'react'),
    'dir'
  );
  const programs = path.join(directory, 'programs');
  const runtime = path.join(directory, 'runtime');
  await mkdir(programs);
  await mkdir(runtime);
  return { directory, programs, runtime };
}

test('deterministic typed small-model programs agree with an independent model, the reference, and every target', async (t) => {
  const { programs, runtime } = await workspace(t);

  for (const spec of CASES) {
    const label = assertionLabel(spec, 'compile');
    const ir = await compileCase(programs, spec);
    assert.deepEqual(validateComponent(ir), [], `${label}: generated IR reaches no externs`);

    const emitted = new Map();
    for (const [target, emit, extension] of TYPESCRIPT_TARGETS) {
      const output = emit(ir);
      assertSourceParses(label, target, output, extension);
      emitted.set(target, output);
    }
    for (const [target, emit] of OTHER_TARGETS) {
      const output = emit(ir);
      assert.equal(typeof output, 'string', `${label}: ${target} output`);
      assert.ok(output.length > 0, `${label}: ${target} output must not be empty`);
    }

    const instantiate = lowerReference(ir);
    if (spec.template === 0) {
      const ids = propIds(ir);
      assert.ok(ids.initial && ids.step, `${label}: generated props`);
      const defaults = instantiate({});
      const overridden = instantiate({
        props: {
          [ids.initial]: spec.initialOverride,
          [ids.step]: spec.stepOverride,
        },
      });
      try {
        const finalDefault = assertReferenceSequence(
          defaults,
          spec,
          spec.initial,
          spec.step,
          handleDrive,
          `${label}: defaults`
        );
        assertProjection(
          overridden,
          spec,
          spec.initialOverride,
          `${label}: independent override owner`
        );
        const finalOverride = assertReferenceSequence(
          overridden,
          spec,
          spec.initialOverride,
          spec.stepOverride,
          handleDrive,
          `${label}: override`
        );
        assert.equal(defaults.handle.count, finalDefault, `${label}: default owner stays isolated`);
        assert.equal(overridden.handle.count, finalOverride);
      } finally {
        defaults.dispose();
        overridden.dispose();
      }
    } else {
      const first = instantiate({});
      const peer = instantiate({});
      try {
        const finalFirst = assertReferenceSequence(
          first,
          spec,
          spec.initial,
          spec.step,
          eventDrive,
          `${label}: event defaults`
        );
        assertProjection(peer, spec, spec.initial, `${label}: independent peer owner`);
        const finalPeer = assertReferenceSequence(
          peer,
          spec,
          spec.initial,
          spec.step,
          eventDrive,
          `${label}: event peer`
        );
        assert.equal(first.handle.count, finalFirst);
        assert.equal(peer.handle.count, finalPeer);
      } finally {
        first.dispose();
        peer.dispose();
      }
    }

    const reactFile = path.join(runtime, `react-case${spec.index}.mts`);
    await writeFile(reactFile, emitted.get('react'));
    const module = await import(pathToFileURL(reactFile).href);
    const Component = module[spec.publicName];
    // Every case exposes a handle, so at the default React floor (< 19.2) it is a forwardRef.
    assert.equal(Component?.$$typeof, Symbol.for('react.forward_ref'), `${label}: React export`);
    const defaultMarkup = renderToStaticMarkup(createElement(Component, {}));
    assert.equal(
      markupText(defaultMarkup, label),
      expectedText(spec, spec.initial),
      `${label}: React default first render`
    );
    if (spec.template === 0) {
      const overrideMarkup = renderToStaticMarkup(
        createElement(Component, {
          initial: spec.initialOverride,
          step: spec.stepOverride,
        })
      );
      assert.equal(
        markupText(overrideMarkup, label),
        expectedText(spec, spec.initialOverride),
        `${label}: React override first render`
      );
    }
  }
});
