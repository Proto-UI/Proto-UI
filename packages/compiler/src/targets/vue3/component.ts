import {
  binding,
  viewValues,
  publishView,
  renderRevision,
  commitView,
  rendererFor,
  presentedChildren,
} from '../typescript/presentation.ts';
import { updateNativeControl } from '../typescript/traits.ts';
import { nativeTag } from '../component-ir.ts';
import { hasSlot } from '../view.ts';
import { geometryAttributes, geometryChoice } from '../typescript/geometry.ts';
import {
  TRAIT_MODULES,
  TRIGGER_PARENT,
  focusMethod,
  localTrait,
  needsInputView,
  passesTrigger,
  rootAttributes,
  styleTokens,
  traitLocals,
  traitProps,
} from '../typescript/traits.ts';
import ts from 'typescript';
import { anatomyInputs, claims } from '../typescript/anatomy.ts';
import type { ResolvedSegment } from '../../middle/segments.ts';
import { eventName } from '../../middle/target.ts';
import type { ElementView, Geometry, SourceSpan } from '../component-ir.ts';
import {
  Names,
  arrow,
  atSource,
  atViewSource,
  block,
  call,
  constDecl,
  f,
  id,
  key,
  member,
  object,
  param,
  property,
  semanticExport,
  signature,
  str,
  typeRef,
} from '../typescript/ast.ts';
import { emitValueBehavior, invoke, type Environment } from '../typescript/behavior.ts';
import { INPUT_SUPPORT, inputView } from '../typescript/events.ts';
import { hostEvent, type SegmentTarget } from '../typescript/module.ts';
import {
  nativeTaskDeclarations,
  nativeTaskGroups,
  NATIVE_TASK_LOCALS,
  retireNativeTasks,
} from '../typescript/native-tasks.ts';
import { origin, type TsProgram } from '../typescript/program.ts';
import { declareSegmentAction, type SegmentHost } from '../typescript/segments.ts';
import {
  hasInputs,
  publicParameters,
  readAppearanceInput,
  readHostInput,
} from '../typescript/surface.ts';
import type { TsHost, TsUnit } from '../typescript/unit.ts';
import { unsupportedHostName } from '../validation/diagnostic.ts';
import {
  cellRecord,
  cellTypes,
  inputsType,
  planCells,
  propOptions,
  publicTypes,
  publishCells,
  readsProps,
  vuePropName,
  watchInputs,
  type StyleType,
  type VueCell,
} from '../vue/common.ts';

const HOST: TsHost = {
  target: 'vue3',
  label: 'Vue',
  modules: {
    vue: [
      'CSSProperties',
      'InjectionKey',
      'PropType',
      'ShallowRef',
      'defineComponent',
      'Teleport',
      'h',
      'inject',
      'onActivated',
      'onBeforeUnmount',
      'onDeactivated',
      'onMounted',
      'watchEffect',
      'provide',
      'shallowRef',
      'watch',
    ],
    ...TRAIT_MODULES,
    '@proto.ui/compiler/support/elements': INPUT_SUPPORT,
    '@proto.ui/compiler/support/context': ['requireProvider'],
    '@proto.ui/compiler/support/actions': [
      'ActionDispatch',
      'ActionFailure',
      'InputLease',
      'LiveInputs',
      'committed',
      'deferAction',
      'dispatchAction',
      'dispatchViewCleanup',
      'disposed',
      'finishAction',
      'observeCallback',
      'observeNativeAction',
      'observeNativeActions',
      'sendSignal',
      'sendSignals',
    ],
    '@proto.ui/compiler/support/owned-tasks': [
      'OwnedTaskGroup',
      'TaskControl',
      'TaskExit',
      'checkTaskResult',
      'observeNativeTask',
    ],
    '@proto.ui/compiler/support/values': [
      'HostValueError',
      'InputPresence',
      'acceptedInputs',
      'missingInput',
      'numberFromBits',
      'omittedInput',
      'ownMember',
      'presentInput',
      'readBool',
      'readCallback',
      'readNumber',
      'readObject',
      'readText',
      'readEnum',
      'readTokens',
      'readTextList',
      'readUnit',
      'sameTokens',
    ],
  },
  locals: [
    '$props',
    '$self',
    '$inputs',
    '$emit',
    '$expose',
    '$read',
    '$published',
    '$owner',
    '$handle',
    '$before',
    '$after',
    '$viewActive',
    '$inputRoot',
    '$endView',
    '$geometry',
    '$presence',
    '$window',
    '$refresh',
    '$refreshTick',
    '$rendered',
    '$windowRequest',
    '$portalOwner',
    '$ticket',
    '$overlay',
    '$nativeControl',
    '$triggerRoute',
    '$labelParticipant',
    '$focusTarget',
    '$preferences',
    '$material',
    '$slots',
    '$key',
    '$index',
    '$facts',
    '$candidates',
    '$parts',
    '$domain',
    '$values',
    '$part',
    'HTMLElement',
    ...NATIVE_TASK_LOCALS,
  ],
  reservedProps: [
    'key',
    'ref',
    'ref_for',
    'ref_key',
    'class',
    'style',
    'is',
    'slot',
    'onVnodeBeforeMount',
    'onVnodeMounted',
    'onVnodeBeforeUpdate',
    'onVnodeUpdated',
    'onVnodeBeforeUnmount',
    'onVnodeUnmounted',
  ],
  signalListenerProps: true,
  propName: vuePropName,
};

export interface VueControlledSignal {
  readonly declaredEvent: string;
  readonly updateEvent: string;
  readonly source: SourceSpan;
}

/**
 * Vue keeps state in refs, which are readable where they are written, and keeps
 * props current itself. So an instance is its refs and a lease over the live
 * props, with no second copy of anything.
 */
export interface VuePlan {
  readonly program: TsProgram;
  readonly segments: ReadonlyMap<string, ResolvedSegment>;
  readonly controlled: ReadonlyMap<string, VueControlledSignal>;
  readonly instanceType: string;
  /** Instance member that holds the published inputs. */
  readonly lease: string;
  readonly tasks: string;
  /** Instance member of each field that is held on its own. */
  readonly members: ReadonlyMap<string, string>;
  /** The publication cell of each field that is held in one, as one ref of a frozen record. */
  readonly cells: ReadonlyMap<string, VueCell>;
  /** Instance member that reads each consumed Context value from its provider. */
  readonly consumed: ReadonlyMap<string, string>;
}

const self = () => id('$self');
const cssProperties: StyleType = (program) => program.useType('CSSProperties');

function planVue(
  program: TsProgram,
  segments: ReadonlyMap<string, ResolvedSegment>,
  grouped: readonly (readonly string[])[]
): VuePlan {
  for (const prop of program.ir.props) {
    if (prop.name.startsWith('$')) {
      unsupportedHostName(
        HOST.target,
        prop.name,
        prop.source,
        'Vue 3 reserves $-prefixed prop names.',
        [prop.id]
      );
    }
  }
  const propSpellings = new Map(program.ir.props.map((prop) => [vuePropName(prop.name), prop.id]));
  const signalEvents = new Map(
    program.ir.signals.map((signal) => [hostEvent(program, signal.id), signal])
  );
  const controlled = new Map<string, VueControlledSignal>();
  for (const pair of program.ir.controlled ?? []) {
    const prop = program.props.get(pair.prop)!;
    const modelProp = vuePropName(prop.name);
    const updateEvent = `update:${modelProp}`;
    const declaredEvent = hostEvent(program, pair.signal);
    const otherSignal = signalEvents.get(updateEvent);
    if (otherSignal && otherSignal.id !== pair.signal) {
      unsupportedHostName(
        HOST.target,
        prop.name,
        pair.source,
        `Signal ${JSON.stringify(otherSignal.name)} already claims the v-model event ${JSON.stringify(updateEvent)}.`,
        [pair.prop, otherSignal.id]
      );
    }
    const listenerProp = vuePropName(eventName('onCamelCase', updateEvent));
    const collidingProp = propSpellings.get(listenerProp);
    if (collidingProp !== undefined) {
      unsupportedHostName(
        HOST.target,
        prop.name,
        pair.source,
        `The v-model listener prop ${JSON.stringify(listenerProp)} collides with another prop.`,
        [collidingProp, pair.prop]
      );
    }
    controlled.set(pair.signal, { declaredEvent, updateEvent, source: pair.source });
  }
  const names = new Names();
  const members = new Map<string, string>();
  const inCell = new Set(grouped.flat());
  for (const { binding } of program.ir.fields)
    if (!inCell.has(binding.id))
      members.set(binding.id, names.take(program.fieldKeys.get(binding.id)!));
  const instanceType = program.names.take(`${program.component}Instance`);
  const lease = names.take('inputs');
  const tasks = names.take('taskGroups');
  const consumed = new Map<string, string>();
  for (const { binding } of program.ir.consumes) consumed.set(binding.id, names.take(binding.name));
  return {
    program,
    segments,
    controlled,
    members,
    instanceType,
    lease,
    tasks,
    cells: planCells(program, grouped, names),
    consumed,
  };
}

function needsInstance(plan: VuePlan): boolean {
  return plan.program.hasOwner;
}

/** A provider hands down a function that reads its current value. Vue tracks what
 * the function reads, so a consumer's render follows the provider's state. */
function providedType(
  program: TsProgram,
  type: Parameters<TsProgram['data']['type']>[0]
): ts.TypeNode {
  return f.createFunctionTypeNode(undefined, [], program.data.type(type));
}

/** One injection key per nominal Context key: a symbol, so equal labels stay apart. */
function contextKeys(unit: TsUnit): ts.Statement[] {
  const declarations: ts.Statement[] = [];
  const exports: ts.ExportSpecifier[] = [];
  for (const { key, name } of unit.keys.values()) {
    const provided = f.createFunctionTypeNode(undefined, [], unit.data.type(key.binding.type));
    const declared = f.createVariableDeclaration(
      name,
      undefined,
      unit.useType('InjectionKey', provided),
      call(id('Symbol'), str(key.debugName))
    );
    declarations.push(
      atSource(
        f.createVariableStatement(
          undefined,
          f.createVariableDeclarationList([declared], ts.NodeFlags.Const)
        ),
        key.binding.source
      )
    );
    if (key.exportName !== undefined) exports.push(semanticExport(name, key.exportName));
  }
  if (exports.length)
    declarations.push(f.createExportDeclaration(undefined, false, f.createNamedExports(exports)));
  return declarations;
}

function leaseType(program: TsProgram): ts.TypeNode {
  return program.useType(
    'InputLease',
    hasInputs(program)
      ? typeRef(program.inputsType)
      : f.createKeywordTypeNode(ts.SyntaxKind.UndefinedKeyword)
  );
}

function instanceType(plan: VuePlan): ts.Statement[] {
  const { program } = plan;
  if (!needsInstance(plan)) return [];
  const members: ts.TypeElement[] = [signature(plan.lease, leaseType(program))];
  if (program.taskKeys.size) members.push(signature(plan.tasks, typeRef(program.tasksType)));
  for (const { binding } of program.ir.consumes)
    members.push(
      atSource(
        signature(plan.consumed.get(binding.id)!, providedType(program, binding.type)),
        binding.source
      )
    );
  const declared = new Set<VueCell>();
  for (const { binding } of program.ir.fields) {
    const cell = plan.cells.get(binding.id);
    if (cell) {
      if (declared.has(cell)) continue;
      declared.add(cell);
      members.push(signature(cell.member, program.useType('ShallowRef', typeRef(cell.type))));
      continue;
    }
    const type = program.data.type(binding.type);
    const held = program.written.has(binding.id) ? program.useType('ShallowRef', type) : type;
    members.push(atSource(signature(plan.members.get(binding.id)!, held), binding.source));
  }
  return [
    ...cellTypes(program, plan.cells),
    f.createInterfaceDeclaration(undefined, plan.instanceType, undefined, undefined, members),
  ];
}

/** The record a cell holds now. */
function recordOf(holder: ts.Expression, cell: VueCell): ts.Expression {
  return member(member(holder, cell.member), 'value');
}

function fieldOf(plan: VuePlan, holder: ts.Expression, field: string): ts.Expression {
  // A consumed Context value is read from its provider each time.
  const consumed = plan.consumed.get(field);
  if (consumed !== undefined) return call(member(holder, consumed));
  const cell = plan.cells.get(field);
  if (cell) return member(recordOf(holder, cell), plan.program.fieldKeys.get(field)!);
  const held = member(holder, plan.members.get(field)!);
  return plan.program.written.has(field) ? member(held, 'value') : held;
}

/** Reads of published state from an instance record. */
function published(plan: VuePlan): Environment {
  const { program } = plan;
  return {
    inputs: id('$inputs'),
    read(binding) {
      const prop = program.props.get(binding);
      return prop ? member(id('$inputs'), prop.name) : fieldOf(plan, self(), binding);
    },
  };
}

function segmentHost(plan: VuePlan): SegmentHost {
  const { program } = plan;
  const listener = (signal: string) => member(id('$inputs'), program.callbacks.get(signal)!);
  return {
    field: (field) => fieldOf(plan, self(), field),
    dispatch: (fn) => dispatch(plan, fn, []),
    // Vue compares a ref's value by Object.is and notifies its readers.
    notifies: () => true,
    write: (field, value) => [
      f.createExpressionStatement(f.createAssignment(fieldOf(plan, self(), field), value)),
    ],
    // A sync watcher runs inside a ref write, so a cell changes in one write.
    ...(plan.cells.size && {
      publish: (writes, single, within) =>
        publishCells(program, plan.cells, (cell) => recordOf(self(), cell), writes, single, within),
    }),
    emit(signal, value) {
      return [f.createReturnStatement(call(program.use('sendSignal'), listener(signal), value))];
    },
    orderedSignal: (signal, value) => call(listener(signal), value),
    taskGroup: (name) => member(member(self(), plan.tasks), name),
  };
}

function readInputs(plan: VuePlan, emitters: ReadonlyMap<string, string>): ts.Expression {
  const { program } = plan;
  const items: ts.ObjectLiteralElementLike[] = program.ir.props.map((prop) => {
    const raw = member(id('$props'), vuePropName(prop.name));
    return property(prop.name, readHostInput(program, prop, raw));
  });
  items.push(...anatomyInputs(program));
  for (const [name] of traitProps(program)) items.push(property(name, member(id('$props'), name)));
  for (const signal of program.ir.signals) {
    const name = program.callbacks.get(signal.id)!;
    const local = emitters.get(signal.id)!;
    items.push(
      name === local ? f.createShorthandPropertyAssignment(name) : property(name, id(local))
    );
  }
  if (program.ir.projections.length)
    items.push(
      property('appearance', readAppearanceInput(program, member(id('$props'), 'appearance')))
    );
  return f.createArrowFunction(
    undefined,
    undefined,
    [],
    typeRef(program.inputsType),
    undefined,
    f.createParenthesizedExpression(object(items))
  );
}

function dispatch(plan: VuePlan, fn: string, args: ts.Expression[]): ts.Expression {
  return call(id(plan.program.functions.get(fn)!.name), self(), ...args);
}

function view(plan: VuePlan, element: ElementView, environment: Environment): ts.Expression {
  const { program } = plan;
  const content = () =>
    f.createBinaryExpression(
      f.createCallChain(
        member(id('$slots'), 'default'),
        f.createToken(ts.SyntaxKind.QuestionDotToken),
        undefined,
        []
      ),
      ts.SyntaxKind.QuestionQuestionToken,
      f.createArrayLiteralExpression()
    );
  if (program.transparentSlot && element === program.ir.view) return content();
  const attributes: ts.PropertyAssignment[] = [];
  if (element.kind === 'svg') attributes.push(...geometryAttributes(program, element, environment));
  if (element.tag === 'button') attributes.push(property('type', str('button')));
  for (const [name, value] of rootAttributes(program, element, environment))
    attributes.push(property(name, value));
  const tokens = styleTokens(program, element, environment);
  if (tokens) attributes.push(property('class', tokens));
  if (element.disabled !== undefined)
    attributes.push(
      property('disabled', invoke(program.functions.get(element.disabled)!, [], environment))
    );
  if (
    element.activate !== undefined &&
    (element !== program.ir.view || !program.ir.traits?.trigger)
  ) {
    const active = call(member(member(self(), plan.lease), 'active'));
    const body: ts.Statement[] = [
      f.createIfStatement(
        f.createPrefixUnaryExpression(ts.SyntaxKind.ExclamationToken, active),
        f.createReturnStatement()
      ),
    ];
    if (element.disabled !== undefined) {
      const guard = program.functions.get(element.disabled)!;
      if (readsProps(program, guard)) body.push(constDecl('$inputs', call(id('$published'))));
      body.push(f.createIfStatement(invoke(guard, [], published(plan)), f.createReturnStatement()));
    }
    body.push(
      f.createExpressionStatement(
        call(program.use('observeNativeAction'), dispatch(plan, element.activate, []))
      )
    );
    const guard = f.createIfStatement(
      f.createPrefixUnaryExpression(ts.SyntaxKind.ExclamationToken, id('$viewActive')),
      f.createReturnStatement()
    );
    attributes.push(property('onClick', arrow([], block([guard, ...body]))));
  }
  if (element === program.ir.view && needsInputView(program.ir))
    attributes.push(property('ref', id('$inputRoot')));
  if (element === program.ir.view && program.ir.projections.length) {
    const projection = object(
      program.ir.projections.map(({ name, fn }) =>
        property(name, invoke(program.functions.get(fn)!, [], environment))
      )
    );
    const appearance = f.createCallChain(
      member(id('$inputs'), 'appearance'),
      f.createToken(ts.SyntaxKind.QuestionDotToken),
      undefined,
      [call(member(id('Object'), 'freeze'), projection)]
    );
    attributes.push(property('style', appearance));
  }
  const renderGeometry = (child: Geometry): ts.Expression =>
    child.kind === 'svg'
      ? view(plan, child, environment)
      : geometryChoice(
          child,
          invoke(program.functions.get(child.selector)!, [], environment),
          renderGeometry
        );
  const children = element.children.map((child) => {
    if (child.kind === 'slot') return f.createSpreadElement(content());
    if (child.kind === 'geometry-choice') return f.createSpreadElement(renderGeometry(child));
    if (child.kind === 'element' || child.kind === 'svg') return view(plan, child, environment);
    if (child.kind === 'text')
      return atViewSource(
        invoke(program.functions.get(child.value)!, [], environment),
        child.source
      );
    const props = [property('key', invoke(program.functions.get(child.key)!, [], environment))];
    if (passesTrigger(program, child.component))
      props.push(property(TRIGGER_PARENT, localTrait('triggerRoute')));
    for (const prop of child.props)
      props.push(
        atSource(
          property(prop.name, invoke(program.functions.get(prop.fn)!, [], environment)),
          prop.source
        )
      );
    return atViewSource(
      call(
        program.use('h'),
        id(program.unit.bodies.get(child.component)!.component),
        object(props),
        ...(program.unit.windowRenderers.has(child.component)
          ? [object([property('item', rendererFor('vue3'))])]
          : [])
      ),
      child.source
    );
  });
  const node = call(
    program.use('h'),
    str(element.tag === 'native-control' ? nativeTag(program.ir.nativeControl!) : element.tag),
    attributes.length ? object(attributes) : f.createNull(),
    element === program.ir.view && program.ir.presentation
      ? presentedChildren(program, environment, children)
      : f.createArrayLiteralExpression(children)
  );
  return atViewSource(node, element.source);
}

function component(plan: VuePlan): ts.Statement[] {
  const { program } = plan;
  const { ir } = program;
  const setup: ts.Statement[] = traitLocals(program).map(([name, expr]) =>
    constDecl(`$${name}`, expr)
  );
  for (const c of claims(program)) {
    const participant = localTrait(c.slot);
    const bind =
      c.role === 'root'
        ? call(program.use('provide'), id(c.channel), member(participant, 'domain'))
        : call(
            member(participant, 'bind'),
            f.createCallExpression(
              program.use('inject'),
              [program.useType('PartDomain', typeRef(c.table))],
              [id(c.channel)]
            )
          );
    setup.push(f.createExpressionStatement(bind));
  }
  if (ir.traits?.controlLabel) {
    const input = member(id('$props'), 'instanceAssociations');
    setup.push(
      f.createExpressionStatement(
        call(
          program.use('watch'),
          arrow(
            [],
            f.createArrayLiteralExpression([
              input,
              f.createPropertyAccessChain(
                input,
                f.createToken(ts.SyntaxKind.QuestionDotToken),
                'controlLabel'
              ),
            ])
          ),
          arrow([], call(member(localTrait('labelParticipant'), 'update'), input)),
          object([property('immediate', f.createTrue())])
        )
      )
    );
  }
  if (ir.traits?.preferences) {
    const pref = member(id('$props'), 'preferenceSource');
    setup.push(
      f.createExpressionStatement(
        call(
          program.use('watch'),
          arrow([], pref),
          arrow([], call(member(localTrait('preferences'), 'update'), pref)),
          object([property('immediate', f.createTrue())])
        )
      )
    );
  }
  if (binding(program, 'material')) {
    const pref = member(id('$props'), 'preferenceSource');
    const provider = member(id('$props'), 'materialProvider');
    setup.push(
      f.createExpressionStatement(
        call(
          program.use('watch'),
          arrow([], f.createArrayLiteralExpression([pref, provider])),
          arrow([], call(member(localTrait('material'), 'update'), pref, provider)),
          object([property('immediate', f.createTrue())])
        )
      )
    );
  }
  if (program.viewBindings.some((binding) => binding.role === 'activate')) {
    const active = id('$viewActive');
    setup.push(
      f.createVariableStatement(
        undefined,
        f.createVariableDeclarationList(
          [f.createVariableDeclaration(active, undefined, undefined, f.createTrue())],
          ts.NodeFlags.Let
        )
      )
    );
    setup.push(
      f.createExpressionStatement(
        call(program.use('onActivated'), arrow([], f.createAssignment(active, f.createTrue())))
      )
    );
    setup.push(
      f.createExpressionStatement(
        call(program.use('onDeactivated'), arrow([], f.createAssignment(active, f.createFalse())))
      )
    );
  }
  const inputs = hasInputs(program);
  const names = program.names.scope();
  if (inputs) {
    // A signal leaves through Vue's own emit, which finds the listener at that moment.
    const emitters = new Map<string, string>();
    for (const signal of ir.signals) {
      const local = names.take(program.callbacks.get(signal.id)!);
      emitters.set(signal.id, local);
      const value = param('value', program.data.type(signal.type));
      const declared = hostEvent(program, signal.id);
      const pair = plan.controlled.get(signal.id);
      const deliver =
        pair && pair.updateEvent !== declared
          ? block([
              f.createExpressionStatement(call(id('$emit'), str(declared), id('value'))),
              f.createExpressionStatement(call(id('$emit'), str(pair.updateEvent), id('value'))),
            ])
          : call(id('$emit'), str(declared), id('value'));
      setup.push(constDecl(local, arrow([value], deliver)));
    }
    setup.push(constDecl('$read', readInputs(plan, emitters)));
    setup.push(
      constDecl(
        '$published',
        program.fixed.length
          ? call(program.use('acceptedInputs'), id('$read'), id(program.checkFixed))
          : id('$read')
      )
    );
    // A field initializer reads the first inputs and the fields declared before it.
    if (ir.fields.some((field) => readsProps(program, program.functions.get(field.init)!)))
      setup.push(constDecl('$inputs', call(id('$published'))));
  }
  const locals = new Map<string, string>();
  const cellLocals = new Map<VueCell, string>();
  // A cell exists once its last field is initialized. Until then an initializer
  // that reads one of its fields reads the constant that holds the initial value.
  const initials = new Map<string, ts.Expression>();
  const local = (field: string): ts.Expression => {
    const cell = plan.cells.get(field);
    if (!cell)
      return program.written.has(field)
        ? member(id(locals.get(field)!), 'value')
        : id(locals.get(field)!);
    const built = cellLocals.get(cell);
    return built
      ? member(member(id(built), 'value'), program.fieldKeys.get(field)!)
      : initials.get(field)!;
  };
  const readByInitializer = new Set(
    ir.fields.flatMap((field) => [...program.functions.get(field.init)!.captures])
  );
  const environment: Environment = {
    read(dep) {
      const prop = program.props.get(dep);
      if (prop) return member(id('$inputs'), prop.name);
      return plan.consumed.has(dep) ? call(id(locals.get(dep)!)) : local(dep);
    },
  };
  const instance: ts.ObjectLiteralElementLike[] = [];
  // Vue resolves the nearest provider in the logical tree, through a Teleport too.
  for (const { binding, key: keyId } of ir.consumes) {
    const { key, name: channel } = program.unit.keys.get(keyId)!;
    const name = names.take(binding.name);
    const found = call(program.use('inject'), id(channel), id('undefined'));
    const required = call(
      program.use('requireProvider'),
      found,
      str(key.debugName),
      origin(program.ir.name, binding)
    );
    setup.push(atSource(constDecl(name, required), binding.source));
    locals.set(binding.id, name);
    const held = plan.consumed.get(binding.id)!;
    instance.push(
      held === name ? f.createShorthandPropertyAssignment(name) : property(held, id(name))
    );
  }
  for (const { binding, init } of ir.fields) {
    const initial = invoke(program.functions.get(init)!, [], environment);
    const cell = plan.cells.get(binding.id);
    if (cell) {
      if (readByInitializer.has(binding.id)) {
        const held = names.take(binding.name);
        setup.push(atSource(constDecl(held, initial), binding.source));
        initials.set(binding.id, id(held));
      } else initials.set(binding.id, initial);
      if (!cell.fields.every((field) => initials.has(field))) continue;
      const name = names.take(cell.member);
      const record = cellRecord(
        program,
        cell.fields.map((field) => ({ field, value: initials.get(field)! }))
      );
      setup.push(
        constDecl(
          name,
          f.createCallExpression(program.use('shallowRef'), [typeRef(cell.type)], [record])
        )
      );
      cellLocals.set(cell, name);
      instance.push(
        cell.member === name
          ? f.createShorthandPropertyAssignment(name)
          : property(cell.member, id(name))
      );
      continue;
    }
    const name = names.take(binding.name);
    setup.push(
      atSource(
        constDecl(
          name,
          program.written.has(binding.id) ? call(program.use('shallowRef'), initial) : initial
        ),
        binding.source
      )
    );
    locals.set(binding.id, name);
    const held = plan.members.get(binding.id)!;
    instance.push(
      held === name ? f.createShorthandPropertyAssignment(name) : property(held, id(name))
    );
  }
  if (needsInstance(plan)) {
    const read = inputs ? id('$published') : arrow([], id('undefined'));
    setup.push(
      constDecl('$owner', f.createNewExpression(program.use('LiveInputs'), undefined, [read]))
    );
    // Suspense can discard post-render hooks when it replaces a pending branch.
    const release = call(member(id('$owner'), 'release'));
    const end =
      ir.unmounted?.length || ir.traits?.focus || ir.traits?.preferences || ir.presentation
        ? [f.createExpressionStatement(call(id('$endView'), f.createNull()))]
        : [];
    if (program.taskKeys.size) {
      const groups = nativeTaskGroups(program, segmentHost(plan), id('$owner'));
      setup.push(
        f.createVariableStatement(
          undefined,
          f.createVariableDeclarationList(
            [f.createVariableDeclaration('$tasks', undefined, typeRef(program.tasksType), groups)],
            ts.NodeFlags.Const
          )
        )
      );
      instance.push(property(plan.tasks, id('$tasks')));
      setup.push(
        f.createExpressionStatement(
          call(
            program.use('onBeforeUnmount'),
            arrow(
              [],
              block([
                ...end,
                f.createExpressionStatement(release),
                ...retireNativeTasks(program, id('$tasks')),
              ])
            )
          )
        )
      );
    } else {
      setup.push(
        f.createExpressionStatement(
          call(
            program.use('onBeforeUnmount'),
            arrow([], end.length ? block([...end, f.createExpressionStatement(release)]) : release)
          )
        )
      );
    }
    const record = object([property(plan.lease, id('$owner')), ...instance]);
    setup.push(
      f.createVariableStatement(
        undefined,
        f.createVariableDeclarationList(
          [f.createVariableDeclaration('$self', undefined, typeRef(plan.instanceType), record)],
          ts.NodeFlags.Const
        )
      )
    );
  }
  if (program.hasHandle) {
    const members: ts.ObjectLiteralElementLike[] = focusMethod(program);
    for (const { name, fn } of ir.projections) {
      const projection = program.functions.get(fn)!;
      // Reading the lease also rejects a released instance.
      const read = call(member(member(self(), plan.lease), 'read'));
      const body: ts.Statement[] = [
        readsProps(program, projection)
          ? constDecl('$inputs', read)
          : f.createExpressionStatement(read),
      ];
      body.push(f.createReturnStatement(invoke(projection, [], published(plan))));
      members.push(
        f.createGetAccessorDeclaration(undefined, key(name), [], undefined, block(body))
      );
    }
    for (const { name, fn } of ir.actions) {
      const params = publicParameters(program, program.functions.get(fn)!.fn.params);
      const args = params.map((p) => p.name as ts.Identifier);
      members.push(
        f.createMethodDeclaration(
          undefined,
          undefined,
          key(name),
          undefined,
          undefined,
          params,
          undefined,
          block([f.createReturnStatement(dispatch(plan, fn, args))])
        )
      );
    }
    setup.push(
      f.createVariableStatement(
        undefined,
        f.createVariableDeclarationList(
          [
            f.createVariableDeclaration(
              '$handle',
              undefined,
              typeRef(program.handleType),
              object(members)
            ),
          ],
          ts.NodeFlags.Const
        )
      )
    );
    setup.push(f.createExpressionStatement(call(id('$expose'), id('$handle'))));
  }
  setup.push(...watchInputs(program, segmentHost(plan), id('$owner'), id('$props'), true));
  if (ir.nativeControl)
    setup.push(
      f.createExpressionStatement(
        call(
          program.use('watchEffect'),
          arrow(
            [],
            block([
              ...(inputs ? [constDecl('$inputs', call(id('$published')))] : []),
              f.createExpressionStatement(updateNativeControl(program, environment)),
            ])
          ),
          object([property('flush', str('post'))])
        )
      )
    );
  const overlay = binding(program, 'overlay');
  if (overlay)
    setup.push(
      constDecl(
        '$portalOwner',
        f.createCallExpression(program.use('shallowRef'), [typeRef('HTMLElement')], [])
      )
    );
  const rendering = binding(program, 'window') || binding(program, 'presence');
  if (rendering)
    setup.push(
      constDecl('$refreshTick', call(program.use('shallowRef'), f.createNumericLiteral(0))),
      constDecl(
        '$refresh',
        arrow([], f.createPostfixIncrement(member(id('$refreshTick'), 'value')))
      )
    );
  if (ir.presentation) {
    const values = viewValues(program, environment);
    const read = arrow(
      [],
      block([
        ...(inputs ? [constDecl('$inputs', call(id('$published')))] : []),
        f.createReturnStatement(f.createArrayLiteralExpression(values)),
      ])
    );
    const publish = arrow(
      [],
      block([
        ...(inputs ? [constDecl('$inputs', call(id('$published')))] : []),
        f.createExpressionStatement(publishView(program, values)),
      ])
    );
    setup.push(
      f.createExpressionStatement(
        call(
          program.use('watch'),
          read,
          publish,
          object([property('flush', str('sync')), property('immediate', f.createTrue())])
        )
      )
    );
    const ticket = f.createTypeLiteralNode([
      signature('revision', f.createKeywordTypeNode(ts.SyntaxKind.NumberKeyword)),
      ...(binding(program, 'window')
        ? [
            signature(
              'request',
              f.createUnionTypeNode([
                program.useType('WindowRequest'),
                f.createLiteralTypeNode(f.createNull()),
              ])
            ),
          ]
        : []),
    ]);
    setup.push(
      constDecl('$rendered', f.createCallExpression(program.use('shallowRef'), [ticket], []))
    );
  }
  if (needsInputView(ir)) {
    const root = id('$inputRoot');
    const local =
      ir.unmounted?.length || ir.traits?.focus || ir.traits?.preferences || ir.presentation
        ? '$endView'
        : names.take('bindInputs');
    setup.push(
      constDecl(
        root.text,
        f.createCallExpression(
          program.use('shallowRef'),
          [
            f.createUnionTypeNode([
              typeRef('HTMLElement'),
              f.createLiteralTypeNode(f.createNull()),
            ]),
          ],
          [f.createNull()]
        )
      )
    );
    setup.push(
      constDecl(
        local,
        inputView(
          program,
          published(plan),
          (fn, args) => dispatch(plan, fn, args),
          call(member(id('$owner'), 'read'))
        )
      )
    );
    if (ir.presentation) {
      const ticket = id('$ticket');
      setup.push(
        f.createExpressionStatement(
          call(
            program.use('watchEffect'),
            arrow(
              [],
              block([
                constDecl(ticket.text, member(id('$rendered'), 'value')),
                f.createIfStatement(f.createLogicalNot(ticket), f.createReturnStatement()),
                f.createExpressionStatement(call(id(local), member(root, 'value'))),
                ...commitView(
                  program,
                  member(ticket, 'revision'),
                  member(ticket, 'request'),
                  rendererFor('vue3')
                ),
              ])
            ),
            object([property('flush', str('post'))])
          )
        )
      );
    }
    for (const hook of ['onMounted', 'onActivated', 'onDeactivated', 'onBeforeUnmount']) {
      const target =
        hook === 'onMounted' || hook === 'onActivated' ? member(root, 'value') : f.createNull();
      setup.push(
        f.createExpressionStatement(call(program.use(hook), arrow([], call(id(local), target))))
      );
    }
  }
  if (ir.created.length) {
    const created = ir.created.map((fn) =>
      call(program.use('observeNativeAction'), dispatch(plan, fn, []))
    );
    const run =
      created.length === 1
        ? created[0]!
        : block(created.map((step) => f.createExpressionStatement(step)));
    setup.push(f.createExpressionStatement(call(program.use('onMounted'), arrow([], run))));
  }
  for (const provider of ir.provides) {
    const projection = program.functions.get(provider.fn)!;
    const value = invoke(projection, [], environment);
    const read =
      inputs && readsProps(program, projection)
        ? arrow(
            [],
            block([constDecl('$inputs', call(id('$published'))), f.createReturnStatement(value)])
          )
        : arrow([], value);
    const channel = program.unit.keys.get(provider.key)!.name;
    setup.push(
      atSource(
        f.createExpressionStatement(call(program.use('provide'), id(channel), read)),
        provider.source
      )
    );
  }
  const render: ts.Statement[] = [];
  if (inputs) render.push(constDecl('$inputs', call(id('$published'))));
  if (ir.presentation) {
    if (rendering) render.push(f.createExpressionStatement(member(id('$refreshTick'), 'value')));
    const fields = [property('revision', renderRevision(program, environment))];
    if (binding(program, 'window')) {
      render.push(constDecl('$windowRequest', member(localTrait('window'), 'request')));
      fields.push(property('request', id('$windowRequest')));
    }
    render.push(
      f.createExpressionStatement(
        f.createAssignment(member(id('$rendered'), 'value'), object(fields))
      )
    );
  }
  let rendered = view(plan, ir.view, environment);
  if (overlay) {
    const owner = member(id('$portalOwner'), 'value');
    const dest = call(member(localTrait('overlay'), 'target'), owner);
    const teleport = call(
      program.use('h'),
      program.use('Teleport'),
      object([property('to', dest)]),
      f.createArrayLiteralExpression([rendered])
    );
    rendered = call(
      program.use('h'),
      str('span'),
      object([
        property('ref', id('$portalOwner')),
        property('style', object([property('display', str('contents'))])),
      ]),
      f.createConditionalExpression(
        owner,
        undefined,
        f.createArrayLiteralExpression([teleport]),
        undefined,
        f.createArrayLiteralExpression()
      )
    );
  }
  render.push(f.createReturnStatement(rendered));
  setup.push(f.createReturnStatement(arrow([], block(render))));

  const options: ts.ObjectLiteralElementLike[] = [property('name', str(ir.name))];
  const props = propOptions(program, cssProperties);
  if (props.length) options.push(property('props', object(props)));
  if (ir.signals.length) {
    const emits: ts.PropertyAssignment[] = [];
    for (const signal of ir.signals) {
      const accepts = () =>
        signal.type === 'unit' ? [] : [param('_value', program.data.type(signal.type))];
      const declared = hostEvent(program, signal.id);
      emits.push(
        atSource(
          f.createPropertyAssignment(key(declared), arrow(accepts(), f.createTrue())),
          signal.source
        )
      );
      const pair = plan.controlled.get(signal.id);
      if (pair && pair.updateEvent !== declared) {
        emits.push(
          atSource(
            f.createPropertyAssignment(key(pair.updateEvent), arrow(accepts(), f.createTrue())),
            pair.source
          )
        );
      }
    }
    options.push(property('emits', object(emits)));
  }
  const context: ts.BindingElement[] = [];
  if (hasSlot(ir.view) || program.unit.windowRenderers.has(ir.id))
    context.push(f.createBindingElement(undefined, 'slots', '$slots'));
  if (ir.signals.length) context.push(f.createBindingElement(undefined, 'emit', '$emit'));
  if (program.hasHandle) context.push(f.createBindingElement(undefined, 'expose', '$expose'));
  const parameters = [param(inputs ? '$props' : '_props')];
  if (context.length)
    parameters.push(
      f.createParameterDeclaration(undefined, undefined, f.createObjectBindingPattern(context))
    );
  options.push(
    f.createMethodDeclaration(
      undefined,
      undefined,
      'setup',
      undefined,
      undefined,
      parameters,
      undefined,
      block(setup)
    )
  );
  const declared = atSource(
    constDecl(program.component, call(program.use('defineComponent'), object(options))),
    ir.source
  );
  const exports = [semanticExport(program.component, ir.name)];
  if (ir.projections.length)
    exports.push(semanticExport(program.projectionType, `${ir.name}Projection`, true));
  if (program.hasHandle) exports.push(semanticExport(program.handleType, `${ir.name}Handle`, true));
  return [declared, f.createExportDeclaration(undefined, false, f.createNamedExports(exports))];
}

function printVue(plan: VuePlan): ts.Statement[] {
  const { program } = plan;
  const host = segmentHost(plan);
  const lease = member(self(), plan.lease);
  return [
    ...publicTypes(program),
    ...inputsType(program, cssProperties, true),
    ...instanceType(plan),
    // An inline behavior prints at its uses, and every action is an entry or was resolved into one.
    ...nativeTaskDeclarations(program),
    ...Array.from(program.functions.values())
      .filter((fn) => !fn.inline && fn.fn.phase !== 'action' && fn.fn.phase !== 'task')
      .map((fn) => emitValueBehavior(program, fn)),
    ...Array.from(plan.segments, ([fn, segment]) =>
      declareSegmentAction(program, fn, segment, host, plan.instanceType, lease)
    ),
    ...component(plan),
  ];
}

export const VUE3: SegmentTarget = {
  host: HOST,
  name: 'Vue 3',
  nativeTasks: true,
  contexts: contextKeys,
  print: (program, segments, cells) => printVue(planVue(program, segments, cells)),
};
