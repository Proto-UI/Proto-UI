import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync, readdirSync } from 'node:fs';
import ts from 'typescript';
import { PROTO_TARGETS, WEB_TARGETS, NATIVE_TARGETS } from '../../core/src/targets.ts';

const targetIds = new Set(PROTO_TARGETS);
const missingSupport =
  /does not implement|not implemented|does not support|not supported|unsupported|does not lower|cannot lower/i;

/** Count two narrowly defined anti-patterns, not runtime support or coverage. */
function targetSupportDebt(source, file = 'fixture.ts') {
  const tree = ts.createSourceFile(
    file,
    source,
    ts.ScriptTarget.Latest,
    false,
    file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS
  );
  const counts = [0, 0];
  const hasMissingSupportAssertion = (expected) => {
    let regex = false,
      prose = false,
      backendIdentity = false;
    const inspect = (node) => {
      if (
        ts.isRegularExpressionLiteral(node) ||
        ((ts.isNewExpression(node) || ts.isCallExpression(node)) &&
          ts.isIdentifier(node.expression) &&
          node.expression.text === 'RegExp')
      ) {
        regex = true;
        prose ||= missingSupport.test(node.getText(tree));
      }
      if (ts.isStringLiteralLike(node))
        backendIdentity ||= node.text === 'host-lowering' || node.text === 'backend-missing';
      ts.forEachChild(node, inspect);
    };
    expected.forEach(inspect);
    return prose || (regex && backendIdentity);
  };
  const visit = (node) => {
    if (ts.isArrayLiteralExpression(node) && node.elements.length >= 2) {
      if (node.elements.every((item) => ts.isStringLiteralLike(item) && targetIds.has(item.text)))
        counts[0]++;
    }
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
      const method = node.expression.name.text;
      const expected =
        method === 'throws' || method === 'rejects'
          ? node.arguments.slice(1)
          : method === 'toThrow' || method === 'toThrowError'
            ? node.arguments
            : [];
      if (hasMissingSupportAssertion(expected)) counts[1]++;
    }
    ts.forEachChild(node, visit);
  };
  visit(tree);
  return counts;
}

function collectTargetSupportDebt(compilerDir) {
  const results = {};
  const visit = (dir) => {
    for (const entry of readdirSync(new URL(`${dir}/`, compilerDir), { withFileTypes: true })) {
      const rel = `${dir}/${entry.name}`;
      if (entry.isDirectory() && !['golden', 'goldens'].includes(entry.name)) visit(rel);
      else if (entry.isFile() && /\.(?:[cm]?[jt]s|tsx|ts\.txt)$/.test(entry.name)) {
        const counts = targetSupportDebt(readFileSync(new URL(rel, compilerDir), 'utf8'), rel);
        if (counts.some(Boolean)) results[rel] = counts;
      }
    }
  };
  visit('src');
  visit('test');
  return results;
}

// R5: only actual target capability is positive feature evidence. This is the exact
// existing debt at 163b8add8c0d763a8ca93be40f16b95351f50708 (arrays, prose assertions).
// Corrections remove occurrences and lower entries. Do not increase this baseline.
const TARGET_SUPPORT_BASELINE = {
  'test/accessible-range-role-label.node-test.mjs': [0, 2],
  'test/accessible-state-projection.node-test.mjs': [0, 4],
  'test/analysis-cache.node-test.mjs': [0, 1],
  'test/anatomy.node-test.mjs': [0, 1],
  'test/authored-task-policies-vue.node-test.mjs': [1, 0],
  'test/authored-transition-vue.node-test.mjs': [1, 0],
  'test/authored-view-retirement-vue.node-test.mjs': [1, 0],
  'test/authoring-presence-handle.node-test.mjs': [0, 1],
  'test/authoring-props-fallback.node-test.mjs': [2, 0],
  'test/authoring-view-handles.node-test.mjs': [0, 1],
  'test/authoring-web-live.node-test.mjs': [0, 2],
  'test/c01-reverify.node-test.mjs': [1, 0],
  'test/c05-diagnostic-classification.node-test.mjs': [1, 1],
  'test/c57-diagnostics-and-sourcemaps.node-test.mjs': [1, 0],
  'test/c59-version-compat-migration.node-test.mjs': [1, 1],
  'test/capability-target-slices.node-test.mjs': [3, 0],
  'test/card-output-size.node-test.mjs': [2, 0],
  'test/collection-hit-semantics.node-test.mjs': [0, 2],
  'test/context-task.node-test.mjs': [1, 0],
  'test/context-vue.node-test.mjs': [1, 0],
  'test/data-admission.node-test.mjs': [0, 1],
  'test/domain-lowering.node-test.mjs': [1, 0],
  'test/feedback.node-test.mjs': [0, 1],
  'test/fixtures/authoring-app-records/app.proto.ts.txt': [3, 0],
  'test/fixtures/authoring-context-task/owner.proto.ts.txt': [1, 0],
  'test/fixtures/authoring-keyed-tasks/owner.proto.ts.txt': [1, 0],
  'test/fixtures/authoring-pair/owner.proto.ts.txt': [1, 0],
  'test/fixtures/authoring-task-policies/owner.proto.ts.txt': [1, 0],
  'test/fixtures/authoring-transition/transition.proto.ts.txt': [1, 0],
  'test/fixtures/authoring-vue-task-policies/owner.proto.ts.txt': [1, 0],
  'test/fixtures/backend-programs.ts': [1, 0],
  'test/fixtures/gpui-v6-programs.ts': [1, 0],
  'test/fixtures/native-semantics.ts': [1, 0],
  'test/fixtures/stage5/ast-program-generator.mjs': [1, 0],
  'test/fixtures/stage5/differential-runner.mjs': [5, 0],
  'test/flutter-capability-probes.node-test.mjs': [0, 1],
  'test/fresh-process-order-independence.node-test.mjs': [1, 0],
  'test/gpui-binding-separation.node-test.mjs': [0, 1],
  'test/gpui-geometry.node-test.mjs': [0, 3],
  'test/gpui-native-axis.node-test.mjs': [0, 7],
  'test/gpui-native-children.node-test.mjs': [0, 1],
  'test/gpui-native-observers.node-test.mjs': [0, 1],
  'test/gpui-native-pointer.node-test.mjs': [0, 1],
  'test/gpui-target.node-test.mjs': [0, 3],
  'test/host-event-dblclick.node-test.mjs': [0, 1],
  'test/identifier-name-hygiene.node-test.mjs': [0, 1],
  'test/incremental-cache-invalidation.node-test.mjs': [1, 0],
  'test/lint-cli.node-test.mjs': [2, 0],
  'test/middle-end.node-test.mjs': [1, 0],
  'test/native-accessible-react.node-test.mjs': [0, 1],
  'test/native-anatomy-react.node-test.mjs': [0, 1],
  'test/native-axis-react.node-test.mjs': [0, 1],
  'test/native-controls.node-test.mjs': [1, 1],
  'test/native-overlay-react.node-test.mjs': [0, 1],
  'test/native-scroll-react.node-test.mjs': [0, 1],
  'test/official-library-inventory.node-test.mjs': [2, 0],
  'test/official-parts-live.node-test.mjs': [2, 0],
  'test/orthogonal-emit-corpus-guard.node-test.mjs': [0, 1],
  'test/part-relations-hosts.node-test.mjs': [0, 2],
  'test/pointer-connections.node-test.mjs': [1, 2],
  'test/presentation-hosts.node-test.mjs': [2, 0],
  'test/producer.node-test.mjs': [1, 2],
  'test/public-action-values-web.node-test.mjs': [0, 1],
  'test/publication-cells-vue.node-test.mjs': [1, 0],
  'test/qt-cpp-probe.node-test.mjs': [0, 1],
  'test/react-element-activate.node-test.mjs': [1, 0],
  'test/react-local-only-context-keys.node-test.mjs': [0, 1],
  'test/react-shared-controlled-local.node-test.mjs': [1, 0],
  'test/roving-focus-browser.node-test.mjs': [1, 0],
  'test/scroll-follow-detail.node-test.mjs': [2, 1],
  'test/scroll-move.node-test.mjs': [2, 1],
  'test/semantic-segments-web.node-test.mjs': [1, 0],
  'test/shared-declarations-hosts.node-test.mjs': [1, 0],
  'test/shared-multi-part.node-test.mjs': [2, 1],
  'test/slot-root-view-admission.node-test.mjs': [1, 0],
  'test/source-cli.node-test.mjs': [2, 0],
  'test/stage5-native-and-deep-fuzz.node-test.mjs': [6, 0],
  'test/stage5-systematic-verification.node-test.mjs': [5, 0],
  'test/strict-ir-validation.node-test.mjs': [1, 0],
  'test/structured-control-flow.node-test.mjs': [1, 0],
  'test/structured-interleaving.node-test.mjs': [1, 0],
  'test/style-rule-hosts.node-test.mjs': [1, 2],
  'test/style-variables.node-test.mjs': [1, 0],
  'test/table-validity-admission.node-test.mjs': [0, 1],
  'test/target-dispatch.node-test.mjs': [2, 0],
  'test/task-plan-policies.node-test.mjs': [1, 0],
  'test/task-publication-fields.node-test.mjs': [1, 0],
  'test/undrawn-view-inputs-hosts.node-test.mjs': [2, 0],
  'test/view-input-hosts.node-test.mjs': [1, 0],
  'test/vue-context-teardown.node-test.mjs': [1, 0],
  'test/vue-keyed-composition.node-test.mjs': [1, 0],
  'test/vue-overlay-native.node-test.mjs': [1, 0],
  'test/vue-publication-cell-noop.node-test.mjs': [1, 0],
  'test/vue-root-view-lifecycle.node-test.mjs': [1, 0],
  'test/vue-scroll-native.node-test.mjs': [1, 0],
  'test/vue-slot-root-native.node-test.mjs': [1, 0],
  'test/vue-unmount-teardown.node-test.mjs': [1, 0],
  'test/wc-native-a11y-label.node-test.mjs': [0, 1],
  'test/wc-native-local-counter.node-test.mjs': [0, 1],
};

test('architecture rule R5-target-support-debt holds its baseline', () => {
  const actual = collectTargetSupportDebt(new URL('../', import.meta.url));
  assert.deepEqual(
    actual,
    TARGET_SUPPORT_BASELINE,
    'R5-target-support-debt: use derived targets and structured capability diagnostics. Only reduce the baseline.'
  );
  assert.ok(
    readFileSync(
      new URL('../../../internal/compiler/review-rules.md', import.meta.url),
      'utf8'
    ).includes('`R5-target-support-debt`')
  );
});

test('target cohorts are a frozen exhaustive partition of the official roster', () => {
  const cohorts = [...WEB_TARGETS, ...NATIVE_TARGETS];
  assert.equal(cohorts.length, PROTO_TARGETS.length);
  assert.equal(new Set(cohorts).size, PROTO_TARGETS.length);
  assert.deepEqual([...cohorts].sort(), [...PROTO_TARGETS].sort());
  assert.ok(Object.isFrozen(WEB_TARGETS) && Object.isFrozen(NATIVE_TARGETS));
});

test('R5 detects multiline target arrays and prose-based rejection, not structured diagnostic checks', () => {
  const bad =
    "for (const t of [\n 'react', \"vue3\", 'vue2', 'web-components' ]) {}\nassert.throws(() => emit(t), /does not implement scroll\\.reveal/);";
  assert.deepEqual(targetSupportDebt(bad), [1, 1]);
  assert.deepEqual(
    targetSupportDebt(
      "const pair = [ 'gpui', 'flutter']; assert.throws(fn, new RegExp(target + ' does not implement'));"
    ),
    [1, 1]
  );
  assert.deepEqual(
    targetSupportDebt(
      "assert.throws(fn, e => e.code === 'host-lowering' && /tableCell/.test(e.message));"
    ),
    [0, 1]
  );
  assert.deepEqual(
    targetSupportDebt(
      "for (const t of WEB_TARGETS) {} assert.throws(fn, { code: 'host-lowering', category:'backend-missing', capabilityKey: 'scroll.reveal' });"
    ),
    [0, 0]
  );
  assert.deepEqual(
    targetSupportDebt(
      "// ['flutter', 'gpui']\nconst a = ['open', 'closed']; assert.throws(fn, /invalid operand/);"
    ),
    [0, 0]
  );
});
