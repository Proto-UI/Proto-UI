import assert from 'node:assert/strict';
import test from 'node:test';
import { createParts, webEmitters } from './fixtures/web-hosts.mjs';
import { typecheckNativeModule } from './fixtures/typecheck-native.mjs';
import { NATIVE_TARGETS, WEB_TARGETS } from '../src/ir.ts';
import { assertTrackedNativeGap } from './fixtures/native-gap.mjs';
import { validateComponent } from '../src/targets/validate.ts';
import { componentBodies, walkExpr, walkStmts, stmtExprs } from '../src/ir.ts';
import { tableValiditySource as source } from './fixtures/table-validity.mjs';
const validityId = 'base/full-root-validity-admission';
const validityIR = () => createParts([], { [validityId]: source })(validityId);
test('root-only Table validity has typed Web SDK output', () => {
  const ir = validityIR();
  for (const target of WEB_TARGETS) typecheckNativeModule(webEmitters[target](ir), target);
});
test('tracked native diagnostic: Table domain validity', () => {
  assertTrackedNativeGap(validityIR(), 'anatomy.tableValidity', 'github:Proto-UI/Proto-UI#3898');
});
for (const target of NATIVE_TARGETS)
  test.skip(`${target}: Table domain validity behavior (#3898)`, () => {});
test('root-only Table validity rejects malformed source and checked IR', () => {
  const ir = validityIR();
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
});
