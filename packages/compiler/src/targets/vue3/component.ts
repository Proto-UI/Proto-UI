import ts from 'typescript';
import type { ResolvedSegment } from '../../middle/segments.ts';
import { eventName } from '../../middle/target.ts';
import type { ElementView, SourceSpan } from '../component-ir.ts';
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
import { DOM_POINTER_EVENTS, rootConnections } from '../typescript/events.ts';
import { hostEvent, type SegmentTarget } from '../typescript/module.ts';
import {
  nativeTaskDeclarations,
  nativeTaskGroups,
  NATIVE_TASK_LOCALS,
  retireNativeTasks,
} from '../typescript/native-tasks.ts';
import type { TsProgram } from '../typescript/program.ts';
import { declareSegmentAction, type SegmentHost } from '../typescript/segments.ts';
import {
  hasInputs,
  publicParameters,
  readAppearanceInput,
  readHostInput,
} from '../typescript/surface.ts';
import type { TsHost } from '../typescript/unit.ts';
import { unsupportedHostName } from '../validation/diagnostic.ts';
import {
  inputsType,
  propOptions,
  publicTypes,
  vuePropName,
  type StyleType,
} from '../vue/common.ts';

const HOST: TsHost = {
  target: 'vue3',
  label: 'Vue',
  modules: {
    vue: [
      'CSSProperties',
      'PropType',
      'ShallowRef',
      'defineComponent',
      'h',
      'onActivated',
      'onBeforeUnmount',
      'onDeactivated',
      'onMounted',
      'shallowRef',
    ],
    '@proto.ui/compiler/support/actions': [
      'ActionDispatch',
      'ActionFailure',
      'InputLease',
      'LiveInputs',
      'dispatchAction',
      'finishAction',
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
      'readTokens',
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
  /** Instance member of each field. */
  readonly members: ReadonlyMap<string, string>;
}

const self = () => id('$self');
const cssProperties: StyleType = (program) => program.useType('CSSProperties');

function planVue(program: TsProgram, segments: ReadonlyMap<string, ResolvedSegment>): VuePlan {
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
  for (const { binding } of program.ir.fields)
    members.set(binding.id, names.take(program.fieldKeys.get(binding.id)!));
  return {
    program,
    segments,
    controlled,
    members,
    instanceType: program.names.take(`${program.component}Instance`),
    lease: names.take('inputs'),
    tasks: names.take('taskGroups'),
  };
}

function needsInstance(plan: VuePlan): boolean {
  return plan.program.hasHandle || plan.segments.size !== 0 || plan.program.taskKeys.size !== 0;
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
  for (const { binding } of program.ir.fields) {
    const type = program.data.type(binding.type);
    const held = program.written.has(binding.id) ? program.useType('ShallowRef', type) : type;
    members.push(atSource(signature(plan.members.get(binding.id)!, held), binding.source));
  }
  return [
    f.createInterfaceDeclaration(undefined, plan.instanceType, undefined, undefined, members),
  ];
}

function fieldOf(plan: VuePlan, holder: ts.Expression, field: string): ts.Expression {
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
    // Vue compares a ref's value by Object.is and notifies its readers.
    notifies: () => true,
    write: (field, value) => [
      f.createExpressionStatement(f.createAssignment(fieldOf(plan, self(), field), value)),
    ],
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
  const attributes: ts.PropertyAssignment[] = [];
  if (element.tag === 'button') attributes.push(property('type', str('button')));
  // Vue joins a list of class names itself.
  if (element.style !== undefined)
    attributes.push(
      property('class', invoke(program.functions.get(element.style)!, [], environment))
    );
  if (element.disabled !== undefined)
    attributes.push(
      property('disabled', invoke(program.functions.get(element.disabled)!, [], environment))
    );
  if (element.activate !== undefined) {
    const active = call(member(member(self(), plan.lease), 'active'));
    const body: ts.Statement[] = [
      f.createIfStatement(
        f.createPrefixUnaryExpression(ts.SyntaxKind.ExclamationToken, active),
        f.createReturnStatement()
      ),
    ];
    if (element.disabled !== undefined) {
      const guard = program.functions.get(element.disabled)!;
      if (guard.inputs) body.push(constDecl('$inputs', call(id('$published'))));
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
  if (element === program.ir.view) {
    // Vue reads `onPointerdown` as a listener for `pointerdown`. A listener array
    // would stop at the first failure, so one listener runs every registration.
    // Like a click, input is ignored while the view is cached or after release.
    for (const [event, fns] of rootConnections(program.ir)) {
      const outcomes = fns.map((fn) => dispatch(plan, fn, []));
      const name = DOM_POINTER_EVENTS[event];
      attributes.push(
        property(
          `on${name[0]!.toUpperCase()}${name.slice(1)}`,
          arrow(
            [],
            block([
              f.createIfStatement(
                f.createPrefixUnaryExpression(ts.SyntaxKind.ExclamationToken, id('$viewActive')),
                f.createReturnStatement()
              ),
              f.createIfStatement(
                f.createPrefixUnaryExpression(
                  ts.SyntaxKind.ExclamationToken,
                  call(member(member(self(), plan.lease), 'active'))
                ),
                f.createReturnStatement()
              ),
              f.createExpressionStatement(
                outcomes.length === 1
                  ? call(program.use('observeNativeAction'), outcomes[0]!)
                  : call(program.use('observeNativeActions'), ...outcomes)
              ),
            ])
          )
        )
      );
    }
  }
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
  const children = element.children.map((child) => {
    if (child.kind === 'element') return view(plan, child, environment);
    if (child.kind === 'text')
      return atViewSource(
        invoke(program.functions.get(child.value)!, [], environment),
        child.source
      );
    const props = [property('key', invoke(program.functions.get(child.key)!, [], environment))];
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
        object(props)
      ),
      child.source
    );
  });
  const node = call(
    program.use('h'),
    str(element.tag),
    attributes.length ? object(attributes) : f.createNull(),
    f.createArrayLiteralExpression(children)
  );
  return atViewSource(node, element.source);
}

function component(plan: VuePlan): ts.Statement[] {
  const { program } = plan;
  const { ir } = program;
  const setup: ts.Statement[] = [];
  if (
    program.viewBindings.some((binding) => binding.role === 'activate') ||
    program.ir.connections?.length
  ) {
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
    if (ir.fields.some((field) => program.functions.get(field.init)!.inputs))
      setup.push(constDecl('$inputs', call(id('$published'))));
  }
  const locals = new Map<string, string>();
  const local = (field: string): ts.Expression =>
    program.written.has(field) ? member(id(locals.get(field)!), 'value') : id(locals.get(field)!);
  const environment: Environment = {
    read(dep) {
      const prop = program.props.get(dep);
      return prop ? member(id('$inputs'), prop.name) : local(dep);
    },
  };
  const instance: ts.ObjectLiteralElementLike[] = [];
  for (const { binding, init } of ir.fields) {
    const initial = invoke(program.functions.get(init)!, [], environment);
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
                f.createExpressionStatement(release),
                ...retireNativeTasks(program, id('$tasks')),
              ])
            )
          )
        )
      );
    } else {
      setup.push(
        f.createExpressionStatement(call(program.use('onBeforeUnmount'), arrow([], release)))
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
    const members: ts.ObjectLiteralElementLike[] = [];
    for (const { name, fn } of ir.projections) {
      const projection = program.functions.get(fn)!;
      // Reading the lease also rejects a released instance.
      const read = call(member(member(self(), plan.lease), 'read'));
      const body: ts.Statement[] = [
        projection.inputs ? constDecl('$inputs', read) : f.createExpressionStatement(read),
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
  const render: ts.Statement[] = [];
  if (inputs) render.push(constDecl('$inputs', call(id('$published'))));
  render.push(f.createReturnStatement(view(plan, ir.view, environment)));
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
  print: (program, segments) => printVue(planVue(program, segments)),
};
