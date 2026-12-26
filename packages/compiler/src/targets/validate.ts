/** Compact structural IR checks and extern reachability validator for Structured HIR (IR_VERSION). */
import { componentBodies, type ComponentIR, type SourceSpan } from '../ir.ts';
import { textChoices } from '../semantic/text-choices.ts';
import { validateBehaviors } from './validation/behavior.ts';
import {
  validateBodyCapabilities,
  validatePostBehaviorCapabilities,
  validatePrivatePublisherCalls,
} from './validation/capabilities.ts';
import {
  reject,
  type BodyFail,
  type DiagnosticCode,
  type ReachedExtern,
  type ValidateOptions,
} from './validation/diagnostic.ts';
import { sourceSpanOf, validateRootShape, validateViewShape } from './validation/shape.ts';
import { validateBodyBindings, validateTypesAndExterns } from './validation/types-and-bindings.ts';
import { validateBodyRootSurface } from './validation/root-surface.ts';
import { collectReachedExterns, validateBodyViewNodes } from './validation/views.ts';

export {
  ComponentIRDiagnostic,
  reject,
  unsupportedHostName,
  type ComponentIRDiagnosticIdentity,
  type DiagnosticCategory,
  type DiagnosticCode,
  type EmitWarningOptions,
  type ReachedExtern,
  type ValidateOptions,
} from './validation/diagnostic.ts';

export function validateComponent(ir: ComponentIR, options: ValidateOptions = {}): ReachedExtern[] {
  const rootSource = validateRootShape(ir);
  const unit = validateTypesAndExterns(ir, rootSource);
  const reached = new Map<string, ReachedExtern>();
  const bodies = componentBodies(ir);
  for (const body of bodies) {
    const bodySource = sourceSpanOf(body.source);
    const fail: BodyFail = (
      code: DiagnosticCode,
      src: SourceSpan | undefined,
      detail: string,
      path?: string[]
    ): never => reject(code, src, detail, path ? [body.id, ...path] : [body.id]);

    validateViewShape(body.view, bodySource, fail);
    validateBodyRootSurface(body, bodySource, fail);
    const ctx = validateBodyBindings(unit, body, bodySource, fail, options);
    const { privatePublishers, nodes } = validateBodyCapabilities(unit, ctx);

    validateBehaviors(ir, body, {
      ...options,
      functions: ctx.fns,
      props: ctx.props,
      states: ctx.states,
      domainStates: ctx.domainStates,
      captures: ctx.captures,
      consumes: ctx.ctxs,
      signals: ctx.sigs,
      externs: unit.externs,
      families: unit.families,
      recordFields: unit.recordFields,
      partTypes: unit.partTypes,
      claimedFamilies: ctx.claimedFams,
      fail,
      checkType: (type, source) => unit.checkPrior(type, ir.types.length, source),
      checkBinding: unit.checkBinding,
      checkDeclaration: unit.checkDeclaration,
    });

    validatePrivatePublisherCalls(body, privatePublishers, fail);
    // Geometry selectors and child enum inputs need a finite range for every returned value.
    let choices: ((id: string) => ReadonlySet<string> | undefined) | undefined;
    const choiceKeys = (id: string) => (choices ??= textChoices(ir.types, body))(id);
    validatePostBehaviorCapabilities(ctx, choiceKeys);
    validateBodyViewNodes(unit, ctx, bodies, nodes, choiceKeys);
    collectReachedExterns(body, unit.externs, unit.externalCount, reached);
  }
  return [...reached.values()];
}
