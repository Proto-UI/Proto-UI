import { hasSlot } from '../view.ts';
import ts from 'typescript';
import { lookupDataType, ownerActions } from '../component-ir.ts';
import type {
  Behavior,
  Binding,
  Block,
  ComponentBody,
  ElementView,
  InputBinding,
  LiteralValue,
  Value,
} from '../component-ir.ts';
import type { BodyFacts } from '../../middle/analyze.ts';
import type { BehaviorRealization } from '../../middle/pipeline.ts';
import type { ObserverPlan } from '../../middle/observers.ts';
import type { ReentryFacts } from '../../middle/reentry.ts';
import type { StructuredBody } from '../../middle/structure.ts';
import { eventName } from '../../middle/target.ts';
import { orderedBlocks, successors as edgesOf, visitValue } from '../../middle/walk.ts';
import { unsupportedHostName } from '../validate.ts';
import { componentViewBindings, type ViewBinding } from '../view.ts';
import { Names, member, str } from './ast.ts';
import { inlineExpansion, type Environment } from './behavior.ts';
import type { TsData } from './data.ts';
import type { TsUnit } from './unit.ts';

const successors = (block: Block) => edgesOf(block.end);
/** What a run-time error names: the component and its binding, as an author
 * reads them. Source positions are compiler bookkeeping and stay out of shipped strings. */
export function origin(owner: string, binding: Binding): ts.StringLiteral {
  return str(`${owner}.${binding.name}`);
}

export interface FunctionPlan {
  fn: Behavior;
  name: string;
  blocks: Block[];
  /** From the middle end: props, Context values, state and captures the behavior
   * and its callees read, in the order they are passed. */
  captures: ReadonlySet<string>;
  /** From the middle end, each including what callees do. */
  inputs: boolean;
  fields: boolean;
  writes: boolean;
  writtenFields: ReadonlySet<string>;
  emits: boolean;
  tasks: boolean;
  taskBlocks?: ReadonlyMap<
    string,
    { block: Block; name: string; originalParams: readonly Binding[] }
  >;
  taskView?: string;
  /** From the middle end: the body as nested statements, when control nests. */
  structured?: StructuredBody;
  /** From the middle end: print this behavior as an expression at each use. */
  inline?: (args: ts.Expression[], env: Environment) => ts.Expression;
}

export class TsProgram {
  readonly ir: ComponentBody & { readonly view: ElementView };
  readonly transparentSlot: boolean;
  readonly unit: TsUnit;
  readonly names: Names;
  readonly component: string;
  readonly propsType: string;
  readonly projectionType: string;
  readonly handleType: string;
  readonly inputsType: string;
  readonly readInputs: string;
  readonly checkFixed: string;
  readonly fixed: readonly InputBinding[];
  readonly data: TsData;
  readonly fieldsType: string;
  readonly initFields: string;
  readonly sameFields: string;
  readonly props: Map<string, InputBinding>;
  readonly contexts = new Map<
    string,
    {
      binding: Binding;
      key: string;
      sourceName: string;
      valueName: string;
      viewKey: string;
      snapshotKey?: string;
    }
  >();
  readonly viewBindings: readonly ViewBinding[];
  readonly fields = new Map<string, Binding>();
  readonly fieldKeys = new Map<string, string>();
  readonly callbacks = new Map<string, string>();
  readonly listeners = new Map<string, string>();
  readonly functions = new Map<string, FunctionPlan>();
  readonly dispatchers = new Map<string, string>();
  readonly taskKeys = new Map<string, string>();
  readonly tasksType: string;
  readonly written: ReadonlySet<string>;
  /** Set once the body is known to print on host state. */
  host = false;
  readonly reentry?: ReentryFacts;
  readonly observation: ObserverPlan;
  constructor(
    unit: TsUnit,
    ir: ComponentBody,
    facts: BodyFacts,
    realization: ReadonlyMap<string, BehaviorRealization> = new Map(),
    reentry: ReentryFacts | undefined,
    observation: ObserverPlan
  ) {
    this.reentry = reentry;
    this.observation = observation;
    this.unit = unit;
    const slot = ir.view.kind === 'slot';
    // Root listeners and projections need an owned element. Vue 2 also requires one render root.
    this.transparentSlot =
      slot &&
      unit.host.target !== 'vue2' &&
      !ir.anatomy &&
      !ir.rules &&
      !ir.traits &&
      !ir.connections &&
      !ir.unmounted &&
      !ir.tasks.some((task) => task.lifetime === 'view') &&
      !ir.projections.length;
    const view: ElementView =
      ir.view.kind === 'slot'
        ? { kind: 'element', tag: 'div', source: ir.view.source, children: [ir.view] }
        : ir.view;
    this.ir = { ...ir, view };
    this.names = unit.names;
    const body = unit.bodies.get(ir.id)!;
    this.component = body.component;
    this.propsType = body.propsType;
    this.projectionType = body.projectionType;
    this.handleType = body.handleType;
    this.inputsType = this.names.take('Inputs');
    this.readInputs = this.names.take('readInputs');
    this.checkFixed = this.names.take('checkFixedInputs');
    this.fixed = ir.props.filter((prop) => prop.controlMode === 'fixed-instance');
    this.data = unit.data;
    this.fieldsType = this.names.take('Fields');
    this.initFields = this.names.take('initializeFields');
    this.sameFields = this.names.take('sameFields');
    this.tasksType = this.names.take('Tasks');
    const taskNames = new Names();
    for (const task of ir.tasks) this.taskKeys.set(task.fn, taskNames.take(task.fn));
    this.props = new Map(ir.props.map((b) => [b.id, b]));
    this.viewBindings = componentViewBindings(ir);
    const contextKeys = new Names();
    const snapshotNames = new Names([
      ...ir.props.map((prop) => prop.name),
      'appearance',
      'host',
      ...ir.signals.map((signal) => eventName('onCamelCase', signal.name)),
    ]);
    for (const { binding, key } of ir.consumes) {
      this.contexts.set(binding.id, {
        binding,
        key: unit.keys.get(key)!.name,
        sourceName: this.names.take(`source_${binding.name}`),
        valueName: this.names.take(`context_${binding.name}`),
        viewKey: contextKeys.take(binding.name),
        ...(observation.inputDependencies.includes(binding.id) && {
          snapshotKey: snapshotNames.take(`observed_${binding.name}`),
        }),
      });
    }
    const fieldNames = new Names();
    for (const { binding } of ir.fields) {
      this.fields.set(binding.id, binding);
      this.fieldKeys.set(binding.id, fieldNames.take(binding.name));
    }
    const byId = new Map(ir.behaviors.map((fn) => [fn.binding.id, fn]));
    const propName = unit.host.propName ?? ((name: string) => name);
    const propNames = new Map<string, string | null>(
      unit.host.reservedProps.map((key) => [propName(key), null])
    );
    if (unit.host.target === 'react' && hasSlot(ir.view)) propNames.set('children', null);
    if (ir.projections.length) propNames.set('appearance', null);
    if (unit.windowRenderers.has(ir.id) && ['react', 'web-components'].includes(unit.host.target))
      propNames.set('renderItem', null);
    if (ir.traits?.controlLabel) propNames.set(propName('instanceAssociations'), null);
    if (ir.traits?.trigger) propNames.set(propName('puiTriggerParent'), null);
    const hasMaterial = ir.presentation?.some((op) => op.kind === 'material');
    if (ir.traits?.preferences || hasMaterial) propNames.set(propName('preferenceSource'), null);
    if (hasMaterial) propNames.set(propName('materialProvider'), null);
    const claimProp = (name: string, binding: Binding) => {
      const key = propName(name);
      if (propNames.has(key)) {
        const other = propNames.get(key);
        unsupportedHostName(
          unit.host.target,
          name,
          binding.source,
          `This spelling collides with another prop, a ${unit.host.label} carrier, or the projected appearance callback. Give the public binding a distinct name.`,
          other == null ? [binding.id] : [other, binding.id]
        );
      }
      propNames.set(key, binding.id);
    };
    for (const prop of ir.props) {
      claimProp(prop.name, prop);
      if (prop.default) unit.reserveLiteral(prop.default);
    }
    for (const signal of ir.signals) {
      const callback = eventName('onCamelCase', signal.name);
      // A host with listener props spells one per signal; a DOM-event host does not.
      if (unit.host.signalListenerProps) claimProp(callback, signal);
      this.callbacks.set(signal.id, callback);
    }
    const handleNames = new Map(ir.projections.map((p) => [p.name, p.fn]));
    for (const action of ir.actions) {
      if (handleNames.has(action.name))
        unsupportedHostName(
          unit.host.target,
          action.name,
          byId.get(action.fn)!.binding.source,
          'A projection already uses this handle member. Choose a distinct public action name.',
          [handleNames.get(action.name)!, action.fn]
        );
    }

    this.written = facts.written;
    for (const [fnId, known] of facts.behaviors) {
      const fn = byId.get(fnId)!;
      const forms = realization.get(fnId);
      const plan: FunctionPlan = {
        // A behavior that prints at its uses declares nothing, so it claims no module name.
        fn,
        name: forms?.inline ? fn.binding.name : this.names.take(fn.binding.name),
        blocks: orderedBlocks(fn),
        captures: known.reads,
        inputs: known.readsInputs,
        fields: known.touchesFields,
        writes: known.writes,
        writtenFields: known.writtenFields,
        emits: known.emits,
        tasks: known.schedulesTasks,
      };
      if (forms?.structured) plan.structured = forms.structured;
      if (forms?.inline) plan.inline = inlineExpansion(this, plan, forms.inline);
      if (fn.phase === 'task') {
        plan.taskView = this.names.take(`${plan.name}View`);
        plan.taskBlocks = new Map(
          plan.blocks.map((b, i) => [
            b.id,
            {
              block: b,
              name: i ? this.names.take(`${plan.name}Block`) : plan.name,
              originalParams: fn.params,
            },
          ])
        );
      }
      const originals =
        plan.taskBlocks && fn.params.length > 0 && plan.blocks.length > 1
          ? new Map(fn.params.map((binding) => [binding.id, binding]))
          : undefined;
      const readsByBlock = originals && new Map<string, Set<Binding>>();
      let originalReads: Set<Binding> | undefined;
      // What stays here is the printer's own bookkeeping: module constants for
      // literals, and which declared parameters a task continuation still needs.
      const inspect = (value: Value) => {
        if (value.kind === 'local' && originalReads) {
          const parameter = originals!.get(value.id);
          if (parameter) originalReads.add(parameter);
        }
        if (value.kind === 'number' || value.kind === 'tokens') unit.reserveLiteral(value);
      };
      for (const b of plan.blocks) {
        if (readsByBlock && b.id !== fn.entry) {
          originalReads = new Set();
          readsByBlock.set(b.id, originalReads);
        }
        for (const op of b.instructions) {
          if (op.kind === 'invoke' || op.kind === 'start' || op.kind === 'part-effect')
            for (const arg of op.args) visitValue(arg, inspect);
          else if (op.kind !== 'cancel') visitValue(op.value, inspect);
        }
        if (b.end.kind === 'branch') visitValue(b.end.condition, inspect);
        if (b.end.kind === 'presence' || b.end.kind === 'match') visitValue(b.end.value, inspect);
        if (b.end.kind === 'await') for (const arg of b.end.args) visitValue(arg, inspect);
        if (b.end.kind === 'return' && b.end.value) visitValue(b.end.value, inspect);
        for (const edge of successors(b)) for (const arg of edge.args) visitValue(arg, inspect);
      }
      // The entry keeps the task's declared call signature. Each later block
      // needs only originals read there or forwarded to a reachable successor.
      if (readsByBlock && plan.taskBlocks) {
        for (let i = plan.blocks.length - 1; i > 0; i--) {
          const b = plan.blocks[i]!;
          const used = readsByBlock.get(b.id)!;
          for (const edge of successors(b)) {
            for (const parameter of plan.taskBlocks.get(edge.block)!.originalParams)
              used.add(parameter);
          }
          plan.taskBlocks.get(b.id)!.originalParams = fn.params.filter((parameter) =>
            used.has(parameter)
          );
        }
      }
      this.functions.set(fnId, plan);
    }
    // A reachable cancel of a declaration that can never start has no work to
    // withdraw. Its instruction still remains legal and in the authored CFG.
    for (const fn of this.taskKeys.keys()) if (!this.functions.has(fn)) this.taskKeys.delete(fn);
    const publicEntries = new Set([
      ...ir.actions.map((action) => action.fn),
      ...ownerActions(ir),
      ...(ir.connections ?? []).map((connection) => connection.fn),
    ]);
    for (const binding of this.viewBindings)
      if (binding.role === 'activate') publicEntries.add(binding.fn);
    for (const fn of publicEntries)
      this.dispatchers.set(
        fn,
        this.names.take(`dispatch_${this.functions.get(fn)!.fn.binding.name}`)
      );
    for (const signal of facts.emitted) {
      this.listeners.set(signal, this.names.take(`listener_${this.callbacks.get(signal)!}`));
    }
  }

  get hasHandle(): boolean {
    return (
      !!this.ir.nativeControl?.reset ||
      !!this.ir.traits?.focus?.command ||
      this.ir.projections.length + this.ir.actions.length !== 0
    );
  }
  get hasOwner(): boolean {
    return (
      !!this.ir.presentation?.length ||
      !!this.ir.nativeControl ||
      !!this.ir.anatomy ||
      !!this.ir.traits?.trigger ||
      !!this.ir.traits?.controlLabel ||
      this.hasHandle ||
      this.dispatchers.size !== 0 ||
      this.taskKeys.size !== 0 ||
      this.observation.inputDependencies.length !== 0
    );
  }
  get groupsInputs(): boolean {
    return this.hasOwner || this.fixed.length !== 0 || this.ir.provides.length !== 0;
  }

  use(name: string): ts.Identifier {
    return this.unit.use(name);
  }
  useType(name: string, ...args: ts.TypeNode[]): ts.TypeReferenceNode {
    return this.unit.useType(name, ...args);
  }
  literal(value: LiteralValue): ts.Expression {
    return this.unit.literal(value);
  }

  hostInputs(inputs: ts.Expression): ts.Expression {
    return this.unit.host.target === 'react' && this.contexts.size
      ? member(inputs, 'host')
      : inputs;
  }

  binding(id: string): Binding {
    return this.props.get(id) ?? this.fields.get(id) ?? this.contexts.get(id)!.binding;
  }

  guard(binding: Binding, value: ts.Expression): ts.Expression {
    if (lookupDataType(this.unit.ir.types, binding.type)?.kind === 'parts') return value;
    return this.data.read(binding.type, value, origin(this.ir.name, binding));
  }
}
