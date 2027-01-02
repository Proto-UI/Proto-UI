import assert from 'node:assert/strict';
import test from 'node:test';
import { createParts, webEmitters } from './fixtures/web-hosts.mjs';
import { typecheckNativeModule } from './fixtures/typecheck-native.mjs';
import { emitFlutter } from '../src/targets/flutter.ts';
import { emitGpui } from '../src/targets/gpui.ts';
import { validateComponent } from '../src/targets/validate.ts';
import { componentBodies, walkExpr, walkStmts, stmtExprs } from '../src/ir.ts';
import { tableValiditySource as source } from './fixtures/table-validity.mjs';
test('root-only Table validity has typed Web SDK and fail-closed native/source admission', () => {
  const id = 'base/full-root-validity-admission';
  const ir = createParts([], { [id]: source })(id);
  for (const [target, emit] of Object.entries(webEmitters)) {
    typecheckNativeModule(emit(ir), target);
    console.log('SDK', target, 'PASS');
  }
  for (const [target, emit] of [
    ['flutter', emitFlutter],
    ['gpui', emitGpui],
  ])
    assert.throws(
      () => emit(ir, { onWarning() {} }),
      (e) => {
        console.log(target, e.category, e.message, !!e.source);
        return (
          e.category === 'backend-missing' && /Table domain validity/.test(e.message) && !!e.source
        );
      }
    );
  const invalides = [
    [
      'unclaimed',
      source.replace(
        "def.anatomy.claim(F,{role:'root'});",
        "def.anatomy.claim(F,{role:'caption'});"
      ),
    ],
    ['wrong-state', source.replace("headerKeyState:'headerKey'", "headerKeyState:'bad'")],
  ];
  for (const [name, s] of invalides) {
    const id = 'base/full-table-invalid-' + name;
    assert.throws(() => createParts([], { [id]: s })(id), /PUI_(ANATOMY|TYPESCRIPT)/);
    console.log('source reject', name);
  }
  const corrupt = structuredClone(ir);
  let count = 0;
  for (const body of componentBodies(corrupt))
    for (const fn of body.behaviors)
      walkStmts(fn.body, (stmt) => {
        for (const expr of stmtExprs(stmt))
          walkExpr(expr, (n) => {
            if (n.kind === 'capOp' && n.cap === 'anatomy' && n.op === 'tableValidity') {
              count++;
              n.args[1].value.value = 'missing';
            }
          });
      });
  assert.ok(count);
  assert.throws(
    () => validateComponent(corrupt),
    (e) => !!e.source
  );
  console.log('malformed IR rejected', count);
});
