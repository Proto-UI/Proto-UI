import ts from 'typescript';
import type { ResolvedSegment, SegmentResolution } from '../../middle/segments.ts';
import type { Binding, ElementView } from '../component-ir.ts';
import { Names, arrow, atSource, block, call, constDecl, declaration, f, id, key, member, object, param, property, signature, typeRef } from '../typescript/ast.ts';
import { invoke, printStructured, type Environment, type LocalBinding } from '../typescript/behavior.ts';
import { declareComponent, firstState, output } from './component.ts';
import { isData, needsSnapshot } from '../typescript/data.ts';
import type { TsProgram } from '../typescript/program.ts';
import { hasInputs, publicParameters } from './surface.ts';

/**
 * Host-state lowering. React keeps the state: one `useState` per field the view
 * reads. React exposes state to a render only, while a handle, a listener and a
 * second action in the same tick read what the last segment published. So each
 * instance also keeps the published values, and an action writes both.
 */
export interface HostPlan {
  readonly program: TsProgram;
  /** The resolved segment of every action entry. */
  readonly segments: ReadonlyMap<string, ResolvedSegment>;
  readonly instanceType: string;
  /** Instance member that holds the published inputs. */
  readonly lease: string;
  /** Instance member of each field. */
  readonly members: ReadonlyMap<string, string>;
  /** Instance member that sets the React state of a written field the view reads. */
  readonly setters: ReadonlyMap<string, string>;
}

const self = () => id('$self');

/** A body prints on host state when every action entry resolved and it uses no
 * capability this lowering does not cover yet. */
export function planHost(program: TsProgram, segments: ReadonlyMap<string, SegmentResolution> | undefined): HostPlan | undefined {
  const { ir } = program;
  if (!segments || !program.dispatchers.size) return undefined;
  if (ir.tasks.length || ir.consumes.length || ir.provides.length || ir.created.length) return undefined;
  const resolved = new Map<string, ResolvedSegment>();
  for (const fn of program.dispatchers.keys()) {
    const segment = segments.get(fn);
    if (segment?.kind !== 'resolved') return undefined;
    resolved.set(fn, segment.segment);
  }
  const rendered = new Set<string>();
  const roots = [...program.viewBindings.filter(binding => binding.role !== 'activate').map(binding => binding.fn), ...ir.projections.map(projection => projection.fn)];
  for (const fn of roots) for (const dep of program.functions.get(fn)!.captures) rendered.add(dep);
  const names = new Names();
  const members = new Map<string, string>();
  for (const { binding } of ir.fields) members.set(binding.id, names.take(program.fieldKeys.get(binding.id)!));
  const setters = new Map<string, string>();
  for (const { binding } of ir.fields) {
    if (!program.written.has(binding.id) || !rendered.has(binding.id)) continue;
    const member = members.get(binding.id)!;
    setters.set(binding.id, names.take(`set${member.charAt(0).toUpperCase()}${member.slice(1)}`));
  }
  return {
    program, segments: resolved, members, setters,
    instanceType: program.names.take(`${program.component}Instance`),
    lease: names.take('inputs'),
  };
}

function fieldType(program: TsProgram, binding: Binding): ts.TypeNode {
  return program.data.type(binding.type);
}

/** What one instance holds beside React's own state. */
export function hostStorage(plan: HostPlan): ts.Statement[] {
  const { program } = plan;
  const lease = program.useType('InputLease', hasInputs(program) ? typeRef(program.inputsType) : f.createKeywordTypeNode(ts.SyntaxKind.UndefinedKeyword));
  const members: ts.TypeElement[] = [signature(plan.lease, lease)];
  for (const { binding } of program.ir.fields) {
    const name = plan.members.get(binding.id)!;
    const type = fieldType(program, binding);
    // A written field holds the published value between a commit and the next render.
    members.push(atSource(program.written.has(binding.id) ? f.createPropertySignature(undefined, key(name), undefined, type) : signature(name, type), binding.source));
    const setter = plan.setters.get(binding.id);
    if (setter !== undefined) members.push(signature(setter, f.createFunctionTypeNode(undefined, [param('value', type)], f.createKeywordTypeNode(ts.SyntaxKind.VoidKeyword))));
  }
  return [f.createInterfaceDeclaration(undefined, plan.instanceType, undefined, undefined, members)];
}

/** Reads of the published view: inputs from the lease snapshot, fields from the instance. */
function published(plan: HostPlan, staged: ReadonlyMap<string, string> = new Map()): Environment {
  const { program } = plan;
  return {
    inputs: id('$inputs'),
    read(binding) {
      const prop = program.props.get(binding);
      if (prop) return member(id('$inputs'), prop.name);
      const working = staged.get(binding);
      return working === undefined ? member(self(), plan.members.get(binding)!) : id(working);
    },
  };
}

/** Publish one field: the instance first, then React when the view reads it. */
function publish(plan: HostPlan, field: string, next: ts.Expression, within: Names): ts.Statement[] {
  const { program } = plan;
  const { type } = program.fields.get(field)!;
  const current = member(self(), plan.members.get(field)!);
  const setter = plan.setters.get(field);
  const write = (value: ts.Expression): ts.Statement[] => {
    const statements = [f.createExpressionStatement(f.createAssignment(current, value))];
    if (setter !== undefined) statements.push(f.createExpressionStatement(call(member(self(), setter), ts.isIdentifier(value) ? value : current)));
    return statements;
  };
  // React compares state by Object.is, which is Proto's reactive sameness for a
  // scalar. A composite value needs its own comparison to spare the render.
  const same = setter !== undefined && (isData(type) || type === 'tokens') ? program.data.compare(type, current, id('$next'), true) : undefined;
  if (!same || ts.isBinaryExpression(same)) return write(next);
  const held = ts.isIdentifier(next) ? next : id(within.take('next'));
  const statements: ts.Statement[] = ts.isIdentifier(next) ? [] : [constDecl(held.text, next)];
  const changed = f.createPrefixUnaryExpression(ts.SyntaxKind.ExclamationToken, program.data.compare(type, current, held, true));
  statements.push(f.createIfStatement(changed, block(write(held))));
  return statements;
}

/** One function per action entry. The segment's writes and its effect stand
 * where the middle end placed them; the dispatch keeps reentry order. */
export function hostActions(plan: HostPlan): ts.Statement[] {
  const { program } = plan;
  return Array.from(plan.segments, ([fn, segment]) => {
    const action = program.functions.get(fn)!;
    const scope = program.names.scope();
    const parameters = new Map<string, LocalBinding>();
    const publicParams = segment.params.map(binding => {
      const name = scope.take(binding.name);
      parameters.set(binding.id, { binding, name });
      return param(name, program.data.type(binding.type));
    });
    const staged = new Map<string, string>();
    const body: ts.Statement[] = [];
    for (const field of segment.staged) {
      const binding = program.fields.get(field)!;
      const name = scope.take(binding.name);
      staged.set(field, name);
      const declared = f.createVariableDeclaration(name, undefined, undefined, member(self(), plan.members.get(field)!));
      body.push(f.createVariableStatement(undefined, f.createVariableDeclarationList([declared], ts.NodeFlags.Let)));
    }
    const environment = published(plan, staged);
    let emits = false;
    body.push(...printStructured(program, environment, scope, parameters, segment, (item, value, within) => {
      switch (item.kind) {
        case 'publish':
          return publish(plan, item.target, value(item.value), within);
        case 'stage':
          return [f.createExpressionStatement(f.createAssignment(id(staged.get(item.target)!), value(item.value)))];
        case 'commit':
          return item.fields.flatMap(field => publish(plan, field, id(staged.get(field)!), within));
        case 'emit': {
          emits = true;
          const listener = member(id('$inputs'), program.callbacks.get(item.target)!);
          return [f.createReturnStatement(call(program.use('sendSignal'), listener, value(item.value)))];
        }
        default:
          throw new Error(`A resolved segment holds no ${item.kind}.`);
      }
    }));
    const lease = member(self(), plan.lease);
    const segmentBody = arrow(action.inputs || emits ? [param('$inputs')] : [], block(body));
    const entry: ts.Statement[] = [];
    // A reentrant caller can mutate its host argument as soon as this dispatch returns.
    // Retain the checked snapshot before placing the action on the queue.
    const checks = segment.params.map(binding => {
      const argument = id(parameters.get(binding.id)!.name);
      const checked = program.guard(binding, argument);
      return f.createExpressionStatement(needsSnapshot(binding.type) ? f.createAssignment(argument, checked) : checked);
    });
    if (checks.length) entry.push(f.createIfStatement(call(member(lease, 'active')), block(checks)));
    entry.push(f.createReturnStatement(call(program.use('dispatchAction'), lease, segmentBody)));
    const params = [param('$self', typeRef(plan.instanceType)), ...publicParams];
    return atSource(declaration(action.name, params, program.useType('ActionDispatch'), entry), action.fn.binding.source);
  });
}

function dispatch(plan: HostPlan, fn: string, args: ts.Expression[]): ts.Expression {
  return call(id(plan.program.functions.get(fn)!.name), self(), ...args);
}

function readLease(plan: HostPlan): ts.Expression {
  return call(member(member(self(), plan.lease), 'read'));
}

function nativeClick(plan: HostPlan, { activate, disabled }: ElementView): ts.ArrowFunction {
  const { program } = plan;
  const body: ts.Statement[] = [];
  if (disabled !== undefined) {
    const guard = program.functions.get(disabled)!;
    if (guard.inputs) body.push(constDecl('$inputs', readLease(plan)));
    body.push(f.createIfStatement(invoke(guard, [], published(plan)), f.createReturnStatement()));
  }
  body.push(f.createExpressionStatement(call(program.use('observeNativeAction'), dispatch(plan, activate!, []))));
  return arrow([], block(body));
}

function handle(plan: HostPlan, view: ts.Expression): ts.Statement[] {
  const { program } = plan;
  const members: ts.ObjectLiteralElementLike[] = [];
  for (const { name, fn } of program.ir.projections) {
    const projection = program.functions.get(fn)!;
    // Reading the lease also rejects a released instance.
    const body: ts.Statement[] = [projection.inputs ? constDecl('$inputs', readLease(plan)) : f.createExpressionStatement(readLease(plan))];
    body.push(f.createReturnStatement(invoke(projection, [], published(plan))));
    members.push(f.createGetAccessorDeclaration(undefined, key(name), [], undefined, block(body)));
  }
  for (const { name, fn } of program.ir.actions) {
    const params = publicParameters(program, program.functions.get(fn)!.fn.params);
    const args = params.map(p => p.name as ts.Identifier);
    members.push(f.createMethodDeclaration(undefined, undefined, key(name), undefined, undefined, params, undefined, block([f.createReturnStatement(dispatch(plan, fn, args))])));
  }
  const handleType = f.createUnionTypeNode([typeRef(program.handleType), f.createLiteralTypeNode(f.createNull())]);
  const held = f.createCallExpression(program.use('useRef'), [handleType], [f.createNull()]);
  const frozen = call(member(id('Object'), 'freeze'), object(members));
  const once = f.createBinaryExpression(member(id('$handle'), 'current'), ts.SyntaxKind.QuestionQuestionEqualsToken, frozen);
  const dependencies = f.createArrayLiteralExpression([id('$owner'), self()]);
  const retained = call(program.use('useRetainedHandle'), id('$owner'), id('$ref'), arrow([], once), dependencies, view);
  return [constDecl('$handle', held), f.createReturnStatement(retained)];
}

export function hostComponent(plan: HostPlan): ts.Statement[] {
  const { program } = plan;
  const { ir } = program;
  const statements: ts.Statement[] = [];
  const inputs = hasInputs(program) ? id('$inputs') : id('undefined');
  if (hasInputs(program)) {
    const candidate = program.fixed.length
      ? call(program.use('useFixedInputs'), id('$props'), id(program.readInputs), id(program.checkFixed))
      : call(id(program.readInputs), id('$props'));
    statements.push(constDecl('$inputs', candidate));
  }
  statements.push(constDecl('$owner', call(program.use(program.hasHandle ? 'useRetainedInputs' : 'usePublishedInputs'), inputs)));
  // Each render reads React's state. An initializer reads props and earlier fields.
  const names = program.names.scope();
  const locals = new Map<string, string>();
  const environment: Environment = {
    read(dep) {
      const prop = program.props.get(dep);
      return prop ? member(inputs, prop.name) : id(locals.get(dep)!);
    },
  };
  const held = (name: string, local: string) => name === local ? f.createShorthandPropertyAssignment(local) : property(name, id(local));
  const initial: ts.ObjectLiteralElementLike[] = [property(plan.lease, id('$owner'))];
  for (const { binding, init } of ir.fields) {
    const value = arrow([], invoke(program.functions.get(init)!, [], environment));
    const local = names.take(binding.name);
    const elements = [f.createBindingElement(undefined, undefined, local)];
    locals.set(binding.id, local);
    initial.push(held(plan.members.get(binding.id)!, local));
    const setter = plan.setters.get(binding.id);
    if (setter !== undefined) {
      const setLocal = names.take(setter);
      elements.push(f.createBindingElement(undefined, undefined, setLocal));
      initial.push(held(setter, setLocal));
    }
    statements.push(atSource(constDecl(f.createArrayBindingPattern(elements), call(program.use('useState'), value)), binding.source));
  }
  statements.push(firstState('$self', program, object(initial), typeRef(plan.instanceType)));
  const view = output(program, ir.view, environment, element => nativeClick(plan, element));
  if (program.hasHandle) statements.push(...handle(plan, view));
  else statements.push(f.createReturnStatement(view));
  return declareComponent(program, statements);
}
