import assert from 'node:assert/strict';
import test from 'node:test';
import { planComponentPasses } from '../src/passes.ts';
import { analyzeComponent } from '../src/middle.ts';
import { TARGET_DESCRIPTIONS } from '../src/target-description.ts';
import { PROTO_TARGETS } from '../src/ir.ts';
import { flutterTransactionProbe } from './fixtures/flutter-segment-programs.ts';

test('a missing prerequisite or duplicate fact rejects the plan before any rewrite runs', () => {
  let ran = false;
  const first = {
    id: 'first',
    requires: ['semantic'],
    produces: 'domains',
    run: ({ ir }) => {
      ran = true;
      return ir;
    },
  };
  const later = { id: 'later', requires: ['expanded'], produces: 'segments', run: ({ ir }) => ir };
  assert.throws(() => planComponentPasses([first, later]), /requires expanded/);
  assert.equal(ran, false);
  assert.throws(
    () => planComponentPasses([first, { ...first, id: 'duplicate' }]),
    /overwrite fact domains/
  );
  assert.equal(ran, false);
});

test('a rewrite cannot replace an already checked downstream operation or its prerequisites', () => {
  const later = {
    id: 'copy',
    requires: ['domains'],
    produces: 'occurrences',
    run: ({ ir }) => ({ ...ir, name: 'CheckedCopy' }),
  };
  const plan = planComponentPasses([
    {
      id: 'prepare',
      requires: ['semantic'],
      produces: 'domains',
      run: ({ ir }) => {
        later.requires[0] = 'segments';
        later.run = ({ ir }) => ({ ...ir, name: 'UncheckedCopy' });
        return ir;
      },
    },
    later,
  ]);
  const result = plan(flutterTransactionProbe());
  assert.equal(result.ir.name, 'CheckedCopy');
  assert.deepEqual(result.passes[1].requires, ['domains']);
});

test('invalid output stops at its producing pass before a downstream pass executes', () => {
  let reached = false;
  const broken = {
    id: 'broken',
    requires: ['semantic'],
    produces: 'domains',
    run: ({ ir }) => ({
      ...ir,
      behaviors: ir.behaviors.map((fn) =>
        fn.binding.id === 'run'
          ? {
              ...fn,
              body: [
                {
                  kind: 'set',
                  target: 'unknown',
                  value: { kind: 'lit', value: { kind: 'bool', value: true } },
                  source: ir.source,
                },
              ],
            }
          : fn
      ),
    }),
  };
  const downstream = {
    id: 'downstream',
    requires: ['domains'],
    produces: 'occurrences',
    run: ({ ir }) => {
      reached = true;
      return ir;
    },
  };
  assert.throws(
    () => planComponentPasses([broken, downstream])(flutterTransactionProbe()),
    /unknown|Unknown/
  );
  assert.equal(reached, false);
});

test('analysis owns statement identities and cannot precede another rewrite', () => {
  const analyze = {
    id: 'analysis',
    requires: ['semantic'],
    produces: 'host-analysis',
    run: ({ ir }) => ir,
  };
  const rewrite = {
    id: 'rewrite',
    requires: ['host-analysis'],
    produces: 'domains',
    run: ({ ir }) => ir,
  };
  assert.throws(() => planComponentPasses([analyze, rewrite]), /invalidate identity-bound/);
});

test('all targets finish the checked pipeline with host analysis for the selected target', () => {
  for (const target of PROTO_TARGETS) {
    const unit = analyzeComponent(flutterTransactionProbe(), target);
    assert.equal(unit.description, TARGET_DESCRIPTIONS[target]);
    assert.deepEqual(
      unit.passes.map((pass) => pass.id),
      [
        'domains',
        'expression-occurrences',
        'action-expansion',
        'controlled-inputs',
        'segment-realization',
        'host-selection',
      ]
    );
    assert.equal(unit.passes.at(-1).produces, 'host-analysis');
    assert.equal(unit.description.language === 'rust', unit.description.ownership === 'move');
    assert.equal(
      unit.description.fileExtension,
      { typescript: '.ts', rust: '.rs', dart: '.dart' }[unit.description.language]
    );
    assert.ok(unit.bodies.get(unit.ir.id).behaviors.get('run').usedLocals.has('amount'));
    if (target !== 'gpui')
      for (const facts of unit.bodies.get(unit.ir.id).behaviors.values())
        assert.equal(facts.lastUse.size, 0, 'managed hosts do not run Rust ownership analysis');
  }
});
