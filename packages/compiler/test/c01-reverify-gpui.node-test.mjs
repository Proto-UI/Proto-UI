// C01 re-verification, GPUI native execution (#2519 C01, source #2518).
//
// A subset of the c01-reverify rows runs as real Rust in a headless GPUI TestAppContext.
// The expected values are computed here by ordinary JavaScript executing the authored
// body, then written into the Rust assertions. Rows whose only observable is the clock are
// left to c01-reverify (emit outcome only): GPUI reads the system clock, which a test
// cannot substitute. The last test edits the generated Rust and requires `cargo test` to fail.
//
// A row marked `debt` is a silent difference that is still present: its Rust test must fail.
// A repair makes this file fail until the mark is removed (the differential test's convention).
//
// Requires cargo and the pinned GPUI SDK, as gpui-target.node-test.mjs does.
// Set PROTO_UI_GPUI_CONSUMER_DIR to retain the generated crates.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { AUTHORING_DECLARATIONS, createProtoProgram } from '../src/frontend.ts';
import { produceComponentIR } from '../src/producer.ts';
import { emitGpui } from '../src/targets/gpui.ts';
import { ComponentIRDiagnostic } from '../src/targets/validate.ts';
import { EDGE_ROWS, referenceText } from './fixtures/c01-edge-rows.mjs';
import {
  noDefaultSwitch,
  staticSwitch,
  switchSource,
  taggedSwitch,
} from './fixtures/switch-programs.mjs';

const sdkRepository = 'https://github.com/zed-industries/zed';
const sdkRevision = '62e5991dd0f0c8a3af8d5e7e9c4652490d468db8';
const support = fileURLToPath(new URL('../support/gpui/', import.meta.url));
const seedLock = new URL('../../../native/gpui/Cargo.lock', import.meta.url);
const root = new URL('./fixtures/c01-reverify/', import.meta.url);
const entry = fileURLToPath(new URL('main.ts', root));

function produce(source, files = {}) {
  const program = createProtoProgram({
    rootNames: [entry],
    sourceOverrides: Object.fromEntries([
      [entry, source],
      ...Object.entries(files).map(([name, text]) => [fileURLToPath(new URL(name, root)), text]),
    ]),
    compilerOptions: { paths: { '@proto.ui/core/authoring': [AUTHORING_DECLARATIONS] } },
  });
  return produceComponentIR(program, { fileName: entry, publicName: 'Probe' });
}
function author(body, prelude = '', initial = 0) {
  return `import { definePrototype, type ActionContext, type StateHandle } from '@proto.ui/core/authoring';
    ${prelude}
    export default definePrototype({ name: 'evaluation-probe', setup(def) {
      const count = def.state.define<number>('count', { initialize: () => ${initial} });
      const exercise = def.action('exercise', ${body});
      def.expose.action('exercise', exercise);
      def.expose.state('count', count);
      return view => view.el('span', {}, []);
    } });`;
}
/** The authored body as ordinary JavaScript: one { value, state } per call. */
function ordinary(body, prelude, calls, { state = 'count', initial = 0, extra = {} } = {}) {
  const js = ts.transpileModule(
    `${prelude.replace(/^\s*import [^;]+;/gm, '')}\nconst action = ${body};`,
    {
      compilerOptions: { target: ts.ScriptTarget.ES2022 },
    }
  ).outputText;
  const handle = Symbol(state);
  const action = new Function(state, 'text', ...Object.keys(extra), `${js}\nreturn action;`)(
    handle,
    referenceText,
    ...Object.values(extra)
  );
  let value = initial;
  const context = {
    get: (h) => (assert.equal(h, handle), value),
    set: (h, next) => {
      assert.equal(h, handle);
      value = next;
    },
  };
  return calls.map((args) => ({ value: action(context, ...args), state: value }));
}

const tagged = (kinds) => kinds.map((kind) => [{ kind }]);
const ROWS = [
  {
    name: 'switch_tagged_with_default',
    source: switchSource(taggedSwitch),
    action: 'choose',
    state: 'log',
    calls: tagged(['a', 'b', 'c', 'r', 'z']),
    expected: (calls) => ordinary(taggedSwitch, '', calls, { state: 'log', initial: '' }),
  },
  {
    name: 'switch_tagged_without_default',
    source: switchSource(noDefaultSwitch),
    action: 'choose',
    state: 'log',
    calls: tagged(['a', 'z']),
    expected: (calls) => ordinary(noDefaultSwitch, '', calls, { state: 'log', initial: '' }),
  },
  ...['a', 'b', 'c', 'z'].map((selected) => ({
    name: `switch_static_${selected}`,
    source: switchSource(staticSwitch, selected),
    action: 'choose',
    state: 'log',
    calls: [[]],
    expected: (calls) =>
      ordinary(staticSwitch, '', calls, {
        state: 'log',
        initial: '',
        extra: { SELECTED: selected },
      }),
  })),
  (() => {
    const body = `(run, Infinity: number) => ({ local: Infinity, nan: NaN, global: positive() })`;
    const prelude = `function positive(): number { return Infinity; }`;
    return {
      name: 'numeric_prelude_constants_and_same_named_parameter',
      source: author(body, prelude),
      calls: [[23]],
      expected: (calls) => ordinary(body, prelude, calls),
    };
  })(),
  (() => {
    const body = `(run): number => ordinary({ offset: 99 })`;
    const prelude = `interface ReadContext { offset: number }
    function ordinary(value: ReadContext): number { return value.offset; }`;
    return {
      name: 'ordinary_data_type_named_read_context',
      source: author(body, prelude),
      calls: [[]],
      expected: (calls) => ordinary(body, prelude, calls),
    };
  })(),
  (() => {
    const helpers = `function readBoth(first, second, handle) { return first.get(handle) + second.get(handle); }
      function write(run, handle, value) { run.set(handle, value); }`;
    const body = `(run, extra: number): number => {
        const alias = run;
        write(alias, count, readBoth(run, alias, count) + extra);
        return readBoth(alias, run, count);
      }`;
    return {
      name: 'genuine_context_aliases_and_forwarded_parameters',
      source: author(
        body,
        `import type { ReadContext } from '@proto.ui/core/authoring';
      function readBoth(first: ReadContext, second: ReadContext, handle: StateHandle<number>): number {
        return first.get(handle) + second.get(handle);
      }
      function write(run: ActionContext, handle: StateHandle<number>, value: number): void { run.set(handle, value); }`,
        3
      ),
      calls: [[4], [1]],
      expected: (calls) => ordinary(body, helpers, calls, { initial: 3 }),
    };
  })(),
  {
    name: 'factory_closures_keep_their_own_captures',
    source: author(
      `(run, value: number) => {
        const one = first();
        const two = second();
        return { first: one.value, second: two.value, alias: alias().value, local: value };
      }`,
      `import { make, first as alias } from './barrel';
       import { first } from './factory';
       const second = make(22);`
    ),
    files: {
      'factory.ts': `export function make(value: number) { return () => ({ value }); }
        export const first = make(11);`,
      'barrel.ts': `export { make, first } from './factory';`,
    },
    calls: [[33], [44]],
    // Stated from JavaScript closure semantics: the module graph is not linked here.
    expected: (calls) =>
      calls.map(([local]) => ({ value: { first: 11, second: 22, alias: 11, local }, state: 0 })),
  },
  // The review-rules.md edge catalogue. A row the compiler declines is recorded, not run.
  ...EDGE_ROWS.filter((row) => row.args.flat().every((arg) => typeof arg === 'number')).map(
    (row) => ({
      name: row.name,
      debt: row.gpuiDebt,
      source: author(row.body, row.prelude),
      calls: row.args,
      expected: (calls) => ordinary(row.body, row.prelude ?? '', calls),
    })
  ),
];

const number = (value) =>
  Number.isNaN(value)
    ? 'f64::NAN'
    : value === Infinity
      ? 'f64::INFINITY'
      : value === -Infinity
        ? 'f64::NEG_INFINITY'
        : `${value}_f64`;
const bits = (value) => {
  const view = new DataView(new ArrayBuffer(8));
  view.setFloat64(0, value);
  return `0x${view.getBigUint64(0).toString(16).padStart(16, '0')}_u64`;
};
/** Numbers compare by bit pattern, so a signed zero cannot pass as its opposite. */
function check(expression, value, label) {
  if (typeof value === 'number')
    return Number.isNaN(value)
      ? [`assert!(${expression}.is_nan(), ${JSON.stringify(label)});`]
      : [
          `assert_eq!(${expression}.to_bits(), ${bits(value)}, "${label}: {} != ${Object.is(value, -0) ? '-0' : value}", ${expression});`,
        ];
  if (typeof value === 'string')
    return [`assert_eq!(&*${expression}, ${JSON.stringify(value)}, ${JSON.stringify(label)});`];
  return Object.entries(value).flatMap(([key, field]) =>
    check(`${expression}.${key}`, field, `${label}.${key}`)
  );
}
function rustTest(row, generated, expected) {
  const action = row.action ?? 'exercise',
    state = row.state ?? 'count';
  const parameter = new RegExp(`pub fn ${action}\\(&mut self(?:, arg_0: (\\w+))?\\)`).exec(
    generated
  );
  assert.ok(parameter, `${row.name}: generated action ${action} not found`);
  const argument = (value) =>
    typeof value === 'number' ? number(value) : `m::${parameter[1]}::${value.kind}()`;
  const lines = [
    `#[gpui::test]`,
    `fn ${row.name}(cx: &mut TestAppContext) {`,
    `  use generated_c01::${row.name} as m;`,
    `  let owner = cx.new(|_| m::Probe::new(m::ProbeProps::default()));`,
  ];
  row.calls.forEach((args, i) => {
    lines.push(
      `  let value = committed(owner.update(cx, |owner, cx| owner.actions(cx).${action}(${args.map(argument).join(', ')})));`,
      ...check('value', expected[i].value, `call ${i} value`).map((line) => `  ${line}`),
      `  let state = owner.read_with(cx, |owner, _| owner.projection().${state}().to_owned());`,
      ...check('state', expected[i].state, `call ${i} ${state}`).map((line) => `  ${line}`)
    );
  });
  return [...lines, '}'].join('\n');
}

function writeCrate(directory, modules, tests) {
  mkdirSync(join(directory, 'src'), { recursive: true });
  mkdirSync(join(directory, 'tests'));
  writeFileSync(
    join(directory, 'Cargo.toml'),
    `[package]
name = "proto-c01-reverify"
version = "0.1.0"
edition = "2021"
publish = false

[lib]
name = "generated_c01"

[workspace]
resolver = "2"

[workspace.dependencies]
gpui = { git = "${sdkRepository}", rev = "${sdkRevision}", default-features = false }

[dependencies]
gpui.workspace = true
proto-ui-gpui-support = { path = ${JSON.stringify(support)} }

[dev-dependencies]
gpui = { workspace = true, features = ["test-support"] }
`
  );
  if (existsSync(seedLock)) writeFileSync(join(directory, 'Cargo.lock'), readFileSync(seedLock));
  writeFileSync(
    join(directory, 'src', 'lib.rs'),
    Object.keys(modules)
      .map((name) => `pub mod ${name};`)
      .join('\n')
  );
  for (const [name, text] of Object.entries(modules))
    writeFileSync(join(directory, 'src', `${name}.rs`), text);
  writeFileSync(
    join(directory, 'tests', 'native.rs'),
    `use gpui::{AppContext, TestAppContext};
use proto_ui_gpui_support::ValueOutcome;

fn committed<T>(outcome: ValueOutcome<T>) -> T {
    match outcome {
        ValueOutcome::Committed(value) => value,
        _ => panic!("expected an immediate typed result"),
    }
}

${tests.join('\n\n')}
`
  );
}
function cargoTest(directory) {
  return spawnSync(
    'cargo',
    [
      'test',
      '--manifest-path',
      join(directory, 'Cargo.toml'),
      '--test',
      'native',
      '--',
      '--color',
      'never',
    ],
    { cwd: directory, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }
  );
}

const scratch = process.env.PROTO_UI_GPUI_CONSUMER_DIR
  ? resolve(process.env.PROTO_UI_GPUI_CONSUMER_DIR)
  : undefined;
if (scratch) mkdirSync(scratch, { recursive: true });
const workspace = mkdtempSync(join(scratch ?? tmpdir(), 'c01-reverify-gpui-'));
test.after(() => {
  if (!scratch) rmSync(workspace, { recursive: true, force: true });
});
const modules = {},
  tests = [],
  declined = [];
for (const row of ROWS) {
  const result = produce(row.source, row.files);
  if (result.status !== 'produced') {
    declined.push(
      `${row.name}: rejected by producer: ${result.diagnostics.map((d) => `[${d.code}/${d.capabilityKey}] ${d.message}`).join(' | ')}`
    );
    continue;
  }
  let generated;
  try {
    generated = emitGpui(result.component);
  } catch (error) {
    // A declared diagnostic is a refusal. Anything else is a defect and fails the file.
    if (!(error instanceof ComponentIRDiagnostic)) throw error;
    declined.push(
      `${row.name}: rejected by GPUI: [${error.code}/${error.category}] ${error.message}`
    );
    continue;
  }
  modules[row.name] = generated;
  tests.push(rustTest(row, generated, row.expected(row.calls)));
}

const debts = ROWS.filter((row) => row.debt && modules[row.name]).map((row) => row.name);
const failedTests = (stdout) =>
  [...stdout.matchAll(/^test (\w+) \.\.\. FAILED$/gm)].map((match) => match[1]).sort();
const counts = (stdout) => {
  const summary =
    /^test result: \w+\. (\d+) passed; (\d+) failed; 0 ignored; 0 measured; 0 filtered out;/m.exec(
      stdout
    );
  return summary ? { passed: Number(summary[1]), failed: Number(summary[2]) } : undefined;
};

test('GPUI executes the C01 rows natively with the values ordinary JavaScript computes', (t) => {
  const directory = join(workspace, 'original');
  writeCrate(directory, modules, tests);
  t.diagnostic(`Generated consumer: ${directory}`);
  for (const line of declined) t.diagnostic(`declined, not run | ${line}`);
  for (const row of ROWS) if (row.debt) t.diagnostic(`STILL WRONG | ${row.name}: ${row.debt}`);
  const result = cargoTest(directory);
  t.diagnostic(result.stdout.trimEnd());
  assert.equal(tests.length + declined.length, ROWS.length);
  // Every row compiles and runs; exactly the recorded debts fail, by assertion.
  assert.deepEqual(
    counts(result.stdout),
    { passed: tests.length - debts.length, failed: debts.length },
    result.stderr.slice(-4000)
  );
  assert.deepEqual(failedTests(result.stdout), [...debts].sort());
});

test('GPUI negative controls: edited generated Rust still compiles and fails its own row only', (t) => {
  const scalarOrder = { lt: '<', le: '<=', gt: '>', ge: '>=' };
  const edits = {
    // The early return of the tagged switch yields a different value.
    switch_tagged_with_default: (text) =>
      text.replace('String::from("early")', 'String::from("late")'),
    // The second factory closure reads the first closure's capture: the historical
    // "helper cache keyed by declaration" aliasing, reproduced in the artifact (22 becomes 11).
    // The legacy printer spells 22.0 by its bits, the native one as a decimal literal.
    factory_closures_keep_their_own_captures: (text) =>
      text.replace(/0x4036000000000000_u64|(?<=\{ value: )22\.0(?= \})/, (m) =>
        m.startsWith('0x') ? '0x4026000000000000_u64' : '11.0'
      ),
    // Revert UTF-16 code-unit ordering back to Rust's native `str` scalar-value operators.
    targets_text_order_of_astral_characters: (text) =>
      text.replace(
        /("[^"]+")\s*\.encode_utf16\(\)\s*\.cmp\(\s*("[^"]+")\s*\.encode_utf16\(\)\s*,?\s*\)\.is_(lt|le|gt|ge)\(\)/g,
        (_, left, right, op) => `(${left} ${scalarOrder[op]} ${right})`
      ),
  };
  const mutated = { ...modules };
  for (const [name, edit] of Object.entries(edits)) {
    mutated[name] = edit(modules[name]);
    assert.notEqual(mutated[name], modules[name], `${name}: the edit changed nothing`);
  }
  const directory = join(workspace, 'mutated');
  writeCrate(directory, mutated, tests);
  t.diagnostic(`Mutated consumer: ${directory}`);
  const result = cargoTest(directory);
  t.diagnostic(result.stdout.trimEnd());
  const expected = [...Object.keys(edits), ...debts].sort();
  assert.deepEqual(
    counts(result.stdout),
    { passed: tests.length - expected.length, failed: expected.length },
    `the edited crate must compile and fail by assertion:\n${result.stderr.slice(-4000)}`
  );
  assert.deepEqual(failedTests(result.stdout), expected);
});
