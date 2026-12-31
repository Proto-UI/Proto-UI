import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { createProtoProgram } from '../../src/frontend.ts';
import { produceComponentIR } from '../../src/producer.ts';
import { numberBits } from '../../src/ir.ts';

const entry = fileURLToPath(new URL('./authoring-input/input.proto.ts.txt', import.meta.url));
const project = fileURLToPath(new URL('./authoring-input/tsconfig.json', import.meta.url));

/** Shared authored public results plus an explicit direct-IR business failure. */
export function returnedValues(withMethod = false) {
  const sourceText = `
    import { definePrototype } from '@proto.ui/core/authoring';
    type Snapshot = { readonly total: number; readonly label: string };
    export default definePrototype({ name: 'returned-values', setup(def) {
      const count = def.state.define<number>('count', { initialize: () => 0 });
      const changed = def.expose.event<number>('changed');
      const increment = def.action('increment', (run, delta: number): number => {
        run.set(count, run.get(count) + delta);
        return run.get(count);
      });
      const snapshot = def.action('snapshot', (run, detailed: boolean): Snapshot => {
        if (detailed) return { total: run.get(count), label: 'detailed' };
        return { total: run.get(count), label: 'brief' };
      });
      const announce = def.action('announce', (run, delta: number): number => {
        run.emit(changed, run.get(count));
        run.set(count, run.get(count) + delta);
        return run.get(count);
      });
      const echo = def.action('echo', (run, value: string): string => value);
      const idle = def.action('idle', run => {});
      def.expose.action('increment', increment);
      def.expose.action('snapshot', snapshot);
      def.expose.action('announce', announce);
      def.expose.action('echo', echo);
      def.expose.action('idle', idle);
      ${
        withMethod
          ? `def.expose.method('adjust', def.action('adjust', (run, delta: number) => {
        run.set(count, run.get(count) + delta);
      }));`
          : ''
      }
      def.expose.state('current', count);
      return view => view.el('span', {}, ['ready']);
    } });
  `;
  const program = createProtoProgram({
    rootNames: [entry],
    project,
    sourceOverrides: { [entry]: sourceText },
  });
  const result = produceComponentIR(program, { fileName: entry, publicName: 'ReturnedValues' });
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  const ir = result.component,
    source = ir.source;
  // `fail` is a direct-IR operation. Its typed failure must not acquire a success value.
  const count = ir.fields.find((field) => field.binding.name === 'count').binding.id;
  const changed = ir.signals.find((signal) => signal.name === 'changed').id;
  const abandoned = { kind: 'lit', value: { kind: 'number', bits: numberBits(999) } };
  return {
    ...ir,
    actions: [...ir.actions, { name: 'abort', fn: 'abort' }],
    behaviors: [
      ...ir.behaviors,
      {
        binding: { id: 'abort', name: 'abort', type: 'number', source },
        phase: 'action',
        params: [],
        dependencies: [],
        body: [
          { kind: 'set', target: count, value: abandoned, source },
          { kind: 'emit', target: changed, value: abandoned, source },
          { kind: 'fail', reason: 'aborted', source },
        ],
      },
    ],
  };
}

/** The first public module admitted by the shared native TypeScript path. */
export function scalarPublicValues() {
  const sourceText = `
    import { definePrototype } from '@proto.ui/core/authoring';
    export default definePrototype({ name: 'scalar-public-values', setup(def) {
      const count = def.state.define<number>('count', { initialize: () => 0 });
      const increment = def.action('increment', (run, delta: number): number => {
        run.set(count, run.get(count) + delta);
        return run.get(count);
      });
      def.expose.action('increment', increment);
      def.expose.state('current', count);
      return view => view.el('span', {}, ['ready']);
    } });
  `;
  const program = createProtoProgram({
    rootNames: [entry],
    project,
    sourceOverrides: { [entry]: sourceText },
  });
  const result = produceComponentIR(program, { fileName: entry, publicName: 'ScalarPublicValues' });
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  return result.component;
}
