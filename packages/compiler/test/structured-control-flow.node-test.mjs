import assert from 'node:assert/strict';
import test from 'node:test';
import ts from 'typescript';
import { analyzeComponent } from '../src/middle.ts';
import { walkStmts } from '../src/ir.ts';
import { emitReact } from '../src/targets/react.ts';
import { emitVue2 } from '../src/targets/vue2.ts';
import { emitVue3 } from '../src/targets/vue3.ts';
import { emitWebComponents } from '../src/targets/web-components.ts';
import { emitGpui } from '../src/targets/gpui.ts';
import { emitFlutter } from '../src/targets/flutter.ts';
import { localCounter } from './fixtures/backend-programs.ts';

const emitters = {
  react: emitReact,
  vue2: emitVue2,
  vue3: emitVue3,
  'web-components': emitWebComponents,
  gpui: emitGpui,
  flutter: emitFlutter,
};
const span = { file: 'structured-control-flow.proto.ts', start: 0, end: 1 };
const binding = (id, type) => ({ id, name: id, type, source: span });
const ref = (id) => ({ kind: 'ref', id });
const bool = (value) => ({ kind: 'lit', value: { kind: 'bool', value } });
const text = (value) => ({ kind: 'lit', value: { kind: 'text', value } });
const statement = (kind, fields = {}) => ({ kind, ...fields, source: span });
function stress(count, conditional) {
  const ir = localCounter();
  const increment = ir.behaviors.find((fn) => fn.binding.id === 'increment');
  const write = increment.body[0];
  increment.params = [binding('enabled', 'bool')];
  increment.body = Array.from({ length: count }, () =>
    conditional ? statement('if', { test: ref('enabled'), then: [write], else: [] }) : write
  );
  return ir;
}

// These were only sixteen ordinary independent conditions and eight thousand flat writes:
// neither input needs a depth limit increase, suffix duplication, or a recursive list walker.
test('independent conditions keep one common suffix on all six printers', (t) => {
  for (const [target, emit] of Object.entries(emitters)) {
    emit(stress(16, true));
    let previous;
    for (const count of [16, 64, 256]) {
      const ir = stress(count, true);
      const unit = analyzeComponent(ir, target);
      const fn = unit.ir.behaviors.find((fn) => fn.binding.id === 'increment');
      let statements = 0;
      walkStmts(fn.body, () => statements++);
      assert.ok(
        statements <= count * 4 + 2,
        `${target}: ${statements} statements for ${count} conditions`
      );
      let output;
      const times = Array.from({ length: 3 }, () => {
        const start = performance.now();
        output = emit(ir);
        return performance.now() - start;
      });
      const median = times.sort((a, b) => a - b)[1];
      const bytes = Buffer.byteLength(output);
      t.diagnostic(
        `${target}: ${count} conditions, ${statements} statements, ${bytes} bytes, median emit ${median.toFixed(2)} ms`
      );
      assert.ok(bytes < count * 1200 + 30000, `${target}: unexpectedly expanded output`);
      if (previous)
        assert.ok(bytes < previous * 4.5, `${target}: output grew faster than input`);
      previous = bytes;
      if (!['gpui', 'flutter'].includes(target)) {
        const file = ts.createSourceFile(
          'control.tsx',
          output,
          ts.ScriptTarget.Latest,
          true,
          ts.ScriptKind.TSX
        );
        assert.deepEqual(file.parseDiagnostics, [], target);
      }
    }
  }
});

test('eight thousand flat writes compile without a recursive-list stack overflow', (t) => {
  const ir = stress(8000, false);
  for (const [target, emit] of Object.entries(emitters)) {
    const before = performance.now();
    const output = emit(ir);
    assert.ok(output.length > 8000 * 5, `${target}: all source writes remain represented`);
    assert.ok(output.length < 8000 * 250 + 30000, `${target}: flat source unexpectedly expanded`);
    t.diagnostic(
      `${target}: 8000 writes, ${output.length} output characters, ${(performance.now() - before).toFixed(1)} ms`
    );
  }
});

test('conditional effects have bounded storage and a late failure never creates a commit', () => {
  const ir = stress(64, true);
  ir.signals = [binding('changed', 'text')];
  const fn = ir.behaviors.find((f) => f.binding.id === 'increment');
  fn.body = fn.body.map((s, i) => ({
    ...s,
    then: [...s.then, statement('emit', { target: 'changed', value: text(`step-${i}`) })],
  }));
  fn.body.push(
    statement('if', {
      test: ref('enabled'),
      then: [statement('fail', { reason: 'discard' })],
      else: [],
    })
  );
  for (const target of Object.keys(emitters)) {
    const unit = analyzeComponent(ir, target);
    const result = unit.ir.behaviors.find((f) => f.binding.id === 'increment');
    let statements = 0,
      commits = 0;
    walkStmts(result.body, (s) => {
      statements++;
      if (s.kind === 'commit') commits++;
    });
    assert.ok(statements < 64 * 8, `${target}: effect preparation remains linear`);
    assert.equal(commits, 1, `${target}: only the successful continuation commits`);
    assert.doesNotThrow(() => emitters[target](ir));
  }
});
