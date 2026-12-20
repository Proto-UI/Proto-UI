// C50: Deterministic multi-axis counterexample minimizer / delta-reducer.
//
// Reduces a failing `(spec, schedule)` counterexample across five explicit axes:
//   1. schedule     - removes unnecessary event/action schedule steps (1-minimal subsequence)
//   2. components   - strips non-essential composition/wrapper structure
//   3. dependencies - removes unnecessary observers, signals, and derived projections
//   4. statements   - removes/simplifies unnecessary writes & read-your-writes statements
//   5. expressions  - shrinks binary/comparison/negation expression ASTs to simpler operands or literals
//
// Invariants enforced on every single reduction step:
//   - Candidate program MUST compile cleanly (`status === 'produced'`, `validateComponent(ir) === []`).
//   - Candidate MUST preserve the exact observed failure signature (`signature === originalSignature`).
//   - Reduction order is 100% deterministic and records the complete reduction trace alongside
//     the original input and minimized counterexample.
import { emitProgramSource } from './ast-program-generator.mjs';
import { compileAuthoredSource } from './differential-runner.mjs';

function clone(value) {
  return structuredClone(value);
}

/** Measure structural complexity across all five reduction axes. */
export function measureCounterexampleSize(spec, schedule) {
  const exprSize = (expr) => {
    if (!expr || typeof expr !== 'object') return 0;
    if (expr.kind === 'num' || expr.kind === 'var' || expr.kind === 'bool') return 1;
    if (expr.kind === 'neg' || expr.kind === 'not') return 1 + exprSize(expr.expr);
    if (expr.kind === 'bin' || expr.kind === 'cmp' || expr.kind === 'logic') {
      return 1 + exprSize(expr.left) + exprSize(expr.right);
    }
    return 1;
  };
  const opt = spec.options ?? {};
  const enabledDeps = [
    opt.enableObservers,
    opt.enableObserverPair,
    opt.enableObserverScore,
    opt.enableSignal,
    opt.enableRecordCheck,
    opt.enableListCheck,
    opt.enableUnicodeCheck,
    opt.enableMatchStep,
    opt.useHelper,
  ].filter(Boolean).length;
  const enabledStmts = [opt.enableSecondWrite, opt.enableReadYourWrites].filter(Boolean).length;
  const compNodes = opt.wrapViewElement ? 2 : 1;
  const exprNodes =
    exprSize(spec.scoreExpr) +
    exprSize(spec.branchCond) +
    exprSize(spec.thenDeltaExpr) +
    exprSize(spec.elseDeltaExpr);

  return {
    scheduleSteps: schedule.length,
    components: compNodes,
    dependencies: enabledDeps,
    statements: enabledStmts,
    expressions: exprNodes,
    total: schedule.length * 10 + compNodes * 5 + enabledDeps * 4 + enabledStmts * 4 + exprNodes,
  };
}

/** Generate strictly smaller type-preserving numeric expression candidates. */
function shrinkNumExprCandidates(expr) {
  const out = [];
  if (expr.kind === 'bin') {
    out.push(expr.left, expr.right);
    for (const subLeft of shrinkNumExprCandidates(expr.left)) {
      out.push({ ...expr, left: subLeft });
    }
    for (const subRight of shrinkNumExprCandidates(expr.right)) {
      out.push({ ...expr, right: subRight });
    }
  } else if (expr.kind === 'neg') {
    out.push(expr.expr);
  }
  if (expr.kind !== 'num' || expr.value !== 0) {
    out.push({ kind: 'num', value: 0 });
  }
  if (expr.kind === 'num' && expr.value !== 0 && expr.value !== 1) {
    out.push({ kind: 'num', value: 1 });
  }
  return out;
}

/** Generate strictly smaller type-preserving boolean expression candidates. */
function shrinkBoolExprCandidates(expr) {
  const out = [];
  if (expr.kind === 'not') {
    out.push(expr.expr);
  }
  if (expr.kind === 'cmp') {
    for (const subLeft of shrinkNumExprCandidates(expr.left)) {
      out.push({ ...expr, left: subLeft });
    }
    for (const subRight of shrinkNumExprCandidates(expr.right)) {
      out.push({ ...expr, right: subRight });
    }
  }
  if (expr.kind !== 'bool') {
    out.push({ kind: 'bool', value: true });
    out.push({ kind: 'bool', value: false });
  }
  return out;
}

/** Verify type validity via the real Proto 0.4 producer + validator. */
function isTypeValidSpec(spec) {
  const sourceText = emitProgramSource(spec);
  const produced = compileAuthoredSource(sourceText, spec.publicName, { allowFailure: true });
  return {
    valid: produced.status === 'produced',
    sourceText,
    diagnostics: produced.diagnostics ?? [],
  };
}

/**
 * Deterministically shrink a failing `(spec, schedule)` across all 5 axes while preserving
 * type-validity and the exact observed failure signature.
 *
 * @param {object} input
 * @param {object} input.spec - Archetype A program specification
 * @param {Array} input.schedule - Event/action schedule
 * @param {(candidate: { spec, sourceText, schedule }) => Promise<{ failed: boolean, signature: string | null, details?: any }>} evaluateFailure
 */
export async function minimizeCounterexample({ spec, schedule }, evaluateFailure) {
  const originalSpec = clone(spec);
  const originalSchedule = clone(schedule);
  const originalValid = isTypeValidSpec(originalSpec);
  if (!originalValid.valid) {
    throw new Error('minimizeCounterexample requires a type-valid original input');
  }

  const initialEval = await evaluateFailure({
    spec: originalSpec,
    sourceText: originalValid.sourceText,
    schedule: originalSchedule,
  });
  if (!initialEval.failed || !initialEval.signature) {
    throw new Error('minimizeCounterexample requires a failing input counterexample');
  }

  const targetSignature = initialEval.signature;
  let currentSpec = clone(originalSpec);
  let currentSource = originalValid.sourceText;
  let currentSchedule = clone(originalSchedule);
  let currentSize = measureCounterexampleSize(currentSpec, currentSchedule);
  const reductionTrace = [];

  async function tryAccept(axis, description, nextSpec, nextSchedule) {
    const check = isTypeValidSpec(nextSpec);
    if (!check.valid) return false;
    const verdict = await evaluateFailure({
      spec: nextSpec,
      sourceText: check.sourceText,
      schedule: nextSchedule,
    });
    if (!verdict.failed || verdict.signature !== targetSignature) return false;

    const nextSize = measureCounterexampleSize(nextSpec, nextSchedule);
    reductionTrace.push({
      step: reductionTrace.length + 1,
      axis,
      description,
      beforeSize: currentSize,
      afterSize: nextSize,
      typeValid: true,
      signature: verdict.signature,
    });
    currentSpec = nextSpec;
    currentSource = check.sourceText;
    currentSchedule = nextSchedule;
    currentSize = nextSize;
    return true;
  }

  // Fixed-point deterministic reduction loop across all 5 axes
  let changed = true;
  while (changed) {
    changed = false;

    // Axis 1: Schedule steps (1-minimal subsequence deletion)
    for (let i = 0; i < currentSchedule.length; i += 1) {
      const nextSchedule = [...currentSchedule.slice(0, i), ...currentSchedule.slice(i + 1)];
      if (
        await tryAccept(
          'schedule',
          `remove schedule step #${i} (${currentSchedule[i].name})`,
          currentSpec,
          nextSchedule
        )
      ) {
        changed = true;
        break;
      }
    }
    if (changed) continue;

    // Axis 2: Components / composition wrapper
    if (currentSpec.options.wrapViewElement) {
      const nextSpec = clone(currentSpec);
      nextSpec.options.wrapViewElement = false;
      if (
        await tryAccept(
          'components',
          'unwrap passive root container element',
          nextSpec,
          currentSchedule
        )
      ) {
        changed = true;
        continue;
      }
    }

    // Axis 3: Dependencies / declarations (observers, signals, derived checks, helpers)
    const depKnobs = [
      ['enableObserverScore', 'drop derived score observer'],
      ['enableObserverPair', 'drop pair observer'],
      ['enableObservers', 'drop all observers'],
      ['enableSignal', 'drop external changed signal'],
      ['enableRecordCheck', 'drop Pair record structural check'],
      ['enableListCheck', 'drop number-list structural check'],
      ['enableUnicodeCheck', 'drop Unicode text.fold check'],
      ['enableMatchStep', 'drop Result tagged-union match derivation'],
      ['useHelper', 'inline top-level pure helper'],
    ];
    for (const [knob, label] of depKnobs) {
      if (!currentSpec.options[knob]) continue;
      const nextSpec = clone(currentSpec);
      nextSpec.options[knob] = false;
      if (knob === 'enableObservers') {
        nextSpec.options.enableObserverPair = false;
        nextSpec.options.enableObserverScore = false;
      }
      if (await tryAccept('dependencies', label, nextSpec, currentSchedule)) {
        changed = true;
        break;
      }
    }
    if (changed) continue;

    // Axis 4: Statements (secondary writes & read-your-writes)
    const stmtKnobs = [
      ['enableReadYourWrites', 'replace read-your-writes with direct expression'],
      ['enableSecondWrite', 'remove secondary state write in step action'],
    ];
    for (const [knob, label] of stmtKnobs) {
      if (!currentSpec.options[knob]) continue;
      const nextSpec = clone(currentSpec);
      nextSpec.options[knob] = false;
      if (await tryAccept('statements', label, nextSpec, currentSchedule)) {
        changed = true;
        break;
      }
    }
    if (changed) continue;

    // Axis 5: Expressions (shrink scoreExpr, branchCond, thenDeltaExpr, elseDeltaExpr)
    const numFields = ['scoreExpr', 'thenDeltaExpr', 'elseDeltaExpr'];
    for (const field of numFields) {
      const candidates = shrinkNumExprCandidates(currentSpec[field]);
      for (const candidate of candidates) {
        const nextSpec = clone(currentSpec);
        nextSpec[field] = candidate;
        if (
          measureCounterexampleSize(nextSpec, currentSchedule).expressions <
            currentSize.expressions &&
          (await tryAccept(
            'expressions',
            `shrink ${field} -> ${candidate.kind}`,
            nextSpec,
            currentSchedule
          ))
        ) {
          changed = true;
          break;
        }
      }
      if (changed) break;
    }
    if (changed) continue;

    for (const candidate of shrinkBoolExprCandidates(currentSpec.branchCond)) {
      const nextSpec = clone(currentSpec);
      nextSpec.branchCond = candidate;
      if (
        measureCounterexampleSize(nextSpec, currentSchedule).expressions <
          currentSize.expressions &&
        (await tryAccept(
          'expressions',
          `shrink branchCond -> ${candidate.kind}`,
          nextSpec,
          currentSchedule
        ))
      ) {
        changed = true;
        break;
      }
    }
  }

  return {
    failureSignature: targetSignature,
    original: {
      spec: originalSpec,
      sourceText: originalValid.sourceText,
      schedule: originalSchedule,
      size: measureCounterexampleSize(originalSpec, originalSchedule),
    },
    minimized: {
      spec: currentSpec,
      sourceText: currentSource,
      schedule: currentSchedule,
      size: currentSize,
    },
    reductionTrace,
  };
}
