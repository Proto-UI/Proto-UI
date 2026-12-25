import type {
  StyleHandle,
  OwnedDecorationTarget,
  DecorationStyleFrame,
  ResidentMotionDeclaration,
  ModuleInstance,
  MaterialSlot,
  MaterialCandidate,
  MaterialIntentFrame,
  MaterialPaintReservation,
  MaterialPaintReservationDeclaration,
} from '@proto.ui/core';
import type { ModuleFacade, ModuleHooks, ModuleScope } from '@proto.ui/core';

export type FeedbackRuntimeStyleDisposer = (options?: { flush?: boolean }) => void;

export interface FeedbackFacade extends ModuleFacade {
  /** Runtime State identity bridge; not exposed on author def/run. */
  motion: {
    registerSource(source: object): void;
    /** Setup-only single owner. The returned setter is called with resolved values. */
    declareRoot(): (values: import('./motion/sink').RootMotionValues) => void;
    /** Calls `done` when the root motion is at rest, or at once when this host has none. */
    settled(done: () => void): () => void;
  };
  presence: import('@proto.ui/core').PresenceOwnerRuntime & {
    owner(): import('@proto.ui/core').PresenceOwnerDeclaration<any>;
    /** Runtime setup registry bridge; not exposed on author def/run. */
    registerSource(source: object): void;
  };
  material: {
    reserve(declaration: MaterialPaintReservationDeclaration): MaterialPaintReservation;
    /** Internal template admission; never exposed through run. */
    hasReservations(): boolean;
    validateReservationTemplate(targets: readonly MaterialPaintReservation[]): void;
    /** Setup-only single owned slot and whole candidate contributions. */
    declare(slot: MaterialSlot): () => void;
    use(candidate: MaterialCandidate): () => void;
    shader(declaration: import('@proto.ui/core').ShaderPresentationDeclaration): () => void;
  };
  style: {
    declareDecoration(): OwnedDecorationTarget;
    to(target: OwnedDecorationTarget): { use(...handles: StyleHandle[]): () => void };
    /** Internal guarded-template bridge, not exposed on def/run. */
    hasDecorationTargets(): boolean;
    captureDecorationLease(): object;
    validateDecorationTemplate(targets: readonly OwnedDecorationTarget[]): void;
    presence: (declaration: import('@proto.ui/core').PresencePresentationDeclaration) => () => void;
    /** setup-only; presentation never owns State or presence */
    transition: (declaration: ResidentMotionDeclaration) => () => void;
    /** setup-only */
    use: (...handles: StyleHandle[]) => () => void;

    /** runtime-only */
    patch: (...handles: StyleHandle[]) => void;

    /** runtime-only */
    suppress: (...handles: StyleHandle[]) => void;

    /** runtime-only */
    clearPatch: () => void;

    /** pure snapshot: allowed in any phase */
    exportMerged: () => StyleHandle;
  };
}

export type FeedbackPort = {
  supportsOwnedDecoration?: true;
  hasDecorationTargets?: () => boolean;
  captureDecorationLease?: () => object;
  bindDecorations?: (
    bindings: readonly import('./style/owned-decoration-cap').OwnedDecorationBinding[],
    lease: object
  ) => void;

  /** Replaces a Rule's style and material together before one visual flush. */
  replaceVisualRuntime?: (
    previous: FeedbackRuntimeStyleDisposer | null,
    handles: readonly StyleHandle[],
    candidates: readonly MaterialCandidate[],
    decorations?: readonly DecorationStyleFrame[]
  ) => FeedbackRuntimeStyleDisposer | null;
  exportMaterialFrame?: () => MaterialIntentFrame;
  materialDiagnostics?: () => readonly string[];
  shaderDiagnostics?: () => readonly string[];
  motionDiagnostics?: () => readonly string[];
  /** Private material integration: keep relevant Rules in the evaluator. */
  shouldRetainStyleRule?: (tokens: readonly string[]) => boolean;
  /**
   * Runtime-only: apply merged style tokens directly.
   * Intended for rule execution or adapter-driven updates.
   */
  applyMergedStyle(handle: StyleHandle): void;

  /** Internal: record a rule-produced base style use (returns unUse). */
  useStyleRuntime: (...handles: StyleHandle[]) => FeedbackRuntimeStyleDisposer;

  /** Internal: replace a rule-produced style contribution with a single flush. */
  replaceStyleRuntime: (
    previous: FeedbackRuntimeStyleDisposer | null,
    ...handles: StyleHandle[]
  ) => FeedbackRuntimeStyleDisposer | null;

  /** Runtime-only public feedback.style patch surface. */
  patchStyle: (...handles: StyleHandle[]) => void;

  /** Runtime-only public feedback.style suppress surface. */
  suppressStyle: (...handles: StyleHandle[]) => void;

  /** Runtime-only public feedback.style patch reset surface. */
  clearStylePatch: () => void;

  /**
   * Internal: record style tokens without v0 token validation.
   * Intended for rule extensions that emit selector-based tokens.
   */
  useStyleUnsafe: (...handles: StyleHandle[]) => () => void;
};

/** Optional runtime-facing internal hooks. */
export interface FeedbackInternalHooks extends ModuleHooks {
  /** called by runtime or host to try applying effects */
  flushIfPossible(): void;

  /** optional hook: structural commit replaced DOM */
  afterRenderCommit(): void;

  /** optional: runtime/adapter can call this after flush tick */
  onEffectsFlushed?(): void;
}

export type FeedbackModule = ModuleInstance<FeedbackFacade> & {
  name: 'feedback';
  scope: ModuleScope; // normally "instance"
};
