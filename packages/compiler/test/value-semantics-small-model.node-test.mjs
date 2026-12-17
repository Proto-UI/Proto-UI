// Bounded typed small-model check of numeric, boolean, text and composite value semantics
// (C10). One authored component keeps a number state `count` and a text state `label`
// and exposes pure projections for binary64 arithmetic, signed zero/NaN/Infinity,
// integer boundaries, explicit boolean branching, UTF-16 string equality/identity and
// structural equality of records, nested records, Presence and Result values.
//
// Expected snapshots and rendered text come only from the independent JavaScript model
// below: it computes every projection from the transitioned state with ordinary
// JavaScript operators and a small independent structural-equality function. It never
// reads compiler IR, the reference lowering or generated modules to derive expectations.
//
// Exact bounds:
//  - fixed number edge table (21 values), fixed text edge table (12 values), and fixed
//    source-literal actions (13 operations) run on the independent reference lowering and
//    on the generated React, Vue 3, Vue 2 and Web Components modules in happy-dom;
//  - every sequence of length 0..2 over six numeric actions (43 traces) and over five text
//    actions (31 traces) runs on the same five runtimes in a fresh owner state obtained
//    with the component's reset action;
//  - GPUI and Flutter emission are checked as non-empty strings, and every TypeScript
//    target output parses without syntax diagnostics;
//  - negative controls reject truthy conditions, implicit mixed coercion, UTF-16 string
//    indexing, direct composite operator equality, composite mutation, unpaired
//    surrogates, and a checker that collapses NaN, signed zero, normalization or
//    structural NaN equality.
//
// Limits: this is a bounded slice over one component and short schedules. It does not
// establish arbitrary-program soundness or host input coercion behavior.
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import ts from 'typescript';
import { Window } from 'happy-dom';
import { AUTHORING_DECLARATIONS, createProtoProgram } from '../src/frontend.ts';
import { produceComponentIR } from '../src/producer.ts';
import { validateComponent } from '../src/targets/validate.ts';
import { emitReact } from '../src/targets/react.ts';
import { emitVue2 } from '../src/targets/vue2.ts';
import { emitVue3 } from '../src/targets/vue3.ts';
import { emitWebComponents } from '../src/targets/web-components.ts';
import { emitGpui } from '../src/targets/gpui.ts';
import { emitFlutter } from '../src/targets/flutter.ts';
import { lowerReference } from './reference/lower.mjs';

const require = createRequire(import.meta.url);
const window = new Window({ url: 'http://localhost/' });
for (const name of [
  'window',
  'document',
  'HTMLElement',
  'Element',
  'SVGElement',
  'Event',
  'EventTarget',
  'CustomEvent',
  'Node',
  'navigator',
  'MutationObserver',
])
  Object.defineProperty(globalThis, name, {
    configurable: true,
    value: name === 'window' ? window : window[name],
  });
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
test.after(() => window.happyDOM.close());

const flush = () => new Promise((resolve) => setImmediate(resolve));

const PUBLIC_NAME = 'ValueSemanticsModel';

const SOURCE = `import { definePrototype, equals, type Presence, type Result } from '@proto.ui/core/authoring';

type Pair = { readonly count: number; readonly label: string };
type Box = { readonly pair: Pair; readonly same: boolean };

export default definePrototype({
  name: 'value-semantics-model',
  setup(def) {
    const count = def.state.define<number>('count', { initialize: () => 0 });
    const label = def.state.define<string>('label', { initialize: () => 'a' });

    const negative = def.derive<number>('negative', read => -read.get(count));
    const reciprocal = def.derive<number>('reciprocal', read => 1 / read.get(count));
    const shifted = def.derive<number>('shifted', read => read.get(count) + 1);
    const doubled = def.derive<number>('doubled', read => read.get(count) * 2);
    const remainder = def.derive<number>('remainder', read => read.get(count) % 3);
    const third = def.derive<number>('third', read => read.get(count) / 3);
    const nextSame = def.derive<boolean>(
      'nextSame',
      read => read.get(count) + 1 === read.get(count)
    );
    const zero = def.derive<boolean>('zero', read => read.get(count) === 0);
    const nan = def.derive<boolean>('nan', read => read.get(count) !== read.get(count));
    const posZero = def.derive<boolean>(
      'posZero',
      read => read.get(count) === 0 && 1 / read.get(count) > 0
    );
    const negZero = def.derive<boolean>(
      'negZero',
      read => read.get(count) === 0 && 1 / read.get(count) < 0
    );
    const posInf = def.derive<boolean>('posInf', read => read.get(count) === Infinity);
    const negInf = def.derive<boolean>('negInf', read => read.get(count) === -Infinity);
    const branch = def.derive<string>('branch', read => {
      const value = read.get(count);
      const zeroValue = value === 0;
      const nanValue = value !== value;
      const negativeValue = value < 0;
      const finiteValue = !(value === Infinity) && !(value === -Infinity) && !nanValue;
      if (zeroValue || nanValue) {
        if (nanValue) return 'nan';
        if (1 / value > 0) return '+0';
        return '-0';
      }
      if (negativeValue && finiteValue) return 'neg-finite';
      if (!negativeValue && finiteValue) return 'pos-finite';
      return 'inf';
    });

    const sameComposed = def.derive<boolean>(
      'sameComposed',
      read => read.get(label) === '\\u00e9'
    );
    const sameDecomposed = def.derive<boolean>(
      'sameDecomposed',
      read => read.get(label) === 'e\\u0301'
    );
    const sameAstral = def.derive<boolean>(
      'sameAstral',
      read => read.get(label) === '\\u{1F642}'
    );
    const samePair = def.derive<boolean>(
      'samePair',
      read => read.get(label) === '\\uD83D\\uDE42'
    );
    const sameNul = def.derive<boolean>(
      'sameNul',
      read => read.get(label) === 'a\\u0000b'
    );
    const textSummary = def.derive<string>('textSummary', read => {
      const value = read.get(label);
      const composed = value === '\\u00e9';
      const decomposed = value === 'e\\u0301';
      const astral = value === '\\u{1F642}';
      const pair = value === '\\uD83D\\uDE42';
      const nul = value === 'a\\u0000b';
      return (
        (composed ? 'C' : '-') +
        (decomposed ? 'D' : '-') +
        (astral ? 'A' : '-') +
        (pair ? 'P' : '-') +
        (nul ? 'N' : '-')
      );
    });

    const recordEqual = def.derive<boolean>('recordEqual', read => {
      const first: Pair = { count: read.get(count), label: read.get(label) };
      const second: Pair = { count: read.get(count), label: read.get(label) };
      return equals(first, second);
    });
    const oppositeZeroEqual = def.derive<boolean>('oppositeZeroEqual', read => {
      const first: Pair = { count: read.get(count), label: read.get(label) };
      const second: Pair = { count: -read.get(count), label: read.get(label) };
      return equals(first, second);
    });
    const nestedEqual = def.derive<boolean>('nestedEqual', read => {
      const first: Box = {
        pair: { count: read.get(count), label: read.get(label) },
        same: true,
      };
      const second: Box = {
        pair: { count: read.get(count), label: read.get(label) },
        same: true,
      };
      return equals(first, second);
    });
    const taggedEqual = def.derive<boolean>('taggedEqual', read => {
      const first: Result<number, string> =
        read.get(count) === 0
          ? { kind: 'err', error: read.get(label) }
          : { kind: 'ok', value: read.get(count) };
      const second: Result<number, string> = { kind: 'ok', value: read.get(count) };
      return equals(first, second);
    });
    const presenceEqual = def.derive<boolean>('presenceEqual', read => {
      const first: Presence<string> =
        read.get(count) === 0
          ? { kind: 'present', value: read.get(label) }
          : { kind: 'omitted' };
      const second: Presence<string> = { kind: 'present', value: read.get(label) };
      return equals(first, second);
    });

    const reset = def.action('reset', run => {
      run.set(count, 0);
      run.set(label, 'a');
    });
    const assignCount = def.action('assignCount', (run, value: number) => {
      run.set(count, value);
    });
    const addCount = def.action('addCount', (run, delta: number) => {
      run.set(count, run.get(count) + delta);
    });
    const negateCount = def.action('negateCount', run => {
      run.set(count, -run.get(count));
    });
    const assignLabel = def.action('assignLabel', (run, value: string) => {
      run.set(label, value);
    });
    const appendLabel = def.action('appendLabel', (run, part: string) => {
      run.set(label, run.get(label) + part);
    });
    const setPositiveZeroLiteral = def.action('setPositiveZeroLiteral', run => {
      run.set(count, 0);
    });
    const setNegativeZeroLiteral = def.action('setNegativeZeroLiteral', run => {
      run.set(count, -0);
    });
    const setNaNLiteral = def.action('setNaNLiteral', run => {
      run.set(count, NaN);
    });
    const setInfinityLiteral = def.action('setInfinityLiteral', run => {
      run.set(count, Infinity);
    });
    const setNegativeInfinityLiteral = def.action('setNegativeInfinityLiteral', run => {
      run.set(count, -Infinity);
    });
    const setBoundaryLiteral = def.action('setBoundaryLiteral', run => {
      run.set(count, 9007199254740993);
    });
    const setMaxSafeLiteral = def.action('setMaxSafeLiteral', run => {
      run.set(count, 9007199254740991);
    });
    const setSmallLiteral = def.action('setSmallLiteral', run => {
      run.set(count, 5e-324);
    });
    const setMaxLiteral = def.action('setMaxLiteral', run => {
      run.set(count, 1.7976931348623157e308);
    });
    const setComposedLiteral = def.action('setComposedLiteral', run => {
      run.set(label, '\\u00e9');
    });
    const setDecomposedLiteral = def.action('setDecomposedLiteral', run => {
      run.set(label, 'e\\u0301');
    });
    const setAstralLiteral = def.action('setAstralLiteral', run => {
      run.set(label, '\\u{1F642}');
    });
    const setSurrogateLiteral = def.action('setSurrogateLiteral', run => {
      run.set(label, '\\uD83D\\uDE42');
    });

    def.expose.state('count', count);
    def.expose.state('label', label);
    def.expose.state('negative', negative);
    def.expose.state('reciprocal', reciprocal);
    def.expose.state('shifted', shifted);
    def.expose.state('doubled', doubled);
    def.expose.state('remainder', remainder);
    def.expose.state('third', third);
    def.expose.state('nextSame', nextSame);
    def.expose.state('zero', zero);
    def.expose.state('nan', nan);
    def.expose.state('posZero', posZero);
    def.expose.state('negZero', negZero);
    def.expose.state('posInf', posInf);
    def.expose.state('negInf', negInf);
    def.expose.state('branch', branch);
    def.expose.state('sameComposed', sameComposed);
    def.expose.state('sameDecomposed', sameDecomposed);
    def.expose.state('sameAstral', sameAstral);
    def.expose.state('samePair', samePair);
    def.expose.state('sameNul', sameNul);
    def.expose.state('textSummary', textSummary);
    def.expose.state('recordEqual', recordEqual);
    def.expose.state('oppositeZeroEqual', oppositeZeroEqual);
    def.expose.state('nestedEqual', nestedEqual);
    def.expose.state('taggedEqual', taggedEqual);
    def.expose.state('presenceEqual', presenceEqual);
    def.expose.action('reset', reset);
    def.expose.action('assignCount', assignCount);
    def.expose.action('addCount', addCount);
    def.expose.action('negateCount', negateCount);
    def.expose.action('assignLabel', assignLabel);
    def.expose.action('appendLabel', appendLabel);
    def.expose.action('setPositiveZeroLiteral', setPositiveZeroLiteral);
    def.expose.action('setNegativeZeroLiteral', setNegativeZeroLiteral);
    def.expose.action('setNaNLiteral', setNaNLiteral);
    def.expose.action('setInfinityLiteral', setInfinityLiteral);
    def.expose.action('setNegativeInfinityLiteral', setNegativeInfinityLiteral);
    def.expose.action('setBoundaryLiteral', setBoundaryLiteral);
    def.expose.action('setMaxSafeLiteral', setMaxSafeLiteral);
    def.expose.action('setSmallLiteral', setSmallLiteral);
    def.expose.action('setMaxLiteral', setMaxLiteral);
    def.expose.action('setComposedLiteral', setComposedLiteral);
    def.expose.action('setDecomposedLiteral', setDecomposedLiteral);
    def.expose.action('setAstralLiteral', setAstralLiteral);
    def.expose.action('setSurrogateLiteral', setSurrogateLiteral);

    return view =>
      view.el('span', {}, [
        view.get(branch),
        ':',
        view.get(textSummary),
      ]);
  },
});
`;

const PROJECTIONS = Object.freeze([
  'count',
  'label',
  'negative',
  'reciprocal',
  'shifted',
  'doubled',
  'remainder',
  'third',
  'nextSame',
  'zero',
  'nan',
  'posZero',
  'negZero',
  'posInf',
  'negInf',
  'branch',
  'sameComposed',
  'sameDecomposed',
  'sameAstral',
  'samePair',
  'sameNul',
  'textSummary',
  'recordEqual',
  'oppositeZeroEqual',
  'nestedEqual',
  'taggedEqual',
  'presenceEqual',
]);

const INITIAL_STATE = Object.freeze({ count: 0, label: 'a' });

function modelEquals(left, right) {
  if (
    left === null ||
    right === null ||
    typeof left !== 'object' ||
    typeof right !== 'object'
  )
    return left === right;
  const leftKeys = Object.keys(left);
  const rightKeys = Object.keys(right);
  if (leftKeys.length !== rightKeys.length) return false;
  return leftKeys.every(
    (key) => Object.hasOwn(right, key) && modelEquals(left[key], right[key])
  );
}

function transition(state, op) {
  let { count, label } = state;
  switch (op.action) {
    case 'reset':
      return INITIAL_STATE;
    case 'assignCount':
      count = op.args[0];
      break;
    case 'addCount':
      count = count + op.args[0];
      break;
    case 'negateCount':
      count = -count;
      break;
    case 'assignLabel':
      label = op.args[0];
      break;
    case 'appendLabel':
      label = label + op.args[0];
      break;
    case 'setPositiveZeroLiteral':
      count = 0;
      break;
    case 'setNegativeZeroLiteral':
      count = -0;
      break;
    case 'setNaNLiteral':
      count = NaN;
      break;
    case 'setInfinityLiteral':
      count = Infinity;
      break;
    case 'setNegativeInfinityLiteral':
      count = -Infinity;
      break;
    case 'setBoundaryLiteral':
      count = 9007199254740993;
      break;
    case 'setMaxSafeLiteral':
      count = 9007199254740991;
      break;
    case 'setSmallLiteral':
      count = 5e-324;
      break;
    case 'setMaxLiteral':
      count = 1.7976931348623157e308;
      break;
    case 'setComposedLiteral':
      label = '\u00e9';
      break;
    case 'setDecomposedLiteral':
      label = 'e\u0301';
      break;
    case 'setAstralLiteral':
      label = '\u{1F642}';
      break;
    case 'setSurrogateLiteral':
      label = '\uD83D\uDE42';
      break;
    default:
      throw new Error(`Unknown model action ${op.action}`);
  }
  return { count, label };
}

function snapshot(state) {
  const { count, label } = state;
  const zeroValue = count === 0;
  const nanValue = count !== count;
  const negativeValue = count < 0;
  const finiteValue = !(count === Infinity) && !(count === -Infinity) && !nanValue;
  let branch;
  if (zeroValue || nanValue) {
    if (nanValue) branch = 'nan';
    else if (1 / count > 0) branch = '+0';
    else branch = '-0';
  } else if (negativeValue && finiteValue) branch = 'neg-finite';
  else if (!negativeValue && finiteValue) branch = 'pos-finite';
  else branch = 'inf';

  const pair = (value) => ({ count: value, label });
  const firstResult =
    count === 0 ? { kind: 'err', error: label } : { kind: 'ok', value: count };
  const secondResult = { kind: 'ok', value: count };
  const firstPresence =
    count === 0 ? { kind: 'present', value: label } : { kind: 'omitted' };
  const secondPresence = { kind: 'present', value: label };

  return {
    count,
    label,
    negative: -count,
    reciprocal: 1 / count,
    shifted: count + 1,
    doubled: count * 2,
    remainder: count % 3,
    third: count / 3,
    nextSame: count + 1 === count,
    zero: count === 0,
    nan: count !== count,
    posZero: count === 0 && 1 / count > 0,
    negZero: count === 0 && 1 / count < 0,
    posInf: count === Infinity,
    negInf: count === -Infinity,
    branch,
    sameComposed: label === '\u00e9',
    sameDecomposed: label === 'e\u0301',
    sameAstral: label === '\u{1F642}',
    samePair: label === '\uD83D\uDE42',
    sameNul: label === 'a\u0000b',
    textSummary:
      (label === '\u00e9' ? 'C' : '-') +
      (label === 'e\u0301' ? 'D' : '-') +
      (label === '\u{1F642}' ? 'A' : '-') +
      (label === '\uD83D\uDE42' ? 'P' : '-') +
      (label === 'a\u0000b' ? 'N' : '-'),
    recordEqual: modelEquals(pair(count), pair(count)),
    oppositeZeroEqual: modelEquals(pair(count), pair(-count)),
    nestedEqual: modelEquals(
      { pair: { count, label }, same: true },
      { pair: { count, label }, same: true }
    ),
    taggedEqual: modelEquals(firstResult, secondResult),
    presenceEqual: modelEquals(firstPresence, secondPresence),
  };
}

function expectedText(snapshotValue) {
  return `${snapshotValue.branch}:${snapshotValue.textSummary}`;
}

function showValue(value) {
  if (typeof value === 'number') {
    if (Number.isNaN(value)) return 'NaN';
    if (Object.is(value, -0)) return '-0';
    if (value === Infinity) return 'Infinity';
    if (value === -Infinity) return '-Infinity';
    return String(value);
  }
  if (typeof value === 'string') return JSON.stringify(value);
  return String(value);
}

function describeOp(op) {
  if (!op.args.length) return op.action;
  return `${op.action}(${op.args.map(showValue).join(', ')})`;
}

function readExposed(unit) {
  const handle = unit.handle();
  const values = {};
  for (const name of PROJECTIONS) values[name] = handle[name];
  return { values, text: unit.text() };
}

/** Actual-vs-model differences. Uses Object.is so signed zero, NaN and text compare exactly. */
function compareExposed(actual, expected) {
  const mismatches = [];
  for (const name of Object.keys(expected)) {
    if (!Object.is(actual.values[name], expected[name]))
      mismatches.push({
        field: `values.${name}`,
        actual: actual.values[name],
        expected: expected[name],
      });
  }
  const wantText = expectedText(expected);
  if (actual.text !== wantText)
    mismatches.push({ field: 'text', actual: actual.text, expected: wantText });
  return mismatches;
}

function assertState(unit, state, label) {
  const expected = snapshot(state);
  const actual = readExposed(unit);
  const mismatches = compareExposed(actual, expected);
  assert.deepEqual(
    mismatches,
    [],
    `${label}: ${JSON.stringify(
      mismatches.map((item) => ({
        field: item.field,
        actual: showValue(item.actual),
        expected: showValue(item.expected),
      }))
    )}`
  );
}

async function applyOp(unit, op, label) {
  const handle = unit.handle();
  assert.equal(typeof handle[op.action], 'function', `${label}: action ${op.action} exists`);
  const receipt = await unit.act(() => handle[op.action](...op.args));
  assert.deepEqual(receipt, { status: 'committed' }, `${label}: action receipt`);
}

async function resetUnit(unit, label) {
  const receipt = await unit.act(() => unit.handle().reset());
  assert.deepEqual(receipt, { status: 'committed' }, `${label}: reset receipt`);
  assertState(unit, INITIAL_STATE, `${label}: reset state`);
}

async function runSequence(unit, state, ops, label) {
  let current = state;
  for (const op of ops) {
    await applyOp(unit, op, `${label} ${describeOp(op)}`);
    current = transition(current, op);
    assertState(unit, current, `${label} ${describeOp(op)}`);
  }
  return current;
}

function allSequences(alphabet, maxLength) {
  const traces = [];
  const visit = (prefix) => {
    traces.push(prefix);
    if (prefix.length === maxLength) return;
    for (const op of alphabet) visit([...prefix, op]);
  };
  visit([]);
  return traces;
}

const NUMBER_EDGE_VALUES = Object.freeze([
  0,
  -0,
  1,
  -1,
  NaN,
  Infinity,
  -Infinity,
  2147483647,
  2147483648,
  4294967295,
  4294967296,
  9007199254740991,
  9007199254740992,
  9007199254740993,
  0.1 + 0.2,
  1e21,
  1e-7,
  -1e-7,
  -6,
  Number.MIN_VALUE,
  Number.MAX_VALUE,
]);

const TEXT_EDGE_VALUES = Object.freeze([
  '',
  'a',
  'é',
  'e\u0301',
  'A\u{1F642}e\u0301',
  '\u{1F642}',
  '\uD83D\uDE42',
  '\uffff',
  '\ue000',
  '\u{10000}',
  'a\u0000b',
  'Z',
]);

const LITERAL_OPS = Object.freeze([
  { action: 'setPositiveZeroLiteral', args: [] },
  { action: 'setNegativeZeroLiteral', args: [] },
  { action: 'setNaNLiteral', args: [] },
  { action: 'setInfinityLiteral', args: [] },
  { action: 'setNegativeInfinityLiteral', args: [] },
  { action: 'setBoundaryLiteral', args: [] },
  { action: 'setMaxSafeLiteral', args: [] },
  { action: 'setSmallLiteral', args: [] },
  { action: 'setMaxLiteral', args: [] },
  { action: 'setComposedLiteral', args: [] },
  { action: 'setDecomposedLiteral', args: [] },
  { action: 'setAstralLiteral', args: [] },
  { action: 'setSurrogateLiteral', args: [] },
]);

const NUMERIC_ALPHABET = Object.freeze([
  Object.freeze({ action: 'assignCount', args: Object.freeze([0]) }),
  Object.freeze({ action: 'assignCount', args: Object.freeze([-0]) }),
  Object.freeze({ action: 'assignCount', args: Object.freeze([NaN]) }),
  Object.freeze({ action: 'assignCount', args: Object.freeze([9007199254740992]) }),
  Object.freeze({ action: 'addCount', args: Object.freeze([1]) }),
  Object.freeze({ action: 'negateCount', args: Object.freeze([]) }),
]);

const TEXT_ALPHABET = Object.freeze([
  Object.freeze({ action: 'assignLabel', args: Object.freeze(['é']) }),
  Object.freeze({ action: 'assignLabel', args: Object.freeze(['e\u0301']) }),
  Object.freeze({ action: 'assignLabel', args: Object.freeze(['\u{1F642}']) }),
  Object.freeze({ action: 'assignLabel', args: Object.freeze(['\u{10000}']) }),
  Object.freeze({ action: 'appendLabel', args: Object.freeze(['\uffff']) }),
]);

function loadModule(sourceText, dependencies) {
  const { outputText } = ts.transpileModule(sourceText, {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
      esModuleInterop: true,
    },
  });
  const module = { exports: {} };
  new Function('require', 'module', 'exports', outputText)(
    (name) => (Object.hasOwn(dependencies, name) ? dependencies[name] : require(name)),
    module,
    module.exports
  );
  return module.exports;
}

const EMITTERS = {
  react: emitReact,
  vue3: emitVue3,
  vue2: emitVue2,
  'web-components': emitWebComponents,
};

let tagIndex = 0;

function createLoader() {
  const loaded = new Map();
  return function loadTarget(target, ir) {
    if (loaded.has(target)) return loaded.get(target);
    const generated = EMITTERS[target](ir);
    const Vue =
      target === 'vue2' ? require('vue2') : target === 'vue3' ? require('vue') : undefined;
    const module = loadModule(generated, Vue ? { vue: Vue } : {});
    const Component = module[PUBLIC_NAME];
    assert.ok(Component, `${target}: emitted ${PUBLIC_NAME} export`);
    let tag;
    if (target === 'web-components') {
      tag = `value-semantics-model-probe-${tagIndex++}`;
      window.customElements.define(tag, Component);
    }
    const entry = { target, Vue, Component, tag };
    loaded.set(target, entry);
    return entry;
  };
}

async function mountLoaded(loaded) {
  const host = window.document.body.appendChild(window.document.createElement('main'));
  if (loaded.target === 'react') {
    const React = require('react');
    const { createRoot } = require('react-dom/client');
    const root = createRoot(host);
    const ref = React.createRef();
    await React.act(async () => {
      root.render(React.createElement(loaded.Component, { ref }));
    });
    await flush();
    return {
      handle: () => ref.current,
      text: () => host.firstElementChild?.textContent ?? '',
      act: async (fn) => {
        let result;
        await React.act(async () => {
          result = await fn();
          await flush();
        });
        return result;
      },
      dispose: async () => {
        await React.act(() => root.unmount());
        host.remove();
      },
    };
  }
  if (loaded.target === 'vue3') {
    const Vue = loaded.Vue;
    const ref = Vue.ref();
    const app = Vue.createApp({ render: () => Vue.h(loaded.Component, { ref }) });
    app.mount(host);
    await Vue.nextTick();
    await flush();
    return {
      handle: () => ref.value,
      text: () => host.firstElementChild?.textContent ?? '',
      act: async (fn) => {
        const result = await fn();
        await Vue.nextTick();
        await flush();
        return result;
      },
      dispose: async () => {
        app.unmount();
        host.remove();
        await flush();
      },
    };
  }
  if (loaded.target === 'vue2') {
    const Vue = loaded.Vue;
    const mountPoint = window.document.createElement('div');
    host.append(mountPoint);
    const vm = new Vue({
      render: (h) => h(loaded.Component, { ref: 'probe' }),
    }).$mount(mountPoint);
    await Vue.nextTick();
    await flush();
    return {
      handle: () => vm.$refs.probe.handle,
      text: () => vm.$el.textContent ?? '',
      act: async (fn) => {
        const result = await fn();
        await Vue.nextTick();
        await flush();
        return result;
      },
      dispose: async () => {
        vm.$destroy();
        host.remove();
        await flush();
      },
    };
  }
  const element = window.document.createElement(loaded.tag);
  host.append(element);
  await flush();
  return {
    handle: () => element,
    text: () => (element.shadowRoot ?? element).textContent ?? '',
    act: async (fn) => {
      const result = await fn();
      await flush();
      return result;
    },
    dispose: async () => {
      element.remove();
      host.remove();
      await flush();
    },
  };
}

async function compileFixture(t, name, source, publicName) {
  const directory = await mkdtemp(path.join(tmpdir(), `proto-${name}-`));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const fileName = `${name}.proto.ts`;
  await writeFile(path.join(directory, fileName), source);
  const program = createProtoProgram({
    currentDirectory: directory,
    rootNames: [fileName],
    compilerOptions: { paths: { '@proto.ui/core/authoring': [AUTHORING_DECLARATIONS] } },
  });
  return produceComponentIR(program, { fileName, publicName });
}

function createReferenceUnit(ir) {
  const root = lowerReference(ir)();
  return {
    handle: () => root.handle,
    text: () => root.text,
    act: async (fn) => fn(),
    dispose: () => root.dispose(),
  };
}

test('bounded value semantics model matches the reference and every generated target', async (t) => {
  const produced = await compileFixture(t, 'value-semantics-model', SOURCE, PUBLIC_NAME);
  assert.equal(produced.status, 'produced', JSON.stringify(produced.diagnostics));
  const ir = produced.component;
  assert.deepEqual(validateComponent(ir), []);

  await t.test('every target declares valid output', () => {
    const typescriptTargets = [
      ['react', emitReact, '.tsx', ts.ScriptKind.TSX],
      ['vue3', emitVue3, '.ts', ts.ScriptKind.TS],
      ['vue2', emitVue2, '.ts', ts.ScriptKind.TS],
      ['web-components', emitWebComponents, '.ts', ts.ScriptKind.TS],
    ];
    for (const [target, emit, extension, kind] of typescriptTargets) {
      const text = emit(ir);
      const file = ts.createSourceFile(
        `value-semantics-${target}${extension}`,
        text,
        ts.ScriptTarget.ES2022,
        true,
        kind
      );
      assert.deepEqual(file.parseDiagnostics, [], `${target}: emitted TypeScript parses`);
    }
    for (const [target, emit] of [
      ['gpui', emitGpui],
      ['flutter', emitFlutter],
    ]) {
      const text = emit(ir);
      assert.equal(typeof text, 'string', `${target}: emitted output`);
      assert.ok(text.length > 0, `${target}: emitted output must not be empty`);
    }
  });

  const numericTraces = allSequences(NUMERIC_ALPHABET, 2);
  const textTraces = allSequences(TEXT_ALPHABET, 2);
  assert.equal(numericTraces.length, 43);
  assert.equal(textTraces.length, 31);

  const loadTarget = createLoader();
  const runtimes = [
    {
      name: 'reference',
      create: async () => createReferenceUnit(ir),
    },
    ...Object.keys(EMITTERS).map((target) => ({
      name: target,
      create: async () => mountLoaded(loadTarget(target, ir)),
    })),
  ];

  for (const runtime of runtimes) {
    await t.test(runtime.name, async () => {
      const unit = await runtime.create();
      try {
        assertState(unit, INITIAL_STATE, `${runtime.name}: initial`);

        await resetUnit(unit, `${runtime.name}: numbers`);
        let state = INITIAL_STATE;
        for (const value of NUMBER_EDGE_VALUES) {
          const op = { action: 'assignCount', args: [value] };
          await applyOp(unit, op, `${runtime.name} number edge ${showValue(value)}`);
          state = transition(state, op);
          assertState(unit, state, `${runtime.name} number edge ${showValue(value)}`);
        }

        await resetUnit(unit, `${runtime.name}: texts`);
        state = INITIAL_STATE;
        for (const value of TEXT_EDGE_VALUES) {
          const op = { action: 'assignLabel', args: [value] };
          await applyOp(unit, op, `${runtime.name} text edge ${showValue(value)}`);
          state = transition(state, op);
          assertState(unit, state, `${runtime.name} text edge ${showValue(value)}`);
        }

        await resetUnit(unit, `${runtime.name}: literals`);
        await runSequence(unit, INITIAL_STATE, LITERAL_OPS, `${runtime.name}: literals`);

        for (let index = 0; index < numericTraces.length; index += 1) {
          const trace = numericTraces[index];
          const label = `${runtime.name} numeric trace ${index} [${trace
            .map(describeOp)
            .join(', ')}]`;
          await resetUnit(unit, label);
          await runSequence(unit, INITIAL_STATE, trace, label);
        }

        for (let index = 0; index < textTraces.length; index += 1) {
          const trace = textTraces[index];
          const label = `${runtime.name} text trace ${index} [${trace
            .map(describeOp)
            .join(', ')}]`;
          await resetUnit(unit, label);
          await runSequence(unit, INITIAL_STATE, trace, label);
        }
      } finally {
        await unit.dispose();
      }
    });
  }
});

function forbiddenSource(body, prelude = '') {
  return `import { definePrototype } from '@proto.ui/core/authoring';
type Pair = { count: number; label: string };
${prelude}
export default definePrototype({
  name: 'forbidden-value-probe',
  setup(def) {
    const count = def.state.define<number>('count', { initialize: () => 1 });
    const label = def.state.define<string>('label', { initialize: () => 'a' });
    ${body}
    return view => view.el('span', {}, []);
  },
});
`;
}

const SOURCE_NEGATIVES = [
  {
    name: 'truthy-number-conditions',
    code: 'PUI_BOOL_CONDITION',
    count: 4,
    source: forbiddenSource(`
      const a = def.derive<string>('a', read => read.get(count) ? 'y' : 'n');
      const b = def.derive<boolean>('b', read => !read.get(count));
      const c = def.derive<boolean>('c', read => read.get(count) && true);
      const d = def.derive<boolean>('d', read => read.get(count) || false);
    `),
  },
  {
    name: 'implicit-scalar-coercions',
    code: 'PUI_IMPLICIT_COERCION',
    count: 2,
    source: forbiddenSource(`
      const a = def.derive<string>('a', read => read.get(label) + 1);
      const b = def.derive<string>('b', read => read.get(count) + 'x');
    `),
  },
  {
    name: 'utf16-string-indexing',
    code: 'PUI_TEXT_API',
    count: 4,
    source: forbiddenSource(`
      const a = def.derive<number>('a', read => read.get(label).length);
      const b = def.derive<string>('b', read => read.get(label).charAt(0));
      const c = def.derive<string>('c', read => read.get(label)[0]);
      const d = def.derive<string>('d', read => read.get(label)['0']);
    `),
  },
  {
    name: 'composite-operator-equality-and-mutation',
    code: 'PUI_COMPOSITE_OPERATOR_EQUALITY',
    count: 1,
    source: forbiddenSource(`
      const bad = def.derive<boolean>('bad', read => {
        const first: Pair = { count: read.get(count), label: read.get(label) };
        const second: Pair = { count: 1, label: 'b' };
        return first === second;
      });
      const mutate = def.action('mutate', run => {
        const pair: Pair = { count: 1, label: 'x' };
        pair.count = 2;
      });
    `),
  },
  {
    name: 'composite-mutation',
    code: 'PUI_COMPOSITE_MUTATION',
    count: 1,
    source: forbiddenSource(`
      const mutate = def.action('mutate', run => {
        const pair: Pair = { count: 1, label: 'x' };
        pair.count = 2;
      });
    `),
  },
  {
    name: 'unpaired-surrogate-literal',
    code: 'PUI_UNICODE_LITERAL',
    count: 1,
    source: forbiddenSource(
      String.raw`const bad = def.derive<string>('bad', () => '\uD800');`
    ),
  },
];

test('value semantics negative controls reject unadmitted source forms', async (t) => {
  for (const entry of SOURCE_NEGATIVES) {
    const produced = await compileFixture(t, `negative-${entry.name}`, entry.source, 'Probe');
    assert.equal(produced.status, 'unavailable', `${entry.name}: source must be rejected`);
    const matches = produced.diagnostics.filter(
      (diagnostic) =>
        diagnostic.code === entry.code && diagnostic.category === 'source-invalid'
    );
    assert.equal(
      matches.length,
      entry.count,
      `${entry.name}: ${JSON.stringify(
        produced.diagnostics.map((diagnostic) => ({
          code: diagnostic.code,
          category: diagnostic.category,
          message: diagnostic.message,
        }))
      )}`
    );
    for (const diagnostic of matches) assert.equal(diagnostic.severity, 'error');
  }
});

test('value semantics model checker rejects collapsed NaN, signed zero, UTF-16 and composite equality', () => {
  const nanState = { count: NaN, label: 'a' };
  const expectedNan = snapshot(nanState);
  assert.equal(expectedNan.nan, true);
  assert.equal(expectedNan.recordEqual, false);
  assert.equal(expectedNan.nestedEqual, false);
  assert.equal(expectedNan.taggedEqual, false);
  const nanFault = {
    values: {
      ...expectedNan,
      nan: false,
      recordEqual: true,
      nestedEqual: true,
      taggedEqual: true,
    },
    text: expectedText(expectedNan),
  };
  const nanFields = compareExposed(nanFault, expectedNan).map((item) => item.field);
  for (const field of [
    'values.nan',
    'values.recordEqual',
    'values.nestedEqual',
    'values.taggedEqual',
  ])
    assert.ok(nanFields.includes(field), `NaN collapse must report ${field}`);

  const positiveZero = snapshot({ count: 0, label: 'a' });
  const negativeZeroState = { count: -0, label: 'a' };
  const negativeZero = snapshot(negativeZeroState);
  assert.equal(positiveZero.posZero, true);
  assert.equal(positiveZero.negZero, false);
  assert.equal(Object.is(positiveZero.reciprocal, Infinity), true);
  assert.equal(negativeZero.posZero, false);
  assert.equal(negativeZero.negZero, true);
  assert.equal(Object.is(negativeZero.reciprocal, -Infinity), true);
  assert.equal(Object.is(negativeZero.negative, 0), true);
  const signedZeroFault = {
    values: { ...negativeZero, ...positiveZero, count: -0, label: 'a' },
    text: expectedText(positiveZero),
  };
  const zeroFields = compareExposed(signedZeroFault, negativeZero).map((item) => item.field);
  for (const field of [
    'values.posZero',
    'values.negZero',
    'values.reciprocal',
    'values.branch',
    'text',
  ])
    assert.ok(zeroFields.includes(field), `signed-zero collapse must report ${field}`);

  const astralState = { count: 0, label: '\u{1F642}' };
  const astral = snapshot(astralState);
  assert.equal(astral.sameAstral, true);
  assert.equal(astral.samePair, true);
  const astralPairFault = {
    values: { ...astral, samePair: false },
    text: '+0:--A--',
  };
  const pairFields = compareExposed(astralPairFault, astral).map((item) => item.field);
  for (const field of ['values.samePair', 'text'])
    assert.ok(pairFields.includes(field), `astral-pair collapse must report ${field}`);

  const decomposed = snapshot({ count: 0, label: 'e\u0301' });
  assert.equal(decomposed.sameComposed, false);
  assert.equal(decomposed.sameDecomposed, true);
  const normalizedFault = {
    values: { ...decomposed, sameComposed: true },
    text: expectedText(decomposed),
  };
  assert.ok(
    compareExposed(normalizedFault, decomposed)
      .map((item) => item.field)
      .includes('values.sameComposed'),
    'normalization collapse must report sameComposed'
  );

  const boundary = snapshot({ count: 9007199254740992, label: 'a' });
  const maxSafe = snapshot({ count: 9007199254740991, label: 'a' });
  assert.equal(boundary.nextSame, true);
  assert.equal(maxSafe.nextSame, false);
});
