import type { ProtoTarget } from '../../core/src/target-ids.ts';

declare const kind: unique symbol;
declare const valueType: unique symbol;
declare const inputType: unique symbol;
declare const taskCommand: unique symbol;

type Ro<T> = { readonly [K in keyof T]: T[K] };
type Identity<K extends string> = Ro<{ [kind]: K }>;
export type TypedHandle<K extends string, V> = Identity<K> & Ro<{ [valueType]: V }>;
type Invariant<V> = (value: V) => V;
type Operation<K extends string, Args extends readonly unknown[], Out> = TypedHandle<K, Out> &
  Ro<{ [inputType]: Invariant<Args> }>;
type ReadValue<V> = V extends Identity<string> | ((...args: never[]) => unknown)
  ? V
  : V extends object
    ? { readonly [F in keyof V]: ReadValue<V[F]> }
    : V;

export type Presence<V> = Ro<{ kind: 'omitted' } | { kind: 'present'; value: V }>;
export type Option<V> = Ro<{ kind: 'none' } | { kind: 'some'; value: ReadValue<V> }>;
export type Result<V, E> = Ro<
  { kind: 'ok'; value: ReadValue<V> } | { kind: 'err'; error: ReadValue<E> }
>;
export interface StyleTokens extends Identity<'style-tokens'> {}
export declare function tw(tokens: string, ...more: string[]): StyleTokens;
export declare function equals<V>(left: V, right: V): boolean;
type DataFields = { readonly [name: string]: DataShape | { readonly optional: DataShape } };
export type DataShape =
  | 'null'
  | 'boolean'
  | 'string'
  | 'number'
  | { readonly list: DataShape }
  | { readonly record: DataFields }
  | { readonly plain: DataFields }
  | { readonly oneOf: readonly DataShape[] }
  | { readonly enum: readonly string[] };
/** Any value of a form. */
export type PlainValue = string | number | boolean | readonly string[] | readonly number[] | null;

/** Plain values by name, as a Form gives them to the application. */
export type PlainRecord = Readonly<Record<string, PlainValue>>;
export interface DataOperations {
  /** Lets a value of one kind stand where any value of a form may stand. */
  of(value: PlainValue): PlainValue;
  /** Whether nothing was given: null, false, an empty text or an empty list. */
  isEmpty(value: PlainValue): boolean;
  /** The UTF-16 length of a text, and -1 of any other value. */
  textLength(value: PlainValue): number;
  admit<T = unknown>(value: unknown, shape: DataShape): T | undefined;
}
export declare const data: DataOperations;
export type DateFormatOptions = Ro<{
  dateStyle?: 'full' | 'long' | 'medium' | 'short';
  weekday?: 'long' | 'short' | 'narrow';
  year?: 'numeric' | '2-digit';
  month?: 'numeric' | '2-digit' | 'long' | 'short' | 'narrow';
  day?: 'numeric' | '2-digit';
}>;
export interface DateOperations {
  format(civilDate: string, locale: string, options: DateFormatOptions): string;
}
/** How a number is written, with the values of `Intl.NumberFormat`. */
export type NumberFormatOptions = Ro<{
  /** `decimal`, `currency` or `percent`. */
  style?: string;
  /** The code of ISO 4217; a currency style needs one. */
  currency?: string;
  /** `symbol`, `narrowSymbol`, `code` or `name`. */
  currencyDisplay?: string;
  /** `standard` or `accounting`. */
  currencySign?: string;
  useGrouping?: boolean;
  minimumIntegerDigits?: number;
  minimumFractionDigits?: number;
  maximumFractionDigits?: number;
  minimumSignificantDigits?: number;
  maximumSignificantDigits?: number;
  /** `auto`, `always`, `never`, `exceptZero` or `negative`. */
  signDisplay?: string;
}>;
export interface NumberOperations {
  /** `value` in the words of `locale`. Without a locale and options it is the text of JavaScript. */
  format(value: number, locale: string, options: NumberFormatOptions): string;
  /** The number that `text` writes in that format, with or without its adornments, or NaN. */
  parse(text: string, locale: string, options: NumberFormatOptions): number;
  /** Whether there is such a format. Without one a number is written and read as in JavaScript. */
  canFormat(locale: string, options: NumberFormatOptions): boolean;
}
export declare const number: NumberOperations;
export interface CallbackList<Args extends readonly unknown[]> {
  subscribe(callback: (run: ActionContext, ...args: Args) => void): boolean;
  dispatch(run: ActionContext, ...args: Args): void;
}
export declare const date: DateOperations;
export interface TextOperations {
  utf16Length(value: string): number;
  sliceUtf16(value: string, start: number, end: number): string;
  trim(value: string): string;
  /** The characters of `value` that stand in `characters`, in the order of `value`. */
  keep(value: string, characters: string): string;
  lowercase(value: string): string;
  fold(value: string): string;
  contains(value: string, query: string): boolean;
  fromNumber(value: number): string;
}
export declare const text: TextOperations;
export interface ListOperations {
  /**
   * Operations that only use positions take text and number lists. An index names an item only
   * when it is a whole number inside the list; otherwise `at` gives the fallback, and `with` and
   * `withoutAt` give an unchanged copy.
   */
  copy(values: readonly string[]): string[];
  copy(values: readonly number[]): number[];
  at(values: readonly string[], index: number, fallback: string): string;
  at(values: readonly number[], index: number, fallback: number): number;
  with(values: readonly string[], index: number, value: string): string[];
  with(values: readonly number[], index: number, value: number): number[];
  withoutAt(values: readonly string[], index: number): string[];
  withoutAt(values: readonly number[], index: number): number[];
  /** The sum of the items that `take(values, end)` keeps, added from the first on; 0 for none. */
  sum(values: readonly number[], end: number): number;
  contains(values: readonly string[], item: string): boolean;
  unique(values: readonly string[]): string[];
  without(values: readonly string[], item: string): string[];
  append(values: readonly string[], item: string): string[];
  append(values: readonly number[], item: number): number[];
  take(values: readonly string[], count: number): string[];
  take(values: readonly number[], count: number): number[];
  length(values: readonly string[] | readonly number[]): number;
  concat(left: readonly string[], right: readonly string[]): string[];
  concat(left: readonly number[], right: readonly number[]): number[];
  retain(values: readonly string[], allowed: readonly string[]): string[];
  withoutAll(values: readonly string[], blocked: readonly string[]): string[];
  join(values: readonly string[], separator: string): string;
  /** -1 when the list does not hold the item. */
  indexOf(values: readonly string[], item: string): number;
  /** The hierarchy operations take `parents[i]` as the parent of `keys[i]`, '' at the top level. */
  children(keys: readonly string[], parents: readonly string[], parent: string): string[];
  /** Nearest first. */
  ancestors(keys: readonly string[], parents: readonly string[], key: string): string[];
  /** What a tree shows, in order. Empty for blank or repeated keys, missing parents and cycles. */
  preorder(
    keys: readonly string[],
    parents: readonly string[],
    expanded: readonly string[]
  ): string[];
}
export declare const list: ListOperations;

export interface PropHandle<V> extends TypedHandle<'prop', V> {}
export interface DerivedHandle<V> extends TypedHandle<'derived', V> {}
export interface ConsumedContext<V> extends TypedHandle<'context', V> {}
export interface StateHandle<V> extends TypedHandle<'state', V> {
  readonly [inputType]: Invariant<V>;
}

export type PreferenceKey =
  | 'preference.reducedMotion'
  | 'preference.reducedTransparency'
  | 'preference.contrast'
  | 'preference.forcedColors'
  | 'preference.colorScheme'
  | 'styleSupport.backdropBlur4px'
  | 'preference.controlProfile'
  | 'preference.viewport';
type MotionPref = 'no-preference' | 'reduce' | 'unknown';
export type PreferenceValues = Ro<{
  'preference.reducedMotion': MotionPref;
  'preference.reducedTransparency': MotionPref;
  'preference.contrast': 'no-preference' | 'less' | 'more' | 'custom' | 'unknown';
  'preference.forcedColors': 'none' | 'active' | 'unknown';
  'preference.colorScheme': 'light' | 'dark' | 'unknown';
  'styleSupport.backdropBlur4px': 'supported' | 'unsupported' | 'unknown';
  'preference.controlProfile': 'coarse' | 'fine' | 'unknown';
  'preference.viewport': 'compact' | 'wide' | 'unknown';
}>;
export interface PreferenceHandle<K extends PreferenceKey = PreferenceKey> extends TypedHandle<
  'preference-fact',
  PreferenceValues[K]
> {}
export type ReadHandle<V> = TypedHandle<
  'prop' | 'derived' | 'context' | 'state' | 'focus-fact' | 'preference-fact',
  V
>;
type WatchedHandle = TypedHandle<
  'prop' | 'state' | 'context' | 'derived' | 'focus-fact' | 'preference-fact',
  unknown
>;
export interface ContextKey<V> extends TypedHandle<'context-key', Invariant<V>> {}
export declare function createContextKey<V>(debugName: string): ContextKey<V>;

type PropValues = Ro<{ boolean: boolean; number: number; string: string }>;
type PartScalar = keyof PropValues;
export type PartState = PartScalar | 'data';
type StateValues = PropValues & { data: PlainValue };
export type PartRequestResult<T extends PropValues[PartScalar]> = Ro<
  { kind: 'ok'; value: T } | { kind: 'invalid' } | { kind: 'cancelled' }
>;
type PartRole = {
  requests?: Record<string, { params: readonly PartScalar[]; result: PartScalar }>;
  states?: Record<string, PartState>;
  actions?: Record<string, readonly PartScalar[]>;
  focusSelf?: true;
};
type PartRoles = Record<string, PartRole> & { root: PartRole };
type RoleStates<R extends PartRole> = R['states'] & {};
type RoleRequests<R extends PartRole> = R['requests'] & {};
type RoleActions<R extends PartRole> = R['actions'] & {};
type RoleStateKeysOf<R extends PartRole, S extends PartState> = {
  [K in keyof RoleStates<R> & string]: RoleStates<R>[K] extends S ? K : never;
}[keyof RoleStates<R> & string];
type PartArgs<A extends readonly PartScalar[]> = { -readonly [I in keyof A]: PropValues[A[I]] };

export interface AnatomyFamily<R extends PartRoles> extends TypedHandle<
  'anatomy-family',
  Invariant<R>
> {}
export type AnatomyCardinality = Ro<{ min: number; max: number | '*' }>;
export type AnatomyRelation = Ro<{ kind: 'contains'; parent: string; child: string }>;
type AnatomyCardinalityByRole<R extends PartRoles> = {
  readonly [K in keyof R & string]?: Ro<PartialAnatomyCardinality>;
};
type PartialAnatomyCardinality = { min?: number; max?: number | '*' };
export type AnatomyScrollbars<Role extends string = string> = Ro<{
  scrollbar: Role;
  thumb: Role;
  orientation: string;
}>;
export type AnatomyFamilySpec<R extends PartRoles> = Ro<{
  roles: R;
  cardinality?: AnatomyCardinalityByRole<R>;
  relations?: readonly AnatomyRelation[];
  scrollbars?: AnatomyScrollbars<keyof R & string>;
}>;
export declare function createAnatomyFamily<const R extends PartRoles>(
  debugName: string,
  spec: AnatomyFamilySpec<R>
): AnatomyFamily<R>;
export type TableCoordinates = Ro<{
  valid: boolean;
  rowCount: number;
  columnCount: number;
  rowIndex: number;
  columnIndex: number;
  rowSpan: number;
  columnSpan: number;
}>;
export interface PartView<R extends PartRole> {
  id(): string;
  get<K extends keyof RoleStates<R> & string>(name: K): StateValues[RoleStates<R>[K]];
  getExpose<T = unknown>(name: string): T | undefined;
  request<K extends keyof RoleRequests<R> & string>(
    name: K,
    onResult: ActionHandle<[PartRequestResult<PropValues[RoleRequests<R>[K]['result']]>], void>,
    ...args: PartArgs<RoleRequests<R>[K]['params']>
  ): void;
  call<K extends keyof RoleActions<R> & string>(
    name: K,
    ...args: PartArgs<RoleActions<R>[K]>
  ): void;
  focusSelf(
    this: R extends { focusSelf: true } ? PartView<R> : never,
    options?: FocusRequestOptions
  ): void;
}
export interface OrderedParts<R extends PartRole> {
  readonly length: number;
  at(index: number): PartView<R>;
  where<K extends keyof RoleStates<R> & string>(
    state: K,
    value: StateValues[RoleStates<R>[K]]
  ): OrderedParts<R>;
  whereIn<K extends RoleStateKeysOf<R, 'string'>>(
    state: K,
    values: readonly StateValues[RoleStates<R>[K]][]
  ): OrderedParts<R>;
  values<K extends RoleStateKeysOf<R, 'string'>>(state: K): readonly string[];
  /** The texts of one state as keys for the values of another. A later part wins a shared key. */
  record<K extends RoleStateKeysOf<R, 'string'>, V extends RoleStateKeysOf<R, 'data'>>(
    key: K,
    value: V
  ): PlainRecord;
  indexOfState<K extends keyof RoleStates<R> & string>(
    state: K,
    value: StateValues[RoleStates<R>[K]]
  ): number;
  indexOfId(id: string): number;
  step(fromIndex: number, delta: number, wrap?: boolean): number;
  matchPrefix<K extends RoleStateKeysOf<R, 'string'>>(
    state: K,
    query: string,
    fromIndex?: number
  ): number;
}
export interface AnatomyOrder {
  /** Validate the entire current Table domain from its actual logical row ownership. */
  tableValidity<
    R extends PartRoles & {
      caption: PartRole;
      row: PartRole;
      headerCell: PartRole;
      cell: PartRole;
    },
  >(
    family: AnatomyFamily<R>,
    options: {
      headerKeyState: RoleStateKeysOf<R['headerCell'], 'string'>;
      headerKindState: RoleStateKeysOf<R['headerCell'], 'string'>;
      headersState: RoleStateKeysOf<R['headerCell'], 'data'> & RoleStateKeysOf<R['cell'], 'data'>;
      rowSpanState: RoleStateKeysOf<R['headerCell'], 'number'> &
        RoleStateKeysOf<R['cell'], 'number'>;
      columnSpanState: RoleStateKeysOf<R['headerCell'], 'number'> &
        RoleStateKeysOf<R['cell'], 'number'>;
    }
  ): boolean;
  partsOf<R extends PartRoles, K extends keyof R & string>(
    family: AnatomyFamily<R>,
    role: K
  ): OrderedParts<R[K]>;
  descendantsOf<R extends PartRoles, A extends keyof R & string, K extends keyof R & string>(
    family: AnatomyFamily<R>,
    ancestor: PartView<R[A]>,
    role: K
  ): OrderedParts<R[K]>;
  indexOfSelf<R extends PartRoles>(family: AnatomyFamily<R>): number;
  idOfSelf<R extends PartRoles>(family: AnatomyFamily<R>): string;
  tableCell<
    R extends PartRoles,
    RowRole extends keyof R & string,
    CellRole extends keyof R & string,
  >(
    family: AnatomyFamily<R>,
    options: {
      rowRole: RowRole;
      cellRole: CellRole;
      /** Include a second cell role in domain order; cellIndex still indexes cellRole. */
      additionalCellRole?: keyof R & string;
      rowIdState: RoleStateKeysOf<R[CellRole], 'string'>;
      rowSpanState?: RoleStateKeysOf<R[CellRole], 'number'>;
      columnSpanState?: RoleStateKeysOf<R[CellRole], 'number'>;
    },
    cellIndex: number
  ): TableCoordinates;
}
export interface AnatomyDefinition {
  claim<R extends PartRoles>(family: AnatomyFamily<R>, config: { role: keyof R & string }): void;
  subscribeParts<R extends PartRoles, K extends keyof R & string>(
    family: AnatomyFamily<R>,
    role: K,
    callback: ((run: ActionContext, parts: OrderedParts<R[K]>) => void) | ActionHandle<[], void>
  ): () => void;
}

export interface EventHandle<P> extends TypedHandle<'event', Invariant<P>> {}
export interface ActionHandle<Args extends readonly unknown[], Out> extends Operation<
  'action',
  Args,
  Out
> {}
export interface TaskHandle<Args extends readonly unknown[], Out> extends Operation<
  'task',
  Args,
  Out
> {}
export interface ExternHandle<Args extends readonly unknown[], Out> extends Operation<
  'extern',
  Args,
  Out
> {}
export interface TaskExtern<Args extends readonly unknown[], Out> extends ExternHandle<Args, Out> {
  readonly [taskCommand]: true;
}

type ExternDecl = {
  name: string;
  effect: string;
  lifetime: string;
  async: boolean;
  targets: readonly ProtoTarget[];
};
export declare function declareExtern<Args extends readonly unknown[], Out>(
  decl: ExternDecl & { effect: 'after-state-commit'; lifetime: 'task'; async: true }
): TaskExtern<Args, Out>;
export declare function declareExtern<Args extends readonly unknown[], Out>(
  decl: ExternDecl
): ExternHandle<Args, Out>;

export type NumberConstraints = Ro<{
  integer?: boolean;
  min?: number;
  max?: number;
  step?: number;
  stepBase?: number;
}>;
export type NumberListSortOrder = 'asc' | 'desc';
export type NumberListConstraints = NumberConstraints &
  Ro<{
    sorted?: NumberListSortOrder;
    unique?: boolean;
    minLength?: number;
    maxLength?: number;
  }>;

type RecordField = { type: PartScalar | 'string-list' | 'number-list'; optional?: boolean };
type RecordSchema = Readonly<Record<string, RecordField>>;
type RecordValue<F extends RecordField> = F['type'] extends PartScalar
  ? PropValues[F['type']]
  : F['type'] extends 'string-list'
    ? readonly string[]
    : readonly number[];
type RecordInput<F> = F extends { fields: infer S extends RecordSchema }
  ? {
      readonly [K in keyof S as S[K] extends { optional: true } ? never : K]: RecordValue<S[K]>;
    } & {
      readonly [K in keyof S as S[K] extends { optional: true } ? K : never]?: RecordValue<S[K]>;
    }
  : Readonly<Record<string, unknown>>;

/** Presence fixes the owner of a fixed-instance prop, so such a prop cannot recover from empty input. */
type OptionalPropPolicy = { optional: true; default?: never } & (
  | { controlMode?: 'fixed-instance' | 'dynamic'; empty?: never }
  | { controlMode?: 'dynamic'; empty: 'fallback' }
);

type PropField =
  | ({ type: 'object'; fields?: RecordSchema } & OptionalPropPolicy)
  | {
      type: 'string-list';
      default?: readonly string[];
      optional?: false;
      controlMode?: never;
      empty?: never;
    }
  | {
      type: 'string-list';
      default: readonly string[];
      optional?: false;
      controlMode?: never;
      empty: 'fallback';
    }
  | ({ type: 'string-list' } & OptionalPropPolicy)
  | {
      type: 'number-list';
      default?: readonly number[];
      optional?: false;
      controlMode?: never;
      constraints?: NumberListConstraints;
      empty?: never;
    }
  | {
      type: 'number-list';
      default: readonly number[];
      optional?: false;
      controlMode?: never;
      constraints?: NumberListConstraints;
      empty: 'fallback';
    }
  | ({ type: 'number-list'; constraints?: NumberListConstraints } & OptionalPropPolicy)
  | {
      type: 'number';
      default?: number;
      optional?: false;
      controlMode?: never;
      constraints?: NumberConstraints;
      empty?: never;
    }
  | {
      type: 'number';
      default: number;
      optional?: false;
      controlMode?: never;
      constraints?: NumberConstraints;
      empty: 'fallback';
    }
  /** `null` is a value of its own here: the host says that there is no number. */
  | {
      type: 'number';
      default: number;
      optional?: false;
      controlMode?: never;
      constraints?: never;
      empty: 'accept';
    }
  | {
      type: 'number';
      default?: never;
      optional: true;
      controlMode?: 'dynamic';
      constraints?: never;
      empty: 'accept';
    }
  | ({ type: 'number'; constraints?: NumberConstraints } & OptionalPropPolicy)
  | {
      [K in 'boolean' | 'string']:
        | { type: K; default?: PropValues[K]; optional?: false; controlMode?: never; empty?: never }
        | {
            type: K;
            default: PropValues[K];
            optional?: false;
            controlMode?: never;
            empty: 'fallback';
          }
        | ({ type: K } & OptionalPropPolicy);
    }['boolean' | 'string']
  | {
      type: 'enum';
      options: readonly [string, ...string[]];
      default?: string;
      optional?: false;
      controlMode?: never;
      empty?: never;
    }
  | {
      type: 'enum';
      options: readonly [string, ...string[]];
      default: string;
      optional?: false;
      controlMode?: never;
      empty: 'fallback';
    }
  | ({ type: 'enum'; options: readonly [string, ...string[]] } & OptionalPropPolicy);
type PropRead<F extends PropField> = F extends { type: 'object' }
  ? Presence<RecordInput<F>>
  : F extends { type: 'string-list'; optional: true }
    ? Presence<readonly string[]>
    : F extends { type: 'string-list' }
      ? readonly string[]
      : F extends { type: 'number-list'; optional: true }
        ? Presence<readonly number[]>
        : F extends { type: 'number-list' }
          ? readonly number[]
          : F extends { type: 'enum'; options: readonly (infer K extends string)[] }
            ? F extends { optional: true }
              ? Presence<K>
              : K
            : F extends { type: 'number'; empty: 'accept' }
              ? F extends { optional: true }
                ? Presence<number | null>
                : number | null
              : F extends { type: PartScalar; optional: true }
                ? Presence<PropValues[F['type']]>
                : F extends { type: PartScalar }
                  ? PropValues[F['type']]
                  : never;
type DataRecord<T extends object> = T extends readonly unknown[] | ((...args: never[]) => unknown)
  ? never
  : T;

export type Props<S> = {
  readonly [K in keyof S]: S[K] extends PropField ? PropHandle<PropRead<S[K]>> : never;
};

export interface PropsDefinition {
  define<const X extends object & { [F in keyof X]: PropField }>(spec: X & DataRecord<X>): Props<X>;
}
export interface ReadContext {
  get<V extends PropValues[PartScalar] | readonly number[] | readonly string[]>(
    handle: PropHandle<Presence<V>>
  ): Presence<V>;
  get<V>(handle: ReadHandle<V>): ReadValue<V>;
}
export interface StateDefinition {
  define<V>(
    name: string,
    options: {
      initialize: (read: ReadContext) => V;
      constraints?: [V] extends [number]
        ? NumberConstraints
        : [V] extends [readonly number[]]
          ? NumberListConstraints
          : never;
    }
  ): StateHandle<V>;
}
type Readonly<T> = { readonly [K in keyof T]: T[K] };
export type TargetAlignmentConstraints = Readonly<{
  boundary: 'layout-viewport';
  margin: number;
  minimumTargetSpanCount: number;
  inlineOverflow: 'preserve-start';
  expandOnScroll: boolean;
}>;

export type TargetAlignmentStatus =
  | Readonly<{ status: 'applied' }>
  | Readonly<{ status: 'pending-target'; reason: 'missing-target' | 'detached-target' }>
  | Readonly<{
      status: 'unavailable';
      reason:
        | 'unsupported-host'
        | 'invalid-association'
        | 'invalid-geometry'
        | 'ownership-lost'
        | 'size-conflict';
    }>;

export type TargetAlignmentRequest = Readonly<{
  surface: PartView<{}>;
  scrollport: PartView<{}>;
  blockReference: PartView<{}>;
  inlineReference: PartView<{}>;
  blockTarget: PartView<{}>;
  inlineTarget: PartView<{}>;
  atStart: boolean;
  atEnd: boolean;
  inlineStart?: 'target';
  constraints: TargetAlignmentConstraints;
  sizeMatch?: Readonly<{ reference: PartView<{}>; targets: OrderedParts<{}> }>;
}>;

export interface ActionContextContext {
  read<T>(key: ContextKey<T>): T;
  tryRead<T>(key: ContextKey<T>): T | null;
  update<T>(key: ContextKey<T>, next: T | ((prev: T) => T)): void;
  tryUpdate<T>(key: ContextKey<T>, next: T | ((prev: T) => T)): boolean;
}
export interface ActionContext extends ReadContext {
  captureViewOperation(): { isCurrent(): boolean };
  targetAlignment(request: TargetAlignmentRequest | null): void;
  isCurrentView(): boolean;
  now(): number;
  readonly anatomy: { readonly order: AnatomyOrder };
  readonly context: ActionContextContext;
  set<V>(state: StateHandle<V>, value: V): void;
  emit<P>(event: EventHandle<P>, payload: P): void;
  focusSelf(options?: FocusRequestOptions): void;
  start<Args extends readonly unknown[], Out>(task: TaskHandle<Args, Out>, ...args: Args): void;
  cancel<Args extends readonly unknown[], Out>(task: TaskHandle<Args, Out>): void;
}
export interface TaskContext extends ReadContext {
  now(): number;
  readonly set: ActionContext['set'];
  await<Args extends readonly unknown[], Out>(
    command: TaskExtern<Args, Out>,
    ...args: Args
  ): Promise<Out>;
}
export declare const delay: TaskExtern<[milliseconds: number], Result<number, 'invalid-duration'>>;

type InputVal<T> = T | ReadHandle<T>;
type BoolIn = InputVal<boolean>;
type NumIn = InputVal<number>;
type StrIn = InputVal<string>;
type Handler<T> = ActionHandle<[T], void>;
type Stamped<T> = ViewStamp & Ro<T>;

export type TextSelectionFacts = Ro<{
  start: number;
  end: number;
  direction: 'forward' | 'backward' | 'none';
}>;
export type TextEditFacts = Ro<{
  type:
    | 'input'
    | 'change'
    | 'compositionStart'
    | 'compositionUpdate'
    | 'compositionEnd'
    | 'selectionChange'
    | 'reset';
  value: string;
  composing: boolean;
  data: Option<string>;
  inputType: Option<string>;
  selection: Option<TextSelectionFacts>;
}>;
export type FileSelectionFacts = Ro<{
  count: number;
  names: readonly string[];
  totalBytes: number;
}>;
export type ImageStatus = 'idle' | 'loading' | 'loaded' | 'error';
export type ViewStamp = Ro<{ generation: number; revision: number }>;
export type GeometrySample = Stamped<{
  requested: number;
  status: 'acknowledged' | 'superseded' | 'host-unavailable';
  measurable: boolean;
  width: number;
  height: number;
}>;
export type AxisSample = Stamped<{
  phase: 'start' | 'move' | 'end' | 'cancel';
  reason: string;
  ratioX: number;
  ratioY: number;
  deltaX: number;
  deltaY: number;
  totalX: number;
  totalY: number;
  /** Only at `end`: the speed of the last 80 ms, in `totalX` per second. 0 after a rest. */
  velocityX: number;
  velocityY: number;
  /**
   * Only at `start`, of a panel that the contact catches while its edge layout settles: the
   * share that is drawn, from 0 to 1. -1 when nothing is on its way.
   */
  layoutProgress: number;
  /**
   * With `originRole`: the place of the part that the contact began on, in the order of
   * `partsOf`. -1 when it began on none, and without the option.
   */
  originIndex: number;
  x: number;
  y: number;
  distanceX: number;
  distanceY: number;
  pointerType: 'mouse' | 'touch' | 'pen' | 'unknown';
  pressCount: number;
  altKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
}>;
export interface ScrollAxisFacts {
  readonly position: ReadHandle<number>;
  readonly visibleRatio: ReadHandle<number>;
  readonly canScrollBefore: ReadHandle<boolean>;
  readonly canScrollAfter: ReadHandle<boolean>;
}
export interface ScrollSurfaceFacts {
  readonly axes: ReadHandle<'horizontal' | 'vertical' | 'both'>;
  readonly projection: ReadHandle<'unresolved' | 'system' | 'composed'>;
  readonly scrolling: ReadHandle<boolean>;
  readonly horizontal: ScrollAxisFacts;
  readonly vertical: ScrollAxisFacts;
}
type ScrollProjectionPreference = 'auto' | 'system' | 'composed';
export interface DualAxisScrollOptions<R extends PartRoles, T> {
  mode: 'both';
  projection?: ScrollProjectionPreference;
  chrome?: {
    scope: ContextKey<T>;
    anatomy: AnatomyFamily<R>;
  };
}
export type WindowSample = Stamped<{
  start: number;
  end: number;
  keys: readonly string[];
  available: boolean;
}>;
export type PresenceSample = Stamped<{
  phase: 'absent' | 'preparing' | 'mounting' | 'present' | 'unmounting';
}>;
export type PresenceInterrupt = 'reverse' | 'wait' | 'immediate';
type PresentationEasing = readonly [number, number, number, number];
type AffineLength = Readonly<{ px: number; rootText: number; ownBox: number }>;
type ContainingBlockLength = Readonly<{
  px: number;
  rootText: number;
  containingBlock: number;
}>;
type PresenceTranslation = readonly [AffineLength, AffineLength];
type PresentationOwnerRef = Readonly<{ readonly __presentationOwnerRef: true }>;
type PresentationOutcome = string;
type PresentationReceipt = Readonly<{ readonly outcome: PresentationOutcome }>;
type CompletionRequest = Readonly<{ readonly receipt: PresentationReceipt }>;
type PresentationOwnerFrameInput = Readonly<{
  readonly revision: number;
  readonly phase: 'closed' | 'preparing' | 'entering' | 'entered' | 'leaving';
  readonly attempt: Readonly<{ readonly ownerEpoch: number; readonly phaseAttempt: number }> | null;
  readonly completion: 'timer' | 'presentation';
  readonly durationMs: number;
  readonly timeoutMs: number | null;
}>;
type PresentationOwnerFrame = Readonly<{ readonly owner: PresentationOwnerRef }> &
  PresentationOwnerFrameInput;
export interface PresenceOwnerHandle {
  readonly ref: PresentationOwnerRef;
  onCompletionRequest(callback: (request: CompletionRequest) => void): void;
  publish(frame: PresentationOwnerFrameInput): void;
  settle(outcome: PresentationOutcome): void;
  isCurrent(receipt: PresentationReceipt): boolean;
}
type PresentationChannel = 'translate' | 'opacity' | 'top' | 'blockSize';
/** One end of the path. `cases` holds a translation for each value of `source`. */
export type PresencePathEnd = Readonly<{
  translate?:
    | PresenceTranslation
    | Readonly<{
        source: ReadHandle<string>;
        cases: Readonly<Record<string, PresenceTranslation>>;
      }>;
  opacity?: number;
  top?: ContainingBlockLength;
  blockSize?: number | 'intrinsic';
}>;
export type PresencePath = {
  closed: PresencePathEnd;
  entered: PresencePathEnd;
  easing?: PresentationEasing;
  channelEasing?: Readonly<Partial<Record<PresentationChannel, PresentationEasing>>>;
};
export type PresenceConfigurePatch = {
  coldEntryPreparation?: boolean;
  duration?: NumIn;
  enterDuration?: NumIn;
  leaveDuration?: NumIn;
  interrupt?: InputVal<PresenceInterrupt>;
} & Partial<PresencePath>;
export interface PresenceViewHandle {
  readonly controls: Readonly<{
    capturePreparation(): (() => void) | null;
    enter(): void;
    leave(): void;
    complete(): void;
  }>;
  configure(patch: PresenceConfigurePatch): void;
  interrupt(mode: InputVal<PresenceInterrupt>): void;
  /** Keeps or releases the runtime view without changing the presence phase. */
  setPresent(shown: boolean): void;
  owner(): PresenceOwnerHandle;
}
type ScrollSurfacePositionRequest =
  | Readonly<{ kind: 'by'; axis: 'horizontal' | 'vertical'; delta: number }>
  | Readonly<{
      kind: 'to';
      axis: 'horizontal' | 'vertical';
      position: number;
      behavior?: 'smooth' | 'instant';
    }>
  | Readonly<{
      kind: 'page';
      axis: 'horizontal' | 'vertical';
      direction: 'before' | 'after';
    }>
  | Readonly<{
      kind: 'control-drag';
      axis: 'horizontal' | 'vertical';
      position: number;
      behavior?: 'instant';
    }>
  | Readonly<{ kind: 'to-end'; axis: 'horizontal' | 'vertical' }>;
type ScrollSurfaceRevealRequest<R extends PartRoles, K extends keyof R & string> = Readonly<{
  kind: 'reveal';
  axis: 'vertical';
  family: AnatomyFamily<R>;
  part: PartView<R[K]>;
}>;
type ScrollSurfaceRequest<R extends PartRoles, K extends keyof R & string> =
  | ScrollSurfacePositionRequest
  | ScrollSurfaceRevealRequest<R, K>;
type ScrollSurfaceRequestOutcome =
  | Readonly<{ kind: 'dispatched' }>
  | Readonly<{ kind: 'queued' }>
  | Readonly<{ kind: 'rejected'; reason: 'not-mounted' | 'not-declared' | 'unavailable' }>;
/** A surface with one axis. The facts of the other axis keep their first values. */
export interface ScrollViewHandle extends ScrollSurfaceFacts {
  /**
   * Goes to a place between 0, where the text begins, and 1, its end. With `smooth` the surface
   * moves there, unless the user prefers reduced motion. The last call wins, and a person who
   * scrolls ends the move. A call before the first layout waits for it.
   */
  moveTo(position: number, smooth: boolean): void;
  request<R extends PartRoles, K extends keyof R & string>(
    request: ScrollSurfaceRequest<R, K>
  ): ScrollSurfaceRequestOutcome;
}
/**
 * A surface that stays at its end while its content grows. It stops when a person or `moveTo` leads
 * it away, and goes on once it is back at the end.
 */
export interface FollowingScrollViewHandle extends ScrollViewHandle {
  /** Whether the surface is within one pixel of its end. */
  readonly atEnd: ReadHandle<boolean>;
  readonly following: ReadHandle<boolean>;
  /** Goes to the end without an animation and follows it again. */
  toEnd(): void;
  /** Stops without a move, until a person scrolls to the end or `toEnd` is called. */
  pauseFollowing(): void;
}
export type MaterialIntent = 'liquid-glass' | 'adaptive-blur';
export type MaterialBackend = 'self-optical' | 'system-native' | 'browser-compositor';
export type MaterialDecision = 'removed' | 'unavailable' | 'opaque-fallback' | 'eligible';
export type MaterialMotion = 'static' | 'press';
export type MaterialSourceRequest = Ro<
  { kind: 'owned-scene'; slot: string } | { kind: 'in-app-backdrop' } | { kind: 'behind-window' }
>;
export type MaterialCandidate =
  | {
      intent: 'liquid-glass';
      variant?: 'regular' | 'clear' | 'frosted' | 'lens';
      thickness?: 'thin';
      tint?: 'style-fill';
      fade?: Record<'in' | 'out', { response: number; damping: number }>;
      minify?: { x: number; y: number; rest: number };
      labels?: { grow: number };
      deformation?: { kind: 'press'; phase: 'rest' | 'pressed'; contact?: 'pointer' };
    }
  | { intent: 'adaptive-blur'; tone?: 'system' | 'light' | 'dark' };
export type MaterialSample = Stamped<{
  decision: MaterialDecision;
  requestedIntent: Option<MaterialIntent>;
  selectedBackend: Option<MaterialBackend>;
  selectedProfile: Option<string>;
  effectiveMotion: Option<MaterialMotion>;
  diagnostics: readonly string[];
}>;
export type OverlayPlacement = 'top' | 'right' | 'bottom' | 'left';
export type OverlayAlign = 'start' | 'center' | 'end';
export type DismissReason = 'escape' | 'outside.press' | 'focus.outside';
export type PositionSample = Stamped<{
  x: number;
  y: number;
  placement: OverlayPlacement;
  align: OverlayAlign;
  availableWidth: number;
  availableHeight: number;
  anchored: boolean;
}>;
export type FocusScopeOptions = {
  /** Where the focus goes in. A handle counts when the scope becomes active, not later. */
  entry?: InputVal<'first' | 'container' | 'manual'>;
  restore?: 'trigger' | 'previous' | 'none';
  trap?: BoolIn;
  loop?: BoolIn;
  /** What moves the focus in and, with `restore`, back. A pointer shows no focus ring. */
  reason?: InputVal<'programmatic' | 'keyboard' | 'pointer'>;
};
export type FocusScopeActivationOptions = FocusRequestOptions &
  Readonly<{ entry?: 'configured' | 'manual' }>;
export interface OverlayViewHandle {
  afterViewReconciled(callback: () => void): () => void;
  registerAnchorId(id: string | null): void;
  openOverlay(reason?: string): void;
  close(reason?: string): void;
  toggle(reason?: string): void;
  isOpen(): boolean;
}
export interface FocusScopeViewHandle {
  activate(options?: FocusScopeActivationOptions): void;
  deactivate(options?: FocusRequestOptions): void;
  isActive(): boolean;
  configure(options: FocusScopeOptions): void;
  focusFirst(): void;
  focusLast(): void;
  focusNext(): void;
  focusPrev(): void;
  focusSelected(): void;
}
export type ContextMenuInputIntent = Readonly<{
  origin: 'pointer' | 'keyboard' | 'long-press';
  /** A point of the viewport: the press, or the lower left corner of the part for the keyboard. */
  x: number;
  y: number;
}>;
export type ContextMenuInputOptions<R extends PartRoles = PartRoles> = Readonly<{
  anatomy: AnatomyFamily<R>;
  inputRole: keyof R & string;
  disabled?: BoolIn;
  onIntent: ActionHandle<[ContextMenuInputIntent], boolean>;
}>;
export type FocusRovingOptions = {
  navigation?: 'none' | 'tab' | 'arrow' | 'tab+arrow';
  orientation?: 'vertical' | 'horizontal' | 'both' | ReadHandle<'vertical' | 'horizontal' | 'both'>;
  entry?: 'first' | 'selected' | 'active' | 'manual';
  loop?: BoolIn;
  selectOnFocus?: BoolIn;
};
export interface FocusRoving {
  focusFirst(options?: FocusRequestOptions & { defer?: boolean }): void;
  focusLast(options?: FocusRequestOptions & { defer?: boolean }): void;
  focusNext(): void;
  focusPrev(): void;
  focusSelected(): void;
  configure(options: FocusRovingOptions): void;
}
export type HitParticipationMode = 'participating' | 'disabled' | 'passthrough';
type HitInsetLength = Readonly<{ value: number; unit: 'px' | 'rem' }>;
type HitInsetInput = Readonly<{
  top?: HitInsetLength;
  right?: HitInsetLength;
  bottom?: HitInsetLength;
  left?: HitInsetLength;
}>;
type HitMeta = Readonly<Record<string, unknown>>;
export type HitParticipationViewHandle = Readonly<{
  configure(patch: {
    mode?: HitParticipationMode;
    meta?: HitMeta;
    staticHitInset?: HitInsetInput | null;
    debugLabel?: string;
  }): void;
  registerSelfRegion(options?: {
    role?: string;
    mode?: HitParticipationMode;
    meta?: HitMeta;
    staticHitInset?: HitInsetInput | null;
  }): () => void;
}>;
export declare function asFocusScope(options: FocusScopeOptions): FocusScopeViewHandle;

type AvailableLayoutUnit = 'logical' | 'root-text' | 'available' | 'available-minus-root-text';
type AvailableLayoutLengthOptions = { unit: InputVal<AvailableLayoutUnit>; value: NumIn };
export type AvailableLayoutOptions = {
  edge: InputVal<'top' | 'right' | 'bottom' | 'left'>;
  extent: InputVal<'intrinsic' | 'fraction'>;
  fraction?: NumIn;
  minimum?: AvailableLayoutLengthOptions;
  maximum?: AvailableLayoutLengthOptions;
  displacement?: NumIn;
  inset?: { size: NumIn; until: NumIn };
  settle?: { when: BoolIn; response: NumIn; damping: NumIn };
};

export interface ViewDefinition {
  overlay<R extends PartRoles>(options: {
    open: BoolIn;
    portal?: BoolIn;
    boundaryStack?: boolean;
    container?: StrIn;
    modal?: boolean;
    layerRole?: string;
    availableSpace?: boolean;
    availableLayout?: AvailableLayoutOptions;
    family?: AnatomyFamily<R>;
    trigger?: keyof R & string;
    anchor?: keyof R & string;
  }): OverlayViewHandle;
  positioning(options: {
    placement?: InputVal<OverlayPlacement>;
    align?: InputVal<OverlayAlign>;
    strategy?: 'fixed' | 'absolute';
    sideOffset?: NumIn;
    alignOffset?: NumIn;
    avoidCollisions?: BoolIn;
    overAnchor?: BoolIn;
    excludeAnchorTranslation?: BoolIn;
    collisionPadding?: NumIn;
    /** An arrow of the surface, on its edge towards the anchor. `sideOffset` leaves its room. */
    arrowWidth?: NumIn;
    arrowHeight?: NumIn;
    /** The radius of the tip. The way from the edge into the sides has twice of it. */
    arrowRadius?: NumIn;
    /** The least distance from the arrow to the ends of the edge. Without that room there is no arrow. */
    arrowPadding?: NumIn;
    /** With `y`, a point of the viewport that takes the place of the anchor. */
    x?: NumIn;
    y?: NumIn;
    /** With `x` and `y`: whether that point is the anchor (the default) or the part of the overlay. */
    atPoint?: BoolIn;
    /** With `x` and `y`, the size of an anchor whose top left corner is that point. */
    anchorWidth?: NumIn;
    anchorHeight?: NumIn;
    onSample?: Handler<PositionSample>;
    targetAlignment?: Handler<TargetAlignmentStatus>;
  }): void;
  boundary(
    options:
      | {
          onFocusOutside: ActionHandle<[], void>;
          onDismiss?: never;
          closeOnEscape?: never;
          closeOnOutsidePress?: never;
          closeOnFocusOutside?: never;
        }
      | {
          onFocusOutside?: never;
          closeOnEscape?: BoolIn;
          closeOnOutsidePress?: BoolIn;
          closeOnFocusOutside?: BoolIn;
          onDismiss: Handler<DismissReason>;
        }
  ): void;
  focusScope(options: FocusScopeOptions): FocusScopeViewHandle;
  contextMenuInput<R extends PartRoles>(options: ContextMenuInputOptions<R>): void;
  focusRoving(options?: FocusRovingOptions): FocusRoving;
  focusEntry(options?: {
    strategy?: 'self' | 'descendant-first';
    fallback?: 'self' | 'none';
    disabled?: BoolIn;
  }): void;
  geometry(options: {
    revision: NumIn;
    request?: NumIn;
    mode?: 'exact' | 'at-least';
    onSample?: Handler<GeometrySample>;
  }): void;
  axis<R extends PartRoles = PartRoles>(options: {
    /** One axis may follow a handle; a new value cancels the current gesture. */
    mode: InputVal<'horizontal' | 'vertical'> | 'both';
    disabled?: BoolIn;
    readOnly?: BoolIn;
    reverse?: BoolIn;
    direction?: InputVal<'ltr' | 'rtl'>;
    activation?: 'immediate' | 'directional';
    contactBasis?: InputVal<'preserve-start' | 'cancel-on-extent-change'>;
    family?: AnatomyFamily<R>;
    inputRole?: keyof R & string;
    geometryRole?: keyof R & string;
    travelRole?: keyof R & string;
    /** The parts that a contact can begin on. `originIndex` of a sample names the part. */
    originRole?: keyof R & string;
    /**
     * The parts whose sizes together are the whole way of a movement: `deltaX` and `totalX` are
     * shares of their sum. Without it they are shares of the measured part. One axis only.
     */
    deltaBasisRole?: keyof R & string;
    epoch?: NumIn;
    onSample: Handler<AxisSample>;
  }): void;
  scroll<R extends PartRoles, T>(options: DualAxisScrollOptions<R, T>): ScrollSurfaceFacts;
  scroll(options: {
    mode: 'horizontal' | 'vertical';
    follow: 'end';
    projection?: ScrollProjectionPreference;
    preserveAnchor?: BoolIn;
  }): FollowingScrollViewHandle;
  scroll(options: {
    mode: InputVal<'horizontal' | 'vertical'>;
    projection?: ScrollProjectionPreference;
    preserveAnchor?: BoolIn;
  }): ScrollViewHandle;
  window(options: {
    keys: ReadHandle<readonly string[]>;
    itemExtent: NumIn;
    overscan?: NumIn;
    limit?: NumIn;
    onSample?: Handler<WindowSample>;
  }): void;
  presence(
    options: {
      present: BoolIn;
      /** Retain logical overlay children while the closed view is hidden. */
      content?: 'retain';
      mode?: 'immediate' | 'transition';
      duration?: NumIn;
      until?: 'motion';
      interrupt?: InputVal<PresenceInterrupt>;
      onSample?: Handler<PresenceSample>;
    } & Partial<PresencePath>
  ): PresenceViewHandle;
  material(options: {
    source: MaterialSourceRequest;
    content?: 'follows-glass';
    onSample?: Handler<MaterialSample>;
  }): void;
  hitParticipation(options: {
    mode: InputVal<HitParticipationMode>;
    role?: string;
    meta?: HitMeta;
    staticHitInset?: HitInsetInput | null;
    debugLabel?: string;
  }): HitParticipationViewHandle;
  motion(
    options: {
      response: NumIn;
      damping: NumIn;
      pull?: NumIn;
      light?: NumIn;
      opacity?: NumIn;
      stretch?: NumIn;
      hoverLight?: NumIn;
      fromAnchor?: NumIn;
      offsetX?: NumIn;
      offsetY?: NumIn;
      slideX?: NumIn;
      slideY?: NumIn;
      followX?: NumIn;
      followY?: NumIn;
      sizeDelay?: NumIn;
      blur?: NumIn;
      fold?: NumIn;
      placeResponse?: NumIn;
      placeDamping?: NumIn;
      laidOut?: NumIn;
    } & (
      | { scale: NumIn; grow?: undefined; growAcross?: undefined }
      /** `growAcross` is for the shorter side, which else grows in proportion. It also works beside a `grow` of 0. */
      | { grow: NumIn; growAcross?: NumIn; scale?: undefined }
    )
  ): void;
}

export interface NativeDefinition {
  link(options: {
    href: StrIn;
    target: StrIn;
    rel: StrIn;
    disabled: BoolIn;
    onNavigate: ActionHandle<
      [{ href: string; target: string; rel: string; modified: boolean }],
      void
    >;
  }): void;
  textControl(options: {
    lineMode: 'single' | 'multiline';
    value?: PropHandle<Presence<string>> | ReadHandle<string>;
    defaultValue?: StrIn;
    disabled?: BoolIn;
    readOnly?: BoolIn;
    placeholder?: StrIn;
    required?: BoolIn;
    autoComplete?: StrIn;
    minLength?: NumIn;
    maxLength?: NumIn;
    name?: StrIn;
    inputMode?: InputVal<
      'none' | 'text' | 'tel' | 'url' | 'email' | 'numeric' | 'decimal' | 'search' | ''
    >;
    enterKeyHint?: InputVal<'enter' | 'done' | 'go' | 'next' | 'previous' | 'search' | 'send' | ''>;
    rows?: NumIn;
    cols?: NumIn;
    wrap?: InputVal<'soft' | 'hard'>;
    onEdit?: Handler<TextEditFacts>;
  }): Ro<{ resetValue: Identity<'text-reset'>; setSelection: Identity<'text-select'> }>;
  imageView(options: {
    src: StrIn;
    alt?: StrIn;
    decorative?: BoolIn;
    fit?: InputVal<'contain' | 'cover' | 'fill'>;
    onStatus?: Handler<ImageStatus>;
  }): void;
  filePicker(options: {
    accept?: StrIn;
    multiple?: BoolIn;
    disabled?: BoolIn;
    onSelection?: Handler<FileSelectionFacts>;
  }): Ro<{ reset: Identity<'file-reset'> }>;
}

export type FocusRequestOptions = {
  reason?: 'programmatic' | 'keyboard' | 'pointer';
  preventScroll?: boolean;
};
export interface Focusable {
  readonly focused: TypedHandle<'focus-fact', boolean>;
  readonly focusVisible: TypedHandle<'focus-fact', boolean>;
  readonly focusSelf: Identity<'focus-command'>;
  readonly blurSelf: Identity<'blur-command'>;
  configure(options: {
    disabled: BoolIn;
    participates?: BoolIn;
    /** A focus scope that enters at its first control enters here instead. */
    scopeEntry?: boolean;
  }): void;
  roving(options: { selected?: BoolIn; active?: BoolIn }): void;
}
export declare function asFocusable(): Focusable;
export type AccessibleAutocompleteValue = 'none' | 'inline' | 'list' | 'both';
export type AccessibleCheckedValue = 'true' | 'false' | 'mixed';
export type AccessibleHasPopupValue =
  | 'false'
  | 'true'
  | 'menu'
  | 'listbox'
  | 'tree'
  | 'grid'
  | 'dialog';
export type AccessibleLiveValue = 'off' | 'polite' | 'assertive';
export type AccessibleOrientationValue = 'horizontal' | 'vertical';
export type AccessibleRole =
  | 'alert'
  | 'alertdialog'
  | 'application'
  | 'article'
  | 'banner'
  | 'blockquote'
  | 'button'
  | 'caption'
  | 'cell'
  | 'checkbox'
  | 'code'
  | 'columnheader'
  | 'combobox'
  | 'complementary'
  | 'contentinfo'
  | 'definition'
  | 'deletion'
  | 'dialog'
  | 'directory'
  | 'document'
  | 'emphasis'
  | 'feed'
  | 'figure'
  | 'form'
  | 'generic'
  | 'grid'
  | 'gridcell'
  | 'group'
  | 'heading'
  | 'img'
  | 'insertion'
  | 'link'
  | 'list'
  | 'listbox'
  | 'listitem'
  | 'log'
  | 'main'
  | 'mark'
  | 'marquee'
  | 'math'
  | 'menu'
  | 'menubar'
  | 'menuitem'
  | 'menuitemcheckbox'
  | 'menuitemradio'
  | 'meter'
  | 'navigation'
  | 'none'
  | 'note'
  | 'option'
  | 'paragraph'
  | 'presentation'
  | 'progressbar'
  | 'radio'
  | 'radiogroup'
  | 'region'
  | 'row'
  | 'rowgroup'
  | 'rowheader'
  | 'scrollbar'
  | 'search'
  | 'searchbox'
  | 'separator'
  | 'slider'
  | 'spinbutton'
  | 'status'
  | 'strong'
  | 'subscript'
  | 'superscript'
  | 'switch'
  | 'tab'
  | 'table'
  | 'tablist'
  | 'tabpanel'
  | 'term'
  | 'textbox'
  | 'time'
  | 'timer'
  | 'toolbar'
  | 'tooltip'
  | 'tree'
  | 'treegrid'
  | 'treeitem';
export type AccessibleRoleValue = AccessibleRole | '';
export type AccessibleStateValues = Ro<{
  pressed: boolean;
  disabled: boolean;
  checked: boolean | AccessibleCheckedValue;
  readOnly: boolean;
  required: boolean;
  expanded: boolean;
  hasPopup: boolean | AccessibleHasPopupValue;
  selected: boolean;
  current: 'false' | 'true' | 'page' | 'step' | 'location' | 'date' | 'time';
  hidden: boolean;
  invalid: boolean;
  modal: boolean;
  busy: boolean;
  live: AccessibleLiveValue;
  atomic: boolean;
  autocomplete: AccessibleAutocompleteValue;
  multiSelectable: boolean;
  orientation: AccessibleOrientationValue;
  valueMin: number;
  valueMax: number;
  valueNow: number;
  valueText: string;
  rowCount: number;
  columnCount: number;
  rowIndex: number;
  columnIndex: number;
  rowSpan: number;
  columnSpan: number;
  level: number;
  posInSet: number;
  setSize: number;
}>;
export type AccessibleStateKey = keyof AccessibleStateValues;
type AccessibleStateHandle<K extends AccessibleStateKey> = K extends 'checked'
  ? ReadHandle<boolean> | ReadHandle<AccessibleCheckedValue>
  : K extends 'hasPopup'
    ? ReadHandle<boolean> | ReadHandle<AccessibleHasPopupValue>
    : K extends 'orientation' | 'current'
      ? ReadHandle<AccessibleStateValues[K] | ''>
      : K extends 'expanded'
        ? ReadHandle<boolean> | ReadHandle<'true' | 'false' | ''>
        : ReadHandle<AccessibleStateValues[K]>;
export interface Accessible {
  id(value: StrIn): void;
  role(role: AccessibleRole | ReadHandle<AccessibleRoleValue>): void;
  nameFromContent(): void;
  name(name: StrIn): void;
  part<R extends PartRoles>(family: AnatomyFamily<R>, declaration: { key: StrIn }): void;
  state<K extends AccessibleStateKey>(
    key: K,
    value: AccessibleStateHandle<K>,
    options?: K extends
      | 'valueMin'
      | 'valueMax'
      | 'valueNow'
      | 'valueText'
      | 'orientation'
      | 'multiSelectable'
      ? { when: ReadHandle<boolean> }
      : never
  ): void;
  relation<R extends PartRoles>(
    key: string,
    spec: {
      target:
        | StrIn
        | {
            kind: 'part';
            family: AnatomyFamily<R>;
            role: StrIn;
            key: StrIn;
          }
        | {
            kind: 'partGroup';
            family: AnatomyFamily<R>;
            role: string;
            keys: ReadHandle<readonly string[]>;
            /** Append this source's own semantic reference after a fully resolved label group. */
            includeSelf?: true;
          };
      mode?: 'replace' | 'append';
    }
  ): void;
  tree(options: { hidden: BoolIn }): void;
  action(
    key: 'activate',
    action: ActionHandle<[], void>,
    route?: { readonly event: 'press.commit' }
  ): void;
}
export declare function asAccessible(): Accessible;
export declare function asTrigger(): void;
type LabelPair<R extends PartRoles> = {
  family: AnatomyFamily<R>;
  labelRole: keyof R & string;
  targetRole: keyof R & string;
};
export interface ControlLabel {
  label<R extends PartRoles>(
    options: { naming: BoolIn; activation: BoolIn },
    pair?: LabelPair<R>
  ): void;
  target<R extends PartRoles>(action: ActionHandle<[], void>, pair?: LabelPair<R>): void;
}
export declare function asControlLabel(): ControlLabel;
declare const moduleDeclarationTokenBrand: unique symbol;
type HookModuleDeclaration = Ro<{
  id: string;
  token: Ro<{ id: string; __type?: unknown; [moduleDeclarationTokenBrand]: true }>;
  config: Ro<unknown>;
}>;
export interface AsHook<R> extends Identity<'as-hook'> {
  (): R;
  readonly kind: 'asHook';
  readonly definition: Ro<{ name: string }>;
  /** Declaration metadata forwarded by a prototype that installs this hook. */
  readonly modules?: readonly HookModuleDeclaration[];
}
interface CapturedAsHookHandle {
  readonly stateHandles?: Ro<Record<string, unknown>>;
  readonly getState?: (name: string) => unknown;
  readonly getMethod?: (name: string) => unknown;
  readonly getAsHookHandle?: (name: string) => CapturedAsHookHandle | undefined;
  readonly [key: string]: unknown;
}
export declare function defineAsHook<R>(decl: {
  name: string;
  setup: (def: Definition) => R;
  render?: (renderer: Renderer, setupResult: R) => TemplateNode | null;
  projectHandle?: (
    captured: CapturedAsHookHandle,
    setupResult: R,
    setPropDefaults: (defaults: Record<string, string | number | boolean>) => void
  ) => R;
}): AsHook<R>;

export interface ExposeDefinition {
  query<T>(name: string, compute: (read: ReadContext) => T): void;
  method<A extends readonly unknown[], R>(
    name: string,
    command: ActionHandle<A, R>,
    options?: { disposed?: R }
  ): void;
  method(
    name: string,
    command: Identity<
      'focus-command' | 'blur-command' | 'file-reset' | 'text-reset' | 'text-select'
    >
  ): void;
  state<V>(name: string, handle: ReadHandle<V>): void;
  /** The legacy Runtime projects a synchronous request and reports subscriber errors to its caller. */
  action<Args extends readonly unknown[], Out>(
    name: string,
    action: ActionHandle<Args, Out>,
    options?: { legacyRequest?: true; disposed?: Out }
  ): void;
  value<T>(name: string, value: T): void;
  event<P>(name: string, options?: { legacyCopy: true }): EventHandle<P>;
  controlled<V>(
    prop: PropHandle<Presence<V>>,
    request: EventHandle<V>,
    local?: StateHandle<V>
  ): void;
}

export type PointerFacts = Ro<{
  pointerType: 'mouse' | 'touch' | 'pen' | 'unknown';
  pointerButtons: 'none' | 'active' | 'unknown';
}>;
export type KeyFacts = Ro<{
  key: string;
  code: string;
  repeat: boolean;
  altKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
}>;
export type PressCommitFacts = Ro<{
  key: string;
  altKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
}>;
type PointerInput = `pointer.${'down' | 'move' | 'up' | 'cancel' | 'enter' | 'leave'}`;
type KeyInput = 'key.down' | 'key.up';
type PressInput = `press.${'start' | 'end' | 'cancel' | 'commit'}`;
type InputEvent = PointerInput | KeyInput | PressInput;
type FactArgs<E extends InputEvent> = E extends PointerInput
  ? [facts: PointerFacts]
  : E extends KeyInput
    ? [facts: KeyFacts]
    : E extends 'press.commit'
      ? [facts: PressCommitFacts]
      : [];

export interface InputReadContext {
  get<V>(handle: StateHandle<V> | TypedHandle<'focus-fact' | 'preference-fact', V>): ReadValue<V>;
}
export interface InputResponse<E extends InputEvent> {
  preventDefault: (read: InputReadContext, ...args: FactArgs<E>) => boolean;
}
export interface EventDefinition {
  on<E extends InputEvent, Args extends [] | FactArgs<E>>(
    event: E,
    action: ActionHandle<Args, void>,
    response?: InputResponse<E>
  ): void;
  on<const E extends string, Args extends readonly unknown[], Out>(
    event: E,
    action: E extends InputEvent ? never : ActionHandle<Args, Out>
  ): void;
  onGlobal<E extends PointerInput | KeyInput, Args extends [] | FactArgs<E>>(
    event: E,
    action: ActionHandle<Args, void>,
    response?: InputResponse<E>
  ): void;
}
export interface LifecycleDefinition {
  onMounted(action: ActionHandle<[], void>): void;
  onUpdated(action: ActionHandle<[], void>): void;
  onUnmounted(action: ActionHandle<[], void>): void;
  onBeforeDispose(action: ActionHandle<[], void>): void;
  onCreated<Args extends readonly unknown[], Out>(
    action: ActionHandle<Args, Out> & ([] extends Args ? unknown : never)
  ): void;
}
export interface ContextDefinition {
  provide<V>(
    key: ContextKey<V>,
    provider: (read: ReadContext) => V,
    options?: { selfRead?: boolean }
  ): void;
  consume<V>(key: ContextKey<V>, options?: { synchronous: boolean }): ConsumedContext<V>;
  consumeOptional<V>(key: ContextKey<V>): ConsumedContext<Option<V>>;
}
export interface MetaDefinition {
  preference<K extends PreferenceKey>(key: K): PreferenceHandle<K>;
}

export interface OwnedDecorationTarget extends Identity<'decoration'> {}
export interface Definition {
  callbacks<Args extends readonly unknown[]>(name: string): CallbackList<Args>;
  declareDecoration(): OwnedDecorationTarget;
  view: ViewDefinition;
  native: NativeDefinition;
  anatomy: AnatomyDefinition;
  props: PropsDefinition;
  state: StateDefinition;
  expose: ExposeDefinition;
  event: EventDefinition;
  lifecycle: LifecycleDefinition;
  context: ContextDefinition;
  meta: MetaDefinition;
  rule(
    rule:
      | {
          when: StateHandle<boolean> | ((read: ReadContext) => boolean);
          style: StyleTokens;
          target?: OwnedDecorationTarget;
        }
      | { when: (read: ReadContext) => boolean; material: MaterialCandidate; target?: never }
  ): void;
  observe(
    watched: WatchedHandle | readonly [WatchedHandle, ...WatchedHandle[]],
    action: ActionHandle<[], void>
  ): void;
  derive<V>(name: string, compute: (read: ReadContext) => V): DerivedHandle<V>;
  action<Args extends readonly unknown[], Out>(
    name: string,
    execute: (run: ActionContext, ...args: Args) => Out
  ): ActionHandle<Args, Out>;
  task<Args extends readonly unknown[], Out>(
    name: string,
    options: { policy: 'latest' | 'parallel' | 'serial'; lifetime?: 'view' | 'instance' },
    execute: (task: TaskContext, ...args: Args) => Promise<Out>
  ): TaskHandle<Args, Out>;
}

export interface Prototype<Props = unknown, Exposes = unknown> extends Identity<'prototype'> {
  readonly name: string;
  // 公开入口可投影为 Core 的原型类型，作者代码不能直接调用宿主 setup。
  readonly setup: unknown;
}
export interface TemplateNode extends Identity<'template-node'> {}
export interface SvgNode extends TemplateNode {
  readonly svgNode: unique symbol;
}
type SvgChildren = SvgNode | readonly SvgChildren[];
type SvgScalar = string | number;
type SvgPaint = {
  fill?: SvgScalar;
  stroke?: SvgScalar;
  strokeWidth?: SvgScalar;
  strokeLinecap?: SvgScalar;
  strokeLinejoin?: SvgScalar;
  fillRule?: SvgScalar;
  clipRule?: SvgScalar;
  opacity?: SvgScalar;
  transform?: string;
};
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
type TemplateChildInput = TemplateNode | string | null | readonly TemplateChildInput[];
export interface Renderer extends ReadContext {
  decoration(target: OwnedDecorationTarget): TemplateNode;
  nativeControl(): TemplateNode;
  svg: SvgFactories;
  slot(): TemplateNode;
  el(
    tag: string,
    options?: { tabIndex?: number; style?: StyleTokens; disabled?: boolean },
    children?: readonly TemplateChildInput[]
  ): TemplateNode;
  child<const P extends object & { [K in keyof P]: PropValues[PartScalar] | readonly string[] }>(
    proto: Prototype,
    options: { key: string | number; props: P & DataRecord<P> }
  ): TemplateNode;
}
export declare function definePrototype(decl: {
  name: string;
  setup: (def: Definition) => (render: Renderer) => TemplateNode | null;
}): Prototype;
