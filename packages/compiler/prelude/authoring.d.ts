// Type authority for the 0.4 compiler's controlled TypeScript Program.
// The producer resolves these declarations and tracks individual source bindings.
declare const kind: unique symbol;
declare const valueType: unique symbol;
declare const inputType: unique symbol;
declare const taskCommand: unique symbol;

interface Identity<Kind extends string> {
  readonly [kind]: Kind;
}

interface TypedHandle<Kind extends string, Value> extends Identity<Kind> {
  readonly [valueType]: Value;
}

// Writable capabilities accept and produce the same exact type. Widening the
// handle would allow a different value to be supplied by its next consumer.
type Invariant<Value> = (value: Value) => Value;

interface Operation<
  Kind extends string,
  Args extends readonly unknown[],
  Outcome,
> extends TypedHandle<Kind, Outcome> {
  readonly [inputType]: Invariant<Args>;
}

// An immutable read preserves the identity and type of a nested handle.
type ReadValue<Value> = Value extends Identity<string> | ((...args: never[]) => unknown)
  ? Value
  : Value extends object
    ? { readonly [Field in keyof Value]: ReadValue<Value[Field]> }
    : Value;

export type Presence<Value> =
  | { readonly kind: 'omitted' }
  | { readonly kind: 'present'; readonly value: Value };

// Business absence. null and undefined belong to no Proto value domain; a target
// may project this type onto its own idiomatic optional at the host boundary.
export type Option<Value> =
  | { readonly kind: 'none' }
  | { readonly kind: 'some'; readonly value: ReadValue<Value> };

export type Result<Value, Failure> =
  | { readonly kind: 'ok'; readonly value: ReadValue<Value> }
  | { readonly kind: 'err'; readonly error: ReadValue<Failure> };

export interface StyleTokens extends Identity<'style-tokens'> {}
export declare function tw(tokens: string): StyleTokens;
/** Structural equality for records, presence, tagged values and other Proto values (C-COMPILER-FOUNDATION-0001-EQUALITY). */
export declare function equals<Value>(left: Value, right: Value): boolean;

export interface TextOperations {
  fold(value: string): string;
  contains(value: string, query: string): boolean;
}
export declare const text: TextOperations;

export interface PropHandle<Value> extends TypedHandle<'prop', Value> {}
export interface DerivedHandle<Value> extends TypedHandle<'derived', Value> {}
export interface ConsumedContext<Value> extends TypedHandle<'context', Value> {}
export interface StateHandle<Value> extends TypedHandle<'state', Value> {
  readonly [inputType]: Invariant<Value>;
}

export type PreferenceKey =
  | 'preference.reducedMotion'
  | 'preference.reducedTransparency'
  | 'preference.contrast'
  | 'preference.forcedColors';

export interface PreferenceValues {
  readonly 'preference.reducedMotion': 'no-preference' | 'reduce' | 'unknown';
  readonly 'preference.reducedTransparency': 'no-preference' | 'reduce' | 'unknown';
  readonly 'preference.contrast': 'no-preference' | 'less' | 'more' | 'custom' | 'unknown';
  readonly 'preference.forcedColors': 'none' | 'active' | 'unknown';
}

export interface PreferenceHandle<Key extends PreferenceKey = PreferenceKey> extends TypedHandle<
  'preference-fact',
  PreferenceValues[Key]
> {}

export type ReadHandle<Value> = TypedHandle<
  'prop' | 'derived' | 'context' | 'state' | 'focus-fact' | 'preference-fact',
  Value
>;
type WatchedHandle = TypedHandle<
  'prop' | 'state' | 'derived' | 'focus-fact' | 'preference-fact',
  unknown
>;

export interface ContextKey<Value> extends TypedHandle<'context-key', Invariant<Value>> {}
export declare function createContextKey<Value>(debugName: string): ContextKey<Value>;

type PartScalar = keyof PropValues;
type PartRole = {
  readonly states?: { readonly [name: string]: PartScalar };
  readonly actions?: { readonly [name: string]: readonly PartScalar[] };
  readonly focusSelf?: true;
};
type PartRoles = { readonly [name: string]: PartRole; readonly root: PartRole };
type PartStates<R extends PartRole> = R['states'] & {};
type PartActions<R extends PartRole> = R['actions'] & {};
type PartArgs<A extends readonly PartScalar[]> = { -readonly [I in keyof A]: PropValues[A[I]] };
export interface AnatomyFamily<Roles extends PartRoles> extends TypedHandle<
  'anatomy-family',
  Invariant<Roles>
> {}
export declare function createAnatomyFamily<const Roles extends PartRoles>(
  debugName: string,
  spec: { readonly roles: Roles }
): AnatomyFamily<Roles>;
export interface PartView<R extends PartRole> {
  get<K extends keyof PartStates<R> & string>(name: K): PropValues[PartStates<R>[K]];
  call<K extends keyof PartActions<R> & string>(
    name: K,
    ...args: PartArgs<PartActions<R>[K]>
  ): void;
  focusSelf(
    this: R extends { readonly focusSelf: true } ? PartView<R> : never,
    options?: FocusRequestOptions
  ): void;
}
export interface OrderedParts<R extends PartRole> {
  readonly length: number;
  at(index: number): PartView<R>;
  where<K extends keyof PartStates<R> & string>(
    state: K,
    value: PropValues[PartStates<R>[K]]
  ): OrderedParts<R>;
  indexOfState<K extends keyof PartStates<R> & string>(
    state: K,
    value: PropValues[PartStates<R>[K]]
  ): number;
}
export interface AnatomyOrder {
  partsOf<R extends PartRoles, K extends keyof R & string>(
    family: AnatomyFamily<R>,
    role: K
  ): OrderedParts<R[K]>;
  indexOfSelf<R extends PartRoles>(family: AnatomyFamily<R>): number;
}
export interface AnatomyDefinition {
  claim<R extends PartRoles>(
    family: AnatomyFamily<R>,
    claim: { readonly role: keyof R & string }
  ): void;
  subscribeParts<R extends PartRoles, K extends keyof R & string>(
    family: AnatomyFamily<R>,
    role: K,
    callback: (run: ActionContext, parts: OrderedParts<R[K]>) => void
  ): () => void;
  subscribeParts<R extends PartRoles, K extends keyof R & string>(
    family: AnatomyFamily<R>,
    role: K,
    action: ActionHandle<[], void>
  ): () => void;
}

export interface EventHandle<Payload> extends TypedHandle<'event', Invariant<Payload>> {}
export interface ActionHandle<Args extends readonly unknown[], Outcome> extends Operation<
  'action',
  Args,
  Outcome
> {}
export interface TaskHandle<Args extends readonly unknown[], Outcome> extends Operation<
  'task',
  Args,
  Outcome
> {}
export interface ExternHandle<Args extends readonly unknown[], Outcome> extends Operation<
  'extern',
  Args,
  Outcome
> {}
export interface TaskExtern<Args extends readonly unknown[], Outcome> extends ExternHandle<
  Args,
  Outcome
> {
  readonly [taskCommand]: true;
}

type Target = 'react' | 'gpui' | 'vue2' | 'vue3' | 'web-components';

interface ExternDeclaration {
  readonly name: string;
  readonly effect: string;
  readonly lifetime: string;
  readonly async: boolean;
  readonly targets: readonly Target[];
}

interface AsyncTaskCommand extends ExternDeclaration {
  readonly effect: 'after-state-commit';
  readonly lifetime: 'task';
  readonly async: true;
}

export declare function declareExtern<Args extends readonly unknown[], Outcome>(
  declaration: AsyncTaskCommand
): TaskExtern<Args, Outcome>;
// Other declared effects and lifetimes require their own semantic checks and
// target binding. Only a task command grants the explicit task.await operation.
export declare function declareExtern<Args extends readonly unknown[], Outcome>(
  declaration: ExternDeclaration
): ExternHandle<Args, Outcome>;

interface PropValues {
  readonly boolean: boolean;
  readonly number: number;
  readonly string: string;
}

type PropField =
  | { readonly type: 'string-list' }
  | {
      [Kind in keyof PropValues]:
        | {
            readonly type: Kind;
            readonly default?: PropValues[Kind];
            readonly optional?: false;
            readonly controlMode?: never;
          }
        | {
            readonly type: Kind;
            readonly optional: true;
            readonly controlMode?: 'fixed-instance' | 'dynamic';
            readonly default?: never;
          };
    }[keyof PropValues]
  | {
      readonly type: 'enum';
      readonly options: readonly [string, ...string[]];
      readonly default?: string;
    };

type PropRead<Field extends PropField> = Field extends { readonly type: 'string-list' }
  ? readonly string[]
  : Field extends {
        readonly type: 'enum';
        readonly options: readonly (infer Key extends string)[];
      }
    ? Key
    : Field extends { readonly type: keyof PropValues; readonly optional: true }
      ? Presence<PropValues[Field['type']]>
      : Field extends { readonly type: keyof PropValues }
        ? PropValues[Field['type']]
        : never;

type DataRecord<T extends object> = T extends readonly unknown[] | ((...args: never[]) => unknown)
  ? never
  : T;

export interface PropsDefinition {
  define<const Schema extends object & { readonly [Field in keyof Schema]: PropField }>(
    schema: Schema & DataRecord<Schema>
  ): {
    readonly [Field in keyof Schema]: PropHandle<PropRead<Schema[Field]>>;
  };
}

export interface ReadContext {
  // Optional schema inputs already carry an immutable scalar Presence. Preserve
  // its declared domain when reading a prop through any of the phase contexts.
  get<Value extends PropValues[keyof PropValues]>(
    handle: PropHandle<Presence<Value>>
  ): Presence<Value>;
  get<Value>(handle: ReadHandle<Value>): ReadValue<Value>;
}

export interface StateDefinition {
  define<Value>(
    name: string,
    options: { readonly initialize: (read: ReadContext) => Value }
  ): StateHandle<Value>;
}

export interface ActionContext extends ReadContext {
  now(): number;
  readonly anatomy: { readonly order: AnatomyOrder };
  set<Value>(state: StateHandle<Value>, value: Value): void;
  emit<Payload>(event: EventHandle<Payload>, payload: Payload): void;
  start<Args extends readonly unknown[], Outcome>(
    task: TaskHandle<Args, Outcome>,
    ...args: Args
  ): void;
  cancel<Args extends readonly unknown[], Outcome>(task: TaskHandle<Args, Outcome>): void;
}

export interface TaskContext extends ReadContext {
  now(): number;
  readonly set: ActionContext['set'];
  await<Args extends readonly unknown[], Outcome>(
    command: TaskExtern<Args, Outcome>,
    ...args: Args
  ): Promise<Outcome>;
}

/** 延时结束时返回单调时钟读数。取消由拥有该等待的任务处理。 */
export declare const delay: TaskExtern<[milliseconds: number], Result<number, 'invalid-duration'>>;

export interface TextSelectionFacts {
  readonly start: number;
  readonly end: number;
  readonly direction: 'forward' | 'backward' | 'none';
}
export interface TextEditFacts {
  readonly type:
    | 'input'
    | 'change'
    | 'compositionStart'
    | 'compositionUpdate'
    | 'compositionEnd'
    | 'selectionChange';
  readonly value: string;
  readonly composing: boolean;
  readonly data: Option<string>;
  readonly inputType: Option<string>;
  readonly selection: Option<TextSelectionFacts>;
}
export interface FileSelectionFacts {
  readonly count: number;
  readonly names: readonly string[];
  readonly totalBytes: number;
}
export type ImageStatus = 'idle' | 'loading' | 'loaded' | 'error';
type NativeInput<T> = T | ReadHandle<T>;
export interface ViewStamp {
  readonly generation: number;
  readonly revision: number;
}
export interface GeometrySample extends ViewStamp {
  readonly requested: number;
  readonly status: 'acknowledged' | 'superseded' | 'host-unavailable';
  readonly measurable: boolean;
  readonly width: number;
  readonly height: number;
}
export interface AxisSample extends ViewStamp {
  readonly phase: 'start' | 'move' | 'end' | 'cancel';
  readonly reason: string;
  readonly ratioX: number;
  readonly ratioY: number;
  readonly deltaX: number;
  readonly deltaY: number;
  readonly totalX: number;
  readonly totalY: number;
}
export interface ScrollSample extends ViewStamp {
  readonly position: number;
  readonly viewportRatio: number;
  readonly atStart: boolean;
  readonly atEnd: boolean;
}
export interface WindowSample extends ViewStamp {
  readonly start: number;
  readonly end: number;
  readonly keys: readonly string[];
  readonly available: boolean;
}
export interface PresenceSample extends ViewStamp {
  readonly phase: 'absent' | 'mounting' | 'present' | 'unmounting';
}
export type MaterialIntent = 'liquid-glass' | 'adaptive-blur';
export type MaterialBackend = 'self-optical' | 'system-native' | 'browser-compositor';
export type MaterialDecision = 'removed' | 'unavailable' | 'opaque-fallback' | 'eligible';
export type MaterialMotion = 'static' | 'press';
export type MaterialSourceRequest =
  | { readonly kind: 'owned-scene'; readonly slot: string }
  | { readonly kind: 'in-app-backdrop' }
  | { readonly kind: 'behind-window' };
export type MaterialCandidate =
  | {
      readonly intent: 'liquid-glass';
      readonly variant?: 'regular' | 'clear';
      readonly tint?: 'style-fill';
      readonly deformation?: {
        readonly kind: 'press';
        readonly phase: 'rest' | 'pressed';
        readonly contact?: 'pointer';
      };
    }
  | {
      readonly intent: 'adaptive-blur';
      readonly tone?: 'system' | 'light' | 'dark';
    };
export interface MaterialSample extends ViewStamp {
  readonly decision: MaterialDecision;
  readonly requestedIntent: Option<MaterialIntent>;
  readonly selectedBackend: Option<MaterialBackend>;
  readonly selectedProfile: Option<string>;
  readonly effectiveMotion: Option<MaterialMotion>;
  readonly diagnostics: readonly string[];
}
export type OverlayPlacement = 'top' | 'right' | 'bottom' | 'left';
export type OverlayAlign = 'start' | 'center' | 'end';
export type DismissReason = 'escape' | 'outside.press' | 'focus.outside';
export interface PositionSample extends ViewStamp {
  readonly x: number;
  readonly y: number;
  readonly placement: OverlayPlacement;
  readonly align: OverlayAlign;
  readonly availableWidth: number;
  readonly availableHeight: number;
  readonly anchored: boolean;
}
export interface FocusScopeOptions {
  readonly entry?: 'first' | 'container' | 'manual';
  readonly restore?: 'trigger' | 'previous' | 'none';
  readonly trap?: NativeInput<boolean>;
  readonly loop?: NativeInput<boolean>;
}
export declare function asFocusScope(options: FocusScopeOptions): void;
export interface ViewDefinition {
  overlay<R extends PartRoles>(options: {
    readonly open: NativeInput<boolean>;
    readonly portal?: NativeInput<boolean>;
    /** ID of the destination in the owner document. Omission selects the body. */
    readonly container?: NativeInput<string>;
    readonly family?: AnatomyFamily<R>;
    readonly trigger?: keyof R & string;
    readonly anchor?: keyof R & string;
  }): void;
  positioning(options: {
    readonly placement?: OverlayPlacement;
    readonly align?: OverlayAlign;
    readonly strategy?: 'fixed' | 'absolute';
    readonly sideOffset?: NativeInput<number>;
    readonly alignOffset?: NativeInput<number>;
    readonly avoidCollisions?: NativeInput<boolean>;
    readonly collisionPadding?: NativeInput<number>;
    readonly x?: NativeInput<number>;
    readonly y?: NativeInput<number>;
    readonly onSample?: ActionHandle<[PositionSample], void>;
  }): void;
  boundary(options: {
    readonly closeOnEscape?: NativeInput<boolean>;
    readonly closeOnOutsidePress?: NativeInput<boolean>;
    readonly closeOnFocusOutside?: NativeInput<boolean>;
    readonly onDismiss: ActionHandle<[DismissReason], void>;
  }): void;
  focusScope(options: FocusScopeOptions): void;
  geometry(options: {
    readonly revision: NativeInput<number>;
    readonly request?: NativeInput<number>;
    readonly mode?: 'exact' | 'at-least';
    readonly onSample?: ActionHandle<[GeometrySample], void>;
  }): void;
  axis(options: {
    readonly mode: 'horizontal' | 'vertical' | 'both';
    readonly disabled?: NativeInput<boolean>;
    readonly reverse?: NativeInput<boolean>;
    readonly onSample: ActionHandle<[AxisSample], void>;
  }): void;
  scroll(options: {
    readonly mode?: 'horizontal' | 'vertical';
    readonly preserveAnchor?: NativeInput<boolean>;
    readonly position?: NativeInput<number>;
    readonly onSample?: ActionHandle<[ScrollSample], void>;
  }): void;
  window(options: {
    readonly keys: ReadHandle<readonly string[]>;
    readonly itemExtent: NativeInput<number>;
    readonly overscan?: NativeInput<number>;
    readonly limit?: NativeInput<number>;
    readonly onSample?: ActionHandle<[WindowSample], void>;
  }): void;
  presence(options: {
    readonly present: NativeInput<boolean>;
    readonly mode?: 'immediate' | 'transition';
    readonly duration?: NativeInput<number>;
    readonly onSample?: ActionHandle<[PresenceSample], void>;
  }): void;
  material(options: {
    readonly source: MaterialSourceRequest;
    readonly paintReservation?: 'required';
    readonly onSample?: ActionHandle<[MaterialSample], void>;
  }): void;
}

export interface NativeDefinition {
  textControl(options: {
    readonly lineMode: 'single' | 'multiline';
    readonly value?: PropHandle<Presence<string>>;
    readonly defaultValue?: NativeInput<string>;
    readonly disabled?: NativeInput<boolean>;
    readonly readOnly?: NativeInput<boolean>;
    readonly placeholder?: NativeInput<string>;
    readonly maxLength?: NativeInput<number>;
    readonly name?: NativeInput<string>;
    readonly onEdit?: ActionHandle<[TextEditFacts], void>;
  }): void;
  imageView(options: {
    readonly src: NativeInput<string>;
    readonly alt?: NativeInput<string>;
    readonly decorative?: NativeInput<boolean>;
    readonly fit?: NativeInput<'contain' | 'cover' | 'fill'>;
    readonly onStatus?: ActionHandle<[ImageStatus], void>;
  }): void;
  filePicker(options: {
    readonly accept?: NativeInput<string>;
    readonly multiple?: NativeInput<boolean>;
    readonly disabled?: NativeInput<boolean>;
    readonly onSelection?: ActionHandle<[FileSelectionFacts], void>;
  }): { readonly reset: Identity<'file-reset'> };
}

export interface FocusRequestOptions {
  readonly reason?: 'programmatic' | 'keyboard' | 'pointer';
  readonly preventScroll?: boolean;
}
export interface Focusable {
  readonly focused: TypedHandle<'focus-fact', boolean>;
  readonly focusVisible: TypedHandle<'focus-fact', boolean>;
  readonly focusSelf: Identity<'focus-command'>;
  configure(options: { readonly disabled: boolean | ReadHandle<boolean> }): void;
}
export declare function asFocusable(): Focusable;
export interface Accessible {
  role(role: string): void;
  nameFromContent(): void;
  name(name: string | ReadHandle<string>): void;
  state(key: 'pressed' | 'disabled', value: ReadHandle<boolean>): void;
  action(key: 'activate', action: ActionHandle<[], void>): void;
}
export declare function asAccessible(): Accessible;
export declare function asTrigger(): void;
export interface ControlLabel {
  label(options: { readonly naming: boolean; readonly activation: boolean }): void;
  target(activate: ActionHandle<[], void>): void;
}
export declare function asControlLabel(): ControlLabel;
export interface AsHook<Result> extends Identity<'as-hook'> {
  (): Result;
}
export declare function defineAsHook<Result>(declaration: {
  readonly name: string;
  readonly setup: (def: Definition) => Result;
}): AsHook<Result>;

export interface ExposeDefinition {
  method(publicName: string, command: Identity<'focus-command' | 'file-reset'>): void;
  state<Value>(publicName: string, handle: ReadHandle<Value>): void;
  action<Args extends readonly unknown[], Outcome>(
    publicName: string,
    action: ActionHandle<Args, Outcome>
  ): void;
  event<Payload>(publicName: string): EventHandle<Payload>;
  controlled<Value>(
    prop: PropHandle<Presence<Value>>,
    request: EventHandle<Value>,
    local?: StateHandle<Value>
  ): void;
}

export interface PointerFacts {
  readonly pointerType: 'mouse' | 'touch' | 'pen' | 'unknown';
  readonly pointerButtons: 'none' | 'active' | 'unknown';
}

export interface KeyFacts {
  readonly key: string;
  readonly code: string;
  readonly repeat: boolean;
  readonly altKey: boolean;
  readonly ctrlKey: boolean;
  readonly metaKey: boolean;
  readonly shiftKey: boolean;
}

type PointerInput = `pointer.${'down' | 'move' | 'up' | 'cancel' | 'enter' | 'leave'}`;
type KeyInput = 'key.down' | 'key.up';
type PressInput = `press.${'start' | 'end' | 'cancel' | 'commit'}`;
type Input = PointerInput | KeyInput | PressInput;
type FactsOf<E extends Input> = E extends PointerInput ? PointerFacts : KeyFacts;
type FactArgs<E extends Input> = E extends PressInput ? [] : [facts: FactsOf<E>];

export interface InputReadContext {
  get<Value>(
    handle: StateHandle<Value> | TypedHandle<'focus-fact' | 'preference-fact', Value>
  ): ReadValue<Value>;
}

/** The host evaluates this predicate before returning from the current input callback. */
export interface InputResponse<E extends Input> {
  readonly preventDefault: (read: InputReadContext, ...args: FactArgs<E>) => boolean;
}

export interface EventDefinition {
  on<E extends Input, Args extends [] | FactArgs<E>>(
    eventName: E,
    action: ActionHandle<Args, void>,
    response?: InputResponse<E>
  ): void;
  /** Unlowered semantic families still reach the target capability diagnostic. */
  on<const E extends string, Args extends readonly unknown[], Outcome>(
    eventName: E,
    action: E extends Input ? never : ActionHandle<Args, Outcome>
  ): void;
  onGlobal<E extends PointerInput | KeyInput, Args extends [] | FactArgs<E>>(
    eventName: E,
    action: ActionHandle<Args, void>,
    response?: InputResponse<E>
  ): void;
}

export interface LifecycleDefinition {
  onUnmounted(action: ActionHandle<[], void>): void;
  onCreated<Args extends readonly unknown[], Outcome>(
    action: ActionHandle<Args, Outcome> & ([] extends Args ? unknown : never)
  ): void;
}

export interface ContextDefinition {
  provide<Value>(key: ContextKey<Value>, project: (read: ReadContext) => Value): void;
  consume<Value>(key: ContextKey<Value>): ConsumedContext<Value>;
}

export interface MetaDefinition {
  preference<Key extends PreferenceKey>(key: Key): PreferenceHandle<Key>;
}

export interface Definition {
  readonly view: ViewDefinition;
  readonly native: NativeDefinition;
  readonly anatomy: AnatomyDefinition;
  readonly props: PropsDefinition;
  readonly state: StateDefinition;
  readonly expose: ExposeDefinition;
  readonly event: EventDefinition;
  readonly lifecycle: LifecycleDefinition;
  readonly context: ContextDefinition;
  readonly meta: MetaDefinition;
  rule(
    rule:
      | { readonly when: (read: ReadContext) => boolean; readonly style: StyleTokens }
      | { readonly when: (read: ReadContext) => boolean; readonly material: MaterialCandidate }
  ): void;
  observe(
    watched: WatchedHandle | readonly [WatchedHandle, ...WatchedHandle[]],
    action: ActionHandle<[], void>
  ): void;
  derive<Value>(name: string, compute: (read: ReadContext) => Value): DerivedHandle<Value>;
  action<Args extends readonly unknown[], Outcome>(
    name: string,
    execute: (run: ActionContext, ...args: Args) => Outcome
  ): ActionHandle<Args, Outcome>;
  task<Args extends readonly unknown[], Outcome>(
    name: string,
    options: { readonly policy: 'latest' | 'parallel' | 'serial' },
    execute: (task: TaskContext, ...args: Args) => Promise<Outcome>
  ): TaskHandle<Args, Outcome>;
}

export interface Prototype extends Identity<'prototype'> {}
export interface TemplateNode extends Identity<'template-node'> {}

interface ElementOptions {
  readonly tabIndex?: number;
  readonly style?: StyleTokens;
  readonly disabled?: boolean;
}

export interface SvgNode extends TemplateNode {
  readonly svgNode: unique symbol;
}
type SvgChildren = SvgNode | readonly SvgChildren[];
type SvgScalar = string | number;
interface SvgPaint {
  readonly fill?: SvgScalar;
  readonly stroke?: SvgScalar;
  readonly strokeWidth?: SvgScalar;
  readonly strokeLinecap?: SvgScalar;
  readonly strokeLinejoin?: SvgScalar;
  readonly fillRule?: SvgScalar;
  readonly clipRule?: SvgScalar;
  readonly opacity?: SvgScalar;
  readonly transform?: string;
}
export interface SvgFactories {
  root(
    props: SvgPaint & {
      viewBox: string;
      width?: SvgScalar;
      height?: SvgScalar;
      'aria-hidden'?: SvgScalar;
    },
    children?: SvgChildren
  ): SvgNode;
  g(props?: SvgPaint, children?: SvgChildren): SvgNode;
  path(props: SvgPaint & { d: string }): SvgNode;
  circle(props: SvgPaint & { cx: SvgScalar; cy: SvgScalar; r: SvgScalar }): SvgNode;
  rect(
    props: SvgPaint & {
      x?: SvgScalar;
      y?: SvgScalar;
      width: SvgScalar;
      height: SvgScalar;
      rx?: SvgScalar;
      ry?: SvgScalar;
    }
  ): SvgNode;
  line(props: SvgPaint & { x1: SvgScalar; y1: SvgScalar; x2: SvgScalar; y2: SvgScalar }): SvgNode;
  polyline(props: SvgPaint & { points: string }): SvgNode;
  ellipse(props: SvgPaint & { cx: number; cy: number; rx: number; ry: number }): SvgNode;
  polygon(props: SvgPaint & { points: string }): SvgNode;
}

export interface Renderer extends ReadContext {
  nativeControl(): TemplateNode;
  readonly svg: SvgFactories;
  slot(): TemplateNode;
  el(
    tag: string,
    options?: ElementOptions,
    children?: readonly (TemplateNode | string)[]
  ): TemplateNode;
  // The producer links the resolved child to its setup-declared schema and
  // checks the supplied keys, values and required inputs at this call site.
  child<
    const Props extends object & {
      readonly [Name in keyof Props]: PropValues[keyof PropValues] | readonly string[];
    },
  >(
    prototype: Prototype,
    options: { readonly key: string | number; readonly props: Props & DataRecord<Props> }
  ): TemplateNode;
}

export declare function definePrototype(declaration: {
  readonly name: string;
  readonly setup: (def: Definition) => (renderer: Renderer) => TemplateNode;
}): Prototype;
