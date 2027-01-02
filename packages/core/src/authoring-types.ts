import type { AxisContactFacts } from './axis-input';
import type {
  AvailableLayoutEdge,
  AvailableLayoutExtent,
  AvailableLayoutUnit,
  TargetAlignmentConstraints,
  TargetAlignmentStatus,
} from './positioning';
import type {
  ContextKey as HostKey,
  EmptyBehavior,
  JsonObject,
  PropsBaseType,
} from '@proto.ui/types';
import type { A11yRelationKey } from './a11y';
import type { AnatomyFamily as CoreAnatomyFamily } from './anatomy';
import type {
  AuthoringAccessibleRole,
  AuthoringAccessibleRoleValue,
  AuthoringHitParticipationMode,
  AuthoringPreferenceKey,
} from './authoring-contract';
import type {
  NumberConstraints,
  NumberListConstraints,
  NumberListSortOrder,
} from './authoring-constraints';
import type { TaskContext, TaskHandle } from './authoring-task.ts';
import type {
  MaterialCandidate,
  MaterialIntent,
  MaterialSlot,
  MaterialSourceRequest,
} from './material';
import type { Prototype, PrototypeModuleDeclaration, RenderFn } from './prototype';
import type {
  CompletionRequest,
  PresentationEasing,
  PresentationOutcome,
  PresentationOwnerFrame,
  PresentationOwnerRef,
  PresentationReceipt,
  PresenceEndpoint,
  PresencePresentationDeclaration,
  Translation,
} from './presence-presentation';
import type {
  ScrollAxis,
  ScrollProjectionPreference,
  ScrollSurfaceRequest,
  ScrollSurfaceRequestOutcome,
} from './scroll';
import type { BorrowedStateHandle, ObservedStateHandle } from './state';
import type { ScrollSurfaceHandle } from './scroll';
import type { OwnedDecorationTarget, StyleHandle } from './spec/feedback/style';
import type {
  SvgFactories,
  SvgTemplateNode,
  TemplateNode as CoreTemplateNode,
} from './spec/template';

declare const identity: unique symbol;
declare const value: unique symbol;
declare const signature: unique symbol;

export type Handle<K extends string> = { readonly [identity]: K };
export type TypedHandle<K extends string, V> = Handle<K> & { readonly [value]: V };
export type Invariant<T> = (item: T) => T;
export type ReadValue<T> = T extends Handle<string> | ((...args: never[]) => unknown)
  ? T
  : T extends object
    ? { readonly [K in keyof T]: ReadValue<T[K]> }
    : T;

export type Presence<T> = Readonly<{ kind: 'present'; value: T } | { kind: 'omitted' }>;
export type Option<T> = Readonly<{ kind: 'some'; value: ReadValue<T> } | { kind: 'none' }>;
export type StyleTokens = StyleHandle;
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
export type DateFormatOptions = Readonly<{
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
export type NumberFormatOptions = Readonly<{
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
export interface CallbackList<Args extends readonly unknown[]> {
  subscribe(callback: (run: ActionContext, ...args: Args) => void): boolean;
  dispatch(run: ActionContext, ...args: Args): void;
}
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

export type PreferenceKey = AuthoringPreferenceKey;
type MotionPref = 'no-preference' | 'reduce' | 'unknown';
export type PreferenceValues = Readonly<{
  'preference.reducedMotion': MotionPref;
  'preference.reducedTransparency': MotionPref;
  'preference.contrast': 'no-preference' | 'less' | 'more' | 'custom' | 'unknown';
  'preference.forcedColors': 'none' | 'active' | 'unknown';
  'preference.colorScheme': 'light' | 'dark' | 'unknown';
  /** Whether this host can blur what is behind a surface. */
  'styleSupport.backdropBlur4px': 'supported' | 'unsupported' | 'unknown';
  /** Which drawing of a control fits: for a finger (`coarse`) or for a pointer (`fine`). */
  'preference.controlProfile': 'coarse' | 'fine' | 'unknown';
  /** Layout width tier used by responsive style rules: `wide` is at least 768 CSS px. */
  'preference.viewport': 'compact' | 'wide' | 'unknown';
}>;
export interface PreferenceHandle<K extends PreferenceKey = PreferenceKey> extends TypedHandle<
  'preference-fact',
  PreferenceValues[K]
> {}

export type ReadHandle<T> = TypedHandle<
  'prop' | 'state' | 'context' | 'derived' | 'focus-fact' | 'preference-fact',
  T
>;
export type WatchedHandle = TypedHandle<
  'prop' | 'state' | 'context' | 'derived' | 'focus-fact' | 'preference-fact',
  unknown
>;

export type PropHandle<T> = TypedHandle<'prop', T>;
export type DerivedHandle<T> = TypedHandle<'derived', T>;
export type ConsumedContext<T> = TypedHandle<'context', T>;
export type StateHandle<T> = TypedHandle<'state', T> & { readonly [signature]: Invariant<T> };

export type ContextKey<T> = HostKey<JsonObject> & TypedHandle<'context-key', Invariant<T>>;

export type Operation<K extends string, A extends readonly unknown[], R> = TypedHandle<K, R> & {
  readonly [signature]: Invariant<A>;
};
export type ActionHandle<A extends readonly unknown[], R> = Operation<'action', A, R>;
export type EventHandle<T> = TypedHandle<'event', Invariant<T>>;

type Scalar = { string: string; number: number; boolean: boolean };
export type PartScalar = keyof Scalar;
/** What a part shows another part: a scalar, or as `data` any value of a form. */
export type PartState = PartScalar | 'data';
type StateValue = Scalar & { data: PlainValue };
export type PartRequestResult<T extends Scalar[PartScalar]> = Readonly<
  { kind: 'ok'; value: T } | { kind: 'invalid' } | { kind: 'cancelled' }
>;
export type PartRequest = { params: readonly PartScalar[]; result: PartScalar };
export type PartRole = {
  requests?: Record<string, PartRequest>;
  states?: Record<string, PartState>;
  actions?: Record<string, readonly PartScalar[]>;
  focusSelf?: true;
};
export type PartRoles = Record<string, PartRole> & { root: PartRole };
export type AnatomyCardinality = Readonly<{ min: number; max: number | '*' }>;
export type AnatomyRelation = Readonly<{ kind: 'contains'; parent: string; child: string }>;
/** The roles that draw the scrollbars of the family's surface, and the text state with their way. */
export type AnatomyScrollbars<Role extends string = string> = Readonly<{
  scrollbar: Role;
  thumb: Role;
  orientation: string;
}>;
export type AnatomyFamilySpec<R extends PartRoles> = Readonly<{
  roles: R;
  cardinality?: Partial<Record<keyof R & string, Partial<AnatomyCardinality>>>;
  relations?: readonly AnatomyRelation[];
  scrollbars?: AnatomyScrollbars<keyof R & string>;
  profiles?: CoreAnatomyFamily['decl']['profiles'];
}>;
type RoleStates<R extends PartRole> = R['states'] & {};
type RoleRequests<R extends PartRole> = R['requests'] & {};
type RoleActions<R extends PartRole> = R['actions'] & {};
type RoleStateKeysOf<R extends PartRole, S extends PartState> = {
  [K in keyof RoleStates<R> & string]: RoleStates<R>[K] extends S ? K : never;
}[keyof RoleStates<R> & string];
type PartArgs<A extends readonly PartScalar[]> = { -readonly [I in keyof A]: Scalar[A[I]] };

export type AnatomyFamily<R extends PartRoles = PartRoles> = CoreAnatomyFamily &
  TypedHandle<'anatomy-family', Invariant<R>>;

export type TableCoordinates = Readonly<{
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
  get<K extends keyof RoleStates<R> & string>(name: K): StateValue[RoleStates<R>[K]];
  /** Bridge to a legacy exposed handle. Prefer typed role states, actions and requests. */
  getExpose<T = unknown>(name: string): T | undefined;
  request<K extends keyof RoleRequests<R> & string>(
    name: K,
    onResult: ActionHandle<[PartRequestResult<Scalar[RoleRequests<R>[K]['result']]>], void>,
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
    value: StateValue[RoleStates<R>[K]]
  ): OrderedParts<R>;
  whereIn<K extends RoleStateKeysOf<R, 'string'>>(
    state: K,
    values: readonly StateValue[RoleStates<R>[K]][]
  ): OrderedParts<R>;
  values<K extends RoleStateKeysOf<R, 'string'>>(state: K): readonly string[];
  /** The texts of one state as keys for the values of another. A later part wins a shared key. */
  record<K extends RoleStateKeysOf<R, 'string'>, V extends RoleStateKeysOf<R, 'data'>>(
    key: K,
    value: V
  ): PlainRecord;
  indexOfState<K extends keyof RoleStates<R> & string>(
    state: K,
    value: StateValue[RoleStates<R>[K]]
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

export type { NumberConstraints, NumberListConstraints, NumberListSortOrder };

type AuthoringFieldOptions = { empty?: EmptyBehavior };

export type Field =
  | ({
      type: 'object';
      fields?: RecordSchema;
      optional: true;
      controlMode?: 'dynamic' | 'fixed-instance';
    } & AuthoringFieldOptions)
  | ({
      type: 'string-list';
      default?: readonly string[];
      optional?: false;
      controlMode?: never;
    } & AuthoringFieldOptions)
  | ({
      type: 'string-list';
      optional: true;
      controlMode?: 'fixed-instance' | 'dynamic';
      default?: never;
    } & AuthoringFieldOptions)
  | ({
      type: 'number-list';
      default?: readonly number[];
      optional?: false;
      controlMode?: never;
      constraints?: NumberListConstraints;
    } & AuthoringFieldOptions)
  | ({
      type: 'number-list';
      optional: true;
      controlMode?: 'fixed-instance' | 'dynamic';
      default?: never;
      constraints?: NumberListConstraints;
    } & AuthoringFieldOptions)
  | ({
      type: 'enum';
      options: readonly [string, ...string[]];
      default?: string;
      optional?: false;
      controlMode?: never;
    } & AuthoringFieldOptions)
  | ({
      type: 'enum';
      options: readonly [string, ...string[]];
      optional: true;
      controlMode?: 'fixed-instance' | 'dynamic';
      default?: never;
    } & AuthoringFieldOptions)
  | ({
      type: 'number';
      default?: number;
      optional?: false;
      controlMode?: never;
      constraints?: NumberConstraints;
    } & AuthoringFieldOptions)
  | ({
      type: 'number';
      optional: true;
      controlMode?: 'fixed-instance' | 'dynamic';
      default?: never;
      constraints?: NumberConstraints;
    } & AuthoringFieldOptions)
  | ({
      [K in Exclude<PartScalar, 'number'>]:
        | { type: K; default?: Scalar[K]; optional?: false; controlMode?: never }
        | { type: K; optional: true; controlMode?: 'fixed-instance' | 'dynamic'; default?: never };
    }[Exclude<PartScalar, 'number'>] &
      AuthoringFieldOptions);

type RecordField = { type: PartScalar | 'string-list' | 'number-list'; optional?: boolean };
type RecordSchema = Readonly<Record<string, RecordField>>;
type RecordValue<F extends RecordField> = F['type'] extends PartScalar
  ? Scalar[F['type']]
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

type AuthoringPropField =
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
      [K in Exclude<PartScalar, 'number'>]:
        | { type: K; default?: Scalar[K]; optional?: false; controlMode?: never; empty?: never }
        | {
            type: K;
            default: Scalar[K];
            optional?: false;
            controlMode?: never;
            empty: 'fallback';
          }
        | ({ type: K } & OptionalPropPolicy);
    }[Exclude<PartScalar, 'number'>]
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

type NullableFieldValue<T, F extends Field> = F extends { empty: 'accept' }
  ? T | null
  : F extends { empty: 'fallback'; optional?: false }
    ? F extends { type: 'boolean'; default: boolean }
      ? T
      : F extends { type: 'string'; default: string }
        ? T
        : F extends { type: 'number'; default: number }
          ? T
          : F extends { type: 'number-list'; default: readonly number[] }
            ? T
            : F extends { type: 'string-list'; default: readonly string[] }
              ? T
              : F extends {
                    type: 'enum';
                    options: readonly (infer V extends string)[];
                    default: infer D;
                  }
                ? D extends V
                  ? T
                  : T | null
                : T | null
    : T;

type Input<F extends Field> = F extends { type: 'object' }
  ? Presence<NullableFieldValue<RecordInput<F>, F>>
  : F extends { type: 'string-list'; optional: true }
    ? Presence<NullableFieldValue<readonly string[], F>>
    : F extends { type: 'string-list' }
      ? NullableFieldValue<readonly string[], F>
      : F extends { type: 'number-list'; optional: true }
        ? Presence<NullableFieldValue<readonly number[], F>>
        : F extends { type: 'number-list' }
          ? NullableFieldValue<readonly number[], F>
          : F extends { type: 'enum'; options: readonly (infer V extends string)[] }
            ? F extends { optional: true }
              ? Presence<NullableFieldValue<V, F>>
              : NullableFieldValue<V, F>
            : F extends { type: PartScalar; optional: true }
              ? Presence<NullableFieldValue<Scalar[F['type']], F>>
              : F extends { type: PartScalar }
                ? NullableFieldValue<Scalar[F['type']], F>
                : never;

type DataRecord<T extends object> = T extends readonly unknown[] | ((...args: never[]) => unknown)
  ? never
  : T;

export type Props<S> = {
  readonly [K in keyof S]: S[K] extends Field ? PropHandle<Input<S[K]>> : never;
};

export interface PropsDefinition {
  define<const X extends object & { [F in keyof X]: AuthoringPropField }>(
    spec: X & DataRecord<X>
  ): Props<X>;
}

export interface ReadContext {
  get<V extends Scalar[PartScalar] | readonly number[] | readonly string[]>(
    handle: PropHandle<Presence<V>>
  ): Presence<V>;
  get<T>(handle: ReadHandle<T>): ReadValue<T>;
}

export interface StateDefinition {
  define<T>(
    name: string,
    options: {
      initialize(read: ReadContext): T;
      constraints?: [T] extends [number]
        ? NumberConstraints
        : [T] extends [readonly number[]]
          ? NumberListConstraints
          : never;
    }
  ): StateHandle<T>;
}

export type { TargetAlignmentConstraints, TargetAlignmentStatus };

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
  set<T>(state: StateHandle<T>, next: T): void;
  emit<T>(event: EventHandle<T>, payload: T): void;
  focusSelf(options?: FocusRequestOptions): void;
  start<A extends readonly unknown[], R>(task: TaskHandle<A, R>, ...args: A): void;
  cancel<A extends readonly unknown[], R>(task: TaskHandle<A, R>): void;
}

type InputVal<T> = T | ReadHandle<T>;
type BoolIn = InputVal<boolean>;
type NumIn = InputVal<number>;
type StrIn = InputVal<string>;
type Handler<T> = ActionHandle<[T], void>;
type Stamped<T> = ViewStamp & Readonly<T>;

export type TextSelectionFacts = Readonly<{
  start: number;
  end: number;
  direction: 'forward' | 'backward' | 'none';
}>;
export type TextEditFacts = Readonly<{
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
export type FileSelectionFacts = Readonly<{
  count: number;
  names: readonly string[];
  totalBytes: number;
}>;
export type ImageStatus = 'idle' | 'loading' | 'loaded' | 'error';
export type ViewStamp = Readonly<{ generation: number; revision: number }>;
export type GeometrySample = Stamped<{
  requested: number;
  status: 'acknowledged' | 'superseded' | 'host-unavailable';
  measurable: boolean;
  width: number;
  height: number;
}>;
export type AxisSample = Stamped<
  {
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
  } & AxisContactFacts
>;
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
export interface DualAxisScrollOptions<R extends PartRoles, T> {
  mode: 'both';
  projection?: ScrollProjectionPreference;
  chrome?: {
    scope: ContextKey<T>;
    anatomy: AnatomyFamily<R>;
  };
}
export type AuthoringScroll = {
  getSurface<P extends PropsBaseType = PropsBaseType>(): ScrollSurfaceHandle<P>;
  declare(
    options: any,
    fact: <V>(state: ObservedStateHandle<V, PropsBaseType>) => ReadHandle<V>,
    scrollbarsOf: (family: object, scope: object) => AnatomyScrollbars | undefined
  ): ScrollSurfaceFacts;
  /** What a surface with one axis follows at run time. */
  follow(axis: ScrollAxis, preserveAnchor: boolean): void;
  moveTo(axis: ScrollAxis, position: number, smooth: boolean): void;
  toEnd(): void;
  pauseFollowing(): void;
};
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

export interface PresenceOwnerHandle {
  readonly ref: PresentationOwnerRef;
  onCompletionRequest(callback: (request: CompletionRequest) => void): void;
  publish(frame: Omit<PresentationOwnerFrame, 'owner'>): void;
  settle(outcome: PresentationOutcome): void;
  isCurrent(receipt: PresentationReceipt): boolean;
}

/** One end of the path. `cases` holds a translation for each value of `source`. */
export type PresencePathEnd = Omit<PresenceEndpoint, 'translate'> & {
  readonly translate?:
    | Translation
    | Readonly<{ source: ReadHandle<string>; cases: Readonly<Record<string, Translation>> }>;
};

/** Where a view comes from and where it goes. A change of `present` turns back from where it is. */
export type PresencePath = {
  closed: PresencePathEnd;
  entered: PresencePathEnd;
  easing?: PresentationEasing;
  /** A channel that moves differently from the others, which follow `easing`. */
  channelEasing?: PresencePresentationDeclaration['channelEasing'];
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
  /**
   * Keeps or releases the runtime view without changing the presence phase. Without a call, the view
   * of a closed layer goes when its presence is over, and an open layer keeps it.
   */
  setPresent(shown: boolean): void;
  owner(): PresenceOwnerHandle;
}

/** A surface with one axis. The facts of the other axis keep their first values. */
export interface ScrollViewHandle extends ScrollSurfaceFacts {
  /**
   * Goes to a place between 0, where the text begins, and 1, its end. With `smooth` the surface
   * moves there, unless the user prefers reduced motion. The last call wins, and a person who
   * scrolls ends the move. A call before the first layout waits for it.
   */
  moveTo(position: number, smooth: boolean): void;
  request(
    request:
      | ScrollSurfaceRequest
      | { kind: 'reveal'; axis: 'vertical'; family: CoreAnatomyFamily; part: PartView<{}> }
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
export type { MaterialCandidate, MaterialIntent, MaterialSourceRequest };
export type MaterialBackend = 'self-optical' | 'system-native' | 'browser-compositor';
export type MaterialDecision = 'removed' | 'unavailable' | 'opaque-fallback' | 'eligible';
export type MaterialMotion = 'static' | 'press';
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
export type HitParticipationMode = AuthoringHitParticipationMode;
type HitInsetLength = Readonly<{ value: number; unit: 'px' | 'rem' }>;
type HitInsetInput = Readonly<Partial<Record<'top' | 'right' | 'bottom' | 'left', HitInsetLength>>>;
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

type AvailableLayoutLengthOptions = { unit: InputVal<AvailableLayoutUnit>; value: NumIn };

/** The place and the size of a panel on one edge of the available region. */
export type AvailableLayoutOptions = {
  edge: InputVal<AvailableLayoutEdge>;
  /** `intrinsic` takes the size of the content, `fraction` a part of `maximum`. */
  extent: InputVal<AvailableLayoutExtent>;
  fraction?: NumIn;
  minimum?: AvailableLayoutLengthOptions;
  maximum?: AvailableLayoutLengthOptions;
  /** How much of the panel is beyond its edge, from 0 to 1. */
  displacement?: NumIn;
  /** Room in px to the edge and to both sides. A `fraction` above `until` closes it evenly. */
  inset?: { size: NumIn; until: NumIn };
  /** While `when` is true, `fraction` and `displacement` reach a new value with this spring. */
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
    mode: ScrollAxis;
    follow: 'end';
    projection?: ScrollProjectionPreference;
    preserveAnchor?: BoolIn;
  }): FollowingScrollViewHandle;
  scroll(options: {
    mode: InputVal<ScrollAxis>;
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
  /**
   * Keeps the view while it leaves. A phase ends after `duration` milliseconds, or, with
   * `until: 'motion'`, when `def.view.motion` of the same part has come to rest. `onSample` gives
   * each phase, so a part can put it in a state for its styles and its motion.
   */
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
    content?: MaterialSlot['content'];
    onSample?: Handler<MaterialSample>;
  }): void;
  hitParticipation(options: {
    mode: InputVal<HitParticipationMode>;
    role?: string;
    meta?: HitMeta;
    staticHitInset?: HitInsetInput | null;
    debugLabel?: string;
  }): HitParticipationViewHandle;
  /**
   * Paints the root larger or smaller and leads there with a spring: `response` in seconds and
   * the damping ratio. The size is a factor (`scale`) or a growth of the longer side in CSS px
   * (`grow`). A new value keeps the present size and speed. Layout does not change.
   *
   * `pull` and `light` are shares from 0 to 1 that work while a pointer is down on the root: the
   * root gives way towards it, and the fill is light under it with a paler label. The part's own
   * pressed state decides when they are above 0.
   *
   * `opacity` follows the same spring, also with reduced motion, where the size changes at once.
   *
   * `fromAnchor` is 1 while a positioned root stands in the box of its anchor and 0 at its own place.
   * A change leads it from one to the other as one body with the anchor. Without an anchor, with
   * reduced motion and on hosts that cannot draw it, only the other inputs act.
   *
   * `offsetX` and `offsetY` paint the root that many CSS px from its own place, `slideX` and
   * `slideY` that many of its own sizes; both add up and follow the same spring. `followX` or
   * `followY` is 1 while a hand moves the root along that axis: it goes there at once, and the
   * spring takes over with the speed of the hand.
   *
   * A new size waits `sizeDelay` seconds before the spring leads there, while the place goes on.
   * `blur` blurs the whole root by that many CSS px and follows the spring of the place.
   *
   * `fold` is the share of its height, from 0 to 1, that a positioned panel still hides at the side
   * away from its anchor. It follows the spring of the place. The content is not squeezed, only cut.
   *
   * `placeResponse` and `placeDamping` are a spring for the place alone; a pair that cannot be used
   * goes there at once. `laidOut` is 1 where layout already puts the root at its offset and slide:
   * the host then paints only the way that is left.
   */
  motion(
    options: {
      response: NumIn;
      damping: NumIn;
      pull?: NumIn;
      light?: NumIn;
      opacity?: NumIn;
      /** 沿长轴按指针速度形变的强度，范围为 0 到 1，中心不动。 */
      stretch?: NumIn;
      /** 主指针悬停时的局部光强，范围为 0 到 1。按下后由 light 接管。 */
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
  }): Readonly<{ resetValue: Handle<'text-reset'>; setSelection: Handle<'text-select'> }>;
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
  }): Readonly<{ reset: Handle<'file-reset'> }>;
}

export type FocusRequestOptions = {
  reason?: 'programmatic' | 'keyboard' | 'pointer';
  preventScroll?: boolean;
};

export type FocusRovingOptions = {
  navigation?: 'none' | 'tab' | 'arrow' | 'tab+arrow';
  orientation?: 'vertical' | 'horizontal' | 'both' | ReadHandle<'vertical' | 'horizontal' | 'both'>;
  entry?: 'first' | 'selected' | 'active' | 'manual';
  loop?: boolean | ReadHandle<boolean>;
  selectOnFocus?: boolean | ReadHandle<boolean>;
};

export interface FocusRoving {
  focusFirst(options?: FocusRequestOptions & { defer?: boolean }): void;
  focusLast(options?: FocusRequestOptions & { defer?: boolean }): void;
  focusNext(): void;
  focusPrev(): void;
  focusSelected(): void;
  configure(options: FocusRovingOptions): void;
}

export interface Focusable {
  readonly focused: TypedHandle<'focus-fact', boolean>;
  readonly focusVisible: TypedHandle<'focus-fact', boolean>;
  readonly focusSelf: Handle<'focus-command'>;
  readonly blurSelf: Handle<'blur-command'>;
  configure(options: {
    disabled: BoolIn;
    participates?: BoolIn;
    /** A focus scope that enters at its first control enters here instead. */
    scopeEntry?: boolean;
  }): void;
  roving(options: {
    selected?: boolean | ReadHandle<boolean>;
    active?: boolean | ReadHandle<boolean>;
  }): void;
}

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
export type AccessibleRole = AuthoringAccessibleRole;
export type AccessibleRoleValue = AuthoringAccessibleRoleValue;
export type AccessibleStateValues = Readonly<{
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
  part<R extends PartRoles>(
    family: AnatomyFamily<R>,
    declaration: { key: string | ReadHandle<string> }
  ): void;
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
    key: A11yRelationKey,
    spec: {
      target:
        | string
        | ReadHandle<string>
        | {
            kind: 'part';
            family: AnatomyFamily<R>;
            role: string;
            key: string | ReadHandle<string>;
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

type AuthoringHookStateHandles<T> = {
  readonly [K in keyof T as T[K] extends ReadHandle<any> ? K : never]: T[K] extends StateHandle<
    infer V
  >
    ? BorrowedStateHandle<V, any>
    : T[K] extends ReadHandle<infer V>
      ? ObservedStateHandle<V, any>
      : never;
};

type AuthoringHookBridgeResult<T> = T extends object
  ? T & {
      readonly stateHandles?: AuthoringHookStateHandles<T>;
      readonly getState?: <K extends keyof AuthoringHookStateHandles<T>>(
        key: K
      ) => AuthoringHookStateHandles<T>[K] | undefined;
      readonly render?: RenderFn;
    }
  : T;

export interface AsHook<T> extends Handle<'as-hook'> {
  (): AuthoringHookBridgeResult<T>;
  readonly kind: 'asHook';
  readonly definition: Readonly<{ name: string }>;
  readonly modules?: readonly PrototypeModuleDeclaration[];
}

export interface ExposeDefinition {
  query<T>(name: string, compute: (read: ReadContext) => T): void;
  method<A extends readonly unknown[], R>(
    name: string,
    command: ActionHandle<A, R>,
    options?: { disposed?: R }
  ): void;
  method(
    name: string,
    command: Handle<'focus-command' | 'blur-command' | 'file-reset' | 'text-reset' | 'text-select'>
  ): void;
  state<T>(name: string, handle: ReadHandle<T>): void;
  /** The legacy Runtime projects a synchronous request and reports subscriber errors to its caller. */
  action<A extends readonly unknown[], R>(
    name: string,
    action: ActionHandle<A, R>,
    options?: { legacyRequest?: true; disposed?: R }
  ): void;
  value<T>(name: string, value: T): void;
  event<T>(name: string, options?: { legacyCopy: true }): EventHandle<T>;
  controlled<T>(
    prop: PropHandle<Presence<T>>,
    request: EventHandle<T>,
    local?: StateHandle<T>
  ): void;
}

export type PointerFacts = Readonly<{
  pointerType: 'mouse' | 'touch' | 'pen' | 'unknown';
  pointerButtons: 'none' | 'active' | 'unknown';
}>;
export type KeyFacts = Readonly<{
  key: string;
  code: string;
  repeat: boolean;
  altKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
}>;
export type PressCommitFacts = Readonly<{
  key: string;
  altKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
}>;
type PointerInput = `pointer.${'down' | 'move' | 'up' | 'cancel' | 'enter' | 'leave'}`;
type KeyInput = 'key.down' | 'key.up';
type PressInput = `press.${'start' | 'end' | 'cancel' | 'commit'}`;
type HostInput = 'host:dblclick';
export type InputEvent = PointerInput | KeyInput | PressInput;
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
  on(event: HostInput, action: ActionHandle<[], void>): void;
  on<E extends InputEvent, Args extends [] | FactArgs<E>>(
    event: E,
    action: ActionHandle<Args, void>,
    response?: InputResponse<E>
  ): void;
  on<const E extends string, Args extends readonly unknown[], Out>(
    event: E,
    action: E extends InputEvent | HostInput ? never : ActionHandle<Args, Out>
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
  provide<T>(
    key: ContextKey<T>,
    compute: (read: ReadContext) => T,
    options?: { selfRead?: boolean }
  ): void;
  consume<T>(key: ContextKey<T>, options?: { synchronous: boolean }): ConsumedContext<T>;
  consumeOptional<T>(key: ContextKey<T>): ConsumedContext<Option<T>>;
}

export interface MetaDefinition {
  preference<K extends PreferenceKey>(key: K): PreferenceHandle<K>;
}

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
          style: ReadValue<StyleTokens>;
          target?: OwnedDecorationTarget;
        }
      | { when: (read: ReadContext) => boolean; material: MaterialCandidate; target?: never }
  ): void;
  observe(
    handle: WatchedHandle | readonly [WatchedHandle, ...WatchedHandle[]],
    action: ActionHandle<[], void>
  ): void;
  derive<T>(name: string, compute: (read: ReadContext) => T): DerivedHandle<T>;
  action<A extends readonly unknown[], R>(
    name: string,
    execute: (run: ActionContext, ...args: A) => R
  ): ActionHandle<A, R>;
  task<A extends readonly unknown[], R>(
    name: string,
    options: { policy: 'latest' | 'serial' | 'parallel'; lifetime?: 'view' | 'instance' },
    execute: (task: TaskContext, ...args: A) => Promise<R>
  ): TaskHandle<A, R>;
}

export type AuthoringTemplateNode = CoreTemplateNode | SvgTemplateNode;
export type SvgNode = SvgTemplateNode;
type AuthoringTemplateChildInput =
  | string
  | AuthoringTemplateNode
  | null
  | readonly AuthoringTemplateChildInput[];

export interface Renderer extends ReadContext {
  decoration(target: OwnedDecorationTarget): AuthoringTemplateNode;
  nativeControl(): AuthoringTemplateNode;
  svg: SvgFactories;
  slot(): AuthoringTemplateNode;
  el(
    tag: string,
    options?: { tabIndex?: number; style?: ReadValue<StyleTokens>; disabled?: boolean },
    children?: readonly AuthoringTemplateChildInput[]
  ): AuthoringTemplateNode;
  child<const P extends object & { [K in keyof P]: Scalar[PartScalar] | readonly string[] }>(
    proto: Prototype,
    options: {
      key: string | number;
      props: P & DataRecord<P>;
    }
  ): AuthoringTemplateNode;
}
