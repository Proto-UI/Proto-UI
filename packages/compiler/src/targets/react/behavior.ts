import ts from 'typescript';
import type { Binding, Block, Edge, Instruction, SourceSpan, Value, ValueType } from '../component-ir.ts';
import type { SegmentStatement } from '../../middle/segments.ts';
import type { Statement } from '../../middle/structure.ts';
import {
  arrow, atSource, block, call, constDecl, declaration, f, frozenRecord, id, member, param, property, quotedCommentText,
  sourceObject, str, typeRef, valueType, type Names,
} from './ast.ts';
import { isData } from './data.ts';
import type { FunctionPlan, ReactProgram } from './program.ts';

export interface Environment {
  read(binding: string): ts.Expression;
  inputs?: ts.Expression;
  fields?: ts.Expression;
  draft?: ts.Expression;
  signals?: ts.Expression;
  tasks?: ts.Expression;
}

/** A compiled helper takes its typed source arguments and resolved environment directly.
 * A behavior the middle end marked as an inline expression prints at its use. */
export function invoke(plan: FunctionPlan, args: ts.Expression[], env: Environment): ts.Expression {
  if (plan.inline) return plan.inline(args, env);
  if (plan.fn.phase === 'action') {
    if (plan.inputs) args.push(env.inputs!);
    if (plan.fields) args.push(plan.writes ? env.draft! : env.fields!);
    if (hasEffects(plan, env.tasks !== undefined)) args.push(env.signals!);
    if (plan.tasks && env.tasks !== undefined) args.push(env.tasks);
  } else {
    for (const binding of plan.captures) args.push(env.read(binding));
  }
  return call(id(plan.name), ...args);
}

export function hasEffects(plan: FunctionPlan, hasTasks: boolean): boolean {
  return plan.emits || (plan.tasks && hasTasks);
}

export function fieldsAndProps(program: ReactProgram, inputs: ts.Expression, fields: ts.Expression, render = false): Environment {
  return {
    inputs, fields,
    read(binding) {
      const prop = program.props.get(binding);
      if (prop) return member(program.hostInputs(inputs), prop.name);
      const consumed = program.contexts.get(binding);
      if (consumed) return render ? id(consumed.valueName) : call(member(member(inputs, consumed.sourceName), 'getSnapshot'));
      return member(fields, program.fieldKeys.get(binding)!);
    },
  };
}

const binaryOperators = {
  add: ts.SyntaxKind.PlusToken,
  multiply: ts.SyntaxKind.AsteriskToken,
  equal: ts.SyntaxKind.EqualsEqualsEqualsToken,
  concat: ts.SyntaxKind.PlusToken,
} as const;

export interface LocalBinding {
  binding: Binding;
  name: string;
}

interface Locals {
  expression(key: string): ts.Expression;
  type(key: string): ValueType;
}

/** Print typed values against one environment and one set of local bindings. */
function valuePrinter(program: ReactProgram, environment: Environment, locals: Locals) {
  function typeOf(expr: Value): ValueType {
    switch (expr.kind) {
      case 'bool': case 'number': case 'text': case 'tokens': return expr.kind;
      case 'not': case 'has-value': return 'bool';
      case 'record': case 'tagged': case 'literal-text': return expr.type;
      case 'widen-text': case 'tag': return 'text';
      case 'prop': return program.props.get(expr.id)!.type;
      case 'context': case 'state': case 'capture': return program.binding(expr.id).type;
      case 'local': return locals.type(expr.id);
      case 'call': return program.functions.get(expr.fn)!.fn.binding.type;
      case 'binary': return expr.op === 'equal' ? 'bool' : expr.op === 'concat' ? 'text' : 'number';
      case 'member': {
        const type = typeOf(expr.value);
        const record = isData(type) && program.data.definition(type);
        if (!record || record.kind !== 'record') throw new Error('Expected validated record member.');
        return record.fields.find(field => field.name === expr.field)!.type;
      }
    }
  }
  function value(expr: Value): ts.Expression {
    switch (expr.kind) {
      case 'bool': case 'number': case 'text': case 'tokens': return program.literal(expr);
      case 'literal-text': return str(program.data.literalText(expr.type));
      case 'widen-text': return f.createAsExpression(value(expr.value), valueType('text'));
      case 'tag': return f.createAsExpression(member(value(expr.value), program.data.tagged(typeOf(expr.value)).discriminant), valueType('text'));
      case 'tagged': {
        const tagged = program.data.tagged(expr.type);
        const properties: ts.ObjectLiteralElementLike[] = [property(tagged.discriminant, str(expr.tag))];
        if (expr.payload.kind === 'record') {
          for (const field of expr.payload.fields) properties.push(property(field.name, value(field.value)));
        } else {
          properties.push(f.createSpreadAssignment(value(expr.payload)));
        }
        return frozenRecord(properties);
      }
      case 'record': return frozenRecord(expr.fields.map(field => property(field.name, value(field.value))));
      case 'member': return member(value(expr.value), expr.field);
      case 'has-value': return f.createBinaryExpression(member(value(expr.value), 'kind'), ts.SyntaxKind.EqualsEqualsEqualsToken, str('present'));
      case 'prop': case 'context': case 'state': case 'capture': return environment.read(expr.id);
      case 'local': return locals.expression(expr.id);
      case 'not': {
        const operand = value(expr.value);
        // `!(a === b)` and `a !== b` agree for every value, NaN included.
        if (ts.isBinaryExpression(operand) && operand.operatorToken.kind === ts.SyntaxKind.EqualsEqualsEqualsToken) {
          return f.createBinaryExpression(operand.left, ts.SyntaxKind.ExclamationEqualsEqualsToken, operand.right);
        }
        return f.createPrefixUnaryExpression(ts.SyntaxKind.ExclamationToken, operand);
      }
      case 'binary': {
        const left = value(expr.left);
        let right = value(expr.right);
        if (expr.op === 'equal') return program.data.compare(typeOf(expr.left), left, right, false);
        // Floating-point addition and multiplication cannot be reassociated by a printer.
        // An inlined call can also print as a binary expression.
        if (ts.isBinaryExpression(right)) right = f.createParenthesizedExpression(right);
        return f.createBinaryExpression(left, binaryOperators[expr.op], right);
      }
      case 'call': return invoke(program.functions.get(expr.fn)!, expr.args.map(value), environment);
    }
  }
  return { typeOf, value };
}

/** Print a behavior that is one expression at the place that uses it. */
export function inlineExpansion(program: ReactProgram, plan: FunctionPlan, expr: Value): (args: ts.Expression[], env: Environment) => ts.Expression {
  const params = new Map(plan.fn.params.map((binding, index) => [binding.id, { binding, index }]));
  return (args, env) => valuePrinter(program, env, {
    expression: key => args[params.get(key)!.index]!,
    type: key => params.get(key)!.binding.type,
  }).value(expr);
}

/** A statement of a structured body or of a resolved segment. The two forms share
 * their control constructs and differ in the statements that touch state and effects. */
export type Printable = Statement | SegmentStatement;
export type LeafStatement = Extract<Printable, { kind: 'write' | 'emit' | 'invoke' | 'start' | 'cancel' | 'publish' | 'stage' | 'commit' }>;

export function actionFailure(program: ReactProgram, reason: string, source: SourceSpan): ts.Statement {
  return f.createThrowStatement(f.createNewExpression(program.use('ActionFailure'), undefined, [str(reason), sourceObject(source)]));
}

/**
 * Print nested statements as an author would write them. `leaf` prints the
 * statements that touch state and effects, which is where the general lowering
 * and the host-state lowering differ.
 */
export function printStructured(
  program: ReactProgram,
  environment: Environment,
  scope: Names,
  parameters: ReadonlyMap<string, LocalBinding>,
  body: { readonly joins: readonly Binding[]; readonly statements: readonly Printable[] },
  leaf: (item: LeafStatement, value: (expr: Value) => ts.Expression, within: Names) => readonly ts.Statement[],
): ts.Statement[] {
  const bound = new Map<string, LocalBinding>();
  const lookup = (key: string) => bound.get(key) ?? parameters.get(key)!;
  const { typeOf, value } = valuePrinter(program, environment, {
    expression: key => id(lookup(key).name),
    type: key => lookup(key).binding.type,
  });
  const used = new Set<string>();
  const note = (expr: Value): void => {
    switch (expr.kind) {
      case 'local': used.add(expr.id); break;
      case 'not': case 'has-value': case 'member': case 'widen-text': case 'tag': note(expr.value); break;
      case 'tagged': note(expr.payload); break;
      case 'record': for (const field of expr.fields) note(field.value); break;
      case 'binary': note(expr.left); note(expr.right); break;
      case 'call': for (const arg of expr.args) note(arg); break;
    }
  };
  const scan = (list: readonly Printable[]): void => {
    for (const item of list) {
      switch (item.kind) {
        case 'let': case 'assign': case 'write': case 'emit': case 'publish': case 'stage': note(item.value); break;
        case 'invoke': case 'start': for (const arg of item.args) note(arg); break;
        case 'if': note(item.condition); scan(item.then); scan(item.else); break;
        case 'presence': note(item.value); scan(item.present); scan(item.omitted); break;
        case 'match': note(item.value); for (const arm of item.cases) scan(arm.body); break;
        case 'return': if ('value' in item && item.value) note(item.value); break;
      }
    }
  };
  scan(body.statements);
  const declare = (binding: Binding, within: Names): string => {
    const name = within.take(binding.name);
    bound.set(binding.id, { binding, name });
    return name;
  };
  const atom = (expr: Value) => expr.kind === 'prop' || expr.kind === 'state' || expr.kind === 'capture' || expr.kind === 'context' || expr.kind === 'local';
  const print = (list: readonly Printable[], within: Names): ts.Statement[] => {
    const out: ts.Statement[] = [];
    for (const item of list) {
      switch (item.kind) {
        case 'let': {
          const init = value(item.value);
          out.push(atSource(constDecl(declare(item.binding, within), init), item.source));
          break;
        }
        case 'assign':
          out.push(atSource(f.createExpressionStatement(f.createAssignment(id(lookup(item.target.id).name), value(item.value))), item.source));
          break;
        case 'write': case 'emit': case 'invoke': case 'start': case 'cancel': case 'publish': case 'stage': case 'commit': {
          const printed = leaf(item, value, within);
          if (printed.length) atSource(printed[0]!, item.source);
          out.push(...printed);
          break;
        }
        case 'if': {
          const condition = value(item.condition);
          const then = block(print(item.then, within.scope()));
          // A lone nested condition reads as `else if`.
          const otherwise = item.else.length === 1 && item.else[0]!.kind === 'if'
            ? print(item.else, within)[0]
            : item.else.length ? block(print(item.else, within.scope())) : undefined;
          out.push(atSource(f.createIfStatement(condition, then, otherwise), item.source));
          break;
        }
        case 'presence': {
          let subject = value(item.value);
          if (!atom(item.value)) {
            const held = within.take('matched');
            out.push(constDecl(held, subject));
            subject = id(held);
          }
          const inner = within.scope();
          const present: ts.Statement[] = [];
          if (used.has(item.payload.id)) present.push(constDecl(declare(item.payload, inner), member(subject, 'value')));
          present.push(...print(item.present, inner));
          const condition = f.createBinaryExpression(member(subject, 'kind'), ts.SyntaxKind.EqualsEqualsEqualsToken, str('present'));
          const omitted = item.omitted.length ? block(print(item.omitted, within.scope())) : undefined;
          out.push(atSource(f.createIfStatement(condition, block(present), omitted), item.source));
          break;
        }
        case 'match': {
          const type = typeOf(item.value);
          const { discriminant, cases } = program.data.tagged(type);
          const held = within.take('matched');
          out.push(constDecl(held, f.createAsExpression(value(item.value), program.data.type(type))));
          let select: ts.Statement = f.createThrowStatement(f.createNewExpression(id('Error'), undefined, [str('Unreachable checked match case.')]));
          for (const arm of [...item.cases].reverse()) {
            const fields = program.data.record(cases.find(c => c.tag === arm.tag)!.payload).fields;
            const inner = within.scope();
            const statements: ts.Statement[] = [];
            if (used.has(arm.payload.id)) {
              const payload = frozenRecord(fields.map(field => property(field.name, member(id(held), field.name))));
              statements.push(constDecl(declare(arm.payload, inner), payload));
            }
            statements.push(...print(arm.body, inner));
            const condition = f.createBinaryExpression(member(id(held), discriminant), ts.SyntaxKind.EqualsEqualsEqualsToken, str(arm.tag));
            select = f.createIfStatement(condition, block(statements), select);
          }
          out.push(atSource(select, item.source));
          break;
        }
        case 'return':
          out.push(atSource(f.createReturnStatement('value' in item && item.value ? value(item.value) : undefined), item.source));
          break;
        case 'fail':
          out.push(atSource(actionFailure(program, item.reason, item.source), item.source));
          break;
      }
    }
    return out;
  };
  const joins = body.joins.map(binding =>
    f.createVariableDeclaration(declare(binding, scope), f.createToken(ts.SyntaxKind.ExclamationToken), program.data.type(binding.type)));
  const statements = print(body.statements, scope);
  if (joins.length) statements.unshift(f.createVariableStatement(undefined, f.createVariableDeclarationList(joins, ts.NodeFlags.Let)));
  return statements;
}

export function emitBehavior(program: ReactProgram, plan: FunctionPlan, taskBlock?: Block): ts.FunctionDeclaration {
  const { fn } = plan;
  const scope = program.names.scope();
  const argumentsById = new Map<string, LocalBinding>();
  const blockPlan = taskBlock && plan.taskBlocks!.get(taskBlock.id);
  const parameters = (blockPlan?.originalParams ?? fn.params).map((binding) => {
    const name = scope.take(binding.name);
    argumentsById.set(binding.id, { binding, name });
    return param(name, program.data.type(binding.type));
  });
  let environment: Environment;
  const tasks = program.taskKeys.size ? id('$tasks') : undefined;
  const effects = hasEffects(plan, tasks !== undefined);
  const result = program.data.type(fn.binding.type);
  const taskTypes = taskBlock ? [typeRef(plan.taskView!), result] : undefined;
  if (taskBlock) {
    parameters.unshift(param('$view', taskTypes![0]), param('$task', program.useType('TaskControl', ...taskTypes!)));
    const view = (name: string) => member(id('$view'), name);
    const draft = view('draft');
    const fields = plan.writes ? member(draft, 'current') : view('fields');
    environment = {
      ...fieldsAndProps(program, view('inputs'), fields), draft, signals: view('signals'),
      ...(tasks && { tasks: view('tasks') }),
    };
  } else if (fn.phase === 'action') {
    const fields = plan.writes ? member(id('$draft'), 'current') : id('$fields');
    environment = { ...fieldsAndProps(program, id('$inputs'), fields), draft: id('$draft'), signals: id('$signals'), ...(tasks && { tasks }) };
    if (plan.inputs) parameters.push(param('$inputs', typeRef(program.inputsType)));
    if (plan.fields) {
      const type = typeRef(program.fieldsType);
      parameters.push(plan.writes ? param('$draft', program.useType('FieldDraft', type)) : param('$fields', type));
    }
    if (effects) parameters.push(param('$signals', program.useType('SignalQueue', typeRef(program.inputsType))));
    if (plan.tasks && tasks) parameters.push(param('$tasks', typeRef(program.tasksType)));
  } else {
    const captures = new Map<string, string>();
    for (const dep of plan.captures) {
      const binding = program.binding(dep);
      const name = scope.take(binding.name);
      captures.set(dep, name);
      parameters.push(param(name, program.data.type(binding.type)));
    }
    environment = { read: (dep) => id(captures.get(dep)!) };
  }

  /** Staged effects and helper calls print the same way in both body forms. */
  function effect(op: Exclude<Instruction, { kind: 'let' }>, value: (expr: Value) => ts.Expression): ts.Statement | undefined {
    switch (op.kind) {
      case 'write': {
        const target = member(call(member(environment.draft!, 'edit')), program.fieldKeys.get(op.target)!);
        return f.createExpressionStatement(f.createAssignment(target, value(op.value)));
      }
      case 'emit': {
        const listener = id(program.listeners.get(op.target)!);
        return f.createExpressionStatement(call(member(environment.signals!, 'send'), listener, value(op.value)));
      }
      case 'invoke':
        return f.createExpressionStatement(invoke(program.functions.get(op.fn)!, op.args.map(value), environment));
      case 'start': case 'cancel': {
        const group = program.taskKeys.get(op.task);
        if (group === undefined) return undefined;
        const after = member(environment.signals!, 'afterCommit');
        const args: ts.Expression[] = [after];
        if (op.kind === 'start') {
          const task = program.functions.get(op.task)!;
          const boundArgs = task.fn.params.map(binding => scope.take(binding.name));
          const first = arrow([param('$view'), param('$task')], call(id(task.name), id('$view'), id('$task'), ...boundArgs.map(id)));
          if (boundArgs.length) {
            // Capture only immutable native arguments, outside the working view.
            const groupType = program.useType('OwnedTaskGroup', typeRef(task.taskView!), program.data.type(task.fn.binding.type));
            const params = [param('$group', groupType), param('$afterCommit', program.useType('PostCommit')), ...task.fn.params.map((p, i) => param(boundArgs[i], program.data.type(p.type)))];
            const stage = arrow(params, call(member(id('$group'), 'start'), id('$afterCommit'), first, program.use('observeNativeTask')));
            return f.createExpressionStatement(call(f.createParenthesizedExpression(stage), member(environment.tasks!, group), after, ...op.args.map(value)));
          }
          args.push(first, program.use('observeNativeTask'));
        }
        return f.createExpressionStatement(call(member(member(environment.tasks!, group), op.kind), ...args));
      }
    }
  }
  const failure = (reason: string, source: SourceSpan) => actionFailure(program, reason, source);

  // Structured bodies print as an author would write them: nested conditions,
  // early returns and block-scoped names, with no labels.
  if (!taskBlock && plan.structured) {
    const statements = printStructured(program, environment, scope, argumentsById, plan.structured, (item, value) => {
      const printed = effect(item as Exclude<Instruction, { kind: 'let' }>, value);
      return printed ? [printed] : [];
    });
    return atSource(declaration(plan.name, parameters, result, statements), fn.binding.source);
  }

  const blockParameters = new Map<string, LocalBinding[]>();
  const declarations: ts.VariableDeclaration[] = [];
  const labelNames = program.names.scope();
  const blocks = taskBlock ? [taskBlock] : plan.blocks;
  for (const entry of blocks) {
    blockParameters.set(entry.id, entry.params.map((binding) => {
      const name = scope.take(binding.name);
      // All incoming edges assign this slot before entering its block.
      if (taskBlock) parameters.push(param(name, program.data.type(binding.type)));
      else declarations.push(f.createVariableDeclaration(name, f.createToken(ts.SyntaxKind.ExclamationToken), program.data.type(binding.type)));
      return { binding, name };
    }));
  }

  // A label encloses just the code its incoming jumps must skip. Linear chains
  // fall through, and consecutive diamonds do not nest inside each other.
  const labels = new Map<string, { name: string; from: number }>();
  const regions: Array<{ start: number; statements: ts.Statement[] }> = [];
  for (const [index, current] of blocks.entries()) {
    const label = labels.get(current.id);
    if (label) {
      let first = regions.length - 1;
      while (first > 0 && regions[first].start > label.from) first--;
      const covered = regions.splice(first);
      const body = block(covered.flatMap((region) => region.statements));
      regions.push({ start: covered[0].start, statements: [f.createLabeledStatement(label.name, body)] });
    }
    const statements: ts.Statement[] = [];
    let locals: Map<string, LocalBinding> | undefined;
    let localsScope: Names | undefined;
    for (const local of blockParameters.get(current.id)!) {
      (locals ??= new Map()).set(local.binding.id, local);
    }
    function localBinding(key: string): LocalBinding {
      return locals?.get(key) ?? argumentsById.get(key)!;
    }
    const { typeOf, value } = valuePrinter(program, environment, {
      expression: key => id(localBinding(key).name),
      type: key => localBinding(key).binding.type,
    });
    function transfer(edge: Edge, payload?: ts.Expression): ts.Statement[] {
      const values = edge.args.map(value);
      if (payload) values.unshift(payload);
      if (taskBlock) {
        const next = plan.taskBlocks!.get(edge.block)!;
        return [f.createReturnStatement(call(id(next.name), id('$view'), id('$task'), ...originalArgs(next.originalParams), ...values))];
      }
      const params = blockParameters.get(edge.block)!;
      const moves: ts.Statement[] = values.map((arg, i) => f.createExpressionStatement(f.createAssignment(id(params[i].name), arg)));
      if (edge.block !== plan.blocks[index + 1]?.id) {
        let label = labels.get(edge.block);
        if (!label) {
          label = { name: labelNames.take(edge.block), from: index };
          labels.set(edge.block, label);
        }
        moves.push(f.createBreakStatement(id(label.name)));
      }
      return moves;
    }
    function originalArgs(params: readonly Binding[]) {
      return params.map(binding => id(argumentsById.get(binding.id)!.name));
    }
    for (const op of current.instructions) {
      let out: ts.Statement | undefined;
      if (op.kind === 'let') {
        const init = value(op.value);
        const name = (localsScope ??= scope.scope()).take(op.binding.name);
        (locals ??= new Map()).set(op.binding.id, { binding: op.binding, name });
        out = constDecl(name, init);
      } else {
        out = effect(op, value);
      }
      if (out) statements.push(atSource(out, op.source));
    }
    const end = current.end;
    switch (end.kind) {
      case 'return': {
        const returned = end.value && value(end.value);
        statements.push(atSource(f.createReturnStatement(taskBlock ? call(member(id('$task'), 'complete'), returned ?? id('undefined')) : returned), end.source));
        break;
      }
      case 'jump': {
        const moves = transfer(end.to);
        if (moves.length) atSource(moves[0], end.source);
        statements.push(...moves);
        break;
      }
      case 'branch': {
        const condition = value(end.condition);
        const yes = transfer(end.yes);
        const no = transfer(end.no);
        let branch: ts.Statement;
        if (yes.length) {
          branch = f.createIfStatement(condition, block(yes), no.length ? block(no) : undefined);
        } else if (no.length) {
          branch = f.createIfStatement(f.createPrefixUnaryExpression(ts.SyntaxKind.ExclamationToken, condition), block(no));
        } else {
          branch = f.createExpressionStatement(condition);
        }
        statements.push(atSource(branch, end.source));
        break;
      }
      case 'presence': {
        const test = (localsScope ??= scope.scope()).take('matched');
        const condition = f.createBinaryExpression(member(id(test), 'kind'), ts.SyntaxKind.EqualsEqualsEqualsToken, str('present'));
        const present = transfer(end.present, member(id(test), 'value'));
        const omitted = transfer(end.omitted);
        const branch = f.createIfStatement(condition, block(present), omitted.length ? block(omitted) : undefined);
        statements.push(atSource(block([constDecl(test, value(end.value)), branch]), end.source));
        break;
      }
      case 'match': {
        const test = id((localsScope ??= scope.scope()).take('matched'));
        const type = typeOf(end.value);
        const { discriminant, cases } = program.data.tagged(type);
        let select: ts.Statement = f.createThrowStatement(f.createNewExpression(id('Error'), undefined, [str('Unreachable checked match case.')]));
        for (const { tag, to } of [...end.cases].reverse()) {
          const declared = cases.find(c => c.tag === tag)!;
          const fields = program.data.record(declared.payload).fields;
          const payload = frozenRecord(fields.map(field => property(field.name, member(test, field.name))));
          const condition = f.createBinaryExpression(member(test, discriminant), ts.SyntaxKind.EqualsEqualsEqualsToken, str(tag));
          select = f.createIfStatement(condition, block(transfer(to, payload)), select);
        }
        const operand = f.createAsExpression(value(end.value), program.data.type(type));
        statements.push(atSource(block([constDecl(test, operand), select]), end.source));
        break;
      }
      case 'await': {
        const { extern, name, localResult } = program.unit.externs.get(end.extern)!;
        const next = plan.taskBlocks!.get(end.resume.block)!;
        const bind = (binding: Binding) => param(scope.take(binding.name), program.data.type(binding.type));
        const commandParams = extern.params.map(bind);
        const originalParams = next.originalParams.map(bind);
        const edgeParams = next.block.params.slice(1).map(bind);
        const paramNames = (params: ts.ParameterDeclaration[]) => params.map(p => p.name as ts.Identifier);
        const commandArgs = [...paramNames(commandParams), id('$signal')];
        const commandResult = typeRef(localResult);
        const origin = str(`${end.source.file}:${end.source.start}-${end.source.end} (${extern.name})`);
        const validate = arrow([param('$outcome')], program.data.read(extern.binding.type, id('$outcome'), origin));
        const read = f.createCallExpression(program.use('checkTaskResult'), [commandResult], [call(id(name), ...commandArgs), validate]);
        const command = arrow([param('$signal')], read);
        const resume = arrow([param('$view'), param('$task'), param('$outcome')], call(
          id(next.name), id('$view'), id('$task'), ...paramNames(originalParams), id('$outcome'), ...paramNames(edgeParams)
        ));
        const wait = f.createCallExpression(member(id('$task'), 'await'), [commandResult], [command, resume]);
        const suspend = arrow([param('$task', program.useType('TaskControl', ...taskTypes!)), ...commandParams, ...originalParams, ...edgeParams], wait);
        const start = call(f.createParenthesizedExpression(suspend), id('$task'), ...end.args.map(value), ...originalArgs(next.originalParams), ...end.resume.args.map(value));
        statements.push(atSource(f.createReturnStatement(start), end.source));
        break;
      }
      case 'fail':
        statements.push(atSource(failure(end.reason, end.source), end.source));
        break;
    }
    const needsScope = plan.blocks.length > 1 && current.instructions.some((op) => op.kind === 'let');
    const region = needsScope ? [block(statements)] : statements;
    if (plan.blocks.length > 1 && region.length) {
      ts.addSyntheticLeadingComment(region[0], ts.SyntaxKind.SingleLineCommentTrivia, ` block ${quotedCommentText(current.id)}`, true);
    }
    regions.push({ start: index, statements: region });
  }
  const statements = regions.flatMap((region) => region.statements);
  if (declarations.length) statements.unshift(f.createVariableStatement(undefined, f.createVariableDeclarationList(declarations, ts.NodeFlags.Let)));
  const name = blockPlan?.name ?? plan.name;
  return atSource(declaration(name, parameters, taskTypes ? program.useType('TaskExit', ...taskTypes) : result, statements), taskBlock?.end.source ?? fn.binding.source);
}
