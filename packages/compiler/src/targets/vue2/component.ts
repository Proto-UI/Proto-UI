import {
  binding,
  viewValues,
  publishView,
  renderRevision,
  commitView,
  rendererFor,
  presentedChildren,
} from '../typescript/presentation.ts';
import { nativeControlInputs } from '../typescript/traits.ts';
import { nativeTag } from '../component-ir.ts';
import { geometryAttributes, geometryChoice } from '../typescript/geometry.ts';
import {
  TRAIT_MODULES,
  TRIGGER_PARENT,
  focusMethod,
  needsInputView,
  passesTrigger,
  rootAttributes,
  styleTokens,
  traitLocals,
  traitProps,
  type TraitLocal,
} from '../typescript/traits.ts';
import ts from 'typescript';
import { claims, anatomyInputs, participantType } from '../typescript/anatomy.ts';
import type { ResolvedSegment } from '../../middle/segments.ts';
import type { ElementView, Geometry } from '../component-ir.ts';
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
import { printSegment, type SegmentHost } from '../typescript/segments.ts';
import {
  hasInputs,
  publicParameters,
  readAppearanceInput,
  readHostInput,
} from '../typescript/surface.ts';
import type { TsHost, TsUnit } from '../typescript/unit.ts';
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
  target: 'vue2',
  label: 'Vue',
  modules: {
    vue: ['CreateElement', 'PropType', 'VNode', 'VueConstructor'],
    ...TRAIT_MODULES,
    '@proto.ui/compiler/support/elements': INPUT_SUPPORT,
    '@proto.ui/compiler/support/context': ['missingProvider'],
    '@proto.ui/compiler/support/actions': [
      'ActionDispatch',
      'ActionFailure',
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
  defaults: { vue: 'Vue' },
  locals: [
    'h',
    '$self',
    '$inputs',
    '$before',
    '$after',
    '$geometry',
    '$sync',
    '$sample',
    '$windowRequest',
    '$key',
    '$index',
    ...NATIVE_TASK_LOCALS,
  ],
  reservedProps: [
    'key',
    'ref',
    'slot',
    'slot-scope',
    'is',
    'class',
    'style',
    'handle',
    // Vue.extend proxies props onto Vue 2.6's own and inherited instance members.
    ...Object.getOwnPropertyNames(Object.prototype),
    '$attrs',
    '$children',
    '$createElement',
    '$data',
    '$delete',
    '$destroy',
    '$el',
    '$emit',
    '$forceUpdate',
    '$isServer',
    '$listeners',
    '$mount',
    '$nextTick',
    '$off',
    '$on',
    '$once',
    '$options',
    '$parent',
    '$props',
    '$refs',
    '$root',
    '$scopedSlots',
    '$set',
    '$slots',
    '$ssrContext',
    '$vnode',
    '$watch',
    '__patch__',
    '_b',
    '_c',
    '_computedWatchers',
    '_d',
    '_data',
    '_directInactive',
    '_e',
    '_events',
    '_f',
    '_g',
    '_hasHookEvent',
    '_i',
    '_inactive',
    '_init',
    '_isBeingDestroyed',
    '_isDestroyed',
    '_isMounted',
    '_isVue',
    '_k',
    '_l',
    '_m',
    '_n',
    '_o',
    '_p',
    '_props',
    '_provided',
    '_q',
    '_render',
    '_renderProxy',
    '_s',
    '_self',
    '_staticTrees',
    '_t',
    '_u',
    '_uid',
    '_update',
    '_v',
    '_vnode',
    '_watcher',
    '_watchers',
  ],
  signalListenerProps: true,
  propName: vuePropName,
};

/**
 * Vue 2.6 has the Options API only. Props, state and methods share the
 * instance, so the instance is the record: state is `data`, which is readable
 * where it is written, and an action is a method. A projection may share its
 * name with a prop, so projections and actions are also gathered in `handle`.
 */
export interface OptionsPlan {
  readonly program: TsProgram;
  readonly segments: ReadonlyMap<string, ResolvedSegment>;
  /** Instance member of each field that is held on its own and of each action entry. */
  readonly members: ReadonlyMap<string, string>;
  /** The publication cell of each field that is held in one, as one data property of a frozen record. */
  readonly cells: ReadonlyMap<string, VueCell>;
  /** Injected member that reads each consumed Context value from its provider. */
  readonly consumed: ReadonlyMap<string, string>;
  readonly rendered: string;
  readonly owner: string;
  readonly tasks: string;
  readonly viewActive?: string;
  readonly bindInputs?: string;
  readonly traits: ReadonlyMap<TraitLocal, string>;
}

function planOptions(
  program: TsProgram,
  segments: ReadonlyMap<string, ResolvedSegment>,
  grouped: readonly (readonly string[])[]
): OptionsPlan {
  const { ir } = program;
  const inputs = new Set([
    'handle',
    ...ir.props.map((prop) => prop.name),
    ...traitProps(program).map(([name]) => name),
    ...(ir.projections.length ? ['appearance'] : []),
  ]);
  const names = new Names([...inputs].map(vuePropName));
  // Claim ordinary action names first, while keeping backing method names clear
  // of props, `handle`, `appearance` and Vue's reserved `$`/`_` instance members.
  const actions: Array<{ fn: string; name: string }> = [];
  const claimedActions = new Set<string>();
  for (const action of ir.actions) {
    if (claimedActions.has(action.fn)) continue;
    claimedActions.add(action.fn);
    actions.push({ fn: action.fn, name: names.take(action.name) });
  }
  const instanceName = (name: string) =>
    /^[$_]/.test(name) || Object.hasOwn(Object.prototype, name)
      ? names.take(`member_${name}`)
      : name;
  const members = new Map(actions.map(({ fn, name }) => [fn, instanceName(name)]));
  for (const fn of segments.keys())
    if (!members.has(fn))
      members.set(fn, instanceName(names.take(program.functions.get(fn)!.name)));
  const inCell = new Set(grouped.flat());
  for (const { binding } of ir.fields)
    if (!inCell.has(binding.id)) members.set(binding.id, instanceName(names.take(binding.name)));
  const consumed = new Map<string, string>();
  for (const { binding } of ir.consumes)
    consumed.set(binding.id, instanceName(names.take(binding.name)));
  return {
    program,
    segments,
    members,
    consumed,
    rendered: names.take('presentationCommit'),
    owner: names.take('owner'),
    tasks: names.take('taskGroups'),
    viewActive: program.viewBindings.some((binding) => binding.role === 'activate')
      ? names.take('viewActive')
      : undefined,
    bindInputs: needsInputView(ir) ? names.take('bindInputs') : undefined,
    traits: new Map(traitLocals(program).map(([local]) => [local, names.take(local)])),
    cells: planCells(program, grouped, names),
  };
}

const TARGET_NAME = 'Vue 2';
const self = () => f.createThis();
const statement = (expression: ts.Expression) => f.createExpressionStatement(expression);
// Vue 2 takes a style object of CSS property names.
const styleObject: StyleType = () => typeRef('Partial', typeRef('CSSStyleDeclaration'));

/** Vue 2's primitive setter uses ===, which would drop a +0/-0 transition.
 * Only written numeric fields need a frozen carrier in native reactive data.
 * A field of a publication cell needs none: its commit compares the field
 * itself and stores a new record, which always notifies. */
function numericCell(plan: OptionsPlan, field: string): boolean {
  return (
    !plan.cells.has(field) &&
    plan.program.written.has(field) &&
    plan.program.fields.get(field)!.type === 'number'
  );
}

function fieldValue(
  plan: OptionsPlan,
  field: string,
  instance: () => ts.Expression = self
): ts.Expression {
  // A consumed Context value is read from its provider each time.
  const consumed = plan.consumed.get(field);
  if (consumed !== undefined) return call(member(instance(), consumed));
  const cell = plan.cells.get(field);
  if (cell) return member(member(instance(), cell.member), plan.program.fieldKeys.get(field)!);
  const value = member(instance(), plan.members.get(field)!);
  return numericCell(plan, field) ? member(value, 'value') : value;
}

/** Reads on the instance: inputs from the accepted snapshot, state from `data`. */
function onInstance(plan: OptionsPlan, instance: () => ts.Expression = self): Environment {
  const { program } = plan;
  return {
    inputs: id('$inputs'),
    read(binding) {
      const prop = program.props.get(binding);
      return prop ? member(id('$inputs'), prop.name) : fieldValue(plan, binding, instance);
    },
  };
}

function segmentHost(plan: OptionsPlan): SegmentHost {
  const notify = (signal: string, value: ts.Expression) =>
    call(member(self(), '$emit'), str(hostEvent(plan.program, signal)), value);
  return {
    field: (field) => fieldValue(plan, field),
    dispatch: (fn) => call(member(self(), plan.members.get(fn)!)),
    // Vue compares a data property by identity and notifies its readers.
    notifies: () => true,
    write(field, value) {
      const target = member(self(), plan.members.get(field)!);
      if (!numericCell(plan, field)) return [statement(f.createAssignment(target, value))];
      const next = id(plan.program.names.take('nextValue'));
      const changed = f.createPrefixUnaryExpression(
        ts.SyntaxKind.ExclamationToken,
        call(member(id('Object'), 'is'), fieldValue(plan, field), next)
      );
      const cell = call(member(id('Object'), 'freeze'), object([property('value', next)]));
      return [
        constDecl(next.text, value),
        f.createIfStatement(changed, statement(f.createAssignment(target, cell))),
      ];
    },
    // A sync watcher runs inside a data write, so a cell changes in one write.
    ...(plan.cells.size && {
      publish: (writes, single, within) =>
        publishCells(
          plan.program,
          plan.cells,
          (cell) => member(self(), cell.member),
          writes,
          single,
          within
        ),
    }),
    // Vue reports a listener's failure through its own error handler.
    emit(signal, value) {
      return [statement(notify(signal, value)), f.createReturnStatement()];
    },
    orderedSignal: notify,
    taskGroup: (name) => member(f.createNonNullExpression(member(self(), plan.tasks)), name),
  };
}

/** One symbol per nominal Context key, so equal labels stay apart. Vue 2.6 keys
 * carry no type: a provider and a consumer each state it where they use the key. */
function contextKeys(unit: TsUnit): ts.Statement[] {
  const declarations: ts.Statement[] = [];
  const exports: ts.ExportSpecifier[] = [];
  for (const { key: declared, name } of unit.keys.values()) {
    declarations.push(
      atSource(
        constDecl(name, call(id('Symbol'), str(declared.debugName))),
        declared.binding.source
      )
    );
    if (declared.exportName !== undefined) exports.push(semanticExport(name, declared.exportName));
  }
  if (exports.length)
    declarations.push(f.createExportDeclaration(undefined, false, f.createNamedExports(exports)));
  return declarations;
}

function method(
  name: string,
  parameters: ts.ParameterDeclaration[],
  result: ts.TypeNode | undefined,
  body: ts.Statement[]
): ts.MethodDeclaration {
  return f.createMethodDeclaration(
    undefined,
    undefined,
    key(name),
    undefined,
    undefined,
    parameters,
    result,
    block(body)
  );
}

function leaseRead(plan: OptionsPlan, instance: () => ts.Expression = self): ts.Expression {
  return call(member(member(instance(), plan.owner), 'read'));
}

function view(plan: OptionsPlan, element: ElementView, environment: Environment): ts.Expression {
  const { program } = plan;
  const data: ts.PropertyAssignment[] = [];
  const attrs: ts.PropertyAssignment[] = [];
  const on: ts.PropertyAssignment[] = [];
  if (element === program.ir.view && binding(program, 'overlay'))
    data.push(property('ref', str('overlaySurface')));
  if (element.kind === 'svg') attrs.push(...geometryAttributes(program, element, environment));
  if (element.tag === 'button') attrs.push(property('type', str('button')));
  if (element.disabled !== undefined)
    attrs.push(
      property('disabled', invoke(program.functions.get(element.disabled)!, [], environment))
    );
  for (const [name, value] of rootAttributes(program, element, environment))
    attrs.push(property(name, value));
  if (attrs.length) data.push(property('attrs', object(attrs)));
  const tokens = styleTokens(program, element, environment);
  if (tokens) data.push(property('class', tokens));
  if (element === program.ir.view && program.ir.projections.length) {
    const projection = object(
      program.ir.projections.map(({ name, fn }) =>
        property(name, invoke(program.functions.get(fn)!, [], environment))
      )
    );
    data.push(
      property(
        'style',
        f.createCallChain(
          member(id('$inputs'), 'appearance'),
          f.createToken(ts.SyntaxKind.QuestionDotToken),
          undefined,
          [call(member(id('Object'), 'freeze'), projection)]
        )
      )
    );
  }
  if (
    element.activate !== undefined &&
    (element !== program.ir.view || !program.ir.traits?.trigger)
  ) {
    const active = call(member(member(self(), plan.owner), 'active'));
    const body: ts.Statement[] = [
      f.createIfStatement(
        f.createPrefixUnaryExpression(ts.SyntaxKind.ExclamationToken, active),
        f.createReturnStatement()
      ),
    ];
    if (element.disabled !== undefined) {
      const guard = program.functions.get(element.disabled)!;
      if (readsProps(program, guard)) body.push(constDecl('$inputs', leaseRead(plan)));
      body.push(f.createIfStatement(invoke(guard, [], environment), f.createReturnStatement()));
    }
    body.push(
      statement(
        call(
          program.use('observeNativeAction'),
          call(member(self(), plan.members.get(element.activate)!))
        )
      )
    );
    const viewActive = member(self(), plan.viewActive!);
    const viewGuard = f.createIfStatement(
      f.createPrefixUnaryExpression(ts.SyntaxKind.ExclamationToken, viewActive),
      f.createReturnStatement()
    );
    on.push(property('click', arrow([], block([viewGuard, ...body]))));
  }
  if (on.length) data.push(property('on', object(on)));
  const renderGeometry = (child: Geometry): ts.Expression =>
    child.kind === 'svg'
      ? view(plan, child, environment)
      : geometryChoice(
          child,
          invoke(program.functions.get(child.selector)!, [], environment),
          renderGeometry
        );
  const children = element.children.map((child) => {
    if (child.kind === 'slot')
      return f.createSpreadElement(
        f.createBinaryExpression(
          member(member(self(), '$slots'), 'default'),
          ts.SyntaxKind.QuestionQuestionToken,
          f.createArrayLiteralExpression()
        )
      );
    if (child.kind === 'geometry-choice') return f.createSpreadElement(renderGeometry(child));
    if (child.kind === 'element' || child.kind === 'svg') return view(plan, child, environment);
    if (child.kind === 'text')
      return atViewSource(
        invoke(program.functions.get(child.value)!, [], environment),
        child.source
      );
    const props = child.props.map((prop) =>
      atSource(
        property(vuePropName(prop.name), invoke(program.functions.get(prop.fn)!, [], environment)),
        prop.source
      )
    );
    // Vue 2 indexes keys in a plain object. Prefixing every text key keeps the mapping distinct.
    const key = f.createBinaryExpression(
      str(':'),
      ts.SyntaxKind.PlusToken,
      invoke(program.functions.get(child.key)!, [], environment)
    );
    if (passesTrigger(program, child.component))
      props.push(property(TRIGGER_PARENT, member(self(), plan.traits.get('triggerRoute')!)));
    const options = object([
      property('key', key),
      property('props', object(props)),
      ...(program.unit.windowRenderers.has(child.component)
        ? [property('scopedSlots', object([property('item', rendererFor('vue2'))]))]
        : []),
    ]);
    return atViewSource(
      call(id('h'), id(program.unit.bodies.get(child.component)!.component), options),
      child.source
    );
  });
  return atViewSource(
    call(
      id('h'),
      str(element.tag === 'native-control' ? nativeTag(program.ir.nativeControl!) : element.tag),
      object(data),
      element === program.ir.view && program.ir.presentation
        ? presentedChildren(program, environment, children, (n) =>
            member(self(), plan.traits.get(n)!)
          )
        : f.createArrayLiteralExpression(children)
    ),
    element.source
  );
}

function component(plan: OptionsPlan): ts.Statement[] {
  const { program } = plan;
  const { ir } = program;
  const snapshot = hasInputs(program) || ir.projections.length !== 0;
  const environment = onInstance(plan);
  const options: ts.ObjectLiteralElementLike[] = [property('name', str(ir.name))];
  if (ir.controlled?.length) {
    const [pair] = ir.controlled;
    const prop = program.props.get(pair!.prop)!;
    options.push(
      atSource(
        property(
          'model',
          object([
            property('prop', str(vuePropName(prop.name))),
            property('event', str(hostEvent(program, pair!.signal))),
          ])
        ),
        pair!.source
      )
    );
  }
  const props = propOptions(program, styleObject);
  if (props.length) options.push(property('props', object(props)));

  const participants = claims(program);
  const children = participants.filter((c) => c.role !== 'root');
  const roots = participants.filter((c) => c.role === 'root');
  if (ir.consumes.length || children.length) {
    // Vue 2.6 walks `$parent` to the nearest provider. A function `default` is a
    // factory, so a consumer without a provider holds a read that raises.
    const injected = ir.consumes.map(({ binding, key: keyId }) => {
      const { key: declared, name: channel } = program.unit.keys.get(keyId)!;
      const missing = call(
        program.use('missingProvider'),
        str(declared.debugName),
        origin(program.ir.name, binding)
      );
      return atSource(
        property(
          plan.consumed.get(binding.id)!,
          object([property('from', id(channel)), property('default', arrow([], missing))])
        ),
        binding.source
      );
    });
    for (const c of children)
      injected.push(
        property(
          c.injected,
          object([property('from', id(c.channel)), property('default', id('undefined'))])
        )
      );
    options.push(property('inject', object(injected)));
  }
  if (ir.provides.length || roots.length) {
    // A provider hands down a function, and Vue tracks the data it reads.
    const provided = ir.provides.map((provider) => {
      const projection = program.functions.get(provider.fn)!;
      const value = invoke(projection, [], environment);
      const read =
        snapshot && readsProps(program, projection)
          ? arrow(
              [],
              block([constDecl('$inputs', leaseRead(plan)), f.createReturnStatement(value)])
            )
          : arrow([], value);
      return atSource(
        f.createPropertyAssignment(
          f.createComputedPropertyName(id(program.unit.keys.get(provider.key)!.name)),
          read
        ),
        provider.source
      );
    });
    for (const c of roots)
      provided.push(
        f.createPropertyAssignment(
          f.createComputedPropertyName(id(c.channel)),
          member(member(self(), plan.traits.get(c.slot)!), 'domain')
        )
      );
    options.push(method('provide', [], undefined, [f.createReturnStatement(object(provided))]));
  }

  // State starts once, from the first inputs and the fields declared before it.
  const names = program.names.scope();
  const locals = new Map<string, string>();
  const initial: Environment = {
    read(dep) {
      const prop = program.props.get(dep);
      if (prop) return member(id('$inputs'), prop.name);
      // Vue resolves injections before `data`, so an initial value can read one.
      const consumed = plan.consumed.get(dep);
      return consumed !== undefined ? call(member(self(), consumed)) : id(locals.get(dep)!);
    },
  };
  const data: ts.Statement[] = [];
  // Inside `data` Vue types `this` as the props alone, which is all the snapshot reads.
  const items: ts.ObjectLiteralElementLike[] = ir.props.map((prop) => {
    const raw = member(self(), vuePropName(prop.name));
    return property(prop.name, readHostInput(program, prop, raw));
  });
  items.push(...anatomyInputs(program, (name) => id(plan.traits.get(name)!)));
  for (const [name] of traitProps(program)) items.push(property(name, member(self(), name)));
  if (ir.projections.length)
    items.push(property('appearance', readAppearanceInput(program, member(self(), 'appearance'))));
  const read = f.createArrowFunction(
    undefined,
    undefined,
    [],
    snapshot ? typeRef(program.inputsType) : undefined,
    undefined,
    f.createParenthesizedExpression(object(items))
  );
  const published = !snapshot
    ? arrow([], id('undefined'))
    : program.fixed.length
      ? call(program.use('acceptedInputs'), read, id(program.checkFixed))
      : read;
  const lease = f.createNewExpression(
    program.use('LiveInputs'),
    [
      snapshot
        ? typeRef(program.inputsType)
        : f.createKeywordTypeNode(ts.SyntaxKind.UndefinedKeyword),
    ],
    [published]
  );
  // Frozen, so Vue does not walk it to make it reactive.
  const ownerLocal = names.take(plan.owner);
  data.push(constDecl(ownerLocal, call(member(id('Object'), 'freeze'), lease)));
  if (ir.fields.some(({ init }) => readsProps(program, program.functions.get(init)!)))
    data.push(constDecl('$inputs', call(member(id(ownerLocal), 'read'))));
  const held: ts.ObjectLiteralElementLike[] = [
    plan.owner === ownerLocal
      ? f.createShorthandPropertyAssignment(ownerLocal)
      : property(plan.owner, id(ownerLocal)),
  ];
  for (const { binding, init } of ir.fields) {
    const local = names.take(binding.name);
    // The field's own type: an annotation alone would narrow a union to its initial member.
    const value = f.createAsExpression(
      invoke(program.functions.get(init)!, [], initial),
      program.data.type(binding.type)
    );
    data.push(atSource(constDecl(local, value), binding.source));
    locals.set(binding.id, local);
    const cell = plan.cells.get(binding.id);
    if (cell) {
      // The record exists once its last field has its initial value.
      if (cell.fields.every((field) => locals.has(field))) {
        const record = cellRecord(
          program,
          cell.fields.map((field) => ({ field, value: id(locals.get(field)!) }))
        );
        held.push(property(cell.member, f.createAsExpression(record, typeRef(cell.type))));
      }
      continue;
    }
    const name = plan.members.get(binding.id)!;
    held.push(
      numericCell(plan, binding.id)
        ? property(
            name,
            call(
              member(id('Object'), 'freeze'),
              object([
                property('value', f.createAsExpression(id(local), program.data.type(binding.type))),
              ])
            )
          )
        : name === local
          ? f.createShorthandPropertyAssignment(local)
          : property(name, id(local))
    );
  }
  if (program.taskKeys.size) {
    const taskSlot = f.createUnionTypeNode([
      typeRef(program.tasksType),
      f.createKeywordTypeNode(ts.SyntaxKind.UndefinedKeyword),
    ]);
    held.push(property(plan.tasks, f.createAsExpression(id('undefined'), taskSlot)));
  }
  for (const [name, value] of traitLocals(program)) {
    if (name.startsWith('part_')) {
      const local = plan.traits.get(name)!;
      data.unshift(constDecl(local, value));
      held.push(property(local, id(local)));
    } else held.push(property(plan.traits.get(name)!, value));
  }
  const access = (name: TraitLocal) => member(self(), plan.traits.get(name)!);
  const ticket = member(self(), plan.rendered);
  if (ir.presentation) {
    const initial = [property('revision', f.createNumericLiteral(0))];
    if (binding(program, 'window'))
      initial.push(
        property(
          'request',
          f.createAsExpression(
            f.createNull(),
            f.createUnionTypeNode([
              program.useType('WindowRequest'),
              f.createLiteralTypeNode(f.createNull()),
            ])
          )
        )
      );
    held.push(property(plan.rendered, call(member(id('Object'), 'seal'), object(initial))));
  }
  const binder = plan.bindInputs && member(self(), plan.bindInputs);
  const rootElement = binding(program, 'overlay')
    ? f.createAsExpression(
        member(member(self(), '$refs'), 'overlaySurface'),
        typeRef('HTMLElement')
      )
    : member(self(), '$el');
  const bindRoot = (root: ts.Expression) =>
    binder
      ? [
          statement(
            f.createCallChain(binder, f.createToken(ts.SyntaxKind.QuestionDotToken), undefined, [
              root,
            ])
          ),
        ]
      : [];
  if (plan.bindInputs) {
    const bind = program.use(ir.unmounted?.length ? 'bindViewEpoch' : 'bindInputView');
    const type = typeRef('ReturnType', f.createTypeQueryNode(bind));
    held.push(
      property(
        plan.bindInputs,
        f.createAsExpression(
          id('undefined'),
          f.createUnionTypeNode([type, f.createKeywordTypeNode(ts.SyntaxKind.UndefinedKeyword)])
        )
      )
    );
  }
  if (plan.viewActive) held.push(property(plan.viewActive, f.createTrue()));
  if (binder || plan.viewActive) {
    for (const [hook, active] of [
      ['activated', true],
      ['deactivated', false],
    ] as const) {
      options.push(
        method(hook, [], undefined, [
          ...(plan.viewActive
            ? [
                statement(
                  f.createAssignment(
                    member(self(), plan.viewActive),
                    active ? f.createTrue() : f.createFalse()
                  )
                ),
              ]
            : []),
          ...bindRoot(active ? rootElement : f.createNull()),
        ])
      );
    }
  }
  data.push(f.createReturnStatement(object(held)));
  options.push(method('data', [], undefined, data));

  if (program.hasHandle) {
    const members: ts.ObjectLiteralElementLike[] = focusMethod(program, (name) =>
      member(id('$self'), plan.traits.get(name)!)
    );
    const instance = () => id('$self');
    const onSelf = onInstance(plan, instance);
    for (const { name, fn } of ir.projections) {
      const projection = program.functions.get(fn)!;
      // Reading the lease also rejects a released instance.
      const body: ts.Statement[] = [
        readsProps(program, projection)
          ? constDecl('$inputs', leaseRead(plan, instance))
          : statement(leaseRead(plan, instance)),
      ];
      body.push(f.createReturnStatement(invoke(projection, [], onSelf)));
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
          block([f.createReturnStatement(call(member(instance(), plan.members.get(fn)!), ...args))])
        )
      );
    }
    // No dependency is read while the handle is built, so Vue builds it once per instance.
    const handle = method('handle', [], typeRef(program.handleType), [
      constDecl('$self', self()),
      f.createReturnStatement(object(members)),
    ]);
    options.push(property('computed', object([handle])));
  }

  const methods: ts.ObjectLiteralElementLike[] = [];
  const host = segmentHost(plan);
  const created = watchInputs(program, host, member(self(), plan.owner), self(), false);
  if (program.taskKeys.size) {
    const groups = call(
      member(id('Object'), 'freeze'),
      nativeTaskGroups(program, host, member(self(), plan.owner))
    );
    created.unshift(statement(f.createAssignment(member(self(), plan.tasks), groups)));
  }
  if (ir.presentation) {
    const values = viewValues(program, environment);
    const snapshotReads = snapshot ? [constDecl('$inputs', leaseRead(plan))] : [];
    const read = arrow(
      [],
      block([...snapshotReads, f.createReturnStatement(f.createArrayLiteralExpression(values))])
    );
    // 同步回调可能运行在父组件的渲染中。只用 watcher 刚读取的值。
    const sample = id('$sample');
    const args = values.map((_, index) => f.createElementAccessExpression(sample, index));
    const callback = arrow(
      [param(sample.text)],
      publishView(program, args, () => id('$geometry'))
    );
    created.push(
      constDecl('$geometry', access('geometry')),
      constDecl(
        '$sync',
        object([property('sync', f.createTrue()), property('immediate', f.createTrue())])
      ),
      statement(call(member(self(), '$watch'), read, callback, id('$sync')))
    );
  }
  if (ir.nativeControl) {
    const read = arrow(
      [],
      block([
        ...(snapshot ? [constDecl('$inputs', leaseRead(plan))] : []),
        f.createReturnStatement(nativeControlInputs(program, environment)),
      ])
    );
    created.push(
      statement(
        call(
          member(self(), '$watch'),
          read,
          member(access('nativeControl'), 'update'),
          object([property('immediate', f.createTrue())])
        )
      )
    );
  }
  if (ir.traits?.controlLabel) {
    const input = member(self(), 'instanceAssociations');
    const update = call(member(access('labelParticipant'), 'update'), input);
    created.push(
      statement(
        call(
          member(self(), '$watch'),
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
          arrow([], update),
          object([property('immediate', f.createTrue())])
        )
      )
    );
  }
  if (ir.traits?.preferences) {
    const pref = member(self(), 'preferenceSource');
    const update = call(member(access('preferences'), 'update'), pref);
    created.push(
      statement(
        call(
          member(self(), '$watch'),
          arrow([], pref),
          arrow([], update),
          object([property('immediate', f.createTrue())])
        )
      )
    );
  }
  if (binding(program, 'material')) {
    const pref = member(self(), 'preferenceSource');
    const provider = member(self(), 'materialProvider');
    const update = call(member(access('material'), 'update'), pref, provider);
    created.push(
      statement(
        call(
          member(self(), '$watch'),
          arrow([], f.createArrayLiteralExpression([pref, provider])),
          arrow([], update),
          object([property('immediate', f.createTrue())])
        )
      )
    );
  }
  for (const c of children)
    created.unshift(statement(call(member(access(c.slot), 'bind'), member(self(), c.injected))));
  if (created.length) options.push(method('created', [], undefined, created));
  for (const [fn, segment] of plan.segments) {
    const action = program.functions.get(fn)!;
    const printed = printSegment(program, fn, segment, host, member(self(), plan.owner));
    methods.push(
      atSource(
        method(
          plan.members.get(fn)!,
          printed.parameters,
          program.useType('ActionDispatch'),
          printed.body
        ),
        action.fn.binding.source
      )
    );
  }
  if (methods.length) options.push(property('methods', object(methods)));
  if (binder || ir.created.length) {
    const activate = binder
      ? [
          statement(
            f.createAssignment(
              binder,
              inputView(
                program,
                environment,
                (fn, args) => call(member(self(), plan.members.get(fn)!), ...args),
                leaseRead(plan),
                undefined,
                access,
                f.createNonNullExpression(member(self(), plan.tasks)),
                arrow([], call(member(self(), '$forceUpdate')))
              )
            )
          ),
          ...bindRoot(rootElement),
        ]
      : [];
    options.push(
      method('mounted', [], undefined, [
        ...activate,
        ...(ir.presentation
          ? commitView(
              program,
              member(ticket, 'revision'),
              member(ticket, 'request'),
              rendererFor('vue2'),
              access
            )
          : []),
        ...ir.created.map((fn) =>
          statement(
            call(program.use('observeNativeAction'), call(member(self(), plan.members.get(fn)!)))
          )
        ),
      ])
    );
  }
  if (ir.presentation)
    options.push(
      method(
        'updated',
        [],
        undefined,
        commitView(
          program,
          member(ticket, 'revision'),
          member(ticket, 'request'),
          rendererFor('vue2'),
          access
        )
      )
    );
  options.push(
    method('beforeDestroy', [], undefined, [
      ...bindRoot(f.createNull()),
      statement(call(member(member(self(), plan.owner), 'release'))),
      ...retireNativeTasks(program, f.createNonNullExpression(member(self(), plan.tasks))),
    ])
  );

  const render: ts.Statement[] = [];
  if (snapshot) render.push(constDecl('$inputs', leaseRead(plan)));
  if (ir.presentation) {
    render.push(
      statement(
        f.createAssignment(member(ticket, 'revision'), renderRevision(program, environment, access))
      )
    );
    if (binding(program, 'window'))
      render.push(
        constDecl('$windowRequest', member(access('window'), 'request')),
        statement(f.createAssignment(member(ticket, 'request'), id('$windowRequest')))
      );
  }
  const rootView = view(plan, ir.view, environment);
  render.push(
    f.createReturnStatement(
      binding(program, 'overlay')
        ? call(
            id('h'),
            str('span'),
            object([property('style', object([property('display', str('contents'))]))]),
            f.createArrayLiteralExpression([rootView])
          )
        : rootView
    )
  );
  options.push(
    method(
      'render',
      [param('h', program.useType('CreateElement'))],
      program.useType('VNode'),
      render
    )
  );

  // Vue 2.6 types no injected member, so the constructor states them.
  const vue =
    ir.consumes.length || participants.length
      ? f.createParenthesizedExpression(
          f.createAsExpression(
            program.use('Vue'),
            program.useType(
              'VueConstructor',
              f.createIntersectionTypeNode([
                typeRef('Vue'),
                f.createTypeLiteralNode([
                  ...roots.map((c) =>
                    signature(plan.traits.get(c.slot)!, participantType(program, c.table, c.role))
                  ),
                  ...children.map((c) =>
                    signature(
                      c.injected,
                      f.createUnionTypeNode([
                        program.useType('PartDomain', typeRef(c.table)),
                        f.createKeywordTypeNode(ts.SyntaxKind.UndefinedKeyword),
                      ])
                    )
                  ),
                  ...ir.consumes.map(({ binding }) =>
                    f.createPropertySignature(
                      undefined,
                      plan.consumed.get(binding.id)!,
                      undefined,
                      f.createFunctionTypeNode(undefined, [], program.data.type(binding.type))
                    )
                  ),
                ]),
              ])
            )
          )
        )
      : program.use('Vue');
  const declared = atSource(
    constDecl(program.component, call(member(vue, 'extend'), object(options))),
    ir.source
  );
  const exports = [semanticExport(program.component, ir.name)];
  if (ir.projections.length)
    exports.push(semanticExport(program.projectionType, `${ir.name}Projection`, true));
  if (program.hasHandle) exports.push(semanticExport(program.handleType, `${ir.name}Handle`, true));
  return [declared, f.createExportDeclaration(undefined, false, f.createNamedExports(exports))];
}

function printOptions(plan: OptionsPlan): ts.Statement[] {
  const { program } = plan;
  return [
    ...publicTypes(program),
    // A signal leaves through `$emit`, so the inputs are the props alone.
    ...(hasInputs(program) || program.ir.projections.length
      ? inputsType(program, styleObject, false)
      : []),
    ...cellTypes(program, plan.cells),
    // An inline behavior prints at its uses, and every action is a method.
    ...nativeTaskDeclarations(program),
    ...Array.from(program.functions.values())
      .filter((fn) => !fn.inline && fn.fn.phase !== 'action' && fn.fn.phase !== 'task')
      .map((fn) => emitValueBehavior(program, fn)),
    ...component(plan),
  ];
}

export const VUE2: SegmentTarget = {
  host: HOST,
  name: TARGET_NAME,
  nativeTasks: true,
  contexts: contextKeys,
  uncovered: (ir) =>
    (ir.controlled?.length ?? 0) > 1
      ? 'it pairs more than one controlled prop, and Vue 2 has a single model option'
      : undefined,
  print: (program, segments, cells) => printOptions(planOptions(program, segments, cells)),
};
