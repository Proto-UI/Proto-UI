import ts from 'typescript';
import type { Binding, SourceSpan, Value, ValueType } from '../component-ir.ts';
import type { SegmentStatement } from '../../middle/segments.ts';
import type { Statement } from '../../middle/structure.ts';
import {
  atSource,
  block,
  call,
  constDecl,
  declaration,
  f,
  frozenRecord,
  id,
  member,
  param,
  property,
  sourceObject,
  str,
  valueType,
  type Names,
} from './ast.ts';
import { edgeOf, partRead } from './anatomy.ts';
import { isData } from './data.ts';
import type { FunctionPlan, TsProgram } from './program.ts';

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

export interface Locals {
  expression(key: string): ts.Expression;
  type(key: string): ValueType;
}

/** Print typed values against one environment and one set of local bindings. */
export function valuePrinter(program: TsProgram, environment: Environment, locals: Locals) {
  function typeOf(expr: Value): ValueType {
    switch (expr.kind) {
      case 'bool':
      case 'number':
      case 'text':
      case 'tokens':
        return expr.kind;
      case 'not':
      case 'text-contains':
      case 'has-value':
        return 'bool';
      case 'record':
      case 'tagged':
      case 'literal-text':
        return expr.type;
      case 'widen-text':
      case 'text-fold':
      case 'tag':
        return 'text';
      case 'prop':
        return program.props.get(expr.id)!.type;
      case 'context':
      case 'state':
      case 'capture':
        return program.binding(expr.id).type;
      case 'local':
        return locals.type(expr.id);
      case 'clock-now':
        return 'number';
      case 'part-read':
        return edgeOf(program, expr.edge).result;
      case 'call':
        return program.functions.get(expr.fn)!.fn.binding.type;
      case 'binary':
        return expr.op === 'equal' ? 'bool' : expr.op === 'concat' ? 'text' : 'number';
      case 'member': {
        const type = typeOf(expr.value);
        const record = isData(type) && program.data.definition(type);
        if (!record || record.kind !== 'record')
          throw new Error('Expected validated record member.');
        return record.fields.find((field) => field.name === expr.field)!.type;
      }
    }
  }
  function value(expr: Value): ts.Expression {
    switch (expr.kind) {
      case 'bool':
      case 'number':
      case 'text':
      case 'tokens':
        return program.literal(expr);
      case 'text-fold':
        return call(
          member(
            call(
              member(call(member(value(expr.value), 'normalize'), str('NFKD')), 'replace'),
              f.createRegularExpressionLiteral('/\\p{M}/gu'),
              str('')
            ),
            'toLowerCase'
          )
        );
      case 'text-contains':
        return call(member(value(expr.left), 'includes'), value(expr.right));
      case 'literal-text':
        return str(program.data.literalText(expr.type));
      case 'widen-text':
        return f.createAsExpression(value(expr.value), valueType('text'));
      case 'tag':
        return f.createAsExpression(
          member(value(expr.value), program.data.tagged(typeOf(expr.value)).discriminant),
          valueType('text')
        );
      case 'tagged': {
        const tagged = program.data.tagged(expr.type);
        const properties: ts.ObjectLiteralElementLike[] = [
          property(tagged.discriminant, str(expr.tag)),
        ];
        if (expr.payload.kind === 'record') {
          for (const field of expr.payload.fields)
            properties.push(property(field.name, value(field.value)));
        } else {
          properties.push(f.createSpreadAssignment(value(expr.payload)));
        }
        return frozenRecord(properties);
      }
      case 'record':
        return frozenRecord(expr.fields.map((field) => property(field.name, value(field.value))));
      case 'member':
        return member(value(expr.value), expr.field);
      case 'has-value':
        return f.createBinaryExpression(
          member(value(expr.value), 'kind'),
          ts.SyntaxKind.EqualsEqualsEqualsToken,
          str('present')
        );
      case 'prop':
      case 'context':
      case 'state':
      case 'capture':
        return environment.read(expr.id);
      case 'local':
        return locals.expression(expr.id);
      case 'not': {
        const operand = value(expr.value);
        // `!(a === b)` and `a !== b` agree for every value, NaN included.
        if (
          ts.isBinaryExpression(operand) &&
          operand.operatorToken.kind === ts.SyntaxKind.EqualsEqualsEqualsToken
        ) {
          return f.createBinaryExpression(
            operand.left,
            ts.SyntaxKind.ExclamationEqualsEqualsToken,
            operand.right
          );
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
      case 'clock-now':
        return atSource(call(member(member(id('globalThis'), 'performance'), 'now')), expr.source);
      case 'part-read':
        return partRead(program, edgeOf(program, expr.edge), expr.args.map(value), environment);
      case 'call':
        return invoke(program.functions.get(expr.fn)!, expr.args.map(value), environment);
    }
  }
  return { typeOf, value };
}

/** Print a behavior that is one expression at the place that uses it. */
export function inlineExpansion(
  program: TsProgram,
  plan: FunctionPlan,
  expr: Value
): (args: ts.Expression[], env: Environment) => ts.Expression {
  const params = new Map(plan.fn.params.map((binding, index) => [binding.id, { binding, index }]));
  return (args, env) =>
    valuePrinter(program, env, {
      expression: (key) => args[params.get(key)!.index]!,
      type: (key) => params.get(key)!.binding.type,
    }).value(expr);
}

/** A statement of a structured body or of a resolved segment. The two forms share
 * their control constructs and differ in the statements that touch state and effects. */
export type Printable = Statement | SegmentStatement;
export type LeafStatement = Extract<
  Printable,
  {
    kind:
      | 'part-effect'
      | 'write'
      | 'emit'
      | 'invoke'
      | 'start'
      | 'cancel'
      | 'publish'
      | 'stage'
      | 'commit'
      | 'post-commit';
  }
>;

export function actionFailure(
  program: TsProgram,
  reason: string,
  source: SourceSpan
): ts.Statement {
  return f.createThrowStatement(
    f.createNewExpression(program.use('ActionFailure'), undefined, [
      str(reason),
      sourceObject(source),
    ])
  );
}

/**
 * Print nested statements as an author would write them. `leaf` prints the
 * statements that touch state and effects, which is where the general lowering
 * and the host-state lowering differ.
 */
export function printStructured(
  program: TsProgram,
  environment: Environment,
  scope: Names,
  parameters: ReadonlyMap<string, LocalBinding>,
  body: { readonly joins: readonly Binding[]; readonly statements: readonly Printable[] },
  leaf: (
    item: LeafStatement,
    value: (expr: Value) => ts.Expression,
    within: Names
  ) => readonly ts.Statement[],
  fail = (reason: string, source: SourceSpan) => actionFailure(program, reason, source)
): ts.Statement[] {
  const bound = new Map<string, LocalBinding>();
  const lookup = (key: string) => bound.get(key) ?? parameters.get(key)!;
  const { typeOf, value } = valuePrinter(program, environment, {
    expression: (key) => id(lookup(key).name),
    type: (key) => lookup(key).binding.type,
  });
  const used = new Set<string>();
  const note = (expr: Value): void => {
    switch (expr.kind) {
      case 'local':
        used.add(expr.id);
        break;
      case 'not':
      case 'has-value':
      case 'member':
      case 'widen-text':
      case 'text-fold':
      case 'tag':
        note(expr.value);
        break;
      case 'tagged':
        note(expr.payload);
        break;
      case 'record':
        for (const field of expr.fields) note(field.value);
        break;
      case 'text-contains':
      case 'binary':
        note(expr.left);
        note(expr.right);
        break;
      case 'part-read':
      case 'call':
        for (const arg of expr.args) note(arg);
        break;
    }
  };
  const scan = (list: readonly Printable[]): void => {
    for (const item of list) {
      switch (item.kind) {
        case 'let':
        case 'assign':
        case 'write':
        case 'emit':
        case 'publish':
        case 'stage':
          note(item.value);
          break;
        case 'part-effect':
        case 'invoke':
        case 'start':
          for (const arg of item.args) note(arg);
          break;
        case 'post-commit':
          for (const effect of item.effects) {
            if (effect.kind === 'emit') note(effect.value);
            if (effect.kind === 'start' || effect.kind === 'part-effect') effect.args.forEach(note);
          }
          break;
        case 'if':
          note(item.condition);
          scan(item.then);
          scan(item.else);
          break;
        case 'presence':
          note(item.value);
          scan(item.present);
          scan(item.omitted);
          break;
        case 'match':
          note(item.value);
          for (const arm of item.cases) scan(arm.body);
          break;
        case 'return':
          if ('value' in item && item.value) note(item.value);
          break;
      }
    }
  };
  scan(body.statements);
  const declare = (binding: Binding, within: Names): string => {
    const name = within.take(binding.name);
    bound.set(binding.id, { binding, name });
    return name;
  };
  const atom = (expr: Value) =>
    expr.kind === 'prop' ||
    expr.kind === 'state' ||
    expr.kind === 'capture' ||
    expr.kind === 'context' ||
    expr.kind === 'local';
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
          out.push(
            atSource(
              f.createExpressionStatement(
                f.createAssignment(id(lookup(item.target.id).name), value(item.value))
              ),
              item.source
            )
          );
          break;
        case 'part-effect':
        case 'write':
        case 'emit':
        case 'invoke':
        case 'start':
        case 'cancel':
        case 'publish':
        case 'stage':
        case 'commit':
        case 'post-commit': {
          const printed = leaf(item, value, within);
          if (printed.length) atSource(printed[0]!, item.source);
          out.push(...printed);
          break;
        }
        case 'if': {
          const condition = value(item.condition);
          const then = block(print(item.then, within.scope()));
          // A lone nested condition reads as `else if`.
          const otherwise =
            item.else.length === 1 && item.else[0]!.kind === 'if'
              ? print(item.else, within)[0]
              : item.else.length
                ? block(print(item.else, within.scope()))
                : undefined;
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
          if (used.has(item.payload.id))
            present.push(constDecl(declare(item.payload, inner), member(subject, 'value')));
          present.push(...print(item.present, inner));
          const condition = f.createBinaryExpression(
            member(subject, 'kind'),
            ts.SyntaxKind.EqualsEqualsEqualsToken,
            str('present')
          );
          const omitted = item.omitted.length
            ? block(print(item.omitted, within.scope()))
            : undefined;
          out.push(atSource(f.createIfStatement(condition, block(present), omitted), item.source));
          break;
        }
        case 'match': {
          const type = typeOf(item.value);
          const { discriminant, cases } = program.data.tagged(type);
          const held = within.take('matched');
          out.push(
            constDecl(held, f.createAsExpression(value(item.value), program.data.type(type)))
          );
          let select: ts.Statement = f.createThrowStatement(
            f.createNewExpression(id('Error'), undefined, [str('Unreachable checked match case.')])
          );
          for (const arm of [...item.cases].reverse()) {
            const fields = program.data.record(
              cases.find((c) => c.tag === arm.tag)!.payload
            ).fields;
            const inner = within.scope();
            const statements: ts.Statement[] = [];
            if (used.has(arm.payload.id)) {
              const payload = frozenRecord(
                fields.map((field) => property(field.name, member(id(held), field.name)))
              );
              statements.push(constDecl(declare(arm.payload, inner), payload));
            }
            statements.push(...print(arm.body, inner));
            const condition = f.createBinaryExpression(
              member(id(held), discriminant),
              ts.SyntaxKind.EqualsEqualsEqualsToken,
              str(arm.tag)
            );
            select = f.createIfStatement(condition, block(statements), select);
          }
          out.push(atSource(select, item.source));
          break;
        }
        case 'return':
          out.push(
            atSource(
              f.createReturnStatement(
                'value' in item && item.value ? value(item.value) : undefined
              ),
              item.source
            )
          );
          break;
        case 'fail':
          out.push(atSource(fail(item.reason, item.source), item.source));
          break;
      }
    }
    return out;
  };
  const joins = body.joins.map((binding) =>
    f.createVariableDeclaration(
      declare(binding, scope),
      f.createToken(ts.SyntaxKind.ExclamationToken),
      program.data.type(binding.type)
    )
  );
  const statements = print(body.statements, scope);
  if (joins.length)
    statements.unshift(
      f.createVariableStatement(undefined, f.createVariableDeclarationList(joins, ts.NodeFlags.Let))
    );
  return statements;
}

/** Print a value behavior: its declared parameters, then what it reads. A value
 * behavior never suspends, so it always has a structured body. */
export function emitValueBehavior(program: TsProgram, plan: FunctionPlan): ts.FunctionDeclaration {
  const { fn } = plan;
  const scope = program.names.scope();
  const argumentsById = new Map<string, LocalBinding>();
  const parameters = fn.params.map((binding) => {
    const name = scope.take(binding.name);
    argumentsById.set(binding.id, { binding, name });
    return param(name, program.data.type(binding.type));
  });
  const captures = new Map<string, string>();
  for (const dep of plan.captures) {
    const binding = program.binding(dep);
    const name = scope.take(binding.name);
    captures.set(dep, name);
    parameters.push(param(name, program.data.type(binding.type)));
  }
  const environment: Environment = { read: (dep) => id(captures.get(dep)!) };
  const statements = printStructured(
    program,
    environment,
    scope,
    argumentsById,
    plan.structured!,
    (item) => {
      throw new Error(`A value behavior holds no ${item.kind}.`);
    }
  );
  return atSource(
    declaration(plan.name, parameters, program.data.type(fn.binding.type), statements),
    fn.binding.source
  );
}
