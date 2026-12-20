// C49: Seeded AST-driven semantics-preserving metamorphic transformations
// and inequivalent negative controls, with documented preconditions.
import { createRng } from './prng.mjs';
import { emitProgramSource } from './ast-program-generator.mjs';

function cloneSpec(spec) {
  return structuredClone(spec);
}

/** Generate deterministic fresh alpha-renamed identifiers preserving all public exposed names. */
function alphaRenameIds(originalIds, seed) {
  const rng = createRng(seed);
  const tag = rng.int(899) + 100;
  const renamed = {};
  for (const [key, value] of Object.entries(originalIds)) {
    renamed[key] = `${value}_a${tag}`;
  }
  return renamed;
}

/**
 * Build the complete suite of semantics-preserving metamorphic variants for an Archetype A spec.
 * Every variant documents its exact semantic precondition and deterministic seed.
 */
export function buildValuesMetamorphicVariants(baseSpec, seed) {
  const rng = createRng(seed);
  const variants = [];

  // 1. Alpha variable / handle / helper / parameter renaming
  {
    const renameSeed = rng.deriveSeed('alpha-rename');
    const spec = cloneSpec(baseSpec);
    spec.options.ids = alphaRenameIds(spec.options.ids, renameSeed);
    variants.push({
      name: 'alpha-rename',
      category: 'alpha-renaming',
      seed: renameSeed,
      precondition:
        'All renamed bindings are strictly lexical (local handles, params, helper names); public exposed state/action/event names and prop keys remain unchanged and collision-free.',
      spec,
      sourceText: emitProgramSource(spec),
    });
  }

  // 2. Independent branch inversion + independent staged write reordering
  {
    const branchSeed = rng.deriveSeed('branch-invert-reorder');
    const spec = cloneSpec(baseSpec);
    spec.options.invertBranch = !spec.options.invertBranch;
    spec.options.reorderIndependentWrites = !spec.options.reorderIndependentWrites;
    variants.push({
      name: 'branch-invert-and-reorder',
      category: 'branch-and-statement-reordering',
      seed: branchSeed,
      precondition:
        'Condition expression is pure boolean; write to `tag` and writes inside the branch (`count`, `second`, `flag`) have disjoint read/write sets and no intervening `emit`/`fail`/`await`.',
      spec,
      sourceText: emitProgramSource(spec),
    });
  }

  // 3. Pure helper extraction / inlining
  {
    const helperSeed = rng.deriveSeed('pure-helper-toggle');
    const spec = cloneSpec(baseSpec);
    spec.options.useHelper = !spec.options.useHelper;
    variants.push({
      name: spec.options.useHelper ? 'extract-pure-helper' : 'inline-pure-helper',
      category: 'pure-helper-extraction-inlining',
      seed: helperSeed,
      precondition:
        'Extracted/inlined expression (`scoreExpr`) is pure, takes explicit value parameters `(count, second)`, and preserves left-to-right operand evaluation order.',
      spec,
      sourceText: emitProgramSource(spec),
    });
  }

  // 4. Equivalent view composition structuring (wrapping non-semantic element container)
  {
    const viewSeed = rng.deriveSeed('view-wrapper-restructure');
    const spec = cloneSpec(baseSpec);
    spec.options.wrapViewElement = !spec.options.wrapViewElement;
    variants.push({
      name: 'equivalent-view-wrapper',
      category: 'equivalent-composition-structuring',
      seed: viewSeed,
      precondition:
        'Wrapping a passive container `view.el("div", {}, [innerSpan])` introduces no logical owner, event target change, or text-order difference.',
      spec,
      sourceText: emitProgramSource(spec),
    });
  }

  // 5. Combined multi-transform composition (alpha-rename + invert/reorder + inline + wrapper)
  {
    const combinedSeed = rng.deriveSeed('combined-all-four');
    const spec = cloneSpec(baseSpec);
    spec.options.ids = alphaRenameIds(spec.options.ids, combinedSeed);
    spec.options.invertBranch = !spec.options.invertBranch;
    spec.options.reorderIndependentWrites = !spec.options.reorderIndependentWrites;
    spec.options.useHelper = !spec.options.useHelper;
    spec.options.wrapViewElement = !spec.options.wrapViewElement;
    variants.push({
      name: 'combined-all-transforms',
      category: 'combined-metamorphic',
      seed: combinedSeed,
      precondition:
        'Composition of four independently valid semantics-preserving transforms preserves observable state, derived projections, signal payloads, observer order, and rendered text.',
      spec,
      sourceText: emitProgramSource(spec),
    });
  }

  return variants;
}

/**
 * Build equivalent composition-structuring metamorphic variant for Archetype C (keyed child + Context).
 */
export function buildCompositionMetamorphicVariant(baseSpec, seed) {
  const spec = cloneSpec(baseSpec);
  spec.options.wrapChild = !spec.options.wrapChild;
  return {
    name: 'composed-keyed-child-wrapper',
    category: 'equivalent-composition-structuring',
    seed: seed >>> 0,
    precondition:
      'Wrapping `view.child(ChildPanel, { key, props })` in a passive `span` preserves logical text concatenation order, Context ancestry, and keyed child owner identity.',
    spec,
    sourceText: emitProgramSource(spec),
  };
}

/**
 * Build inequivalent negative controls that MUST be rejected by Reference + all 4 Web targets.
 */
export function buildInequivalentControls(baseSpec, seed) {
  const controls = [];

  // 1. Branch swap without inverting condition
  {
    const spec = cloneSpec(baseSpec);
    spec.options.swapBranchesBug = true;
    controls.push({
      name: 'inequivalent-branch-swap',
      seed: seed >>> 0,
      reason: 'Swaps then/else arms without negating the branch condition.',
      spec,
      sourceText: emitProgramSource(spec),
    });
  }

  // 2. Reordering dependent read-your-writes statements
  {
    const spec = cloneSpec(baseSpec);
    spec.options.reorderDependentBug = true;
    controls.push({
      name: 'inequivalent-dependent-ryw-reorder',
      seed: (seed + 1) >>> 0,
      reason:
        'Moves `second = run.get(count) + 1` before `run.set(count, ...)` breaking read-your-writes.',
      spec,
      sourceText: emitProgramSource(spec),
    });
  }

  // 3. Swapping observer declaration order
  {
    const spec = cloneSpec(baseSpec);
    spec.options.swapObserversBug = true;
    controls.push({
      name: 'inequivalent-observer-order-swap',
      seed: (seed + 2) >>> 0,
      reason:
        'Swaps declaration order of `onPair` and `onScore` observers that both append to `log`.',
      spec,
      sourceText: emitProgramSource(spec),
    });
  }

  return controls;
}
