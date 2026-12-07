import type { PresentationBinding } from './presentation-ir.ts';
import type { ProtoTarget } from '../frontend/types.ts';

/** The compile-time input shared by source targets. IDs identify resolved bindings.
 * Names identify their source or host spelling. Neither is an operation selector. */
export type ScalarType = 'bool' | 'number' | 'text' | 'unit' | 'tokens';
export type DataRef = `data:${number}`;
export type ValueType = ScalarType | DataRef;

export interface SourceSpan {
  readonly file: string;
  readonly start: number;
  readonly end: number;
}

export interface DataField {
  readonly name: string;
  readonly type: ValueType;
  readonly source: SourceSpan;
}

export interface TaggedCase {
  readonly tag: string;
  readonly payload: DataRef;
  readonly source: SourceSpan;
}

export interface AnatomyRole {
  readonly name: string;
  readonly states: readonly DataField[];
  readonly actions: readonly {
    readonly name: string;
    readonly params: readonly ValueType[];
    readonly source: SourceSpan;
  }[];
  readonly focusSelf: boolean;
  readonly source: SourceSpan;
}
export interface AnatomyFamilyIR {
  readonly id: string;
  readonly debugName: string;
  readonly roles: readonly AnatomyRole[];
  readonly source: SourceSpan;
}
export interface PartClaim {
  readonly family: string;
  readonly role: string;
  readonly source: SourceSpan;
}
export interface PartSubscription extends PartClaim {
  readonly fn: string;
}
export type PartOperation =
  | 'partsOf'
  | 'indexOfSelf'
  | 'length'
  | 'at'
  | 'where'
  | 'indexOfState'
  | 'get'
  | 'call'
  | 'focusSelf';
export interface PartEdge extends PartClaim {
  readonly id: string;
  readonly op: PartOperation;
  readonly member?: string;
  readonly params: readonly ValueType[];
  readonly result: ValueType;
}
export interface AnatomyBody {
  readonly claims: readonly PartClaim[];
  readonly subscriptions: readonly PartSubscription[];
  readonly edges: readonly PartEdge[];
}

export type DataType =
  | {
      readonly kind: 'part';
      readonly family: string;
      readonly role: string;
      readonly source: SourceSpan;
    }
  | {
      readonly kind: 'parts';
      readonly family: string;
      readonly role: string;
      readonly source: SourceSpan;
    }
  | { readonly kind: 'text-list'; readonly source: SourceSpan }
  | { readonly kind: 'presence'; readonly value: ValueType; readonly source: SourceSpan }
  | { readonly kind: 'record'; readonly fields: readonly DataField[]; readonly source: SourceSpan }
  | { readonly kind: 'text-literal'; readonly value: string; readonly source: SourceSpan }
  | {
      readonly kind: 'tagged';
      readonly discriminant: string;
      readonly cases: readonly TaggedCase[];
      readonly source: SourceSpan;
    };

/** Resolve a canonical data reference below the exclusive declaration bound. */
export function lookupDataType(
  types: readonly DataType[],
  type: ValueType,
  before = types.length
): DataType | undefined {
  const prefix = 'data:';
  if (typeof type !== 'string' || !type.startsWith(prefix) || type.length === prefix.length)
    return undefined;
  if (type[prefix.length] === '0' && type.length !== prefix.length + 1) return undefined;
  if (!Number.isSafeInteger(before) || before <= 0) return undefined;
  const bound = Math.min(types.length, before);
  let index = 0;
  for (let i = prefix.length; i < type.length; i++) {
    const digit = type.charCodeAt(i) - 48;
    if (digit < 0 || digit > 9) return undefined;
    index = index * 10 + digit;
    if (index >= bound) return undefined;
  }
  return types[index];
}

export interface Binding {
  readonly id: string;
  readonly name: string;
  readonly type: ValueType;
  readonly source: SourceSpan;
}

export type LiteralValue =
  | { readonly kind: 'bool'; readonly value: boolean }
  /** Sixteen hexadecimal digits preserve signed zero and non-finite literals across IPC. */
  | { readonly kind: 'number'; readonly bits: string }
  | { readonly kind: 'text'; readonly value: string }
  | { readonly kind: 'tokens'; readonly values: readonly string[] };

export interface InputBinding extends Binding {
  /** A schema default applies when the host omits this input. */
  readonly default?: LiteralValue;
  readonly options?: readonly string[];
  readonly controlMode?: 'fixed-instance' | 'dynamic';
}

export interface ContextKeyIR {
  readonly binding: Binding;
  readonly debugName: string;
  readonly exportName?: string;
}

export interface ContextRead {
  readonly key: string;
  readonly binding: Binding;
}

export interface ContextProvide {
  readonly key: string;
  readonly fn: string;
  readonly source: SourceSpan;
}

export type Value =
  | { readonly kind: 'text-fold'; readonly value: Value; readonly source: SourceSpan }
  | {
      readonly kind: 'text-contains';
      readonly left: Value;
      readonly right: Value;
      readonly source: SourceSpan;
    }
  | { readonly kind: 'clock-now'; readonly source: SourceSpan }
  | { readonly kind: 'part-read'; readonly edge: string; readonly args: readonly Value[] }
  | LiteralValue
  | { readonly kind: 'prop' | 'state' | 'capture' | 'local'; readonly id: string }
  | { readonly kind: 'context'; readonly id: string }
  | { readonly kind: 'literal-text'; readonly type: DataRef }
  | { readonly kind: 'widen-text'; readonly value: Value }
  | {
      readonly kind: 'tagged';
      readonly type: DataRef;
      readonly tag: string;
      readonly payload: Value;
    }
  | { readonly kind: 'tag'; readonly value: Value }
  | {
      readonly kind: 'record';
      readonly type: DataRef;
      /** Evaluate in source order. Each name selects its own declared field type. */
      readonly fields: readonly { readonly name: string; readonly value: Value }[];
    }
  | { readonly kind: 'member'; readonly value: Value; readonly field: string }
  | { readonly kind: 'has-value'; readonly value: Value }
  | { readonly kind: 'not'; readonly value: Value }
  | {
      readonly kind: 'binary';
      readonly op: 'add' | 'multiply' | 'equal' | 'concat';
      readonly left: Value;
      readonly right: Value;
    }
  | { readonly kind: 'call'; readonly fn: string; readonly args: readonly Value[] };

export type Instruction = { readonly source: SourceSpan } & (
  | { readonly kind: 'let'; readonly binding: Binding; readonly value: Value }
  | { readonly kind: 'write' | 'emit'; readonly target: string; readonly value: Value }
  | { readonly kind: 'invoke'; readonly fn: string; readonly args: readonly Value[] }
  | { readonly kind: 'part-effect'; readonly edge: string; readonly args: readonly Value[] }
  | { readonly kind: 'start'; readonly task: string; readonly args: readonly Value[] }
  | { readonly kind: 'cancel'; readonly task: string }
);

export interface Edge {
  readonly block: string;
  readonly args: readonly Value[];
}

export interface MatchCase {
  readonly tag: string;
  readonly to: Edge;
}

export type Terminator = { readonly source: SourceSpan } & (
  | { readonly kind: 'return'; readonly value?: Value }
  | { readonly kind: 'jump'; readonly to: Edge }
  | { readonly kind: 'branch'; readonly condition: Value; readonly yes: Edge; readonly no: Edge }
  /** The present edge supplies the proven payload before its explicit arguments. */
  | {
      readonly kind: 'presence';
      readonly value: Value;
      readonly present: Edge;
      readonly omitted: Edge;
    }
  | { readonly kind: 'match'; readonly value: Value; readonly cases: readonly MatchCase[] }
  | {
      readonly kind: 'await';
      readonly extern: string;
      readonly args: readonly Value[];
      readonly resume: Edge;
    }
  | { readonly kind: 'fail'; readonly reason: string }
);

export interface Block {
  readonly id: string;
  readonly params: readonly Binding[];
  readonly instructions: readonly Instruction[];
  readonly end: Terminator;
}

export interface Behavior {
  readonly binding: Binding;
  readonly phase: 'init' | 'pure' | 'action' | 'task';
  readonly params: readonly Binding[];
  /** Resolved prop, capture, state and consumed Context bindings read transitively. */
  readonly dependencies: readonly string[];
  readonly entry: string;
  readonly blocks: readonly Block[];
}

export interface NamedBehavior {
  readonly name: string;
  readonly fn: string;
}

export interface ExternIR {
  readonly intrinsic?: 'delay';
  readonly binding: Binding;
  readonly name: string;
  readonly params: readonly Binding[];
  readonly effect: 'after-state-commit';
  readonly lifetime: 'task';
  readonly async: true;
  readonly targets: readonly ProtoTarget[];
}

export interface TaskIR {
  readonly fn: string;
  readonly policy: 'latest' | 'parallel' | 'serial';
  readonly lifetime?: 'view';
  readonly source: SourceSpan;
}

/** Instance initializers read current props and earlier initialized fields. Capture
 * values keep their creation value; prop reads observe the latest published input. */
export interface InitialField {
  readonly kind: 'state' | 'capture';
  readonly binding: Binding;
  readonly init: string;
}

export interface TextRegion {
  readonly kind: 'text';
  /** A zero-argument pure behavior returning text. */
  readonly value: string;
  readonly source: SourceSpan;
}

export interface ChildProp {
  readonly name: string;
  readonly fn: string;
  readonly source: SourceSpan;
}

export interface ChildView {
  readonly kind: 'child';
  readonly component: string;
  /** A zero-argument pure behavior in the parent that returns the stable text key. */
  readonly key: string;
  readonly props: readonly ChildProp[];
  readonly source: SourceSpan;
}

export interface SlotView {
  readonly kind: 'slot';
  readonly source: SourceSpan;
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

export interface SvgView {
  readonly kind: 'svg';
  readonly tag: SvgTag;
  readonly attributes: readonly ChildProp[];
  readonly children: readonly Geometry[];
  readonly source: SourceSpan;
  readonly style?: never;
  readonly activate?: never;
  readonly disabled?: never;
  readonly tabIndex?: never;
}

export interface GeometryChoice {
  readonly kind: 'geometry-choice';
  readonly selector: string;
  readonly cases: readonly { readonly key: string; readonly children: readonly Geometry[] }[];
  readonly source: SourceSpan;
}

export type Geometry = SvgView | GeometryChoice;
export type ElementView = HtmlView | SvgView;
export type RootView = ElementView | SlotView;
export type ViewNode = TextRegion | ElementView | ChildView | SlotView | GeometryChoice;

export interface HtmlView {
  readonly kind: 'element';
  readonly tag: 'span' | 'i' | 'section' | 'div' | 'button' | 'native-control';
  readonly source: SourceSpan;
  readonly children: readonly ViewNode[];
  /** Pure token-list behavior, in authored order. */
  readonly style?: string;
  readonly disabled?: string;
  readonly tabIndex?: string;
  /** An action connected to semantic press completion. */
  readonly activate?: string;
}

/** The pointer medium events of the Event contract. Each reports one sample
 * at the component's root interaction target. */
export const POINTER_EVENTS = [
  'pointer.down',
  'pointer.move',
  'pointer.up',
  'pointer.cancel',
  'pointer.enter',
  'pointer.leave',
] as const;
export type PointerEventType = (typeof POINTER_EVENTS)[number];

export const KEY_EVENTS = ['key.down', 'key.up'] as const;
export const PRESS_EVENTS = ['press.start', 'press.end', 'press.cancel', 'press.commit'] as const;
export const INPUT_EVENTS = [...POINTER_EVENTS, ...KEY_EVENTS, ...PRESS_EVENTS] as const;
export type InputEventType = (typeof INPUT_EVENTS)[number];

/** The event selects the value domain. Records carry the normalized facts into behaviors. */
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
  return undefined;
}

export interface EventConnection {
  readonly event: InputEventType;
  readonly scope?: 'global';
  /** Present when the action or the response accepts the normalized facts record. */
  readonly payload?: DataRef;
  readonly fn: string;
  /** A pure boolean predicate over event facts and entry-committed state. */
  readonly response?: { readonly kind: 'prevent-default'; readonly when: string };
  readonly source: SourceSpan;
}

/** Links an optional controlled input to the signal that requests its next value.
 * Neither spelling selects the other; a host binds `v-model` or `model` from this pair. */
export interface ControlledPair {
  readonly prop: string;
  readonly signal: string;
  /** Local state receiving dynamic controlled input publications. */
  readonly local?: string;
  readonly source: SourceSpan;
}

export interface ChangeObserver {
  /** Each entry is a zero-argument pure read, including transitive dependencies. */
  readonly watched: readonly string[];
  readonly fn: string;
  readonly source: SourceSpan;
}

export interface FocusTrait {
  readonly source: SourceSpan;
  readonly focused: string;
  readonly focusVisible: string;
  readonly publish: string;
  readonly disabled?: string;
  readonly command?: string;
}
export interface AccessibleTrait {
  readonly source: SourceSpan;
  readonly role?: string;
  /** 缺省使用内容命名。 */
  readonly name?: string;
  readonly pressed?: string;
  readonly disabled?: string;
  readonly activate?: string;
}
export type ControlLabelTrait = { readonly source: SourceSpan } & (
  | { readonly kind: 'label'; readonly naming: boolean; readonly activation: boolean }
  | { readonly kind: 'target'; readonly activate: string }
);
export type PreferenceKey =
  | 'preference.reducedMotion'
  | 'preference.reducedTransparency'
  | 'preference.contrast'
  | 'preference.forcedColors';
export interface PreferenceBinding {
  readonly key: PreferenceKey;
  readonly binding: string;
  readonly source: SourceSpan;
}
export interface PreferenceTrait {
  readonly source: SourceSpan;
  readonly items: readonly PreferenceBinding[];
  readonly publish: string;
}
export interface PortableTraits {
  readonly focus?: FocusTrait;
  readonly accessible?: AccessibleTrait;
  readonly trigger?: { readonly source: SourceSpan };
  readonly controlLabel?: ControlLabelTrait;
  readonly preferences?: PreferenceTrait;
}
export interface StyleRule {
  readonly when: string;
  readonly style: string;
  readonly source: SourceSpan;
}
export type MaterialCandidateIR =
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
export interface MaterialRule {
  readonly when: string;
  readonly candidate: MaterialCandidateIR;
  readonly source: SourceSpan;
}

/** 输入是纯读取，回调是接收宿主值的动作。两者都通过当前拥有者的绑定引用。 */
export const nativeControls = {
  'text-control': {
    inputs: {
      value: 'optional-text',
      defaultValue: 'text',
      disabled: 'bool',
      readOnly: 'bool',
      placeholder: 'text',
      maxLength: 'number',
      name: 'text',
    },
    callback: 'onEdit',
  },
  'image-view': {
    inputs: { src: 'text', alt: 'text', decorative: 'bool', fit: 'text' },
    callback: 'onStatus',
  },
  'file-picker': {
    inputs: { accept: 'text', multiple: 'bool', disabled: 'bool' },
    callback: 'onSelection',
  },
} as const;
export type NativeKind = keyof typeof nativeControls;
export interface NativeControl {
  readonly kind: NativeKind;
  readonly source: SourceSpan;
  readonly inputs: readonly ChildProp[];
  readonly lineMode?: 'single' | 'multiline';
  readonly callback?: string;
  readonly reset?: string;
}
export function nativeTag(control: NativeControl): 'input' | 'textarea' | 'img' {
  if (control.kind === 'image-view') return 'img';
  return control.lineMode === 'multiline' ? 'textarea' : 'input';
}
export function timerTasks(body: ComponentBody, externs: readonly ExternIR[]): string[] {
  const timers = new Set(externs.filter((e) => e.intrinsic === 'delay').map((e) => e.binding.id));
  return body.behaviors
    .filter(
      (fn) =>
        fn.phase === 'task' &&
        fn.blocks.some((b) => b.end.kind === 'await' && timers.has(b.end.extern))
    )
    .map((fn) => fn.binding.id);
}

export interface ComponentBody {
  readonly presentation?: readonly PresentationBinding[];
  readonly nativeControl?: NativeControl;
  readonly anatomy?: AnatomyBody;
  readonly traits?: PortableTraits;
  readonly rules?: readonly StyleRule[];
  readonly materialRules?: readonly MaterialRule[];
  /** Resolved definition ID in the compilation unit. */
  readonly id: string;
  /** Public component binding selected from the resolved module export. */
  readonly name: string;
  /** Authored definePrototype metadata, independent of the host binding. */
  readonly prototypeName?: string;
  readonly source: SourceSpan;
  readonly props: readonly InputBinding[];
  readonly consumes: readonly ContextRead[];
  readonly provides: readonly ContextProvide[];
  readonly fields: readonly InitialField[];
  readonly signals: readonly Binding[];
  /** Controlled prop-signal pairs in registration order; absent means none.
   * Each pair links an optional presence input to a signal of that value domain. */
  readonly controlled?: readonly ControlledPair[];
  readonly behaviors: readonly Behavior[];
  readonly tasks: readonly TaskIR[];
  readonly created: readonly string[];
  readonly unmounted?: readonly string[];
  readonly observers?: readonly ChangeObserver[];
  /** Owned registrations in source order. An omitted scope binds to the root.
   * A button with only a native activation can use its existing `view.activate`. */
  readonly connections?: readonly EventConnection[];
  readonly projections: readonly NamedBehavior[];
  readonly actions: readonly NamedBehavior[];
  readonly view: RootView;
}

export function ownerActions(body: ComponentBody): string[] {
  return [
    ...body.created,
    ...(body.presentation?.flatMap((op) => (op.callback ? [op.callback] : [])) ?? []),
    ...(body.nativeControl?.callback ? [body.nativeControl.callback] : []),
    ...(body.anatomy?.subscriptions.map(({ fn }) => fn) ?? []),
    ...(body.traits?.focus ? [body.traits.focus.publish] : []),
    ...(body.traits?.preferences ? [body.traits.preferences.publish] : []),
    ...(body.traits?.accessible?.activate ? [body.traits.accessible.activate] : []),
    ...(body.traits?.controlLabel?.kind === 'target' ? [body.traits.controlLabel.activate] : []),
    ...(body.unmounted ?? []),
    ...(body.observers ?? []).map(({ fn }) => fn),
  ];
}

export function watchedValues(body: ComponentBody): string[] {
  return body.observers?.flatMap(({ watched }) => watched) ?? [];
}

export function inputPredicates(body: ComponentBody): string[] {
  return body.connections?.flatMap(({ response }) => (response ? [response.when] : [])) ?? [];
}

export interface ComponentIR extends ComponentBody {
  readonly version: 5;
  readonly families?: readonly AnatomyFamilyIR[];
  /** A declaration's own fields and payloads can reference only earlier entries. */
  readonly types: readonly DataType[];
  readonly keys: readonly ContextKeyIR[];
  readonly externs: readonly ExternIR[];
  /** Linked bodies share this root's data and nominal Context key tables. */
  readonly components: readonly ComponentBody[];
}
