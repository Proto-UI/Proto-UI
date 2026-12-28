/** Compare local compiler workloads with one script against separate checkouts.
 * node --expose-gc packages/compiler/test/benchmark-hot-paths.mjs [checkout] [repeats=7]
 * Preparation and output hashing are untimed; one warmup precedes each workload.
 */
import { createHash } from 'node:crypto';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath, pathToFileURL } from 'node:url';

const checkout = path.resolve(
  process.argv[2] ?? fileURLToPath(new URL('../../../', import.meta.url))
);
const repeats = Number(process.argv[3] ?? 7);
if (!Number.isInteger(repeats) || repeats < 1)
  throw new Error('repeats must be a positive integer');
const load = (name) => import(pathToFileURL(path.join(checkout, 'packages/compiler/src', name)));
const [
  { createProtoProgram },
  { produceComponentIR },
  { analyzeComponent, planTask },
  { allocDataUsage, emitTsType, lowerDataDeclarations, lowerEquality },
  { identifier, printFile, sourceFile },
  { ImportBag, NameAllocator },
  { validateComponent },
] = await Promise.all([
  load('frontend.ts'),
  load('producer.ts'),
  load('middle.ts'),
  load('emit/typescript-data.ts'),
  load('emit/typescript-ast.ts'),
  load('emit/names.ts'),
  load('targets/validate.ts'),
]);

const source = { file: 'benchmark-hot-paths.ts', start: 0, end: 0 };
const binding = (id, type) => ({ id, name: id, type, source });
const field = (name, type) => ({ name, type, source });
const record = (...fields) => ({ kind: 'record', fields, source });
const component = (types) => ({
  version: 6,
  id: 'HotPaths',
  name: 'HotPaths',
  source,
  types,
  externs: [],
  keys: [],
  components: [],
  props: [],
  fields: [],
  consumes: [],
  provides: [],
  signals: [],
  capabilities: [],
  tasks: [],
  created: [],
  actions: [],
  projections: [],
  behaviors: [],
  view: { kind: 'element', tag: 'span', children: [], source },
});

// Reuse the authoring fixture's resolution config, with one Program across all producer passes.
const fixture = path.join(checkout, 'packages/compiler/test/fixtures/authoring-equals');
const entry = path.join(fixture, 'parity.proto.ts.txt');
const fields = Array.from({ length: 512 }, (_, i) => `f${i}: ${i}`).join(', ');
const authoring = `import { definePrototype } from '@proto.ui/core/authoring';
export default definePrototype({ name: 'wide-record', setup(def) {
  const item = def.derive('item', () => ({ ${fields} }));
  def.expose.state('item', item);
  return view => view.el('div', {}, []);
} });`;
const program = createProtoProgram({
  rootNames: [entry],
  currentDirectory: checkout,
  project: path.join(fixture, 'tsconfig.json'),
  sourceOverrides: { [entry]: authoring },
});

// The forwarder contributes an extra tag before the shared module. Alternate
// entry order inside a single Program so an offset-keyed cache misses each time.
const direct = path.join(fixture, 'wide.proto.ts');
const forwarded = path.join(fixture, 'via.proto.ts');
const alternating = createProtoProgram({
  rootNames: [direct, forwarded],
  currentDirectory: checkout,
  project: path.join(fixture, 'tsconfig.json'),
  sourceOverrides: {
    [direct]: authoring,
    [forwarded]: "export function other() { return 1; } export { default } from './wide.proto.ts';",
  },
});

// Eighteen binary levels share each preceding type instead of copying its subtree.
const dagTypes = [record(field('value', 'number'))];
for (let i = 0; i < 18; i++) {
  const child = `data:${dagTypes.length - 1}`;
  dagTypes.push(record(field('left', child), field('right', child)));
}
const dag = component(dagTypes),
  top = `data:${dagTypes.length - 1}`;
dag.props.push(binding('input', top));
dag.actions.push({ name: 'echo', fn: 'echo' });
dag.behaviors.push({
  binding: binding('echo', top),
  phase: 'action',
  params: [binding('value', top)],
  body: [{ kind: 'return', value: { kind: 'ref', id: 'value' }, source }],
  dependencies: [],
});

// Each suspension must carry the preceding local into the next ordinary statement.
const statements = [];
let awaits = 0;
for (let i = 0; i < 5000; i++) {
  statements.push({
    kind: 'let',
    binding: binding(`v${i}`, 'number'),
    value: i
      ? { kind: 'ref', id: `v${i - 1}` }
      : { kind: 'lit', value: { kind: 'number', bits: '0000000000000000' } },
    source: { ...source, start: i, end: i + 1 },
  });
  if ((i + 1) % 1250 === 0 && i < 4999)
    statements.push({
      kind: 'await',
      extern: 'wait',
      args: [],
      source: { ...source, start: 5000 + awaits, end: 5001 + awaits++ },
    });
}

// A presentation input depends on a field that a shared graph of derivations draws.
// Keep the two reads in different subexpressions so local value reuse cannot hide the traversal.
function sharedView(depth) {
  const input = `import { definePrototype, type AxisSample } from '@proto.ui/core/authoring';
export default definePrototype({ name: 'shared-view', setup(def) {
  const count = def.state.define<number>('count', { initialize: () => 0 });
  def.expose.action('bump', def.action('bump', run => run.set(count, run.get(count) + 1)));
  let value = def.derive('initial', read => read.get(count));
  for (let i = 0; i < ${depth}; i++) {
    const previous = value;
    value = def.derive(String(i), read => (read.get(previous) + 1) + read.get(previous));
  }
  const total = value;
  const disabled = def.derive('disabled', read => read.get(count) > 0);
  def.view.axis({ mode: 'horizontal', disabled,
    onSample: def.action<[AxisSample], void>('drag', (run, sample) => {}) });
  return view => view.el('div', {}, [view.get(total) > 0 ? 'yes' : 'no']);
} });`;
  const program = createProtoProgram({
    rootNames: [entry],
    currentDirectory: checkout,
    project: path.join(fixture, 'tsconfig.json'),
    sourceOverrides: { [entry]: input },
  });
  const result = produceComponentIR(program, { fileName: entry, publicName: 'SharedView' });
  if (result.status !== 'produced') throw new Error(JSON.stringify(result.diagnostics));
  return result.component;
}

const workloads = [
  {
    name: 'producer-wide-record',
    size: { fields: 512 },
    prepare: () => program,
    run: (input) => produceComponentIR(input, { fileName: entry }),
    output: (result) => {
      if (result.status !== 'produced') throw new Error(JSON.stringify(result.diagnostics));
      return JSON.stringify(result.component);
    },
  },
  {
    name: 'producer-alternating-entries',
    size: { fields: 512, entries: 2 },
    prepare: () => alternating,
    run: (input) =>
      [direct, forwarded].map((fileName) =>
        produceComponentIR(input, { fileName, publicName: 'Wide' })
      ),
    output: (results) =>
      JSON.stringify(
        results.map((result) => {
          if (result.status !== 'produced') throw new Error(JSON.stringify(result.diagnostics));
          return result.component;
        })
      ),
  },
  {
    name: 'emit-data-chain',
    size: { recordTypes: 512 },
    prepare: () => {
      const types = Array.from({ length: 512 }, (_, i) =>
        record(field('value', i ? `data:${i - 1}` : 'number'))
      );
      const unit = analyzeComponent(component(types));
      const names = new NameAllocator();
      const imports = new ImportBag(names);
      const ctx = {
        ir: unit.ir,
        names,
        imports,
        dataUsage: allocDataUsage(unit.ir, names),
        needSameTokens: false,
      };
      emitTsType(ctx, 'data:511');
      lowerEquality(ctx, 'data:511', identifier('a'), identifier('b'), false);
      lowerEquality(ctx, 'data:511', identifier('a'), identifier('b'), true);
      return { ctx };
    },
    run: ({ ctx }) => printFile(sourceFile(lowerDataDeclarations(ctx), 'bench.ts')),
    output: (text) => text,
  },
  {
    name: 'validate-shared-type-dag',
    size: { binaryLevels: 18, recordTypes: dagTypes.length },
    prepare: () => dag,
    run: validateComponent,
    output: JSON.stringify,
  },
  {
    name: 'analyze-shared-view-reads',
    size: { binaryLevels: 21 },
    prepare() {
      return sharedView(this.size.binaryLevels);
    },
    run: analyzeComponent,
    output: (unit) => {
      const body = unit.bodies.get(unit.ir.id);
      return JSON.stringify({ drawn: [...body.renderReads], undrawn: body.undrawnInputs });
    },
  },
  {
    name: 'task-plan-sparse-await',
    size: { ordinaryStatements: 5000, awaits },
    prepare: () => statements,
    run: planTask,
    output: (plan) =>
      JSON.stringify({
        splits: [...plan.splits.keys()].map((stmt) => stmt.source.start),
        carried: [...plan.resumes].map(([stmt, next]) => [stmt.source.start, next.locals]),
      }),
  },
];

const results = [];
for (const workload of workloads) {
  const samplesMs = [];
  let outputSha256;
  for (let pass = 0; pass <= repeats; pass++) {
    globalThis.gc?.();
    const input = workload.prepare();
    const start = performance.now();
    const value = workload.run(input);
    const elapsed = performance.now() - start;
    const output = workload.output(value).split(checkout).join('<repo>');
    const digest = createHash('sha256').update(output).digest('hex');
    if (outputSha256 && digest !== outputSha256)
      throw new Error(`${workload.name}: output changed between passes`);
    outputSha256 = digest;
    if (pass) samplesMs.push(elapsed);
  }
  const ordered = [...samplesMs].sort((a, b) => a - b);
  const medianMs =
    (ordered[Math.floor((ordered.length - 1) / 2)] + ordered[Math.floor(ordered.length / 2)]) / 2;
  results.push({ name: workload.name, size: workload.size, samplesMs, medianMs, outputSha256 });
}
console.log(
  JSON.stringify({
    checkout,
    node: process.version,
    repeats,
    warmups: 1,
    gc: typeof globalThis.gc === 'function',
    results,
  })
);
