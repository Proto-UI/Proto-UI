import type {
  PresencePresentationDeclaration,
  PresenceOwnerDeclaration,
  PresenceOwnerRuntime,
} from './presence-presentation';
import type { ResidentMotionDeclaration } from './resident-motion';
import type { MaterialCandidate, MaterialSlot } from './material';
import type { ShaderPresentationDeclaration } from './shader-presentation';
import type {
  EventListenerToken,
  ExtensionEventType,
  HostEventListenerOptions,
  ProtoEventPayload,
  SemanticEventType,
  ExposeEventSpec,
  JsonObject,
  ContextKey,
  PropsBaseType,
  PropsSpecMap,
  StateEvent,
} from '@proto.ui/types';
import type {
  UnUse,
  StyleHandle,
  OwnedDecorationTarget,
  TemplateType,
  TemplateProps,
  TemplateChildrenInput,
  TemplateNode,
  SvgFactories,
} from './spec';
import type { AnatomyClaimDecl, AnatomyFamily, AnatomyOrderView, AnatomyPartView } from './anatomy';
import type { MotionValues } from './authoring-motion';
import type {
  BorrowedStateHandle,
  OwnedStateHandle,
  State,
  StateDefAPI,
  Unsubscribe,
} from './state';

// Shared error context for runtime phase guards.

export interface GuardInfo {
  prototypeName: string;
  phase: Phase;
}

export type ExposeEvent<Payload = any> = {
  kind: 'event';
  payload?: Payload;
};

export type ExposeMethod<F extends Function = (...args: any[]) => any> = {
  kind: 'method';
  fn: F;
};

export type ExposeValue<V = any> = {
  kind: 'value';
  value: V;
};

export type ExposeState<V = any> = State<V>;

export type ExposeMap = Record<
  string,
  ExposeEvent<any> | ExposeMethod<any> | ExposeValue<any> | ExposeState<any>
>;

export type RuleHandle = {
  readonly id: number;
  /** Setup-only cancellation of this declaration; not lifecycle cleanup. */
  dispose(): void;
};

export type RuleDep<Props extends PropsBaseType> =
  | { kind: 'prop'; key: keyof Props }
  | { kind: 'state'; id: unknown }
  | { kind: 'context'; key: unknown }
  | { kind: 'meta'; key: string };

export type WhenLiteral = string | number | boolean | null;
export type WhenComparable<T> = 0 extends 1 & T
  ? any
  : [T] extends [readonly number[]]
    ? never
    : Extract<T, WhenLiteral> extends never
      ? WhenLiteral
      : Extract<T, WhenLiteral>;

export type WhenValue<Props extends PropsBaseType> =
  | { type: 'prop'; key: keyof Props }
  | { type: 'state'; id: unknown }
  | { type: 'context'; key: unknown }
  | { type: 'meta'; key: string };

export type WhenExpr<Props extends PropsBaseType> =
  | { type: 'true' }
  | { type: 'false' }
  | { type: 'eq'; left: WhenValue<Props>; right: WhenLiteral }
  | { type: 'gte'; left: WhenValue<Props>; right: number }
  | { type: 'not'; expr: WhenExpr<Props> }
  | { type: 'all'; exprs: WhenExpr<Props>[] }
  | { type: 'any'; exprs: WhenExpr<Props>[] };

export interface WhenSignal<Props extends PropsBaseType, T> {
  eq(lit: WhenComparable<T>): WhenExpr<Props>;
  /** Finite numeric comparison only; nonnumeric current values never match. */
  gte(lit: number): WhenExpr<Props>;
}

export interface WhenBuilder<Props extends PropsBaseType> {
  prop<K extends keyof Props & string>(key: K): WhenSignal<Props, Props[K]>;
  state<T>(state: State<T>): WhenSignal<Props, T>;
  ctx<T extends JsonObject>(key: ContextKey<T>): WhenSignal<Props, unknown>;
  meta(key: string): WhenSignal<Props, unknown>;

  all(...exprs: WhenExpr<Props>[]): WhenExpr<Props>;
  any(...exprs: WhenExpr<Props>[]): WhenExpr<Props>;
  not(expr: WhenExpr<Props>): WhenExpr<Props>;

  t(): WhenExpr<Props>;
  f(): WhenExpr<Props>;
}

export type RuleOp<Props extends PropsBaseType = PropsBaseType> =
  | { kind: 'feedback.style.use'; handles: StyleHandle[]; target?: OwnedDecorationTarget }
  | { kind: 'feedback.material.use'; candidate: MaterialCandidate }
  | {
      kind: 'state.set';
      handle: OwnedStateHandle<any> | BorrowedStateHandle<any, Props>;
      value: any;
      reason?: any;
    };

export type RuleIntent<Props extends PropsBaseType = PropsBaseType> = {
  kind: 'ops';
  ops: RuleOp<Props>[];
};

export interface StateIntentBuilder<T> {
  be(value: T): void;
}

export interface IntentBuilder<Props extends PropsBaseType = PropsBaseType> {
  feedback: {
    material: { use(candidate: MaterialCandidate): void };
    style: {
      use(...handles: StyleHandle[]): void;
      to(target: OwnedDecorationTarget): { use(...handles: StyleHandle[]): void };
    };
  };
  state: <T>(handle: OwnedStateHandle<T> | BorrowedStateHandle<T, Props>) => StateIntentBuilder<T>;
}

export type RuleSpec<Props extends PropsBaseType> = {
  label?: string;
  note?: string;
  when: (w: WhenBuilder<Props>) => WhenExpr<Props>;
  intent: (i: IntentBuilder<Props>) => void;
};

/**
 * Handles are how we strictly separate phases:
 * - def: setup-only (declare intent, register callbacks). After setup, any def usage must throw.
 * - renderer: render-time (build template). It provides el/r + a readonly view `read`.
 * - run: callback-time (runtime callbacks, lifecycle/effects/handlers).
 *
 * core only defines types; runtime enforces phase rules via guards.
 */

export type Phase = 'setup' | 'render' | 'callback' | 'unknown';

/** Captured source-view validity; a read-only query, not a scheduler or focus request. */
export interface ViewOperation {
  /** Any caller phase may query. Invalidated operations never become current again. */
  isCurrent(): boolean;
}

export interface RunHandle<Props extends PropsBaseType> {
  update(): void;

  lifecycle: {
    /**
     * Updates desired host-view presence for this alive Proto instance.
     * Actual mount/unmount is reconciled by the lifecycle owner.
     */
    setPresent(present: boolean): void;
    /** Callback-only capture. Missing host support throws E_CAP_UNAVAILABLE; no admitted view returns null. */
    captureViewOperation(): ViewOperation | null;
  };

  /** Optional getter for the host DOM element (provided by adapters). */
  host?: {
    get(): unknown;
  };

  /** Optional module-backed host/environment metadata. */
  meta?: {
    get(key: string): unknown;
    subscribe?(keys: readonly string[], onInvalidate: () => void): () => void;
  };

  props: {
    get(): PropsSnapshot<Props>;
    getRaw(): Readonly<Props & PropsBaseType>;
    isProvided(key: keyof Props): boolean;
  };

  context: {
    read<T extends JsonObject>(key: ContextKey<T>): T;
    tryRead<T extends JsonObject>(key: ContextKey<T>): T | null;
    /** Optional strict-ancestor read; requires prior trySubscribeAncestor. */
    tryReadAncestor<T extends JsonObject>(key: ContextKey<T>): T | null;
    /** Mode-agnostic provider read used by the 0.4 Authoring bridge; requires no subscription. */
    readProvider<T extends JsonObject>(key: ContextKey<T>): T;
    tryReadProvider<T extends JsonObject>(key: ContextKey<T>): T | null;
    update<T extends JsonObject>(
      key: ContextKey<T>,
      next: NoInfer<T> | ((prev: NoInfer<T>) => NoInfer<T>)
    ): void;
    tryUpdate<T extends JsonObject>(
      key: ContextKey<T>,
      next: NoInfer<T> | ((prev: NoInfer<T>) => NoInfer<T>)
    ): boolean;
    /** Mode-agnostic provider update used by the 0.4 Authoring bridge; requires no subscription. */
    updateProvider<T extends JsonObject>(
      key: ContextKey<T>,
      next: NoInfer<T> | ((prev: NoInfer<T>) => NoInfer<T>)
    ): void;
    tryUpdateProvider<T extends JsonObject>(
      key: ContextKey<T>,
      next: NoInfer<T> | ((prev: NoInfer<T>) => NoInfer<T>)
    ): boolean;
  };

  expose: {
    emit(key: string, payload?: any, options?: Record<string, unknown>): void;
  };

  feedback: {
    presence: PresenceOwnerRuntime;
    style: {
      patch: (...handles: StyleHandle[]) => void;
      suppress: (...handles: StyleHandle[]) => void;
      clearPatch: () => void;
    };
  };

  anatomy: {
    /** runtime-only readonly anatomy query surface; unavailable during setup */
    has(family: AnatomyFamily, role: string): boolean;
    parts(family: AnatomyFamily): ReadonlyArray<AnatomyPartView>;
    partsOf(
      family: AnatomyFamily,
      role: string,
      options?: { missing: 'empty' }
    ): ReadonlyArray<AnatomyPartView>;
    /** Current-domain strict logical descendants; never host targets or readiness. */
    descendantsOf(
      family: AnatomyFamily,
      ancestor: AnatomyPartView,
      role: string
    ): ReadonlyArray<AnatomyPartView>;
    order: AnatomyOrderView;
  };
}

export interface DefHandle<Props extends PropsBaseType, Exposes = Record<string, unknown>> {
  lifecycle: {
    onCreated(cb: (run: RunHandle<Props>) => void): void;
    onMounted(cb: (run: RunHandle<Props>) => void): void;
    onUpdated(cb: (run: RunHandle<Props>) => void): void;
    onUnmounted(cb: (run: RunHandle<Props>) => void): void;
    onBeforeDispose(cb: (run: RunHandle<Props>) => void): void;
  };

  props: {
    /** Declarations may be contributed incrementally by nested asHooks. */
    define(decl: Partial<PropsSpecMap<Props>>): void;
    setDefaults(partialDefaults: PropsDefaults<Props>): void;
    watch(keys: (keyof Props & string)[], cb: PropsWatchCallback<Props>): Unsubscribe;
    watchAll(cb: PropsWatchCallback<Props>): Unsubscribe;

    watchRaw(
      keys: (keyof Props & string)[],
      cb: RawWatchCallback<Props & PropsBaseType>
    ): Unsubscribe;
    watchRawAll(cb: RawWatchCallback<Props & PropsBaseType>): Unsubscribe;
  };

  feedback: {
    presence: { owner(): PresenceOwnerDeclaration<Props> };
    material: {
      declare(slot: MaterialSlot): UnUse;
      use(candidate: MaterialCandidate): UnUse;
      /** Draft finite shader graph; setup-only, exclusive root paint owner. */
      shader(declaration: ShaderPresentationDeclaration): UnUse;
    };
    motion: {
      /**
       * The painted size of the root and the spring that leads to it, as `def.view.motion` states
       * them for authoring prototypes. Setup-only and once per part. Call the result with new values.
       */
      declareRoot(): (values: MotionValues) => void;
    };
    style: {
      use: (...handles: StyleHandle[]) => UnUse;
      declareDecoration(): OwnedDecorationTarget;
      to(target: OwnedDecorationTarget): { use(...handles: StyleHandle[]): UnUse };
      transition: (declaration: ResidentMotionDeclaration) => UnUse;
      presence: (declaration: PresencePresentationDeclaration) => UnUse;
    };
  };

  expose: (<K extends keyof Exposes>(key: K, value: Exposes[K]) => void) & {
    event: <K extends keyof Exposes & string>(key: K, spec?: ExposeEventSpec) => void;
    state: <K extends keyof Exposes & string>(
      key: K,
      handle: Exposes[K] extends ExposeState<infer V> ? State<V> : State<any>
    ) => void;
    value: <K extends keyof Exposes & string, V>(
      key: K,
      value: Exposes[K] extends ExposeValue<infer X> ? X : V
    ) => void;
    method: <K extends keyof Exposes & string, F extends Function>(
      key: K,
      fn: Exposes[K] extends ExposeMethod<infer X> ? X : F
    ) => void;
  };

  rule: (spec: RuleSpec<Props>) => RuleHandle;

  event: {
    on(type: SemanticEventType, cb: ProtoEventCallback<Props>): EventListenerToken;
    on(
      type: ExtensionEventType,
      cb: ProtoEventCallback<Props, unknown>,
      options?: HostEventListenerOptions
    ): EventListenerToken;
    off(token: EventListenerToken): void;
    onGlobal(type: SemanticEventType, cb: ProtoEventCallback<Props>): EventListenerToken;
    onGlobal(
      type: ExtensionEventType,
      cb: ProtoEventCallback<Props, unknown>,
      options?: HostEventListenerOptions
    ): EventListenerToken;
  };

  state: StateDefAPI;

  context: {
    provide<T extends JsonObject>(key: ContextKey<T>, defaultValue: NoInfer<T>): void;
    subscribe<T extends JsonObject>(
      key: ContextKey<T>,
      onChange?: ContextOnChange<Props, NoInfer<T>>
    ): Unsubscribe;
    trySubscribe<T extends JsonObject>(
      key: ContextKey<T>,
      onChange?: ContextOnChangeOptional<Props, NoInfer<T>>
    ): Unsubscribe;
    /** Observe the nearest ancestor provider, excluding this instance's provider. */
    trySubscribeAncestor<T extends JsonObject>(
      key: ContextKey<T>,
      onChange?: ContextOnChangeOptional<Props, NoInfer<T>>
    ): Unsubscribe;
  };

  anatomy: {
    claim(family: AnatomyFamily, decl: AnatomyClaimDecl): void;
    /** Setup-only registration and cancellation; lifecycle cleanup is internal. */
    subscribeParts(
      family: AnatomyFamily,
      role: string,
      onChange: (run: RunHandle<Props>, parts: readonly AnatomyPartView[]) => void
    ): Unsubscribe;
  };

  /** Optional module-backed host/environment metadata subscriptions. */
  meta?: {
    subscribe(keys: readonly string[], onInvalidate: () => void): Unsubscribe;
  };
}

export type ContextOnChange<P extends PropsBaseType, T extends JsonObject> = (
  run: RunHandle<P>,
  next: T,
  prev: T
) => void;

export type ContextOnChangeOptional<P extends PropsBaseType, T extends JsonObject> = (
  run: RunHandle<P>,
  next: T | null,
  prev: T | null
) => void;

// Render-time handle combining template builders with readonly state reads.
export interface RenderReadHandle<Props extends PropsBaseType> {
  props: RunHandle<Props>['props'];
  context: Pick<RunHandle<Props>['context'], 'read' | 'tryRead'>;
  anatomy: RunHandle<Props>['anatomy'];
}

export interface ElementFactory {
  (type: TemplateType): TemplateNode;
  (type: TemplateType, children: TemplateChildrenInput): TemplateNode;
  (type: TemplateType, props: TemplateProps, children?: TemplateChildrenInput): TemplateNode;
}

export interface RendererHandle<Props extends PropsBaseType> {
  el: ElementFactory;
  slot(): TemplateNode;
  nativeControl(): TemplateNode;
  decoration(target: OwnedDecorationTarget): TemplateNode;
  r: ReservedFactories;
  svg: SvgFactories;
  read: RenderReadHandle<Props>;
}

export interface ReservedFactories {
  slot(): TemplateNode;
  nativeControl(): TemplateNode;
}

type IsAny<T> = 0 extends 1 & T ? true : false;

/**
 * Resolved props snapshot type:
 * - Declared keys are present on the resolved snapshot.
 * - Undefined is not a resolved value. Empty/fallback resolution may still produce null
 *   only when the declared value domain allows it.
 * - `any` stays wide so generic prototype registries can remain intentionally erased.
 */
export type PropsSnapshot<P extends PropsBaseType> =
  IsAny<P> extends true
    ? Readonly<P>
    : Readonly<{
        [K in keyof P]-?: Exclude<P[K], undefined>;
      }>;

/** Defaults should be aligned to Props shape. */
export type PropsDefaults<P extends PropsBaseType> = Partial<P>;

export type WatchInfo<P extends PropsBaseType> = {
  changedKeysAll: Array<keyof P & string>;
  changedKeysMatched: Array<keyof P & string>;
};

export type PropsWatchCallback<P extends PropsBaseType> = (
  run: RunHandle<P>,
  next: PropsSnapshot<P>,
  prev: PropsSnapshot<P>,
  info: WatchInfo<P>
) => void;

export type RawWatchCallback<P extends PropsBaseType> = (
  run: RunHandle<P>,
  nextRaw: Readonly<P & PropsBaseType>,
  prevRaw: Readonly<P & PropsBaseType>,
  info: WatchInfo<P & PropsBaseType>
) => void;

export type ProtoEventCallback<P extends PropsBaseType, E = ProtoEventPayload> = (
  run: RunHandle<P>,
  ev: E
) => void;

export type StateWatchCallback<V, P extends PropsBaseType> = (
  run: RunHandle<P>,
  e: StateEvent<V>
) => void;

export type StateSubscribeCallback<V> = (e: StateEvent<V>) => void;
