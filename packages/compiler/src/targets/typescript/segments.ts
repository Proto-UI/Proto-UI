import ts from 'typescript';
import type { ResolvedSegment } from '../../middle/segments.ts';
import { Names, arrow, atSource, block, call, constDecl, declaration, f, id, member, param, typeRef } from './ast.ts';
import { printStructured, type Environment, type LocalBinding } from './behavior.ts';
import { isData, needsSnapshot } from './data.ts';
import type { TsProgram } from './program.ts';

/**
 * How one host holds instance state. A resolved segment already says where a
 * field is published and where the effect is delivered; a host only says what
 * those two operations are in its own terms.
 */
export interface SegmentHost {
  /** The published value of a field. */
  field(id: string): ts.Expression;
  /** Publish a value to a field. The printed statements evaluate `value` once. */
  write(id: string, value: ts.Expression): ts.Statement[];
  /** Whether a write notifies the host, which makes an unchanged composite value worth skipping. */
  notifies(id: string): boolean;
  /** Deliver a signal and return the action's result. */
  emit(signal: string, value: ts.Expression): ts.Statement[];
  /** Deliver a prepared signal using the current live inputs. */
  orderedSignal?(signal: string, value: ts.Expression): ts.Expression;
}

export interface PrintedSegment {
  /** The action's host parameters, in declared order. */
  readonly parameters: ts.ParameterDeclaration[];
  /** Checks of host arguments that must run before the action is queued. */
  readonly checks: ts.Statement[];
  readonly body: ts.Statement[];
  /** The body reads the published inputs through `$inputs`. */
  readonly readsInputs: boolean;
}

function publish(program: TsProgram, host: SegmentHost, field: string, next: ts.Expression, within: Names): ts.Statement[] {
  const { type } = program.fields.get(field)!;
  // A host compares a scalar itself, by the rule that is Proto's reactive sameness.
  // A composite value needs its own comparison to spare the update.
  const composite = host.notifies(field) && (isData(type) || type === 'tokens');
  if (!composite || ts.isBinaryExpression(program.data.compare(type, host.field(field), id('$next'), true))) return host.write(field, next);
  const held = ts.isIdentifier(next) ? next : id(within.take('next'));
  const statements: ts.Statement[] = ts.isIdentifier(next) ? [] : [constDecl(held.text, next)];
  const changed = f.createPrefixUnaryExpression(ts.SyntaxKind.ExclamationToken, program.data.compare(type, host.field(field), held, true));
  statements.push(f.createIfStatement(changed, block(host.write(field, held))));
  return statements;
}

/** Print the statements of one resolved action segment. Inputs are read from `$inputs`. */
export function printSegment(program: TsProgram, segment: ResolvedSegment, host: SegmentHost, readsInputs: boolean, lease: ts.Expression): PrintedSegment {
  const scope = program.names.scope();
  const names = new Map<string, LocalBinding>();
  const parameters = segment.params.map(binding => {
    const name = scope.take(binding.name);
    names.set(binding.id, { binding, name });
    return param(name, program.data.type(binding.type));
  });
  const staged = new Map<string, string>();
  const body: ts.Statement[] = [];
  for (const field of segment.staged) {
    const name = scope.take(program.fields.get(field)!.name);
    staged.set(field, name);
    const declared = f.createVariableDeclaration(name, undefined, undefined, host.field(field));
    body.push(f.createVariableStatement(undefined, f.createVariableDeclarationList([declared], ts.NodeFlags.Let)));
  }
  const environment: Environment = {
    inputs: id('$inputs'),
    read(binding) {
      const prop = program.props.get(binding);
      if (prop) return member(id('$inputs'), prop.name);
      const working = staged.get(binding);
      return working === undefined ? host.field(binding) : id(working);
    },
  };
  let emits = false;
  body.push(...printStructured(program, environment, scope, names, segment, (item, value, within) => {
    switch (item.kind) {
      case 'publish':
        return publish(program, host, item.target, value(item.value), within);
      case 'stage':
        return [f.createExpressionStatement(f.createAssignment(id(staged.get(item.target)!), value(item.value)))];
      case 'commit':
        return item.fields.flatMap(field => publish(program, host, field, id(staged.get(field)!), within));
      case 'emit':
        emits = true;
        return host.emit(item.target, value(item.value));
      case 'post-commit': {
        const prepared: ts.Statement[] = [];
        const orderedSignal = host.orderedSignal;
        if (!orderedSignal) throw new Error('The host does not print ordered signals.');
        const signals = item.effects.map(effect => {
          if (effect.kind !== 'emit') throw new Error('The host does not print task effects.');
          const payload = within.take('payload');
          const capture = constDecl(payload, value(effect.value));
          prepared.push(prepared.length ? atSource(capture, effect.source) : capture);
          return arrow([param('$inputs')], orderedSignal(effect.target, id(payload)));
        });
        return [
          ...prepared,
          ...item.fields.flatMap(field => publish(program, host, field, id(staged.get(field)!), within)),
          f.createReturnStatement(call(program.use('sendSignals'), lease, ...signals)),
        ];
      }
      default:
        throw new Error(`A resolved segment holds no ${item.kind}.`);
    }
  }));
  // A reentrant caller can mutate its host argument as soon as the dispatch returns.
  // Retain the checked snapshot before the action is queued.
  const checks = segment.params.map(binding => {
    const argument = id(names.get(binding.id)!.name);
    const checked = program.guard(binding, argument);
    return f.createExpressionStatement(needsSnapshot(binding.type) ? f.createAssignment(argument, checked) : checked);
  });
  return { parameters, checks, body, readsInputs: readsInputs || emits };
}

/**
 * One function per action entry over an instance record: `name($self, ...args)`.
 * The dispatch keeps reentry order; the segment body is what runs inside it.
 */
export function declareSegmentAction(
  program: TsProgram,
  fn: string,
  segment: ResolvedSegment,
  host: SegmentHost,
  instanceType: string,
  lease: ts.Expression,
): ts.Statement {
  const action = program.functions.get(fn)!;
  const printed = printSegment(program, segment, host, action.inputs, lease);
  const entry: ts.Statement[] = [];
  if (printed.checks.length) entry.push(f.createIfStatement(call(member(lease, 'active')), block(printed.checks)));
  const run = arrow(printed.readsInputs ? [param('$inputs')] : [], block(printed.body));
  entry.push(f.createReturnStatement(call(program.use('dispatchAction'), lease, run)));
  const parameters = [param('$self', typeRef(instanceType)), ...printed.parameters];
  return atSource(declaration(action.name, parameters, program.useType('ActionDispatch'), entry), action.fn.binding.source);
}
