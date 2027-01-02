/**
 * Structured HIR for Proto 0.4 components (version defined by IR_VERSION).
 * Uses tree-structured statements directly without CFG blocks or TypeScript AST nodes.
 */
import type { MaterialCandidate, MaterialSlot as PortableMaterialSlot } from '@proto.ui/core';
import type {
  AuthoringPropEmptyMode,
  NumberConstraints,
  NumberListConstraints,
} from '@proto.ui/core/internal';
import type { CapabilityKind } from './capabilities.ts';
export type { CapabilityKind } from './capabilities.ts';

import type { ProtoTarget } from '../../core/src/targets.ts';
export {
  PROTO_TARGETS,
  WEB_TARGETS,
  NATIVE_TARGETS,
  type ProtoTarget,
} from '../../core/src/targets.ts';

/** Ordered operands of positioning.targetAlignment. No operands means withdrawal. */
export const alignmentFields = [
  'surface',
  'scrollport',
  'blockReference',
  'inlineReference',
  'blockTarget',
  'inlineTarget',
  'atStart',
  'atEnd',
] as const;
export const alignmentConstraints = [
  'boundary',
  'margin',
  'minimumTargetSpanCount',
  'inlineOverflow',
  'expandOnScroll',
] as const;
export const alignmentSize = ['reference', 'targets'] as const;

export type ScalarType = 'bool' | 'number' | 'text' | 'unit' | 'tokens';
export type DataRef = `data:${number}`;
export type ValueType = ScalarType | DataRef;

export interface SourceSpan {
  readonly file: string;
  readonly start: number;
  readonly end: number;
}
interface WithSource {
  readonly source: SourceSpan;
}

export interface DataField extends WithSource {
  readonly optional?: true;
  readonly name: string;
  readonly type: ValueType;
}
export interface TaggedCase extends WithSource {
  readonly tag: string;
  readonly payload: DataRef;
}
export type DataType = WithSource &
  (
    | { kind: 'part' | 'parts'; family: string; role: string }
    | { kind: 'admission'; shape: string }
    | { kind: 'text-list' }
    | { kind: 'number-list' }
    /** Any value of a form: a text, a number, a boolean, a list of texts or of numbers, or null. */
    | { kind: 'plain' }
    /** Plain values by name. Only a result or a payload: no State, Context or prop holds one. */
    | { kind: 'plain-record' }
    | { kind: 'nullable'; value: ValueType }
    | { kind: 'optional'; value: ValueType }
    | { kind: 'presence'; value: ValueType }
    | { kind: 'record'; fields: readonly DataField[] }
    | { kind: 'text-literal'; value: string }
    | { kind: 'tagged'; discriminant: string; cases: readonly TaggedCase[] }
  );

/** What the operations on the writing of a number take before their options, and what they give. */
export const NUMBER_OPERATIONS = {
  format: { takes: ['number', 'text'], gives: 'text' },
  parse: { takes: ['text', 'text'], gives: 'number' },
  canFormat: { takes: ['text'], gives: 'bool' },
} as const;

/** What the operations on a plain value give. */
export const PLAIN_OPERATIONS = { isEmpty: 'bool', textLength: 'number' } as const;

/** The kinds of value that a plain value can hold. */
export function isPlainContent(types: readonly DataType[], type: ValueType): boolean {
  const data = lookupDataType(types, type);
  if (!data) return type === 'text' || type === 'number' || type === 'bool';
  if (data.kind === 'nullable') return isPlainContent(types, data.value);
  return ['text-literal', 'text-list', 'number-list', 'plain'].includes(data.kind);
}

/** The fields that a record value gives, each as an expression of its own. */
export function recordFields(
  record: Expr,
  type: DataType | undefined
): readonly { name: string; value: Expr; optional?: boolean }[] {
  const declared = type?.kind === 'record' ? type.fields : [];
  if (record.kind === 'record')
    return record.fields.map(({ name, value, omitAbsent }) => ({
      name,
      value,
      optional: omitAbsent,
    }));
  return declared.map(({ name, optional }) => ({
    name,
    value: { kind: 'field', value: record, field: name },
    optional,
  }));
}

/** What a list operation takes and gives. `items` operations accept number lists too. */
export interface ListOperation {
  readonly args: readonly ('list' | 'item' | 'number')[];
  readonly gives: 'list' | 'item' | 'number' | 'bool';
  readonly lists: 'text' | 'items' | 'number';
}
const listOperation = (
  lists: ListOperation['lists'],
  gives: ListOperation['gives'],
  ...args: ListOperation['args']
): ListOperation => ({ lists, gives, args });
export const LIST_OPERATIONS: Readonly<Record<string, ListOperation>> = {
  copy: listOperation('items', 'list', 'list'),
  append: listOperation('items', 'list', 'list', 'item'),
  take: listOperation('items', 'list', 'list', 'number'),
  length: listOperation('items', 'number', 'list'),
  concat: listOperation('items', 'list', 'list', 'list'),
  at: listOperation('items', 'item', 'list', 'number', 'item'),
  with: listOperation('items', 'list', 'list', 'number', 'item'),
  withoutAt: listOperation('items', 'list', 'list', 'number'),
  sum: listOperation('number', 'number', 'list', 'number'),
  contains: listOperation('text', 'bool', 'list', 'item'),
  unique: listOperation('text', 'list', 'list'),
  without: listOperation('text', 'list', 'list', 'item'),
  retain: listOperation('text', 'list', 'list', 'list'),
  withoutAll: listOperation('text', 'list', 'list', 'list'),
  join: listOperation('text', 'item', 'list', 'item'),
  indexOf: listOperation('text', 'number', 'list', 'item'),
  children: listOperation('text', 'list', 'list', 'list', 'item'),
  ancestors: listOperation('text', 'list', 'list', 'list', 'item'),
  preorder: listOperation('text', 'list', 'list', 'list', 'list'),
};

/** The item type of a list that `operation` accepts. */
export const listItemType = (
  operation: ListOperation,
  type: DataType | undefined
): 'text' | 'number' | undefined =>
  type?.kind === 'text-list' && operation.lists !== 'number'
    ? 'text'
    : type?.kind === 'number-list' && operation.lists !== 'text'
      ? 'number'
      : undefined;

export function lookupDataType(
  types: readonly DataType[],
  type: ValueType,
  before = types.length
): DataType | undefined {
  if (typeof type !== 'string' || !/^data:(?:0|[1-9]\d*)$/.test(type)) return undefined;
  const index = Number(type.slice(5));
  return index < Math.min(types.length, before) ? types[index] : undefined;
}

/** The field observed by both a tag expression and a match on this type. */
export function dataDiscriminant(type: DataType | undefined): string | undefined {
  if (type?.kind === 'tagged') return type.discriminant;
  if (type?.kind === 'presence') return 'kind';
  return undefined;
}

/** An optional input has a Presence type. `inner` is the type of a value that a host supplies. */
export function inputShape(ir: Pick<ComponentIR, 'types'>, input: InputBinding) {
  const type = lookupDataType(ir.types, input.type);
  const presence = type?.kind === 'presence';
  const inner = presence ? type.value : input.type;
  const domain = (presence ? lookupDataType(ir.types, inner) : type)?.kind ?? inner;
  return { inner, presence, domain };
}

const f64 = new Float64Array(1);
const u64 = new BigUint64Array(f64.buffer);
export const numberBits = (value: number): string => (
  (f64[0] = value),
  u64[0]!.toString(16).padStart(16, '0')
);
export const bitsToNumber = (bits: string): number => ((u64[0] = BigInt(`0x${bits}`)), f64[0]!);

export interface Binding extends WithSource {
  id: string;
  name: string;
  type: ValueType;
}
export type LiteralValue =
  | { kind: 'unit' }
  | { kind: 'bool'; value: boolean }
  | { kind: 'number'; bits: string }
  | { kind: 'text'; value: string }
  | { kind: 'tokens'; values: readonly string[] }
  | { kind: 'texts'; values: readonly string[] }
  | { kind: 'numbers'; values: readonly string[] };

export interface InputBinding extends Binding {
  default?: LiteralValue;
  options?: readonly string[];
  controlMode?: 'fixed-instance' | 'dynamic';
  constraints?: NumberConstraints | NumberListConstraints;
  empty?: AuthoringPropEmptyMode;
}

export type BinOp =
  | 'add'
  | 'sub'
  | 'mul'
  | 'div'
  | 'mod'
  | 'eq'
  | 'neq'
  | 'lt'
  | 'lte'
  | 'gt'
  | 'gte'
  | 'and'
  | 'or'
  | 'concat';

export type Expr =
  | { kind: 'lit'; value: LiteralValue }
  | { kind: 'ref' | 'prop' | 'state' | 'capture' | 'context' | 'derived'; id: string }
  /** Realization only: an operand read within its guarded committed effect. */
  | { kind: 'prepared'; slot: string; index: number }
  | { kind: 'bin'; op: BinOp; left: Expr; right: Expr; operandType?: ValueType }
  | { kind: 'unary'; op: 'not' | 'neg'; value: Expr }
  /** `nullable`: what a nullable value holds, where a test has shown that it is not null. */
  | { kind: 'field'; value: Expr; field: string; nullable?: true }
  | { kind: 'tag'; value: Expr; discriminant?: string }
  /** Whether an optional value was given or, with `nullable`, whether a value is not null. */
  | { kind: 'hasValue'; value: Expr; nullable?: true }
  | {
      kind: 'record';
      type: DataRef;
      fields: readonly { name: string; value: Expr; omitAbsent?: true }[];
    }
  | { kind: 'tagged'; type: DataRef; tag: string; payload: Expr }
  | { kind: 'list'; items: readonly Expr[]; type: ValueType }
  | { kind: 'cond'; test: Expr; then: Expr; else: Expr }
  | { kind: 'call'; fn: string; args: readonly Expr[] }
  | {
      kind: 'capOp';
      cap: string;
      op: string;
      type?: DataRef;
      args: readonly Expr[];
      source?: SourceSpan;
    };

export interface MatchArm {
  tag: string;
  binding?: Binding;
  body: readonly Stmt[];
}

/** Operands are captured before publication; these effects run in authored order after it. */
export type CommitEffect = WithSource & { readonly guard?: string } & (
    | { kind: 'emit'; target: string; value: Expr }
    | {
        kind: 'call';
        fn: string;
        args: readonly Expr[];
        effect: 'start' | 'cancel' | 'cap';
        cap?: string;
        op?: string;
      }
  );

export type Stmt = WithSource &
  (
    | { kind: 'let'; binding: Binding; value: Expr }
    /** Lexical exits end an inlined helper without copying its caller's continuation. */
    | { kind: 'scope'; label: string; body: readonly Stmt[] }
    | { kind: 'exit'; label: string }
    /** Fixed, typed deferred-effect sites; never an interpreted or dynamically growing queue. */
    | { kind: 'effect-slot'; id: string; name: string; operands: readonly ValueType[] }
    | { kind: 'prepare'; slot: string; values: readonly Expr[] }
    | { kind: 'if'; test: Expr; then: readonly Stmt[]; else: readonly Stmt[] }
    | {
        kind: 'match';
        value: Expr;
        mode: 'tagged' | 'presence';
        discriminant?: string;
        cases: readonly MatchArm[];
      }
    | { kind: 'return'; value?: Expr }
    | { kind: 'set' | 'emit'; target: string; value: Expr }
    | {
        kind: 'call';
        fn: string;
        args: readonly Expr[];
        effect?: 'invoke' | 'start' | 'cancel' | 'cap';
        cap?: string;
        op?: string;
      }
    | { kind: 'await'; binding?: Binding; extern: string; args: readonly Expr[] }
    | { kind: 'fail'; reason: string }
    /** Realization IR only. The middle end supplies every successful segment's publication boundary. */
    | { kind: 'commit'; fields: readonly string[]; effects: readonly CommitEffect[] }
  );

/** The host may omit a public action's argument that has a default. */
export interface Parameter extends Binding {
  default?: LiteralValue;
}
export interface Behavior {
  binding: Binding;
  phase: 'init' | 'pure' | 'action' | 'task';
  params: readonly Parameter[];
  body: readonly Stmt[];
  dependencies: readonly string[];
}

export interface NamedBehavior {
  convention?: 'synchronous';
  disposed?: unknown;
  name: string;
  fn: string;
}
export interface InitialField {
  kind: 'state' | 'capture';
  binding: Binding;
  init: string;
  constraints?: NumberConstraints | NumberListConstraints;
}
export interface ContextKeyIR {
  binding: Binding;
  debugName: string;
  exportName?: string;
}
export interface ContextRead {
  key: string;
  binding: Binding;
  optional?: true;
}
export interface ContextProvide extends WithSource {
  key: string;
  fn: string;
}
export interface ControlledPair extends WithSource {
  prop: string;
  signal: string;
  local?: string;
}
/** Domain handles declared by setup; the middle end supplies their storage and host publishers. */
export const SCROLL_FACTS = [
  ['axes', 'text', 'both'],
  ['projection', 'text', 'unresolved'],
  ['scrolling', 'bool', false],
  ['horizontal.position', 'number', 0],
  ['horizontal.visibleRatio', 'number', 1],
  ['horizontal.canScrollBefore', 'bool', false],
  ['horizontal.canScrollAfter', 'bool', false],
  ['vertical.position', 'number', 0],
  ['vertical.visibleRatio', 'number', 1],
  ['vertical.canScrollBefore', 'bool', false],
  ['vertical.canScrollAfter', 'bool', false],
] as const;
/** What a surface that follows its end tells besides. */
export const FOLLOW_FACTS = [
  ['atEnd', 'bool', true],
  ['following', 'bool', true],
] as const;
/** Exact request receipts and follow state, available only on the explicit detailed profile. */
export const FOLLOW_DETAIL_FACTS = [
  ['endFollow.state', 'text', 'off'],
  ['endFollow.requestStatus', 'text', 'idle'],
] as const;
/** The facts of a surface, in the order in which its host hands them over. */
export const scrollFacts = (
  scroll: CapabilityUse<'scroll'>
): readonly (readonly [
  key: string,
  type: 'text' | 'bool' | 'number',
  first: string | number | boolean,
])[] =>
  scroll.meta?.follow
    ? scroll.meta.followFacts === 'detailed'
      ? [...SCROLL_FACTS, ...FOLLOW_FACTS, ...FOLLOW_DETAIL_FACTS]
      : [...SCROLL_FACTS, ...FOLLOW_FACTS]
    : SCROLL_FACTS;
/** What an action can ask of a surface with one axis, and with which arguments. */
export const SCROLL_COMMANDS = {
  moveTo: ['number', 'bool'],
  toEnd: [],
  pauseFollowing: [],
} as const satisfies Record<string, readonly ('number' | 'bool')[]>;
export type ScrollCommand = keyof typeof SCROLL_COMMANDS;
export const SCROLL_COMMAND_OPS: readonly string[] = Object.keys(SCROLL_COMMANDS).map(
  (op) => `scroll.${op}`
);
export type DomainDeclaration = WithSource &
  (
    | { kind: 'focus'; focused: Binding; focusVisible: Binding }
    | { kind: 'scroll'; entries: readonly { key: string; binding: Binding }[] }
    | { kind: 'preferences'; entries: readonly { key: string; binding: Binding }[] }
  );
export interface ChangeObserver extends WithSource {
  watched: readonly string[];
  fn: string;
}
export interface ExternIR {
  intrinsic?: 'delay';
  binding: Binding;
  name: string;
  params: readonly Binding[];
  effect: 'after-state-commit';
  lifetime: 'task';
  async: true;
  targets: readonly ProtoTarget[];
}
export interface TaskIR extends WithSource {
  fn: string;
  policy: 'latest' | 'parallel' | 'serial';
  lifetime?: 'view';
}
export interface AnatomyCardinalityIR extends WithSource {
  min: number;
  max: number | '*';
}
export interface AnatomyRelationIR extends WithSource {
  kind: 'contains';
  parent: string;
  child: string;
}
export interface AnatomyRole extends WithSource {
  name: string;
  states: readonly DataField[];
  actions: readonly {
    name: string;
    params: readonly ValueType[];
    result?: ValueType;
    source: SourceSpan;
  }[];
  focusSelf: boolean;
  cardinality?: AnatomyCardinalityIR;
}
export interface AnatomyFamilyIR extends WithSource {
  id: string;
  debugName: string;
  roles: readonly AnatomyRole[];
  relations?: readonly AnatomyRelationIR[];
  /** The roles that draw the scrollbars of a surface, and the state with their orientation. */
  scrollbars?: { scrollbar: string; thumb: string; orientation: string };
}

export interface PropFn extends WithSource {
  name: string;
  fn: string;
}
export type CapabilityProp = PropFn;
export type ChildProp = PropFn;

/** A behavior an anatomy family calls with the current parts of one role. */
export interface PartSubscription extends WithSource {
  role: string;
  fn: string;
}
/** The authored part of a material slot, in core's own literal domains; `portableMaterialSlot` fills in the fixed rest. */
export type MaterialSlot = Partial<Pick<PortableMaterialSlot, 'source' | 'content'>>;
export type { MaterialCandidate };

/** What the producer records about one capability beyond its inputs; a kind absent here records nothing. */
/** A length of a presence path: CSS px, root text sizes and a share of the box it refers to. */
export interface PresenceLength {
  px: number;
  rootText: number;
  ownBox?: number;
  containingBlock?: number;
}
export type PresenceTranslation = readonly [PresenceLength, PresenceLength];
export interface PresenceEndpoint {
  opacity?: number;
  top?: PresenceLength;
  /** With cases, an input of the capability names the one that holds. */
  translate?: PresenceTranslation | { cases: Readonly<Record<string, PresenceTranslation>> };
}
type PresenceEasing = readonly [number, number, number, number];
/** Where a view comes from and where it goes. */
export interface PresencePath {
  closed: PresenceEndpoint;
  entered: PresenceEndpoint;
  easing?: PresenceEasing;
  channelEasing?: Partial<Record<keyof PresenceEndpoint, PresenceEasing>>;
}

export interface CapabilityMetaByKind {
  anatomy: { family: string; role?: string; subscriptions?: PartSubscription[] };
  accessible: {
    id?: string;
    role?: string;
    nameFromContent?: true;
    parts?: readonly { family: string; role?: string; key: string | { fn: string } }[];
    relations?: readonly {
      key: string;
      target:
        | string
        | { fn: string }
        | { kind: 'part'; family: string; role: string; key: string | { fn: string } };
      mode?: 'replace' | 'append';
    }[];
    /** One ordered text-list reader. Every member resolves or none contributes an IDREF. */
    relationGroups?: readonly {
      key: 'labelledBy' | 'describedBy' | 'controls';
      family: string;
      role: string;
      keys: { fn: string };
      includeSelf?: true;
    }[];
  };
  'control-label': {
    kind?: 'label';
    naming?: boolean;
    activation?: boolean;
    pair?: { family: string; labelRole: string; targetRole: string };
  };
  scroll: {
    publish?: string;
    /** The surface stays at its end while its content grows. */
    follow?: 'end';
    /** Requires the exact host-published follow state and request receipt, not derived booleans. */
    followFacts?: 'detailed';
    chrome?: {
      scope: string;
      family: string;
      scrollbarRole: string;
      thumbRole: string;
      orientationExpose: string;
    };
  };
  focus: { publish?: string; command?: string; blurCommand?: string; scopeEntry?: true };
  preferences: { publish?: string; items?: { key: string }[] };
  'text-control': { reset?: string; select?: string };
  'file-picker': { reset?: string };
  positioning: { targetAlignment?: string };
  boundary: { observation?: 'focus.move' };
  presence: { path?: PresencePath };
  overlay: {
    regions?: { family: string; trigger?: string; anchor?: string };
    modal?: boolean;
    /** `false` keeps a passive layer out of the arbitration of outside presses and focus. */
    boundaryStack?: false;
    layerRole?: string;
    availableSpace?: boolean;
  };
  contextMenuInput: { regions?: { family: string; inputRole: string } };
  axis: {
    regions?: {
      family: string;
      inputRole?: string;
      geometryRole?: string;
      travelRole?: string;
      /** The parts that a contact can begin on. */
      originRole?: string;
      /** The parts whose sizes together are the whole way of a movement. */
      deltaBasisRole?: string;
    };
  };
  material: { material?: MaterialSlot };
  hitParticipation: {
    meta?: Record<string, unknown>;
    staticHitInset?: Record<string, unknown>;
    debugLabel?: string;
  };
  'style-rule': { target: string };
  'material-rule': { candidate: MaterialCandidate };
}

interface CapabilityUseOf<K extends CapabilityKind> extends WithSource {
  kind: K;
  inputs: readonly CapabilityProp[];
  callback?: string;
  mode?: string;
  policies?: Readonly<Record<string, string>>;
  meta?: K extends keyof CapabilityMetaByKind ? CapabilityMetaByKind[K] : never;
}
export type CapabilityUse<K extends CapabilityKind = CapabilityKind> = {
  [P in K]: CapabilityUseOf<P>;
}[K];

/** The first capability of one kind, typed by that kind. */
export const capabilityOf = <K extends CapabilityKind>(
  caps: readonly CapabilityUse[],
  kind: K
): CapabilityUse<K> | undefined =>
  caps.find((cap) => cap.kind === kind) as CapabilityUse<K> | undefined;

/** The behaviors a capability calls: its callback, a publisher and any part subscriptions. */
export function capabilityActionIds(cap: CapabilityUse): string[] {
  const out = cap.callback ? [cap.callback] : [];
  if (cap.kind === 'positioning' && cap.meta?.targetAlignment) out.push(cap.meta.targetAlignment);
  if (
    (cap.kind === 'focus' || cap.kind === 'preferences' || cap.kind === 'scroll') &&
    cap.meta?.publish
  )
    out.push(cap.meta.publish);
  if (cap.kind === 'anatomy') for (const sub of cap.meta?.subscriptions ?? []) out.push(sub.fn);
  return out;
}

export const POINTER_EVENTS = [
  'pointer.down',
  'pointer.move',
  'pointer.up',
  'pointer.cancel',
  'pointer.enter',
  'pointer.leave',
] as const;
export const KEY_EVENTS = ['key.down', 'key.up'] as const;
export const PRESS_EVENTS = ['press.start', 'press.end', 'press.cancel', 'press.commit'] as const;
/** Explicit host-delivered events. Web hosts pass the suffix to the root DOM listener. */
export const HOST_EVENTS = ['host:dblclick'] as const;
export const INPUT_EVENTS = [
  ...POINTER_EVENTS,
  ...KEY_EVENTS,
  ...PRESS_EVENTS,
  ...HOST_EVENTS,
] as const;
export type InputEventType = (typeof INPUT_EVENTS)[number];

export function inputFields(
  event: InputEventType
): Readonly<Record<string, ScalarType>> | undefined {
  if (event.startsWith('pointer.')) return { pointerType: 'text', pointerButtons: 'text' };
  if (event.startsWith('key.'))
    return {
      key: 'text',
      code: 'text',
      repeat: 'bool',
      altKey: 'bool',
      ctrlKey: 'bool',
      metaKey: 'bool',
      shiftKey: 'bool',
    };
  if (event === 'press.commit')
    return {
      key: 'text',
      altKey: 'bool',
      ctrlKey: 'bool',
      metaKey: 'bool',
      shiftKey: 'bool',
    };
  return undefined;
}

export interface EventConnection extends WithSource {
  event: InputEventType;
  scope?: 'global';
  payload?: DataRef;
  fn: string;
  response?: { kind: 'prevent-default'; when: string };
}

export interface TextRegion extends WithSource {
  kind: 'text';
  value: string;
}
export interface SlotView extends WithSource {
  kind: 'slot';
}
export interface ChildView extends WithSource {
  kind: 'child';
  component: string;
  key: string;
  props: readonly ChildProp[];
}
export type SvgTag =
  | 'svg'
  | 'g'
  | 'path'
  | 'circle'
  | 'rect'
  | 'line'
  | 'polyline'
  | 'ellipse'
  | 'polygon';
export interface SvgView extends WithSource {
  kind: 'svg';
  tag: SvgTag;
  attributes: readonly ChildProp[];
  children: readonly Geometry[];
}
export interface GeometryChoice extends WithSource {
  kind: 'geometry-choice';
  selector: string;
  cases: readonly { key: string; children: readonly Geometry[] }[];
}
export type Geometry = SvgView | GeometryChoice;
export interface ViewChoice extends WithSource {
  kind: 'view-choice';
  selector: string;
  whenTrue: readonly ViewNode[];
  whenFalse: readonly ViewNode[];
}
export const HTML_TAGS = ['span', 'i', 'section', 'div', 'button', 'native-control'] as const;
export const isHtmlTag = (tag: string): tag is (typeof HTML_TAGS)[number] =>
  (HTML_TAGS as readonly string[]).includes(tag);
export interface HtmlView extends WithSource {
  kind: 'element';
  tag: (typeof HTML_TAGS)[number];
  children: readonly ViewNode[];
  decoration?: string;
  style?: string;
  disabled?: string;
  tabIndex?: string;
  activate?: string;
}
export type ElementView = HtmlView | SvgView;
export type RootView = ElementView | SlotView;
export type ViewNode =
  | TextRegion
  | ElementView
  | ChildView
  | SlotView
  | GeometryChoice
  | ViewChoice;

export interface ComponentBody extends WithSource {
  id: string;
  name: string;
  props: readonly InputBinding[];
  consumes: readonly ContextRead[];
  provides: readonly ContextProvide[];
  fields: readonly InitialField[];
  signals: readonly (Binding & { legacyCopy?: true })[];
  controlled?: readonly ControlledPair[];
  domains?: readonly DomainDeclaration[];
  capabilities: readonly CapabilityUse[];
  callbackLists?: readonly SourceSpan[];
  behaviors: readonly Behavior[];
  tasks: readonly TaskIR[];
  created: readonly string[];
  mounted?: readonly string[];
  updated?: readonly string[];
  unmounted?: readonly string[];
  beforeDispose?: readonly string[];
  observers?: readonly ChangeObserver[];
  connections?: readonly EventConnection[];
  projections: readonly NamedBehavior[];
  actions: readonly NamedBehavior[];
  view: RootView;
}

/** Structured HIR format version shared by ComponentIR, producer, and validation. */
export const IR_VERSION = 6 as const;
export type IRVersion = typeof IR_VERSION;

export interface ComponentIR extends ComponentBody {
  version: IRVersion;
  families?: readonly AnatomyFamilyIR[];
  types: readonly DataType[];
  keys: readonly ContextKeyIR[];
  externs: readonly ExternIR[];
  components: readonly ComponentBody[];
}

export function* viewNodes(node: ViewNode): Generator<ViewNode> {
  yield node;
  if (node.kind === 'element' || node.kind === 'svg')
    for (const child of node.children) yield* viewNodes(child);
  else if (node.kind === 'geometry-choice')
    for (const arm of node.cases) for (const child of arm.children) yield* viewNodes(child);
  else if (node.kind === 'view-choice')
    for (const child of [...node.whenTrue, ...node.whenFalse]) yield* viewNodes(child);
}

export function hasSlot(node: ViewNode): boolean {
  for (const item of viewNodes(node)) if (item.kind === 'slot') return true;
  return false;
}

export const componentBodies = (ir: ComponentIR): readonly ComponentBody[] => [
  ir,
  ...ir.components,
];

/** A nullary pure/init wrapper that can be replaced by its existing leaf expression. */
export function trivialPureValue(fn: Behavior | undefined): Expr | undefined {
  if (
    !fn ||
    (fn.phase !== 'pure' && fn.phase !== 'init') ||
    fn.params.length !== 0 ||
    fn.body.length !== 1
  )
    return undefined;
  const statement = fn.body[0]!;
  const value = statement.kind === 'return' ? statement.value : undefined;
  return value && /^(lit|prop|state|capture|context)$/.test(value.kind) ? value : undefined;
}

export function childExprs(expr: Expr): readonly Expr[] {
  const out: Expr[] = [];
  mapExpr(expr, (c) => (out.push(c), c));
  return out;
}

export function walkExpr(expr: Expr, visit: (node: Expr) => void): void {
  visit(expr);
  for (const child of childExprs(expr)) walkExpr(child, visit);
}

/** Rebuild `expr` with `f` applied to each direct child; the one structural walk that rewriting passes and printers share. */
export function mapExpr(expr: Expr, f: (node: Expr) => Expr): Expr {
  switch (expr.kind) {
    case 'bin':
      return { ...expr, left: f(expr.left), right: f(expr.right) };
    case 'unary':
    case 'field':
    case 'tag':
    case 'hasValue':
      return { ...expr, value: f(expr.value) };
    case 'record':
      return { ...expr, fields: expr.fields.map((field) => ({ ...field, value: f(field.value) })) };
    case 'tagged':
      return { ...expr, payload: f(expr.payload) };
    case 'list':
      return { ...expr, items: expr.items.map(f) };
    case 'cond':
      return { ...expr, test: f(expr.test), then: f(expr.then), else: f(expr.else) };
    case 'call':
    case 'capOp':
      return { ...expr, args: expr.args.map(f) };
    default:
      return expr;
  }
}

/** The expressions a statement evaluates itself, without those of nested statements. */
export function stmtExprs(stmt: Stmt): readonly Expr[] {
  if (stmt.kind === 'if') return [stmt.test];
  if (stmt.kind === 'prepare') return stmt.values;
  if (stmt.kind === 'await' || stmt.kind === 'call') return stmt.args;
  return 'value' in stmt && stmt.value ? [stmt.value] : [];
}

export function walkStmts(stmts: readonly Stmt[], visit: (stmt: Stmt) => void): void {
  for (const stmt of stmts) {
    visit(stmt);
    if (stmt.kind === 'if') {
      walkStmts(stmt.then, visit);
      walkStmts(stmt.else, visit);
    } else if (stmt.kind === 'match') for (const arm of stmt.cases) walkStmts(arm.body, visit);
    else if (stmt.kind === 'scope') walkStmts(stmt.body, visit);
    else if (stmt.kind === 'commit') for (const effect of stmt.effects) visit(effect);
  }
}

/** The behaviors that return the accessible key of a part, or the target of a relation. */
export const accessibleKeys = (body: ComponentBody): string[] =>
  body.capabilities.flatMap((cap) => {
    if (cap.kind !== 'accessible') return [];
    const keys = [
      ...(cap.meta?.parts ?? []).map((part) => part.key),
      ...(cap.meta?.relations ?? []).map(({ target }) =>
        typeof target === 'object' && 'kind' in target ? target.key : target
      ),
      ...(cap.meta?.relationGroups ?? []).map(({ keys }) => keys),
    ];
    return keys.flatMap((key) => (typeof key === 'string' ? [] : [key.fn]));
  });

export function rootBehaviorIds(body: ComponentBody): string[] {
  const out: string[] = [
    ...body.created,
    ...(body.mounted ?? []),
    ...(body.updated ?? []),
    ...(body.unmounted ?? []),
    ...(body.beforeDispose ?? []),
    ...body.actions.map((a) => a.fn),
    ...body.projections.map((p) => p.fn),
    ...body.provides.map((p) => p.fn),
    ...body.fields.map((f) => f.init),
  ];
  for (const obs of body.observers ?? []) out.push(obs.fn, ...obs.watched);
  for (const conn of body.connections ?? []) {
    out.push(conn.fn);
    if (conn.response) out.push(conn.response.when);
  }
  for (const cap of body.capabilities) {
    out.push(...capabilityActionIds(cap));
    for (const input of cap.inputs) out.push(input.fn);
  }
  out.push(...accessibleKeys(body));
  for (const node of viewNodes(body.view)) {
    if (node.kind === 'element')
      [node.style, node.disabled, node.tabIndex, node.activate].forEach((id) => id && out.push(id));
    else if (node.kind === 'text') out.push(node.value);
    else if (node.kind === 'child') {
      out.push(node.key);
      node.props.forEach((p) => out.push(p.fn));
    } else if (node.kind === 'svg') node.attributes.forEach((a) => out.push(a.fn));
    else if (node.kind === 'geometry-choice') out.push(node.selector);
    else if (node.kind === 'view-choice') out.push(node.selector);
  }
  return out;
}

export function walkReachable(
  body: ComponentBody,
  visit: (stmt: Stmt, callPath: readonly string[]) => void,
  roots: readonly string[] = rootBehaviorIds(body)
): void {
  const fns = new Map(body.behaviors.map((fn) => [fn.binding.id, fn]));
  const paths = new Map<string, readonly string[]>();
  for (const id of roots) if (fns.has(id) && !paths.has(id)) paths.set(id, [body.id, id]);
  for (const [id, callPath] of paths) {
    walkStmts(fns.get(id)!.body, (stmt) => {
      visit(stmt, callPath);
      if (
        stmt.kind === 'call' &&
        (stmt.effect !== 'cap' || (stmt.cap === 'anatomy' && stmt.op === 'request')) &&
        fns.has(stmt.fn) &&
        !paths.has(stmt.fn)
      ) {
        paths.set(stmt.fn, [...callPath, stmt.fn]);
      }
    });
  }
}
