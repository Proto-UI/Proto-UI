import {
  binding,
  viewValues,
  publishView,
  renderRevision,
  commitView,
  keepsChildren,
} from '../typescript/presentation.ts';
import { updateNativeControl } from '../typescript/traits.ts';
import { nativeTag } from '../component-ir.ts';
import { geometryChoice } from '../typescript/geometry.ts';
import { svgAttributeName } from '../svg.ts';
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
import { claims, anatomyInputTypes, anatomyInputs } from '../typescript/anatomy.ts';
import type { ResolvedSegment } from '../../middle/segments.ts';
import type {
  ChildView,
  ElementView,
  Geometry,
  HtmlView,
  SvgTag,
  InputBinding,
} from '../component-ir.ts';
import { unsupportedHostName } from '../validation/diagnostic.ts';
import {
  Names,
  arrow,
  atSource,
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
  valueType,
} from '../typescript/ast.ts';
import { emitValueBehavior, invoke, type Environment } from '../typescript/behavior.ts';
import {
  inputPublication,
  observationSnapshot,
  observationSnapshotType,
} from '../typescript/observers.ts';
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
  fixedCheck,
  hasInputs,
  hostPropType,
  readAppearanceInput,
  readHostInput,
} from '../typescript/surface.ts';
import type { TsHost, TsUnit } from '../typescript/unit.ts';

let elementMembers: readonly string[] | undefined;

// The browser reads these methods when defining every custom element.
const customElementCallbacks = [
  'connectedCallback',
  'disconnectedCallback',
  'connectedMoveCallback',
  'adoptedCallback',
  'attributeChangedCallback',
];

/** Names an HTMLElement already carries. The DOM library describes the
 * instance members but does not list the inherited constructor. */
export function htmlElementMembers(): readonly string[] {
  if (elementMembers) return elementMembers;
  const options: ts.CompilerOptions = {
    lib: ['lib.dom.d.ts', 'lib.es2022.d.ts'],
    types: [],
    noEmit: true,
  };
  const host = ts.createCompilerHost(options);
  const probe = 'element-members.ts';
  const read = host.getSourceFile.bind(host);
  host.getSourceFile = (name, ...rest) =>
    name === probe
      ? ts.createSourceFile(probe, 'declare const element: HTMLElement;', ts.ScriptTarget.ES2022)
      : read(name, ...rest);
  const program = ts.createProgram([probe], options, host);
  const [statement] = program.getSourceFile(probe)!.statements;
  const declared = (statement as ts.VariableStatement).declarationList.declarations[0]!;
  const checker = program.getTypeChecker();
  elementMembers = [
    'constructor',
    ...checker
      .getPropertiesOfType(checker.getTypeAtLocation(declared.name))
      .map((symbol) => symbol.name),
  ];
  return elementMembers;
}

function elementHost(): TsHost {
  return {
    target: 'web-components',
    label: 'custom element',
    modules: {
      '@proto.ui/compiler/support/actions': [
        'ActionDispatch',
        'ActionFailure',
        'DisposedInstanceError',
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
        'sendSignals',
      ],
      '@proto.ui/compiler/support/context': ['missingProvider'],
      ...TRAIT_MODULES,
      '@proto.ui/compiler/support/elements': [
        ...INPUT_SUPPORT,
        'ElementContext',
        'ElementProvider',
        'KeyedChildren',
        'createChild',
        'createElementContext',
        'ownsInput',
        'placeChildren',
        'bindContentSlot',
        'requestContext',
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
      '$inputs',
      '$event',
      '$before',
      '$after',
      'Reflect',
      'HTMLElement',
      'document',
      'CustomEvent',
      'queueMicrotask',
      'AbortController',
      'Text',
      'HTMLSpanElement',
      'HTMLDivElement',
      'HTMLButtonElement',
      'CSSStyleDeclaration',
      'Partial',
      ...NATIVE_TASK_LOCALS,
    ],
    reservedProps: [...htmlElementMembers(), 'appearance', ...customElementCallbacks],
    signalListenerProps: false,
    lateProps: true,
  };
}

/**
 * A custom element has no state primitive and no batching. The element keeps
 * state in private fields, which are readable where they are written, and one
 * microtask after a commit patches the DOM once.
 */
export interface ElementPlan {
  readonly program: TsProgram;
  readonly segments: ReadonlyMap<string, ResolvedSegment>;
  /** Private name of each prop's raw host value and of each field. */
  readonly privates: ReadonlyMap<string, string>;
  /** Every private name of the class, so a view node cannot take a field's. */
  readonly names: Names;
  /** Fields the view or a projection reads; a write to one schedules a patch. */
  readonly rendered: ReadonlySet<string>;
  /** Per consumed Context value, the private read the provider handed down and
   * the private unsubscribe from that provider. */
  readonly consumed: ReadonlyMap<string, { readonly read: string; readonly source: string }>;
  /** Per provided key, its private provider and the fields its value reads. */
  readonly traits: ReadonlyMap<TraitLocal, string>;
  readonly provided: readonly {
    readonly name: string;
    readonly key: string;
    readonly fn: string;
    readonly reads: ReadonlySet<string>;
  }[];
}

function composesChild(element: ElementView): boolean {
  return element.children.some(
    (child) => child.kind === 'child' || (child.kind === 'element' && composesChild(child))
  );
}

/** The first child component composed under two host elements. A key keeps a
 * child's identity among one host element's children only. */
function splitChild(view: ElementView): string | undefined {
  const parents = new Map<string, ElementView>();
  const visit = (element: ElementView): string | undefined => {
    for (const child of element.children) {
      if (child.kind === 'element') {
        const split = visit(child);
        if (split !== undefined) return split;
      } else if (child.kind === 'child') {
        const parent = parents.get(child.component);
        if (parent !== undefined && parent !== element) return child.component;
        parents.set(child.component, element);
      }
    }
    return undefined;
  };
  return visit(view);
}

function planElement(
  program: TsProgram,
  segments: ReadonlyMap<string, ResolvedSegment>
): ElementPlan {
  const { ir } = program;
  const props = new Set(ir.props.map((prop) => prop.name));
  const members = new Set([...htmlElementMembers(), ...customElementCallbacks]);
  if (program.unit.windowRenderers.has(ir.id)) members.add('renderItem');
  for (const { name, fn } of [...ir.projections, ...ir.actions]) {
    // A projection may share its name with the input it reports, as `value` does on an input element.
    if (
      members.has(name) ||
      (props.has(name) && !ir.projections.some((projection) => projection.name === name))
    ) {
      unsupportedHostName(
        'web-components',
        name,
        program.functions.get(fn)!.fn.binding.source,
        'An HTMLElement member, custom element lifecycle callback, or input already uses this name. Choose a distinct public name.',
        [fn]
      );
    }
  }
  const commands = [
    { name: ir.traits?.focus?.command, source: ir.traits?.focus?.source },
    { name: ir.nativeControl?.reset, source: ir.nativeControl?.source },
  ];
  for (const command of commands) {
    if (
      command.name &&
      (members.has(command.name) ||
        props.has(command.name) ||
        traitProps(program).some(([name]) => name === command.name))
    ) {
      unsupportedHostName(
        'web-components',
        command.name,
        command.source!,
        'This exposed method collides with a custom element member.',
        [ir.id]
      );
    }
  }
  const names = new Names([
    'constructor',
    'owner',
    'created',
    'stale',
    'appearance',
    'read',
    'create',
    'invalidate',
    'render',
    'disconnectVersion',
    'newOwner',
    ...(ir.traits?.controlLabel ? ['instanceAssociations'] : []),
    ...(ir.traits?.trigger ? [TRIGGER_PARENT] : []),
    'retired',
    'activation',
    ...(ir.presentation ? ['publishView', 'contentMounted', 'windowRows'] : []),
    ...(program.unit.windowRenderers.has(ir.id) ? ['renderItem'] : []),
  ]);
  if (program.taskKeys.size) {
    names.take('tasks');
    names.take('newTasks');
  }
  if (ir.created.length) names.take('activated');
  const privates = new Map<string, string>();
  for (const prop of ir.props) privates.set(prop.id, names.take(prop.name));
  for (const { binding } of ir.fields) privates.set(binding.id, names.take(binding.name));
  const rendered = new Set<string>();
  const roots = [
    ...program.viewBindings
      .filter((binding) => binding.role !== 'activate')
      .map((binding) => binding.fn),
    ...ir.projections.map((projection) => projection.fn),
  ];
  for (const fn of roots) for (const dep of program.functions.get(fn)!.captures) rendered.add(dep);
  const consumed = new Map<string, { read: string; source: string }>();
  for (const { binding } of ir.consumes)
    consumed.set(binding.id, {
      read: names.take(binding.name),
      source: names.take(`${binding.name}Source`),
    });
  const provided = ir.provides.map(({ key, fn }) => ({
    name: names.take(`${program.unit.keys.get(key)!.name.toLowerCase()}Provider`),
    key: program.unit.keys.get(key)!.name,
    fn,
    reads: program.functions.get(fn)!.captures,
  }));
  const traits = new Map(
    traitLocals(program).map(([local]) => [local, names.take(local)] as const)
  );
  return { program, segments, privates, rendered, names, consumed, provided, traits };
}

const self = () => f.createThis();
const secret = (name: string) =>
  f.createPropertyAccessExpression(self(), f.createPrivateIdentifier(`#${name}`));
const invokeSecret = (name: string, ...args: ts.Expression[]) => call(secret(name), ...args);
const statement = (expression: ts.Expression) => f.createExpressionStatement(expression);
const undefinedType = () => f.createKeywordTypeNode(ts.SyntaxKind.UndefinedKeyword);
const voidType = () => f.createKeywordTypeNode(ts.SyntaxKind.VoidKeyword);

function appearanceType(program: TsProgram): ts.TypeNode {
  const style = typeRef('Partial', typeRef('CSSStyleDeclaration'));
  return f.createFunctionTypeNode(
    undefined,
    [param('projection', typeRef(program.projectionType))],
    style
  );
}

function hostType(program: TsProgram, prop: InputBinding): ts.TypeNode {
  return hostPropType(program, prop);
}

function publicTypes(plan: ElementPlan): ts.Statement[] {
  const { program } = plan;
  const { ir } = program;
  const statements: ts.Statement[] = [];
  if (ir.projections.length) {
    const projected = ir.projections.map(({ name, fn }) => {
      const { binding } = program.functions.get(fn)!.fn;
      return atSource(signature(name, program.data.type(binding.type)), binding.source);
    });
    statements.push(
      f.createInterfaceDeclaration(
        undefined,
        program.projectionType,
        undefined,
        undefined,
        projected
      )
    );
  }
  if (hasInputs(program) || ir.projections.length) {
    const members = ir.props.map((prop) =>
      atSource(signature(prop.name, program.data.type(prop.type)), prop.source)
    );
    members.push(...anatomyInputTypes(program));
    for (const [name, type] of traitProps(program)) members.push(signature(name, type, true));
    if (ir.projections.length)
      members.push(
        signature('appearance', f.createUnionTypeNode([appearanceType(program), undefinedType()]))
      );
    statements.push(
      f.createInterfaceDeclaration(undefined, program.inputsType, undefined, undefined, members)
    );
    if (program.fixed.length) statements.push(fixedCheck(program, typeRef(program.inputsType)));
  }
  return statements;
}

/** Merge the typed event surface into the class without replacing its DOM methods. */
function eventTypes(program: TsProgram): ts.Statement[] {
  if (!program.ir.signals.length) return [];
  const declared = program.names.take(`${program.component}Events`);
  const event = program.names.take(`${program.component}Event`);
  const listener = program.names.take(`${program.component}Listener`);
  const keyName = program.names.scope().take('EventName');
  const keyType = typeRef(keyName);
  const globalType = (name: string, ...args: ts.TypeNode[]) =>
    f.createTypeReferenceNode(f.createQualifiedName(id('globalThis'), name), args);
  const keys = (map: ts.TypeNode) => f.createTypeOperatorNode(ts.SyntaxKind.KeyOfKeyword, map);
  const declaredMap = typeRef(declared);
  const nativeMap = globalType('HTMLElementEventMap');
  const known = f.createUnionTypeNode([keys(declaredMap), keys(nativeMap)]);
  const keyParameter = (constraint: ts.TypeNode) =>
    f.createTypeParameterDeclaration(undefined, keyName, constraint);
  const never = f.createKeywordTypeNode(ts.SyntaxKind.NeverKeyword);
  const string = f.createKeywordTypeNode(ts.SyntaxKind.StringKeyword);
  const empty = f.createLiteralTypeNode(f.createNull());

  const signals = program.ir.signals.map((signal) =>
    atSource(
      signature(
        hostEvent(program, signal.id),
        globalType('CustomEvent', signal.type === 'unit' ? empty : program.data.type(signal.type))
      ),
      signal.source
    )
  );
  const from = (map: ts.TypeNode) =>
    f.createConditionalTypeNode(
      keyType,
      keys(map),
      f.createIndexedAccessTypeNode(map, keyType),
      never
    );
  const received = f.createUnionTypeNode([from(declaredMap), from(nativeMap)]);
  const eventParameter = param('event', typeRef(event, keyType));
  const callbacks = f.createUnionTypeNode([
    f.createFunctionTypeNode(
      undefined,
      [param('this', typeRef(program.component)), eventParameter],
      voidType()
    ),
    f.createTypeLiteralNode([
      signature('handleEvent', f.createFunctionTypeNode(undefined, [eventParameter], voidType())),
    ]),
    empty,
  ]);
  // A declared collision must use the union, even for an explicitly typed listener.
  const otherName = f.createIntersectionTypeNode([
    keyType,
    f.createConditionalTypeNode(
      keyType,
      keys(declaredMap),
      never,
      f.createKeywordTypeNode(ts.SyntaxKind.UnknownKeyword)
    ),
  ]);
  const otherListener = f.createUnionTypeNode([
    globalType('EventListenerOrEventListenerObject'),
    empty,
  ]);
  // A generic name may be declared. Its fallback listener must accept any Event.
  const nativeListener = globalType('EventListener');
  const generalListener = f.createUnionTypeNode([
    nativeListener,
    f.createTypeLiteralNode([signature('handleEvent', nativeListener)]),
    empty,
  ]);
  const methods = (name: string, options: string) => {
    const option = f.createParameterDeclaration(
      undefined,
      undefined,
      'options',
      f.createToken(ts.SyntaxKind.QuestionToken),
      f.createUnionTypeNode([valueType('bool'), globalType(options)])
    );
    const signature = (
      type: ts.TypeNode,
      callback: ts.TypeNode,
      parameters?: ts.TypeParameterDeclaration[]
    ) =>
      f.createMethodSignature(
        undefined,
        name,
        undefined,
        parameters,
        [param('type', type), param('listener', callback), option],
        voidType()
      );
    return [
      signature(keyType, typeRef(listener, keyType), [keyParameter(known)]),
      signature(otherName, otherListener, [keyParameter(string)]),
      signature(string, generalListener),
    ];
  };
  return [
    f.createInterfaceDeclaration(undefined, declared, undefined, undefined, signals),
    f.createTypeAliasDeclaration(undefined, event, [keyParameter(known)], received),
    f.createTypeAliasDeclaration(undefined, listener, [keyParameter(known)], callbacks),
    f.createInterfaceDeclaration(undefined, program.component, undefined, undefined, [
      ...methods('addEventListener', 'AddEventListenerOptions'),
      ...methods('removeEventListener', 'EventListenerOptions'),
    ]),
  ];
}

function hasSnapshot(program: TsProgram): boolean {
  return hasInputs(program) || program.ir.projections.length !== 0;
}

/** Actions and inputs fixed per instance belong to the current owner. */
function hasLease(plan: ElementPlan): boolean {
  return (
    plan.segments.size !== 0 ||
    plan.program.fixed.length !== 0 ||
    plan.program.taskKeys.size !== 0 ||
    plan.program.observation.inputDependencies.length !== 0
  );
}

function readInputs(plan: ElementPlan): ts.Expression {
  return hasLease(plan) ? call(member(secret('owner'), 'read')) : invokeSecret('read');
}

/** Whether a behavior reads a prop. A consumed Context value is read from its
 * provider, not from the inputs, so an element without props has no `#read`. */
function readsProps(plan: ElementPlan, fn: string): boolean {
  const { program } = plan;
  return [...program.functions.get(fn)!.captures].some((binding) => program.props.has(binding));
}

/** State starts on first need, which only a component with state has. */
function create(plan: ElementPlan): ts.Statement[] {
  return plan.program.ir.fields.length ? [statement(invokeSecret('create'))] : [];
}

/** Reads inside the element: inputs from the accepted snapshot, state from private fields. */
function inside(plan: ElementPlan): Environment {
  const { program } = plan;
  return {
    inputs: id('$inputs'),
    read(binding) {
      const prop = program.props.get(binding);
      if (prop) return member(id('$inputs'), prop.name);
      const consumed = plan.consumed.get(binding);
      return consumed ? invokeSecret(consumed.read) : secret(plan.privates.get(binding)!);
    },
  };
}

function segmentHost(plan: ElementPlan, hidden: ReadonlyMap<string, string>): SegmentHost {
  const notify = (signal: string, value: ts.Expression) => {
    const event = f.createNewExpression(id('CustomEvent'), undefined, [
      str(hostEvent(plan.program, signal)),
      object([
        property('detail', value),
        property('bubbles', f.createTrue()),
        property('cancelable', f.createTrue()),
      ]),
    ]);
    return call(member(self(), 'dispatchEvent'), event);
  };
  return {
    dispatch: (fn) => invokeEntry(plan, hidden, fn),
    field: (field) => secret(plan.privates.get(field)!),
    input: (binding) => {
      const consumed = plan.consumed.get(binding);
      return consumed && invokeSecret(consumed.read);
    },
    notifies: (field) =>
      plan.rendered.has(field) || plan.provided.some((provider) => provider.reads.has(field)),
    write(field, value) {
      const statements: ts.Statement[] = [
        statement(f.createAssignment(secret(plan.privates.get(field)!), value)),
      ];
      if (plan.rendered.has(field)) statements.push(statement(invokeSecret('invalidate')));
      return statements;
    },
    publish(writes, single, within) {
      // A subscriber may dispatch input before publish() returns. Write the whole commit first.
      const before: ts.Statement[] = [];
      const changes = new Map<string, ts.Expression>();
      for (const { field } of writes) {
        if (!plan.provided.some((provider) => provider.reads.has(field))) continue;
        const current = secret(plan.privates.get(field)!);
        const previous = within.take('previous');
        before.push(constDecl(previous, current));
        changes.set(
          field,
          f.createLogicalNot(call(member(id('Object'), 'is'), id(previous), current))
        );
      }
      const after: ts.Statement[] = [];
      for (const provider of plan.provided) {
        const conditions = [...changes]
          .filter(([field]) => provider.reads.has(field))
          .map(([, changed]) => changed);
        if (conditions.length)
          after.push(
            f.createIfStatement(
              conditions.reduce((a, b) => f.createLogicalOr(a, b)),
              statement(call(member(secret(provider.name), 'publish')))
            )
          );
      }
      return [
        ...before,
        ...writes.flatMap(single),
        ...(plan.program.ir.presentation && writes.length
          ? [statement(invokeSecret('publishView'))]
          : []),
        ...after,
      ];
    },
    // The platform reports a listener's failure itself and returns to the dispatcher.
    emit(signal, value) {
      return [statement(notify(signal, value)), f.createReturnStatement()];
    },
    orderedSignal: notify,
    taskGroup: (name) => member(secret('tasks'), name),
  };
}

function leave(source: string): ts.Statement {
  return statement(
    f.createCallChain(secret(source), f.createToken(ts.SyntaxKind.QuestionDotToken), undefined, [])
  );
}

function missing(plan: ElementPlan, consumed: string): ts.Expression {
  const { program } = plan;
  const { binding, key: keyId } = program.ir.consumes.find(
    ({ binding }) => binding.id === consumed
  )!;
  const { key } = program.unit.keys.get(keyId)!;
  return call(program.use('missingProvider'), str(key.debugName), origin(program.ir.name, binding));
}

/** Each connection asks the nearest provider again, so a move finds the new one.
 * Where none answers, the read raises the contract's missing-provider error. */
function request(plan: ElementPlan, observeContext?: string): ts.Statement[] {
  const { program } = plan;
  const statements: ts.Statement[] = [];
  for (const { binding, key: keyId } of program.ir.consumes) {
    const { read, source } = plan.consumed.get(binding.id)!;
    const { name } = program.unit.keys.get(keyId)!;
    const receive = arrow(
      [param('read')],
      block([
        statement(f.createAssignment(secret(read), id('read'))),
        ...(program.ir.presentation ? [statement(invokeSecret('publishView'))] : []),
        ...(observeContext && program.contexts.get(binding.id)?.snapshotKey
          ? [statement(invokeSecret(observeContext))]
          : []),
        statement(invokeSecret('invalidate')),
        // A value this element provides from the one it consumes changes with it.
        ...publish(plan, binding.id),
      ])
    );
    statements.push(leave(source));
    statements.push(
      atSource(
        statement(
          f.createAssignment(
            secret(source),
            call(program.use('requestContext'), self(), id(name), receive)
          )
        ),
        binding.source
      )
    );
    statements.push(
      f.createIfStatement(
        f.createStrictEquality(secret(source), id('undefined')),
        statement(f.createAssignment(secret(read), missing(plan, binding.id)))
      )
    );
  }
  return statements;
}

/** One key object per nominal Context key, exported where the source exports the key. */
function elementContexts(unit: TsUnit): ts.Statement[] {
  const declarations: ts.Statement[] = [];
  const exports: ts.ExportSpecifier[] = [];
  for (const { key, name } of unit.keys.values()) {
    const created = f.createCallExpression(
      unit.use('createElementContext'),
      [unit.data.type(key.binding.type)],
      [str(key.debugName)]
    );
    declarations.push(atSource(constDecl(name, created), key.binding.source));
    if (key.exportName !== undefined) exports.push(semanticExport(name, key.exportName));
  }
  if (exports.length)
    declarations.push(f.createExportDeclaration(undefined, false, f.createNamedExports(exports)));
  return declarations;
}

/** A write a provided value reads tells that provider's subscribers. */
function publish(plan: ElementPlan, field: string): ts.Statement[] {
  return plan.provided
    .filter(({ reads }) => reads.has(field))
    .map(({ name }) => statement(call(member(secret(name), 'publish'))));
}

function method(
  name: string | ts.PrivateIdentifier,
  parameters: ts.ParameterDeclaration[],
  result: ts.TypeNode | undefined,
  body: ts.Statement[]
): ts.MethodDeclaration {
  return f.createMethodDeclaration(
    undefined,
    undefined,
    typeof name === 'string' ? key(name) : name,
    undefined,
    undefined,
    parameters,
    result,
    block(body)
  );
}

function field(
  name: string,
  type: ts.TypeNode,
  initializer?: ts.Expression,
  definite = false
): ts.PropertyDeclaration {
  return f.createPropertyDeclaration(
    undefined,
    f.createPrivateIdentifier(`#${name}`),
    definite ? f.createToken(ts.SyntaxKind.ExclamationToken) : undefined,
    type,
    initializer
  );
}

function upgradeProperties(plan: ElementPlan): ts.ConstructorDeclaration[] {
  const { program } = plan;
  const inputs = program.ir.props.map((prop) => [prop.name, plan.privates.get(prop.id)!] as const);
  for (const [name] of traitProps(program)) inputs.push([name, name]);
  if (program.unit.windowRenderers.has(program.ir.id)) inputs.push(['renderItem', 'renderItem']);
  if (program.ir.projections.length) inputs.push(['appearance', 'appearance']);
  if (!inputs.length) return [];

  // Assignments before definition are own properties that hide the generated accessors.
  const names = program.names.scope();
  const body: ts.Statement[] = [statement(call(f.createSuper()))];
  for (const [name, field] of inputs) {
    const saved = id(names.take(`${name}Property`));
    const property = str(name);
    body.push(
      constDecl(
        saved.text,
        call(member(id('Object'), 'getOwnPropertyDescriptor'), self(), property)
      )
    );
    const configurable = f.createPropertyAccessChain(
      saved,
      f.createToken(ts.SyntaxKind.QuestionDotToken),
      'configurable'
    );
    const isData = f.createBinaryExpression(str('value'), ts.SyntaxKind.InKeyword, saved);
    body.push(
      f.createIfStatement(
        f.createBinaryExpression(configurable, ts.SyntaxKind.AmpersandAmpersandToken, isData),
        block([
          statement(call(member(id('Reflect'), 'deleteProperty'), self(), property)),
          statement(
            f.createAssignment(
              name === 'instanceAssociations' ? member(self(), name) : secret(field),
              member(saved, 'value')
            )
          ),
        ])
      )
    );
  }
  return [f.createConstructorDeclaration(undefined, [], block(body))];
}

interface Mounted {
  readonly declarations: ts.PropertyDeclaration[];
  readonly build: ts.Statement[];
  readonly patch: ts.Statement[];
  readonly release: ts.Statement[];
  readonly root: string;
}

function invokeEntry(
  plan: ElementPlan,
  hidden: ReadonlyMap<string, string>,
  fn: string,
  args: ts.Expression[] = []
): ts.CallExpression {
  const privateName = hidden.get(fn);
  if (privateName !== undefined) return invokeSecret(privateName, ...args);
  const action = plan.program.ir.actions.find((candidate) => candidate.fn === fn)!;
  return call(member(self(), action.name), ...args);
}

/** Build the view once and record what each later patch has to set. */
function mount(plan: ElementPlan, hidden: ReadonlyMap<string, string>): Mounted {
  const { program } = plan;
  const environment = inside(plan);
  const { names } = plan;
  // `root` also marks the view as built.
  const rootName = names.take('root');
  const declarations: ts.PropertyDeclaration[] = [];
  const build: ts.Statement[] = [];
  const patch: ts.Statement[] = [];
  const release: ts.Statement[] = [];
  const presence = binding(program, 'presence') ?? binding(program, 'overlay');
  const childBuild: ts.Statement[] = [],
    childPatch: ts.Statement[] = [],
    childRelease: ts.Statement[] = [];
  let slot: { start: string; end: string } | undefined;
  const elementTypes: Record<HtmlView['tag'], string> = {
    'native-control': 'HTMLElement',
    span: 'HTMLSpanElement',
    i: 'HTMLElement',
    section: 'HTMLElement',
    div: 'HTMLDivElement',
    button: 'HTMLButtonElement',
  };

  const retain = (name: string, type: string | ts.TypeNode) => {
    const held = typeof type === 'string' ? typeRef(type) : type;
    declarations.push(field(name, f.createUnionTypeNode([held, undefinedType()])));
    release.push(statement(f.createAssignment(secret(name), id('undefined'))));
  };

  // A value that reads nothing is set once when the view is built.
  const fixed = (fn: string | undefined): boolean => {
    if (fn === undefined) return true;
    const behavior = program.functions.get(fn)!;
    return behavior.captures.size === 0 && !behavior.inputs;
  };

  const svgElement = (tag: SvgTag) =>
    call(member(id('document'), 'createElementNS'), str('http://www.w3.org/2000/svg'), str(tag));
  const paint = (node: ts.Expression, attr: { name: string; fn: string }) =>
    statement(
      call(
        member(node, 'setAttribute'),
        str(svgAttributeName(attr.name)),
        call(id('String'), invoke(program.functions.get(attr.fn)!, [], environment))
      )
    );

  function geometryBranch(shape: Geometry): ts.Expression {
    if (shape.kind === 'geometry-choice')
      return geometryChoice(
        shape,
        invoke(program.functions.get(shape.selector)!, [], environment),
        geometryBranch
      );
    const local = names.take(shape.tag);
    return call(
      f.createParenthesizedExpression(
        arrow(
          [],
          block([
            constDecl(local, svgElement(shape.tag)),
            ...shape.attributes.map((attr) => paint(id(local), attr)),
            ...(shape.children.length
              ? [
                  statement(
                    call(
                      member(id(local), 'append'),
                      ...shape.children.map((child) =>
                        child.kind === 'geometry-choice'
                          ? f.createSpreadElement(geometryBranch(child))
                          : geometryBranch(child)
                      )
                    )
                  ),
                ]
              : []),
            f.createReturnStatement(id(local)),
          ])
        )
      )
    );
  }
  /** Builds an element and returns its local. A patch reaches it through a private
   * field when it changes, composes children or anchors them. */
  function visit(element: ElementView, parent: ts.Expression | undefined, kept = false): string {
    const isRoot = element === program.ir.view;
    // A run of composed children sits directly before the static node that follows it.
    const runs: { children: ChildView[]; anchor: number | undefined }[] = [];
    element.children.forEach((child, index) => {
      const last = runs.at(-1);
      if (child.kind === 'child') {
        if (last && last.anchor === undefined && last.children.length) last.children.push(child);
        else runs.push({ children: [child], anchor: undefined });
      } else if (last && last.anchor === undefined) {
        last.anchor = index;
      }
    });
    const anchors = new Set(runs.flatMap(({ anchor }) => (anchor === undefined ? [] : [anchor])));
    const patched =
      !fixed(element.style) ||
      !fixed(element.disabled) ||
      element.tabIndex !== undefined ||
      (isRoot && program.ir.projections.length !== 0) ||
      runs.length !== 0 ||
      (element.kind === 'svg' && element.attributes.some((attr) => !fixed(attr.fn)));
    const local = isRoot ? rootName : names.take(element.tag);
    build.push(
      constDecl(
        local,
        element.kind === 'svg'
          ? svgElement(element.tag)
          : call(
              member(id('document'), 'createElement'),
              str(
                element.tag === 'native-control'
                  ? nativeTag(program.ir.nativeControl!)
                  : element.tag
              )
            )
      )
    );
    if (element.tag === 'button')
      build.push(statement(f.createAssignment(member(id(local), 'type'), str('button'))));
    // Only an element a patch touches is kept.
    if (patched || isRoot || kept) {
      retain(local, element.kind === 'svg' ? 'SVGElement' : elementTypes[element.tag]);
      build.push(statement(f.createAssignment(secret(local), id(local))));
    }
    const node = () => f.createNonNullExpression(secret(local));
    const set = (fn: string, name: string, value: (printed: ts.Expression) => ts.Expression) => {
      const once = fixed(fn);
      const assigned = f.createAssignment(
        member(once ? id(local) : node(), name),
        value(invoke(program.functions.get(fn)!, [], environment))
      );
      (once ? build : patch).push(atSource(statement(assigned), element.source));
    };
    if (element.kind === 'svg') {
      for (const attr of element.attributes) {
        const once = fixed(attr.fn);
        (once ? build : patch).push(atSource(paint(once ? id(local) : node(), attr), attr.source));
      }
    }
    if (isRoot && program.ir.rules) {
      const tokens = styleTokens(program, element, environment)!;
      patch.push(
        statement(
          element.kind === 'svg'
            ? call(
                member(node(), 'setAttribute'),
                str('class'),
                call(member(tokens, 'join'), str(' '))
              )
            : f.createAssignment(
                member(node(), 'className'),
                call(member(tokens, 'join'), str(' '))
              )
        )
      );
    } else if (element.style !== undefined)
      set(element.style, 'className', (tokens) => call(member(tokens, 'join'), str(' ')));
    for (const [name, value] of rootAttributes(program, element, environment))
      patch.push(statement(call(member(node(), 'setAttribute'), str(name), value)));
    if (element.disabled !== undefined) set(element.disabled, 'disabled', (value) => value);
    if (element.activate !== undefined && (!isRoot || !program.ir.traits?.trigger)) {
      const body: ts.Statement[] = [];
      // A press inside a composed child belongs to that child.
      const owned = composesChild(element);
      if (owned)
        body.push(
          f.createIfStatement(
            f.createLogicalNot(call(program.use('ownsInput'), self(), id('$event'))),
            f.createReturnStatement()
          )
        );
      if (element.disabled !== undefined) {
        const guard = program.functions.get(element.disabled)!;
        if (guard.inputs) body.push(constDecl('$inputs', readInputs(plan)));
        body.push(f.createIfStatement(invoke(guard, [], environment), f.createReturnStatement()));
      }
      body.push(
        statement(
          call(program.use('observeNativeAction'), invokeEntry(plan, hidden, element.activate))
        )
      );
      const signal = member(f.createNonNullExpression(secret('activation')), 'signal');
      build.push(
        statement(
          call(
            member(id(local), 'addEventListener'),
            str('click'),
            arrow(owned ? [param('$event')] : [], block(body)),
            object([property('signal', signal)])
          )
        )
      );
    }
    if (element === program.ir.view && program.ir.projections.length) {
      const projection = object(
        program.ir.projections.map(({ name, fn }) =>
          property(name, invoke(program.functions.get(fn)!, [], environment))
        )
      );
      const styled = f.createCallChain(
        member(id('$inputs'), 'appearance'),
        f.createToken(ts.SyntaxKind.QuestionDotToken),
        undefined,
        [call(member(id('Object'), 'freeze'), projection)]
      );
      patch.push(statement(call(member(node(), 'removeAttribute'), str('style'))));
      patch.push(statement(call(member(id('Object'), 'assign'), member(node(), 'style'), styled)));
    }
    // The private field of each static node that anchors a run of children.
    const anchored = new Map<number, string>();
    const startBuild = build.length,
      startPatch = patch.length,
      startRelease = release.length;
    element.children.forEach((child, index) => {
      const anchor = anchors.has(index);
      if (child.kind === 'slot') {
        const start = names.take('slotStart');
        const end = names.take('slotEnd');
        slot = { start, end };
        for (const name of [start, end])
          build.push(constDecl(name, call(member(id('document'), 'createTextNode'), str(''))));
        build.push(statement(call(member(id(local), 'append'), id(start), id(end))));
        if (anchor) {
          retain(start, 'Text');
          build.push(statement(f.createAssignment(secret(start), id(start))));
          anchored.set(index, start);
        }
      } else if (child.kind === 'geometry-choice') {
        const start = names.take('shapeStart');
        const end = names.take('shapeEnd');
        for (const name of [start, end]) {
          retain(name, 'Text');
          build.push(
            constDecl(name, call(member(id('document'), 'createTextNode'), str(''))),
            statement(f.createAssignment(secret(name), id(name)))
          );
        }
        build.push(statement(call(member(id(local), 'append'), id(start), id(end))));
        const range = names.take('shapeRange');
        const selected = names.take('shapes');
        patch.push(
          constDecl(
            selected,
            geometryChoice(
              child,
              invoke(program.functions.get(child.selector)!, [], environment),
              geometryBranch
            )
          ),
          constDecl(range, call(member(id('document'), 'createRange'))),
          statement(
            call(member(id(range), 'setStartAfter'), f.createNonNullExpression(secret(start)))
          ),
          statement(
            call(member(id(range), 'setEndBefore'), f.createNonNullExpression(secret(end)))
          ),
          statement(call(member(id(range), 'deleteContents'))),
          statement(
            call(
              member(f.createNonNullExpression(secret(end)), 'before'),
              f.createSpreadElement(id(selected))
            )
          )
        );
      } else if (child.kind === 'element' || child.kind === 'svg') {
        const built = visit(child, id(local), anchor);
        if (anchor) anchored.set(index, built);
      } else if (child.kind === 'text') {
        const value = invoke(program.functions.get(child.value)!, [], environment);
        if (fixed(child.value) && !anchor) {
          build.push(atSource(statement(call(member(id(local), 'append'), value)), child.source));
          return;
        }
        const text = names.take('text');
        retain(text, 'Text');
        if (anchor) anchored.set(index, text);
        const initial = fixed(child.value) ? value : str('');
        build.push(
          atSource(
            statement(
              f.createAssignment(
                secret(text),
                call(member(id('document'), 'createTextNode'), initial)
              )
            ),
            child.source
          )
        );
        build.push(
          statement(call(member(id(local), 'append'), f.createNonNullExpression(secret(text))))
        );
        if (fixed(child.value)) return;
        patch.push(
          atSource(
            statement(
              f.createAssignment(member(f.createNonNullExpression(secret(text)), 'data'), value)
            ),
            child.source
          )
        );
      }
    });
    if (runs.length) compose(node(), runs, anchored);
    if (isRoot && presence) {
      childBuild.push(...build.splice(startBuild));
      childPatch.push(...patch.splice(startPatch));
      childRelease.push(...release.splice(startRelease));
    }
    build.push(statement(call(member(parent ?? self(), 'append'), id(local))));
    return local;
  }

  /** Each patch claims the child of every key, sets its props, removes what no key
   * claimed and then places the rest, so a new child connects with its props set. */
  function compose(
    parent: ts.Expression,
    runs: readonly { children: readonly ChildView[]; anchor: number | undefined }[],
    anchored: ReadonlyMap<number, string>
  ): void {
    const groups = new Map<string, string>();
    for (const { children } of runs) {
      for (const { component } of children) {
        if (groups.has(component)) continue;
        const { component: name } = program.unit.bodies.get(component)!;
        const group = names.take(`${name[0]!.toLowerCase()}${name.slice(1)}Children`);
        groups.set(component, group);
        retain(group, program.useType('KeyedChildren', typeRef(name)));
        const create = arrow([], call(program.use('createChild'), id(name), str(name)));
        build.push(
          statement(
            f.createAssignment(
              secret(group),
              f.createNewExpression(program.use('KeyedChildren'), undefined, [create])
            )
          )
        );
      }
    }
    const placed = runs.map(({ children, anchor }) => {
      const locals = children.map((child) => {
        const claimed = names.take('child');
        const key = invoke(program.functions.get(child.key)!, [], environment);
        const group = f.createNonNullExpression(secret(groups.get(child.component)!));
        patch.push(atSource(constDecl(claimed, call(member(group, 'claim'), key)), child.source));
        if (program.unit.windowRenderers.has(child.component))
          patch.push(
            statement(f.createAssignment(member(id(claimed), 'renderItem'), secret('renderItem')))
          );
        if (passesTrigger(program, child.component))
          patch.push(
            statement(
              f.createAssignment(
                member(id(claimed), TRIGGER_PARENT),
                secret(plan.traits.get('triggerRoute')!)
              )
            )
          );
        for (const prop of child.props) {
          const value = invoke(program.functions.get(prop.fn)!, [], environment);
          patch.push(
            atSource(
              statement(f.createAssignment(member(id(claimed), prop.name), value)),
              prop.source
            )
          );
        }
        return id(claimed);
      });
      const before =
        anchor === undefined
          ? f.createNull()
          : f.createNonNullExpression(secret(anchored.get(anchor)!));
      return { locals, before };
    });
    for (const group of groups.values())
      patch.push(statement(call(member(f.createNonNullExpression(secret(group)), 'settle'))));
    for (const { locals, before } of placed)
      patch.push(
        statement(
          call(program.use('placeChildren'), parent, before, f.createArrayLiteralExpression(locals))
        )
      );
  }
  if (program.transparentSlot) {
    // Light DOM already holds the content. Only the owner's mounted marker is needed.
    retain(rootName, 'HTMLElement');
    build.push(statement(f.createAssignment(secret(rootName), self())));
  } else visit(program.ir.view, undefined);
  if (slot) {
    const cleanup = names.take('releaseSlot');
    retain(cleanup, f.createFunctionTypeNode(undefined, [], voidType()));
    (presence ? childBuild : build).push(
      statement(
        f.createAssignment(
          secret(cleanup),
          call(program.use('bindContentSlot'), self(), id(rootName), id(slot.start), id(slot.end))
        )
      )
    );
    (presence ? childRelease : release).unshift(
      statement(
        f.createCallChain(
          secret(cleanup),
          f.createToken(ts.SyntaxKind.QuestionDotToken),
          undefined,
          []
        )
      )
    );
  }
  if (presence) {
    const access = (name: TraitLocal) => secret(plan.traits.get(name)!);
    declarations.push(field('contentMounted', valueType('bool'), f.createFalse()));
    const active = secret('contentMounted');
    const root = f.createNonNullExpression(secret(rootName));
    const clear = [
      statement(f.createAssignment(active, f.createFalse())),
      ...childRelease,
      ...(binding(program, 'window')
        ? [statement(call(member(secret('windowRows'), 'clear')))]
        : []),
      statement(call(member(root, 'replaceChildren'))),
    ];
    patch.push(
      f.createIfStatement(
        keepsChildren(program, environment, access),
        block([
          f.createIfStatement(
            f.createLogicalNot(active),
            block([
              constDecl(rootName, root),
              ...childBuild,
              statement(f.createAssignment(active, f.createTrue())),
            ])
          ),
          ...childPatch,
        ]),
        f.createIfStatement(active, block(clear))
      )
    );
    release.unshift(f.createIfStatement(active, block(clear)));
  }
  return { declarations, build, patch, release, root: rootName };
}

function elementClass(plan: ElementPlan): ts.Statement[] {
  const { program } = plan;
  const { ir } = program;
  const members: ts.ClassElement[] = [...upgradeProperties(plan)];
  const tasks = program.taskKeys.size !== 0;
  const created = ir.created.length !== 0;
  const snapshot = hasSnapshot(program);
  const lease = hasLease(plan);
  const trackRetirement = !lease && (ir.fields.length !== 0 || ir.projections.length !== 0);
  const retired = lease
    ? f.createPrefixUnaryExpression(
        ts.SyntaxKind.ExclamationToken,
        call(member(secret('owner'), 'active'))
      )
    : trackRetirement
      ? secret('retired')
      : undefined;
  const activation = program.viewBindings.some((binding) => binding.role === 'activate');
  const environment = inside(plan);

  // What the host sets, kept as given until an action or a patch reads the inputs.
  for (const prop of ir.props) {
    members.push(
      atSource(
        field(
          plan.privates.get(prop.id)!,
          f.createUnionTypeNode([hostType(program, prop), undefinedType()])
        ),
        prop.source
      )
    );
  }
  if (ir.projections.length)
    members.push(
      field('appearance', f.createUnionTypeNode([appearanceType(program), undefinedType()]))
    );
  for (const { binding } of ir.fields) {
    members.push(
      atSource(
        field(plan.privates.get(binding.id)!, program.data.type(binding.type), undefined, true),
        binding.source
      )
    );
  }
  // What the nearest provider handed down, and how to leave it. Until a provider
  // answers, a read raises the contract's missing-provider error.
  for (const { binding } of ir.consumes) {
    const { read, source } = plan.consumed.get(binding.id)!;
    const reader = f.createFunctionTypeNode(undefined, [], program.data.type(binding.type));
    members.push(atSource(field(read, reader, missing(plan, binding.id)), binding.source));
    const leave = f.createFunctionTypeNode(undefined, [], voidType());
    members.push(field(source, f.createUnionTypeNode([leave, undefinedType()])));
  }
  // A provider answers its descendants' requests with a read of its current value.
  for (const { name, key, fn } of plan.provided) {
    const projection = program.functions.get(fn)!;
    const body = [...create(plan)];
    if (readsProps(plan, fn)) body.push(constDecl('$inputs', readInputs(plan)));
    body.push(f.createReturnStatement(invoke(projection, [], environment)));
    const provider = f.createNewExpression(program.use('ElementProvider'), undefined, [
      self(),
      id(key),
      arrow([], block(body)),
    ]);
    members.push(
      atSource(
        f.createPropertyDeclaration(
          [f.createModifier(ts.SyntaxKind.ReadonlyKeyword)],
          f.createPrivateIdentifier(`#${name}`),
          undefined,
          undefined,
          provider
        ),
        projection.fn.binding.source
      )
    );
  }
  if (ir.fields.length) members.push(field('created', valueType('bool'), f.createFalse()));
  if (created) members.push(field('activated', valueType('bool'), f.createFalse()));
  members.push(field('stale', valueType('bool'), f.createFalse()));
  members.push(
    field(
      'disconnectVersion',
      f.createKeywordTypeNode(ts.SyntaxKind.NumberKeyword),
      f.createNumericLiteral(0)
    )
  );
  if (trackRetirement) members.push(field('retired', valueType('bool'), f.createFalse()));
  if (activation)
    members.push(
      field('activation', f.createUnionTypeNode([typeRef('AbortController'), undefinedType()]))
    );
  const publicNames = new Map<string, string[]>();
  for (const { fn, name } of ir.actions) {
    const aliases = publicNames.get(fn);
    if (aliases) aliases.push(name);
    else publicNames.set(fn, [name]);
  }
  // Unexposed actions and actions with several public names have a private entry.
  const hidden = new Map<string, string>();
  for (const fn of plan.segments.keys()) {
    if (publicNames.get(fn)?.length !== 1 || ir.unmounted?.includes(fn))
      hidden.set(fn, plan.names.take(program.functions.get(fn)!.name));
  }
  const host = segmentHost(plan, hidden);
  const contextDeps = program.observation.inputDependencies.filter((dep) =>
    program.contexts.has(dep)
  );
  const observeContext = contextDeps.length ? plan.names.take('observeContext') : undefined;
  const previousContext = observeContext && plan.names.take('previousContext');
  const readObserved = () =>
    observationSnapshot(program, readInputs(plan), (dep) =>
      invokeSecret(plan.consumed.get(dep)!.read)
    );
  if (observeContext && previousContext) {
    members.push(
      field(
        previousContext,
        f.createUnionTypeNode([observationSnapshotType(program), undefinedType()])
      )
    );
    members.push(
      method(f.createPrivateIdentifier(`#${observeContext}`), [], voidType(), [
        constDecl('$before', secret(previousContext)),
        f.createIfStatement(f.createLogicalNot(id('$before')), f.createReturnStatement()),
        constDecl('$after', readObserved()),
        statement(f.createAssignment(secret(previousContext), id('$after'))),
        statement(
          call(
            inputPublication(program, host, secret('owner'), contextDeps),
            id('$before'),
            id('$after')
          )
        ),
      ])
    );
  }
  const access = (name: TraitLocal) => secret(plan.traits.get(name)!);
  for (const [name, value] of traitLocals(program))
    members.push(
      f.createPropertyDeclaration(
        undefined,
        f.createPrivateIdentifier('#' + plan.traits.get(name)!),
        undefined,
        undefined,
        value
      )
    );
  const partConnect: ts.Statement[] = [];
  for (const c of claims(program)) {
    const slot = access(c.slot);
    if (c.role === 'root') {
      members.push(
        f.createPropertyDeclaration(
          undefined,
          f.createPrivateIdentifier(`#${plan.names.take('partProvider')}`),
          undefined,
          undefined,
          f.createNewExpression(program.use('ElementProvider'), undefined, [
            self(),
            id(c.channel),
            arrow([], member(slot, 'domain')),
          ])
        )
      );
    } else {
      const found = plan.names.take('partDomain');
      partConnect.push(
        f.createVariableStatement(
          undefined,
          f.createVariableDeclarationList(
            [
              f.createVariableDeclaration(
                found,
                undefined,
                f.createUnionTypeNode([
                  program.useType('PartDomain', typeRef(c.table)),
                  undefinedType(),
                ])
              ),
            ],
            ts.NodeFlags.Let
          )
        ),
        statement(
          f.createCallChain(
            call(
              program.use('requestContext'),
              self(),
              id(c.channel),
              arrow([param('read')], f.createAssignment(id(found), call(id('read'))))
            ),
            f.createToken(ts.SyntaxKind.QuestionDotToken),
            undefined,
            []
          )
        ),
        statement(call(member(slot, 'bind'), id(found)))
      );
    }
  }
  members.push(...focusMethod(program, access));
  for (const [name, type] of traitProps(program)) {
    const valueType = f.createUnionTypeNode([type, undefinedType()]);
    members.push(field(name, valueType));
    members.push(
      f.createGetAccessorDeclaration(
        undefined,
        key(name),
        [],
        valueType,
        block([f.createReturnStatement(secret(name))])
      )
    );
    const setter = [statement(f.createAssignment(secret(name), id('value')))];
    if (name === 'instanceAssociations')
      setter.unshift(statement(call(member(access('labelParticipant'), 'update'), id('value'))));
    if (name === 'preferenceSource') {
      if (ir.traits?.preferences)
        setter.push(statement(call(member(access('preferences'), 'update'), id('value'))));
      if (binding(program, 'material'))
        setter.push(
          statement(
            call(member(access('material'), 'update'), id('value'), secret('materialProvider'))
          ),
          statement(invokeSecret('publishView')),
          statement(invokeSecret('invalidate'))
        );
    }
    if (name === 'materialProvider') {
      setter.push(
        statement(
          call(member(access('material'), 'update'), secret('preferenceSource'), id('value'))
        ),
        statement(invokeSecret('publishView')),
        statement(invokeSecret('invalidate'))
      );
    }
    members.push(
      f.createSetAccessorDeclaration(
        undefined,
        key(name),
        [param('value', valueType)],
        block(setter)
      )
    );
  }
  const mounted = mount(plan, hidden);
  members.push(...mounted.declarations);
  if (ir.presentation) {
    const values = viewValues(program, environment);
    members.push(
      method(f.createPrivateIdentifier('#publishView'), [], voidType(), [
        f.createIfStatement(f.createLogicalNot(secret(mounted.root)), f.createReturnStatement()),
        ...(snapshot ? [constDecl('$inputs', readInputs(plan))] : []),
        statement(publishView(program, values, access)),
      ])
    );
  }
  if (program.unit.windowRenderers.has(ir.id)) {
    const ownsWindow = binding(program, 'window');
    const type = f.createUnionTypeNode([
      f.createFunctionTypeNode(
        undefined,
        [param('key', valueType('text'))],
        typeRef('HTMLElement')
      ),
      undefinedType(),
    ]);
    members.push(
      field('renderItem', type),
      ...(ownsWindow
        ? [
            field(
              'windowRows',
              program.useType('ElementWindowRows'),
              f.createNewExpression(program.use('ElementWindowRows'), undefined, [])
            ),
          ]
        : []),
      f.createGetAccessorDeclaration(
        undefined,
        'renderItem',
        [],
        type,
        block([f.createReturnStatement(secret('renderItem'))])
      ),
      f.createSetAccessorDeclaration(
        undefined,
        'renderItem',
        [param('value', type)],
        block([
          f.createIfStatement(
            f.createStrictEquality(secret('renderItem'), id('value')),
            f.createReturnStatement()
          ),
          statement(f.createAssignment(secret('renderItem'), id('value'))),
          ...(ownsWindow
            ? [
                statement(call(member(secret('windowRows'), 'clear'))),
                statement(call(member(access('window'), 'retry'))),
              ]
            : []),
          statement(invokeSecret('invalidate')),
        ])
      )
    );
  }
  const inputBinding = needsInputView(ir) ? plan.names.take('bindInputs') : undefined;
  if (inputBinding)
    members.push(
      f.createPropertyDeclaration(
        undefined,
        f.createPrivateIdentifier(`#${inputBinding}`),
        undefined,
        undefined,
        inputView(
          program,
          environment,
          (fn, args) => invokeEntry(plan, hidden, fn, args),
          readInputs(plan),
          undefined,
          access,
          secret('tasks'),
          arrow([], invokeSecret('invalidate'))
        )
      )
    );
  if (lease) {
    const read = arrow([], invokeSecret('read'));
    const published =
      snapshot && program.fixed.length
        ? call(program.use('acceptedInputs'), read, id(program.checkFixed))
        : snapshot
          ? read
          : arrow([], id('undefined'));
    const leaseArgument = snapshot ? typeRef(program.inputsType) : undefinedType();
    members.push(
      f.createPropertyDeclaration(
        undefined,
        f.createPrivateIdentifier('#owner'),
        undefined,
        undefined,
        invokeSecret('newOwner')
      )
    );
    members.push(
      method(f.createPrivateIdentifier('#newOwner'), [], undefined, [
        f.createReturnStatement(
          f.createNewExpression(program.use('LiveInputs'), [leaseArgument], [published])
        ),
      ])
    );
  }
  if (tasks) {
    members.push(field('tasks', typeRef(program.tasksType), invokeSecret('newTasks')));
    const owner = program.names.take('owner');
    members.push(
      method(f.createPrivateIdentifier('#newTasks'), [], typeRef(program.tasksType), [
        constDecl(owner, secret('owner')),
        f.createReturnStatement(nativeTaskGroups(program, host, id(owner))),
      ])
    );
  }

  const projections = new Map(ir.projections.map((projection) => [projection.name, projection.fn]));
  const projected = (fn: string): ts.Statement[] => {
    const behavior = program.functions.get(fn)!;
    const body: ts.Statement[] = [];
    // Reading inputs through a lease already rejects reads from its retired owner.
    if (retired && !(lease && behavior.inputs)) {
      body.push(
        f.createIfStatement(
          retired,
          f.createThrowStatement(
            f.createNewExpression(program.use('DisposedInstanceError'), undefined, [])
          )
        )
      );
    }
    body.push(...create(plan));
    if (behavior.inputs) body.push(constDecl('$inputs', readInputs(plan)));
    body.push(f.createReturnStatement(invoke(behavior, [], environment)));
    return body;
  };
  for (const prop of ir.props) {
    const held = secret(plan.privates.get(prop.id)!);
    const type = f.createUnionTypeNode([hostType(program, prop), undefinedType()]);
    const projection = projections.get(prop.name);
    // Reading the property reports the actual value where the component projects one.
    members.push(
      f.createGetAccessorDeclaration(
        undefined,
        key(prop.name),
        [],
        projection === undefined
          ? type
          : program.data.type(program.functions.get(projection)!.fn.binding.type),
        block(projection === undefined ? [f.createReturnStatement(held)] : projected(projection))
      )
    );
    const set = statement(f.createAssignment(held, id('value')));
    const effects = [
      ...(ir.presentation ? [statement(invokeSecret('publishView'))] : []),
      statement(invokeSecret('invalidate')),
      ...publish(plan, prop.id),
    ];
    let setter = [set, ...effects];
    if (
      program.observation.inputDependencies.includes(prop.id) ||
      (program.observation.inputDependencies.length &&
        program.fixed.some((fixed) => fixed.id === prop.id))
    ) {
      const restoresSnapshot = program.fixed.some((fixed) => fixed.id === prop.id);
      const affected = restoresSnapshot ? program.observation.inputDependencies : [prop.id];
      const initialized = ir.fields.length
        ? f.createLogicalAnd(secret('created'), call(member(secret('owner'), 'active')))
        : secret(mounted.root);
      const dormant = f.createIfStatement(
        f.createLogicalNot(initialized),
        block([set, ...effects, f.createReturnStatement()])
      );
      setter = [
        dormant,
        constDecl('$before', readObserved()),
        set,
        constDecl('$after', readObserved()),
        ...(previousContext
          ? [statement(f.createAssignment(secret(previousContext), id('$after')))]
          : []),
        statement(
          call(
            inputPublication(program, host, secret('owner'), affected, effects),
            id('$before'),
            id('$after')
          )
        ),
      ];
    }
    members.push(
      f.createSetAccessorDeclaration(
        undefined,
        key(prop.name),
        [param('value', type)],
        block(setter)
      )
    );
    projections.delete(prop.name);
  }
  if (ir.projections.length) {
    const type = f.createUnionTypeNode([appearanceType(program), undefinedType()]);
    members.push(
      f.createGetAccessorDeclaration(
        undefined,
        'appearance',
        [],
        type,
        block([f.createReturnStatement(secret('appearance'))])
      )
    );
    members.push(
      f.createSetAccessorDeclaration(
        undefined,
        'appearance',
        [param('value', type)],
        block([
          statement(f.createAssignment(secret('appearance'), id('value'))),
          statement(invokeSecret('invalidate')),
        ])
      )
    );
  }
  for (const [name, fn] of projections) {
    members.push(
      f.createGetAccessorDeclaration(
        undefined,
        key(name),
        [],
        program.data.type(program.functions.get(fn)!.fn.binding.type),
        block(projected(fn))
      )
    );
  }

  // Each action has one body. Public aliases forward to its private entry.
  for (const [fn, segment] of plan.segments) {
    const action = program.functions.get(fn)!;
    const printed = printSegment(program, fn, segment, host, secret('owner'));
    const body = [...create(plan), ...printed.body];
    const exposed = publicNames.get(fn) ?? [];
    const privateName = hidden.get(fn);
    const entry =
      privateName === undefined ? exposed[0]! : f.createPrivateIdentifier(`#${privateName}`);
    const returns = program.useType('ActionDispatch');
    members.push(
      atSource(method(entry, printed.parameters, returns, body), action.fn.binding.source)
    );
    if (privateName !== undefined) {
      const parameters = printed.parameters.slice(0, action.fn.params.length);
      const args = parameters.map((parameter) => parameter.name as ts.Identifier);
      for (const alias of exposed) {
        const dispatch = f.createReturnStatement(invokeSecret(privateName, ...args));
        members.push(
          atSource(method(alias, parameters, returns, [dispatch]), action.fn.binding.source)
        );
      }
    }
  }

  if (snapshot) {
    const items: ts.ObjectLiteralElementLike[] = ir.props.map((prop) => {
      const held = secret(plan.privates.get(prop.id)!);
      return property(prop.name, readHostInput(program, prop, held));
    });
    items.push(...anatomyInputs(program, access));
    for (const [name] of traitProps(program)) items.push(property(name, secret(name)));
    if (ir.projections.length)
      items.push(property('appearance', readAppearanceInput(program, secret('appearance'))));
    members.push(
      method(f.createPrivateIdentifier('#read'), [], typeRef(program.inputsType), [
        f.createReturnStatement(object(items)),
      ])
    );
  }

  const readsInitialInputs = ir.fields.some(({ init }) => readsProps(plan, init));
  const readsRenderInputs =
    snapshot &&
    (ir.projections.length !== 0 ||
      program.viewBindings.some(
        (binding) => binding.role !== 'activate' && program.functions.get(binding.fn)!.inputs
      ));
  if (ir.fields.length) {
    // State starts once, from the inputs the element has when it is first needed.
    const start: ts.Statement[] = [
      f.createIfStatement(secret('created'), f.createReturnStatement()),
    ];
    if (readsInitialInputs) start.push(constDecl('$inputs', readInputs(plan)));
    for (const { binding, init } of ir.fields) {
      start.push(
        atSource(
          statement(
            f.createAssignment(
              secret(plan.privates.get(binding.id)!),
              invoke(program.functions.get(init)!, [], environment)
            )
          ),
          binding.source
        )
      );
    }
    start.push(statement(f.createAssignment(secret('created'), f.createTrue())));
    members.push(method(f.createPrivateIdentifier('#create'), [], voidType(), start));
  }

  const resume: ts.Statement[] = [];
  if (retired) {
    const reset = lease
      ? statement(f.createAssignment(secret('owner'), invokeSecret('newOwner')))
      : statement(f.createAssignment(secret('retired'), f.createFalse()));
    const initialize = ir.fields.length
      ? [statement(f.createAssignment(secret('created'), f.createFalse()))]
      : [];
    if (tasks)
      initialize.push(statement(f.createAssignment(secret('tasks'), invokeSecret('newTasks'))));
    if (created)
      initialize.push(statement(f.createAssignment(secret('activated'), f.createFalse())));
    resume.push(f.createIfStatement(retired, block([reset, ...initialize])));
  }
  const build = activation
    ? [
        statement(
          f.createAssignment(
            secret('activation'),
            f.createNewExpression(id('AbortController'), undefined, [])
          )
        ),
        ...mounted.build,
      ]
    : mounted.build;
  // Fix input presence even when initialization and rendering do not read it.
  if (program.fixed.length && !readsInitialInputs && !readsRenderInputs)
    build.unshift(statement(readInputs(plan)));
  const activate = created
    ? [
        f.createIfStatement(
          f.createBinaryExpression(
            f.createPrefixUnaryExpression(ts.SyntaxKind.ExclamationToken, secret('activated')),
            ts.SyntaxKind.AmpersandAmpersandToken,
            member(self(), 'isConnected')
          ),
          block([
            statement(f.createAssignment(secret('activated'), f.createTrue())),
            ...ir.created.map((fn) =>
              statement(call(program.use('observeNativeAction'), invokeEntry(plan, hidden, fn)))
            ),
          ])
        ),
      ]
    : [];
  // A pending first creation still needs to observe the patched connected view.
  const keepPendingPatch = created
    ? f.createBinaryExpression(
        secret('stale'),
        ts.SyntaxKind.AmpersandAmpersandToken,
        secret('activated')
      )
    : secret('stale');
  members.push(
    method('connectedCallback', [], voidType(), [
      // An ancestor's reaction can remove this element before its queued connect runs.
      f.createIfStatement(
        f.createPrefixUnaryExpression(
          ts.SyntaxKind.ExclamationToken,
          member(self(), 'isConnected')
        ),
        f.createReturnStatement()
      ),
      ...resume,
      ...partConnect,
      ...request(plan, observeContext),
      ...create(plan),
      ...(previousContext
        ? [
            statement(
              f.createBinaryExpression(
                secret(previousContext),
                ts.SyntaxKind.QuestionQuestionEqualsToken,
                readObserved()
              )
            ),
          ]
        : []),
      // A retained view keeps any patch already queued for it.
      f.createIfStatement(
        f.createPrefixUnaryExpression(ts.SyntaxKind.ExclamationToken, secret(mounted.root)),
        block([...build, statement(invokeSecret(ir.presentation ? 'invalidate' : 'render'))]),
        f.createIfStatement(
          f.createPrefixUnaryExpression(ts.SyntaxKind.ExclamationToken, keepPendingPatch),
          statement(invokeSecret(ir.presentation ? 'invalidate' : 'render'))
        )
      ),
      ...(inputBinding
        ? [statement(invokeSecret(inputBinding, f.createNonNullExpression(secret(mounted.root))))]
        : []),
      ...activate,
    ])
  );
  const subscriptions = Array.from(plan.consumed.values(), ({ source }) => leave(source));
  const release = [
    ...(ir.unmounted?.length ||
    ir.traits?.focus ||
    ir.traits?.preferences ||
    ir.anatomy ||
    ir.presentation
      ? [
          statement(invokeSecret(inputBinding!, f.createNull())),
          f.createIfStatement(member(self(), 'isConnected'), f.createReturnStatement()),
        ]
      : []),
    ...(tasks ? [constDecl('$tasks', secret('tasks'))] : []),
    ...(previousContext
      ? [statement(f.createAssignment(secret(previousContext), id('undefined')))]
      : []),
    ...(lease ? [statement(call(member(secret('owner'), 'release')))] : []),
    ...(trackRetirement ? [statement(f.createAssignment(secret('retired'), f.createTrue()))] : []),
    ...subscriptions,
    ...(activation
      ? [
          statement(
            f.createCallChain(
              f.createPropertyAccessChain(
                secret('activation'),
                f.createToken(ts.SyntaxKind.QuestionDotToken),
                'abort'
              ),
              undefined,
              undefined,
              []
            )
          ),
          statement(f.createAssignment(secret('activation'), id('undefined'))),
        ]
      : []),
    ...(program.transparentSlot ? [] : [constDecl('root', secret(mounted.root))]),
    ...(binding(program, 'window') ? [statement(call(member(secret('windowRows'), 'clear')))] : []),
    ...mounted.release,
    statement(f.createAssignment(secret('stale'), f.createFalse())),
    ...(program.transparentSlot
      ? []
      : [
          statement(
            f.createCallChain(
              f.createPropertyAccessChain(
                id('root'),
                f.createToken(ts.SyntaxKind.QuestionDotToken),
                'remove'
              ),
              undefined,
              undefined,
              []
            )
          ),
        ]),
    // An abort listener can synchronously reconnect this element.
    ...retireNativeTasks(program, id('$tasks')),
  ];
  // A same-turn move preserves the owner. A superseded checkpoint cannot retire a later disconnect.
  members.push(
    method('disconnectedCallback', [], voidType(), [
      ...(inputBinding &&
      !ir.unmounted?.length &&
      !ir.traits?.focus &&
      !ir.traits?.preferences &&
      !ir.anatomy &&
      !ir.presentation
        ? [statement(invokeSecret(inputBinding, f.createNull()))]
        : []),
      // A connect that failed before its view was built holds only its subscriptions.
      f.createIfStatement(
        f.createPrefixUnaryExpression(ts.SyntaxKind.ExclamationToken, secret(mounted.root)),
        subscriptions.length
          ? block([...subscriptions, f.createReturnStatement()])
          : f.createReturnStatement()
      ),
      constDecl(
        'version',
        f.createPrefixUnaryExpression(ts.SyntaxKind.PlusPlusToken, secret('disconnectVersion'))
      ),
      statement(
        call(
          id('queueMicrotask'),
          arrow(
            [],
            block([
              f.createIfStatement(
                f.createBinaryExpression(
                  f.createBinaryExpression(
                    id('version'),
                    ts.SyntaxKind.ExclamationEqualsEqualsToken,
                    secret('disconnectVersion')
                  ),
                  ts.SyntaxKind.BarBarToken,
                  member(self(), 'isConnected')
                ),
                f.createReturnStatement()
              ),
              ...release,
            ])
          )
        )
      ),
    ])
  );
  // A commit patches the DOM once, however many fields and inputs it changed.
  members.push(
    method(f.createPrivateIdentifier('#invalidate'), [], voidType(), [
      f.createIfStatement(
        f.createBinaryExpression(
          secret('stale'),
          ts.SyntaxKind.BarBarToken,
          f.createPrefixUnaryExpression(ts.SyntaxKind.ExclamationToken, secret(mounted.root))
        ),
        f.createReturnStatement()
      ),
      statement(f.createAssignment(secret('stale'), f.createTrue())),
      constDecl('root', secret(mounted.root)),
      statement(
        call(
          id('queueMicrotask'),
          arrow(
            [],
            block([
              f.createIfStatement(
                f.createBinaryExpression(
                  id('root'),
                  ts.SyntaxKind.ExclamationEqualsEqualsToken,
                  secret(mounted.root)
                ),
                f.createReturnStatement()
              ),
              statement(f.createAssignment(secret('stale'), f.createFalse())),
              statement(invokeSecret('render')),
            ])
          )
        )
      ),
    ])
  );
  const patch = [...mounted.patch];
  if (ir.presentation) {
    patch.unshift(constDecl('$revision', renderRevision(program, environment, access)));
    const rows = binding(program, 'window');
    if (rows) {
      const root = f.createNonNullExpression(secret(mounted.root));
      const track = f.createAsExpression(
        member(root, 'firstElementChild'),
        f.createUnionTypeNode([typeRef('HTMLElement'), f.createLiteralTypeNode(f.createNull())])
      );
      const render = [
        constDecl(
          '$track',
          f.createBinaryExpression(
            track,
            ts.SyntaxKind.QuestionQuestionToken,
            call(member(id('document'), 'createElement'), str('div'))
          )
        ),
        f.createIfStatement(
          f.createLogicalNot(member(id('$track'), 'parentNode')),
          statement(call(member(root, 'append'), id('$track')))
        ),
        statement(
          call(
            member(secret('windowRows'), 'render'),
            id('$track'),
            access('window'),
            secret('renderItem')
          )
        ),
      ];
      patch.push(
        constDecl('$windowRequest', member(access('window'), 'request')),
        ...(binding(program, 'presence') || binding(program, 'overlay')
          ? [f.createIfStatement(keepsChildren(program, environment, access), block(render))]
          : render)
      );
    }
    patch.push(
      ...commitView(program, id('$revision'), id('$windowRequest'), secret('renderItem'), access)
    );
  }
  if (ir.nativeControl) patch.push(statement(updateNativeControl(program, environment, access)));
  if (readsRenderInputs || (snapshot && ir.presentation))
    patch.unshift(constDecl('$inputs', readInputs(plan)));
  members.push(method(f.createPrivateIdentifier('#render'), [], voidType(), patch));

  const heritage = [
    f.createHeritageClause(ts.SyntaxKind.ExtendsKeyword, [
      f.createExpressionWithTypeArguments(id('HTMLElement'), undefined),
    ]),
  ];
  const declared = atSource(
    f.createClassDeclaration(undefined, program.component, undefined, heritage, members),
    ir.source
  );
  const exports = [semanticExport(program.component, ir.name)];
  if (ir.projections.length)
    exports.push(semanticExport(program.projectionType, `${ir.name}Projection`, true));
  return [declared, f.createExportDeclaration(undefined, false, f.createNamedExports(exports))];
}

function printElement(plan: ElementPlan): ts.Statement[] {
  const { program } = plan;
  return [
    ...publicTypes(plan),
    // An inline behavior prints at its uses, and every action is a method of the element.
    ...nativeTaskDeclarations(program),
    ...Array.from(program.functions.values())
      .filter((fn) => !fn.inline && fn.fn.phase !== 'action' && fn.fn.phase !== 'task')
      .map((fn) => emitValueBehavior(program, fn)),
    ...elementClass(plan),
    ...eventTypes(program),
  ];
}

/** Built on first use, because the element's member names are read from TypeScript's DOM library. */
export function webComponents(): SegmentTarget {
  return {
    host: elementHost(),
    name: 'Web Components',
    nativeTasks: true,
    contexts: elementContexts,
    uncovered: (ir) => {
      const split = ir.view.kind === 'element' ? splitChild(ir.view) : undefined;
      return split === undefined
        ? undefined
        : `it composes ${JSON.stringify(split)} under two host elements`;
    },
    print: (program, segments) => printElement(planElement(program, segments)),
  };
}
