export { analyzeBody, analyzeComponent, type BehaviorFacts, type BodyFacts } from './analyze.ts';
export { observedFields, publicationCells } from './cells.ts';
export { analyzeReentry, type ReentryFacts } from './reentry.ts';
export {
  lower,
  NORMALIZATION,
  type BehaviorRealization,
  type IrPass,
  type Lowered,
  type LowerOptions,
  type RealizationForm,
} from './pipeline.ts';
export { dropUnreachedBehaviors, inlineExpressionCalls, simplifyControlFlow } from './normalize.ts';
export {
  resolveSegment,
  type ResolvedSegment,
  type SegmentResolution,
  type SegmentStatement,
} from './segments.ts';
export { structureBehavior, type Statement, type StructuredBody } from './structure.ts';
export { INLINE_VALUE_NODES } from './walk.ts';
export {
  CAPABILITIES,
  TARGETS,
  type Capability,
  type FrameworkModel,
  type HandleSurface,
  type LanguageModel,
  type Realization,
  type RealizationKind,
  type TargetDescription,
} from './target.ts';
