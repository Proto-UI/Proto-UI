import ts from 'typescript';
import type { ResolvedSegment } from '../../middle/segments.ts';
import type { Value } from '../component-ir.ts';
import {
  Names,
  arrow,
  atSource,
  block,
  call,
  constDecl,
  declaration,
  f,
  id,
  member,
  param,
  typeRef,
} from './ast.ts';
import { printStructured, type Environment, type LocalBinding } from './behavior.ts';
import { isData, needsSnapshot } from './data.ts';
import type { TsProgram } from './program.ts';

/** One field and the value a publication gives it. */
export interface FieldWrite {
  readonly field: string;
  readonly value: ts.Expression;
}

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
  /**
   * Publish the fields of one publication point. A host that holds several
   * fields as one value writes that value once; `single` publishes a field the
   * host holds on its own. Without it, each field is published on its own.
   */
  publish?(
    writes: readonly FieldWrite[],
    single: (write: FieldWrite) => ts.Statement[],
    within: Names
  ): ts.Statement[];
  /** Deliver a signal and return the action's result. */
  emit(signal: string, value: ts.Expression): ts.Statement[];
  /** Deliver a prepared signal using the current live inputs. */
  orderedSignal?(signal: string, value: ts.Expression): ts.Expression;
  /** This instance's scheduler for one reached task declaration. */
  taskGroup?(name: string): ts.Expression;
  /** A value the published inputs hold besides props: a consumed Context value. */
  input?(binding: string): ts.Expression | undefined;
  /** Where the published inputs hold the props. */
  props?: ts.Expression;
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

function publish(
  program: TsProgram,
  host: SegmentHost,
  field: string,
  next: ts.Expression,
  within: Names
): ts.Statement[] {
  const { type } = program.fields.get(field)!;
  // A host compares a scalar itself, by the rule that is Proto's reactive sameness.
  // A composite value needs its own comparison to spare the update.
  const composite = host.notifies(field) && (isData(type) || type === 'tokens');
  if (
    !composite ||
    ts.isBinaryExpression(program.data.compare(type, host.field(field), id('$next'), true))
  )
    return host.write(field, next);
  const held = ts.isIdentifier(next) ? next : id(within.take('next'));
  const statements: ts.Statement[] = ts.isIdentifier(next) ? [] : [constDecl(held.text, next)];
  const changed = f.createPrefixUnaryExpression(
    ts.SyntaxKind.ExclamationToken,
    program.data.compare(type, host.field(field), held, true)
  );
  statements.push(f.createIfStatement(changed, block(host.write(field, held))));
  return statements;
}

/** Everything one publication point writes, in the host's own grouping. */
function publishAll(
  program: TsProgram,
  host: SegmentHost,
  writes: readonly FieldWrite[],
  within: Names
): ts.Statement[] {
  const single = (write: FieldWrite) => publish(program, host, write.field, write.value, within);
  return host.publish ? host.publish(writes, single, within) : writes.flatMap(single);
}

/** Print the statements of one resolved action segment. Inputs are read from `$inputs`. */
export function printSegment(
  program: TsProgram,
  segment: ResolvedSegment,
  host: SegmentHost,
  readsInputs: boolean,
  lease: ts.Expression
): PrintedSegment {
  const scope = program.names.scope();
  const names = new Map<string, LocalBinding>();
  const parameters = segment.params.map((binding) => {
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
    body.push(
      f.createVariableStatement(
        undefined,
        f.createVariableDeclarationList([declared], ts.NodeFlags.Let)
      )
    );
  }
  const environment: Environment = {
    inputs: id('$inputs'),
    read(binding) {
      const prop = program.props.get(binding);
      if (prop) return member(host.props ?? id('$inputs'), prop.name);
      const input = host.input?.(binding);
      if (input !== undefined) return input;
      const working = staged.get(binding);
      return working === undefined ? host.field(binding) : id(working);
    },
  };
  const working = (fields: readonly string[]): FieldWrite[] =>
    fields.map((field) => ({ field, value: id(staged.get(field)!) }));
  let emits = false;
  body.push(
    ...printStructured(program, environment, scope, names, segment, (item, value, within) => {
      switch (item.kind) {
        case 'publish':
          return publishAll(
            program,
            host,
            [{ field: item.target, value: value(item.value) }],
            within
          );
        case 'stage':
          return [
            f.createExpressionStatement(
              f.createAssignment(id(staged.get(item.target)!), value(item.value))
            ),
          ];
        case 'commit':
          return publishAll(program, host, working(item.fields), within);
        case 'emit':
          emits = true;
          return host.emit(item.target, value(item.value));
        case 'post-commit': {
          const prepared: ts.Statement[] = [];
          const capture = (operand: Value, source: typeof item.source, hint: string) => {
            const name = within.take(hint);
            const statement = constDecl(name, value(operand));
            prepared.push(prepared.length ? atSource(statement, source) : statement);
            return id(name);
          };
          const effects: ts.ArrowFunction[] = [];
          for (const effect of item.effects) {
            if (effect.kind === 'emit') {
              if (!host.orderedSignal) throw new Error('The host does not print ordered signals.');
              const payload = capture(effect.value, effect.source, 'payload');
              effects.push(arrow([param('$inputs')], host.orderedSignal(effect.target, payload)));
              continue;
            }
            const name = program.taskKeys.get(effect.task);
            if (name === undefined) continue;
            if (!host.taskGroup) throw new Error('The host does not print task effects.');
            const group = host.taskGroup(name);
            const args: ts.Expression[] = [arrow([param('$effect')], call(id('$effect')))];
            if (effect.kind === 'start') {
              const task = program.functions.get(effect.task)!;
              const captured = effect.args.map((arg) => capture(arg, effect.source, 'argument'));
              args.push(
                arrow(
                  [param('$view'), param('$task')],
                  call(id(task.name), id('$view'), id('$task'), ...captured)
                ),
                program.use('observeNativeTask')
              );
            }
            effects.push(arrow([], call(member(group, effect.kind), ...args)));
          }
          return [
            ...prepared,
            ...publishAll(program, host, working(item.fields), within),
            f.createReturnStatement(
              effects.length ? call(program.use('sendSignals'), lease, ...effects) : undefined
            ),
          ];
        }
        default:
          throw new Error(`A resolved segment holds no ${item.kind}.`);
      }
    })
  );
  // A reentrant caller can mutate its host argument as soon as the dispatch returns.
  // Retain the checked snapshot before the action is queued.
  const checks = segment.params.map((binding) => {
    const argument = id(names.get(binding.id)!.name);
    const checked = program.guard(binding, argument);
    return f.createExpressionStatement(
      needsSnapshot(binding.type) ? f.createAssignment(argument, checked) : checked
    );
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
  lease: ts.Expression
): ts.Statement {
  const action = program.functions.get(fn)!;
  const printed = printSegment(program, segment, host, action.inputs, lease);
  const entry: ts.Statement[] = [];
  if (printed.checks.length)
    entry.push(f.createIfStatement(call(member(lease, 'active')), block(printed.checks)));
  const run = arrow(printed.readsInputs ? [param('$inputs')] : [], block(printed.body));
  entry.push(f.createReturnStatement(call(program.use('dispatchAction'), lease, run)));
  const parameters = [param('$self', typeRef(instanceType)), ...printed.parameters];
  return atSource(
    declaration(action.name, parameters, program.useType('ActionDispatch'), entry),
    action.fn.binding.source
  );
}
