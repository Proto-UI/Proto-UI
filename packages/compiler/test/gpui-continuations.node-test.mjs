import assert from 'node:assert/strict';
import test from 'node:test';
import { analyzeComponent } from '../src/middle.ts';
import { emitGpui } from '../src/targets/gpui.ts';
import { conditionalTaskFlow } from './fixtures/structured-task-flow.ts';

test('GPUI optional awaits have shared linear continuations, including nested pending effects', (t) => {
  const bindings = { 'fixture.capture-step': { path: 'crate::keyed_loader::load_next_item' } };
  for (const nested of [false, true]) {
    const sizes = [];
    for (const count of [4, 8, 12]) {
      const ir = conditionalTaskFlow(count, nested);
      const unit = analyzeComponent(ir, 'gpui');
      const plan = unit.bodies.get(ir.id).behaviors.get('capture').task;
      assert.equal(plan.joined.size, count * (nested ? 2 : 1) + Number(nested));
      const source = emitGpui(ir, { bindings });
      const resumes = [...source.matchAll(/fn __pui_task_\d+_seg_\d+\(/g)].length;
      const joins = [...source.matchAll(/fn __pui_task_\d+_join_\d+\(/g)].length;
      assert.equal(resumes, count, 'each authored await has one resume method');
      assert.equal(joins, count * (nested ? 2 : 1), 'each common suffix has one join');
      assert.match(source, /join_write_\d+ = pending_\d+\.finish\(\)/);
      assert.match(source, /write_\d+: Option<String>/);
      assert.match(source, /Option<\(String,\)>/);
      sizes.push(source.length);
      t.diagnostic(
        `${nested ? 'nested' : 'flat'}: ${count} conditions, ${resumes} resumes, ${joins} joins, ${source.length} characters`
      );
    }
    const firstIncrement = sizes[1] - sizes[0];
    const secondIncrement = sizes[2] - sizes[1];
    assert.ok(
      secondIncrement < firstIncrement * 1.1,
      'equal source increments retain linear output growth'
    );
    assert.ok(sizes[2] < sizes[0] * 3, 'twelve branches do not duplicate their suffix');
  }
});
