export {
  lower,
  NORMALIZATION,
  type BehaviorRealization,
  type IrPass,
  type Lowered,
} from './pipeline.ts';
export { dropUnreachedBehaviors, inlineExpressionCalls, simplifyControlFlow } from './normalize.ts';
export { structureBehavior, type Statement, type StructuredBody } from './structure.ts';
export {
  CAPABILITIES,
  TARGETS,
  type Capability,
  type FrameworkModel,
  type LanguageModel,
  type Realization,
  type RealizationKind,
  type TargetDescription,
} from './target.ts';
