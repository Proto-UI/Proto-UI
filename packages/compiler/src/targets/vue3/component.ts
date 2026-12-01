import ts from 'typescript';
import type { ResolvedSegment, SegmentResolution } from '../../middle/segments.ts';
import type { ComponentBody, ElementView, InputBinding, SourceSpan, ValueType } from '../component-ir.ts';
import { reject } from '../validation/diagnostic.ts';
import { Names, arrow, atSource, atViewSource, block, call, constDecl, f, id, key, member, object, param, property, semanticExport, signature, str, typeRef, valueType } from '../typescript/ast.ts';
import { emitValueBehavior, invoke, type Environment } from '../typescript/behavior.ts';
import { isData } from '../typescript/data.ts';
import type { TsProgram } from '../typescript/program.ts';
import { declareSegmentAction, type SegmentHost } from '../typescript/segments.ts';
import { fixedCheck, hasInputs, publicParameters } from '../typescript/surface.ts';
import type { TsHost } from '../typescript/unit.ts';

export const VUE3: TsHost = {
  target: 'vue3',
  label: 'Vue',
  modules: {
    vue: ['CSSProperties', 'PropType', 'ShallowRef', 'defineComponent', 'h', 'onUnmounted', 'shallowRef'],
    '@proto.ui/compiler/support/actions': ['ActionDispatch', 'ActionFailure', 'InputLease', 'LiveInputs', 'dispatchAction', 'observeNativeAction', 'sendSignal'],
    '@proto.ui/compiler/support/values': [
      'HostValueError', 'InputPresence', 'acceptedInputs', 'missingInput', 'numberFromBits', 'omittedInput', 'ownMember', 'presentInput',
      'readBool', 'readCallback', 'readNumber', 'readObject', 'readText', 'readTokens', 'readUnit', 'sameTokens',
    ],
  },
  locals: ['$props', '$self', '$inputs', '$emit', '$expose', '$read', '$published', '$owner', '$handle', '$before', '$after'],
  reservedProps: ['key', 'ref', 'ref_for', 'ref_key', 'class', 'style', 'is', 'slot'],
};

/**
 * Vue keeps state in refs, which are readable where they are written, and keeps
 * props current itself. So an instance is its refs and a lease over the live
 * props, with no second copy of anything.
 */
export interface VuePlan {
  readonly program: TsProgram;
  readonly segments: ReadonlyMap<string, ResolvedSegment>;
  readonly instanceType: string;
  /** Instance member that holds the published inputs. */
  readonly lease: string;
  /** Instance member of each field. */
  readonly members: ReadonlyMap<string, string>;
}

const self = () => id('$self');

function refuse(ir: ComponentBody, what: string, source: SourceSpan = ir.source): never {
  return reject('host-lowering', source, `The Vue 3 target does not lower ${JSON.stringify(ir.name)} yet: ${what}.`, [ir.id]);
}

/** Every body this printer covers is settled at compile time. One that is not
 * has no other lowering on this target, so it is refused with the reason. This
 * runs before anything else, so the reason is not hidden behind an unbound extern. */
export function requireCovered(ir: ComponentBody): void {
  if (ir.tasks.length) refuse(ir, 'it declares a task');
  if (ir.consumes.length || ir.provides.length) refuse(ir, 'it uses Context');
  if (ir.created.length) refuse(ir, 'it runs an action when it is created');
}

export function planVue(program: TsProgram, segments: ReadonlyMap<string, SegmentResolution> | undefined): VuePlan {
  const { ir } = program;
  const resolved = new Map<string, ResolvedSegment>();
  for (const fn of program.dispatchers.keys()) {
    const segment = segments?.get(fn);
    if (segment?.kind !== 'resolved') refuse(ir, segment?.reason ?? 'an action entry was not resolved', segment?.source);
    else resolved.set(fn, segment.segment);
  }
  const names = new Names();
  const members = new Map<string, string>();
  for (const { binding } of ir.fields) members.set(binding.id, names.take(program.fieldKeys.get(binding.id)!));
  return { program, segments: resolved, members, instanceType: program.names.take(`${program.component}Instance`), lease: names.take('inputs') };
}

function needsInstance(plan: VuePlan): boolean {
  return plan.program.hasHandle || plan.segments.size !== 0;
}

/** The public types a consumer names: the projection and the exposed handle. */
function publicTypes(plan: VuePlan): ts.Statement[] {
  const { program } = plan;
  const { ir } = program;
  const statements: ts.Statement[] = [];
  if (ir.projections.length) {
    const projected = ir.projections.map(({ name, fn }) => {
      const { binding } = program.functions.get(fn)!.fn;
      return atSource(signature(name, program.data.type(binding.type)), binding.source);
    });
    statements.push(f.createInterfaceDeclaration(undefined, program.projectionType, undefined, undefined, projected));
  }
  if (program.hasHandle) {
    const projection = ir.projections.length ? [f.createHeritageClause(ts.SyntaxKind.ExtendsKeyword, [f.createExpressionWithTypeArguments(id(program.projectionType), undefined)])] : undefined;
    const actions = ir.actions.map(({ name, fn }) => {
      const behavior = program.functions.get(fn)!.fn;
      const type = f.createFunctionTypeNode(undefined, publicParameters(program, behavior.params), program.useType('ActionDispatch'));
      return atSource(signature(name, type), behavior.binding.source);
    });
    statements.push(f.createInterfaceDeclaration(undefined, program.handleType, undefined, projection, actions));
  }
  return statements;
}

function appearanceType(program: TsProgram): ts.TypeNode {
  return f.createFunctionTypeNode(undefined, [param('projection', typeRef(program.projectionType))], program.useType('CSSProperties'));
}

/** The inputs an action and the view read: props with their declared presence,
 * and one listener per signal. */
function inputsType(plan: VuePlan): ts.Statement[] {
  const { program } = plan;
  const { ir } = program;
  if (!hasInputs(program)) return [];
  const members = ir.props.map(prop => atSource(signature(prop.name, program.data.type(prop.type)), prop.source));
  for (const signal of ir.signals) {
    const listener = f.createFunctionTypeNode(undefined, [param('value', program.data.type(signal.type))], valueType('unit'));
    members.push(atSource(signature(program.callbacks.get(signal.id)!, listener), signal.source));
  }
  if (ir.projections.length) members.push(signature('appearance', f.createUnionTypeNode([appearanceType(program), f.createKeywordTypeNode(ts.SyntaxKind.UndefinedKeyword)])));
  const statements: ts.Statement[] = [f.createInterfaceDeclaration(undefined, program.inputsType, undefined, undefined, members)];
  if (program.fixed.length) statements.push(fixedCheck(program, typeRef(program.inputsType)));
  return statements;
}

function leaseType(program: TsProgram): ts.TypeNode {
  return program.useType('InputLease', hasInputs(program) ? typeRef(program.inputsType) : f.createKeywordTypeNode(ts.SyntaxKind.UndefinedKeyword));
}

function instanceType(plan: VuePlan): ts.Statement[] {
  const { program } = plan;
  if (!needsInstance(plan)) return [];
  const members: ts.TypeElement[] = [signature(plan.lease, leaseType(program))];
  for (const { binding } of program.ir.fields) {
    const type = program.data.type(binding.type);
    const held = program.written.has(binding.id) ? program.useType('ShallowRef', type) : type;
    members.push(atSource(signature(plan.members.get(binding.id)!, held), binding.source));
  }
  return [f.createInterfaceDeclaration(undefined, plan.instanceType, undefined, undefined, members)];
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
  return {
    field: field => fieldOf(plan, self(), field),
    // Vue compares a ref's value by Object.is and notifies its readers.
    notifies: () => true,
    write: (field, value) => [f.createExpressionStatement(f.createAssignment(fieldOf(plan, self(), field), value))],
    emit(signal, value) {
      const listener = member(id('$inputs'), program.callbacks.get(signal)!);
      return [f.createReturnStatement(call(program.use('sendSignal'), listener, value))];
    },
  };
}

const constructors: Record<string, string> = { bool: 'Boolean', number: 'Number', text: 'String', tokens: 'Array' };

/** Vue checks a prop's runtime type by constructor in development builds. */
function constructorOf(program: TsProgram, type: ValueType): string {
  if (!isData(type)) return constructors[type] ?? 'Object';
  const definition = program.data.definition(type);
  if (definition.kind === 'presence') return constructorOf(program, definition.value);
  return definition.kind === 'text-literal' ? 'String' : 'Object';
}

function propOption(program: TsProgram, prop: InputBinding): ts.Expression {
  const payload = program.data.presence(prop.type);
  const declared = program.data.type(payload ?? prop.type);
  const type = f.createAsExpression(id(constructorOf(program, prop.type)), program.useType('PropType', declared));
  const options = [property('type', type)];
  // An omitted prop arrives as undefined. Stating that default also keeps Vue from
  // casting an absent boolean to false.
  if (payload !== undefined) options.push(property('default', id('undefined')));
  else if (!prop.default) options.push(property('required', f.createTrue()));
  else {
    const literal = program.literal(prop.default);
    options.push(property('default', prop.default.kind === 'tokens' ? arrow([], literal) : literal));
  }
  return object(options);
}

function readInputs(plan: VuePlan, emitters: ReadonlyMap<string, string>): ts.Expression {
  const { program } = plan;
  const items: ts.ObjectLiteralElementLike[] = program.ir.props.map(prop => {
    const raw = member(id('$props'), prop.name);
    if (program.data.presence(prop.type) === undefined) return property(prop.name, raw);
    const absent = f.createBinaryExpression(raw, ts.SyntaxKind.EqualsEqualsEqualsToken, id('undefined'));
    return property(prop.name, f.createConditionalExpression(absent, undefined, program.use('omittedInput'), undefined, call(program.use('presentInput'), raw)));
  });
  for (const signal of program.ir.signals) {
    const name = program.callbacks.get(signal.id)!;
    const local = emitters.get(signal.id)!;
    items.push(name === local ? f.createShorthandPropertyAssignment(name) : property(name, id(local)));
  }
  if (program.ir.projections.length) items.push(property('appearance', member(id('$props'), 'appearance')));
  return f.createArrowFunction(undefined, undefined, [], typeRef(program.inputsType), undefined, f.createParenthesizedExpression(object(items)));
}

function dispatch(plan: VuePlan, fn: string, args: ts.Expression[]): ts.Expression {
  return call(id(plan.program.functions.get(fn)!.name), self(), ...args);
}

function view(plan: VuePlan, element: ElementView, environment: Environment): ts.Expression {
  const { program } = plan;
  const attributes: ts.PropertyAssignment[] = [];
  if (element.tag === 'button') attributes.push(property('type', str('button')));
  // Vue joins a list of class names itself.
  if (element.style !== undefined) attributes.push(property('class', invoke(program.functions.get(element.style)!, [], environment)));
  if (element.disabled !== undefined) attributes.push(property('disabled', invoke(program.functions.get(element.disabled)!, [], environment)));
  if (element.activate !== undefined) {
    const body: ts.Statement[] = [];
    if (element.disabled !== undefined) {
      const guard = program.functions.get(element.disabled)!;
      if (guard.inputs) body.push(constDecl('$inputs', call(id('$published'))));
      body.push(f.createIfStatement(invoke(guard, [], published(plan)), f.createReturnStatement()));
    }
    body.push(f.createExpressionStatement(call(program.use('observeNativeAction'), dispatch(plan, element.activate, []))));
    attributes.push(property('onClick', arrow([], block(body))));
  }
  if (element === program.ir.view && program.ir.projections.length) {
    const projection = object(program.ir.projections.map(({ name, fn }) => property(name, invoke(program.functions.get(fn)!, [], environment))));
    const appearance = f.createCallChain(member(id('$inputs'), 'appearance'), f.createToken(ts.SyntaxKind.QuestionDotToken), undefined, [call(member(id('Object'), 'freeze'), projection)]);
    attributes.push(property('style', appearance));
  }
  const children = element.children.map(child => {
    if (child.kind === 'element') return view(plan, child, environment);
    if (child.kind === 'text') return atViewSource(invoke(program.functions.get(child.value)!, [], environment), child.source);
    const props = [property('key', invoke(program.functions.get(child.key)!, [], environment))];
    for (const prop of child.props) props.push(atSource(property(prop.name, invoke(program.functions.get(prop.fn)!, [], environment)), prop.source));
    return atViewSource(call(program.use('h'), id(program.unit.bodies.get(child.component)!.component), object(props)), child.source);
  });
  const node = call(program.use('h'), str(element.tag), attributes.length ? object(attributes) : f.createNull(), f.createArrayLiteralExpression(children));
  return atViewSource(node, element.source);
}

function component(plan: VuePlan): ts.Statement[] {
  const { program } = plan;
  const { ir } = program;
  const setup: ts.Statement[] = [];
  const inputs = hasInputs(program);
  const names = program.names.scope();
  if (inputs) {
    // A signal leaves through Vue's own emit, which finds the listener at that moment.
    const emitters = new Map<string, string>();
    for (const signal of ir.signals) {
      const local = names.take(program.callbacks.get(signal.id)!);
      emitters.set(signal.id, local);
      const value = param('value', program.data.type(signal.type));
      setup.push(constDecl(local, arrow([value], call(id('$emit'), str(signal.name), id('value')))));
    }
    setup.push(constDecl('$read', readInputs(plan, emitters)));
    setup.push(constDecl('$published', program.fixed.length ? call(program.use('acceptedInputs'), id('$read'), id(program.checkFixed)) : id('$read')));
    // A field initializer reads the first inputs and the fields declared before it.
    if (ir.fields.some(field => program.functions.get(field.init)!.inputs)) setup.push(constDecl('$inputs', call(id('$published'))));
  }
  const locals = new Map<string, string>();
  const local = (field: string): ts.Expression => program.written.has(field) ? member(id(locals.get(field)!), 'value') : id(locals.get(field)!);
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
    setup.push(atSource(constDecl(name, program.written.has(binding.id) ? call(program.use('shallowRef'), initial) : initial), binding.source));
    locals.set(binding.id, name);
    const held = plan.members.get(binding.id)!;
    instance.push(held === name ? f.createShorthandPropertyAssignment(name) : property(held, id(name)));
  }
  if (needsInstance(plan)) {
    const read = inputs ? id('$published') : arrow([], id('undefined'));
    setup.push(constDecl('$owner', f.createNewExpression(program.use('LiveInputs'), undefined, [read])));
    setup.push(f.createExpressionStatement(call(program.use('onUnmounted'), arrow([], call(member(id('$owner'), 'release'))))));
    const record = object([property(plan.lease, id('$owner')), ...instance]);
    setup.push(f.createVariableStatement(undefined, f.createVariableDeclarationList([f.createVariableDeclaration('$self', undefined, typeRef(plan.instanceType), record)], ts.NodeFlags.Const)));
  }
  if (program.hasHandle) {
    const members: ts.ObjectLiteralElementLike[] = [];
    for (const { name, fn } of ir.projections) {
      const projection = program.functions.get(fn)!;
      // Reading the lease also rejects a released instance.
      const read = call(member(member(self(), plan.lease), 'read'));
      const body: ts.Statement[] = [projection.inputs ? constDecl('$inputs', read) : f.createExpressionStatement(read)];
      body.push(f.createReturnStatement(invoke(projection, [], published(plan))));
      members.push(f.createGetAccessorDeclaration(undefined, key(name), [], undefined, block(body)));
    }
    for (const { name, fn } of ir.actions) {
      const params = publicParameters(program, program.functions.get(fn)!.fn.params);
      const args = params.map(p => p.name as ts.Identifier);
      members.push(f.createMethodDeclaration(undefined, undefined, key(name), undefined, undefined, params, undefined, block([f.createReturnStatement(dispatch(plan, fn, args))])));
    }
    setup.push(f.createVariableStatement(undefined, f.createVariableDeclarationList([f.createVariableDeclaration('$handle', undefined, typeRef(program.handleType), object(members))], ts.NodeFlags.Const)));
    setup.push(f.createExpressionStatement(call(id('$expose'), id('$handle'))));
  }
  const render: ts.Statement[] = [];
  if (inputs) render.push(constDecl('$inputs', call(id('$published'))));
  render.push(f.createReturnStatement(view(plan, ir.view, environment)));
  setup.push(f.createReturnStatement(arrow([], block(render))));

  const options: ts.ObjectLiteralElementLike[] = [property('name', str(ir.name))];
  const props = ir.props.map(prop => atSource(property(prop.name, propOption(program, prop)), prop.source));
  if (ir.projections.length) {
    const type = f.createAsExpression(id('Function'), program.useType('PropType', appearanceType(program)));
    props.push(property('appearance', object([property('type', type), property('default', id('undefined'))])));
  }
  if (props.length) options.push(property('props', object(props)));
  if (ir.signals.length) {
    const emits = ir.signals.map(signal => {
      const accepts = signal.type === 'unit' ? [] : [param('_value', program.data.type(signal.type))];
      return atSource(f.createPropertyAssignment(key(signal.name), arrow(accepts, f.createTrue())), signal.source);
    });
    options.push(property('emits', object(emits)));
  }
  const context: ts.BindingElement[] = [];
  if (ir.signals.length) context.push(f.createBindingElement(undefined, 'emit', '$emit'));
  if (program.hasHandle) context.push(f.createBindingElement(undefined, 'expose', '$expose'));
  const parameters = [param(inputs ? '$props' : '_props')];
  if (context.length) parameters.push(f.createParameterDeclaration(undefined, undefined, f.createObjectBindingPattern(context)));
  options.push(f.createMethodDeclaration(undefined, undefined, 'setup', undefined, undefined, parameters, undefined, block(setup)));
  const declared = atSource(constDecl(program.component, call(program.use('defineComponent'), object(options))), ir.source);
  const exports = [semanticExport(program.component, ir.name)];
  if (ir.projections.length) exports.push(semanticExport(program.projectionType, `${ir.name}Projection`, true));
  if (program.hasHandle) exports.push(semanticExport(program.handleType, `${ir.name}Handle`, true));
  return [declared, f.createExportDeclaration(undefined, false, f.createNamedExports(exports))];
}

/** Everything one component body declares, in reading order. */
export function printVue(plan: VuePlan): ts.Statement[] {
  const { program } = plan;
  const host = segmentHost(plan);
  const lease = member(self(), plan.lease);
  return [
    ...publicTypes(plan),
    ...inputsType(plan),
    ...instanceType(plan),
    // An inline behavior prints at its uses, and every action is an entry or was resolved into one.
    ...Array.from(program.functions.values()).filter(fn => !fn.inline && fn.fn.phase !== 'action').map(fn => emitValueBehavior(program, fn)),
    ...Array.from(plan.segments, ([fn, segment]) => declareSegmentAction(program, fn, segment, host, plan.instanceType, lease)),
    ...component(plan),
  ];
}
