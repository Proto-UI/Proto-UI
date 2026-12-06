import ts from 'typescript';
import type { Behavior } from '../component-ir.ts';
import {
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
  signature,
  str,
  typeRef,
} from './ast.ts';
import { committedView, observePublication, observationsReadInputs } from './observers.ts';
import { emitBehavior } from './block-behavior.ts';
import type { FunctionPlan, TsProgram } from './program.ts';
import type { FieldWrite, SegmentHost } from './segments.ts';

export const NATIVE_TASK_LOCALS = [
  '$tasks',
  '$view',
  '$task',
  '$enter',
  '$body',
  '$signal',
  '$outcome',
  '$effect',
];

/** A native task step reads and writes state. One that delivers a signal, schedules
 * a task or calls an action helper needs effect delivery this printer does not have. */
export function nativeTaskCovers(
  fn: Behavior,
  facts: { readonly emits: boolean; readonly schedulesTasks: boolean }
): boolean {
  return (
    !facts.emits &&
    !facts.schedulesTasks &&
    !fn.blocks.some((block) => block.instructions.some((op) => op.kind === 'invoke'))
  );
}

function taskFields(program: TsProgram, task: FunctionPlan) {
  const writes = task.writtenFields;
  const fields = new Set([...task.captures].filter((id) => program.fields.has(id)));
  for (const id of writes) fields.add(id);
  const contexts = [...task.captures].filter((id) => program.contexts.has(id));
  return { fields, writes, contexts };
}

/** Declare one checked view and one native function per task CFG block. */
export function nativeTaskDeclarations(program: TsProgram): ts.Statement[] {
  if (!program.taskKeys.size) return [];
  const statements: ts.Statement[] = [];
  const groups: ts.TypeElement[] = [];
  for (const [fn, name] of program.taskKeys) {
    const task = program.functions.get(fn)!;
    const { fields, contexts } = taskFields(program, task);
    const members = task.inputs ? [signature('inputs', typeRef(program.inputsType))] : [];
    if (contexts.length) {
      members.push(
        signature(
          'contexts',
          f.createTypeLiteralNode(
            contexts.map((id) => {
              const consumed = program.contexts.get(id)!;
              return f.createPropertySignature(
                undefined,
                key(consumed.viewKey),
                undefined,
                program.data.type(consumed.binding.type)
              );
            })
          )
        )
      );
    }
    if (fields.size) {
      members.push(
        signature(
          'fields',
          f.createTypeLiteralNode(
            [...fields].map((id) =>
              f.createPropertySignature(
                undefined,
                key(program.fieldKeys.get(id)!),
                undefined,
                program.data.type(program.fields.get(id)!.type)
              )
            )
          )
        )
      );
    }
    const view = task.taskView!;
    statements.push(f.createInterfaceDeclaration(undefined, view, undefined, undefined, members));
    for (const step of task.blocks) statements.push(emitBehavior(program, task, step, true));
    groups.push(
      signature(
        name,
        program.useType('OwnedTaskGroup', typeRef(view), program.data.type(task.fn.binding.type))
      )
    );
  }
  statements.push(
    f.createInterfaceDeclaration(undefined, program.tasksType, undefined, undefined, groups)
  );
  return statements;
}

/** Each resume gets a fresh typed view of native state. Only a successful
 * block chain publishes its scalar copies through the ordinary host setters. */
export function nativeTaskGroups(
  program: TsProgram,
  host: SegmentHost,
  lease: ts.Expression
): ts.Expression {
  const groups: ts.PropertyAssignment[] = [];
  for (const declaration of program.ir.tasks) {
    const name = program.taskKeys.get(declaration.fn);
    if (name === undefined) continue;
    const task = program.functions.get(declaration.fn)!;
    const { fields, writes, contexts } = taskFields(program, task);
    const view = task.inputs ? [property('inputs', id('$inputs'))] : [];
    // Like a field, a Context value is read again at each resume.
    if (contexts.length)
      view.push(
        property(
          'contexts',
          object(
            contexts.map((id) =>
              property(program.contexts.get(id)!.viewKey, host.input?.(id) ?? host.field(id))
            )
          )
        )
      );
    if (fields.size) {
      view.push(
        property(
          'fields',
          object(
            [...fields].map((field) => property(program.fieldKeys.get(field)!, host.field(field)))
          )
        )
      );
    }
    const pending: FieldWrite[] = [...writes].map((field) => ({
      field,
      value: member(member(id('$view'), 'fields'), program.fieldKeys.get(field)!),
    }));
    const single = ({ field, value }: FieldWrite): ts.Statement[] => {
      const same = program.data.compare(
        program.fields.get(field)!.type,
        host.field(field),
        value,
        true
      );
      const changed = f.createPrefixUnaryExpression(ts.SyntaxKind.ExclamationToken, same);
      return [f.createIfStatement(changed, block(host.write(field, value)))];
    };
    const committed = committedView(program, host);
    const body = [
      constDecl('$view', object(view)),
      f.createExpressionStatement(call(id('$body'), id('$view'))),
      ...observePublication(
        program,
        [...writes],
        committed,
        committed,
        host.publish
          ? host.publish(pending, single, program.names.scope())
          : pending.flatMap(single),
        host.dispatch,
        program.names.scope()
      ),
      f.createReturnStatement(call(program.use('finishAction'), lease)),
    ];
    const enter = call(id('$enter'), arrow([param('$body')], block(body)));
    const dispatch = call(
      program.use('dispatchAction'),
      lease,
      arrow(task.inputs || observationsReadInputs(program, writes) ? [param('$inputs')] : [], enter)
    );
    const group = f.createNewExpression(
      program.use('OwnedTaskGroup'),
      [typeRef(task.taskView!), program.data.type(task.fn.binding.type)],
      [
        str(declaration.policy),
        arrow([param('$enter')], dispatch),
        ...(declaration.lifetime ? [f.createTrue()] : []),
      ]
    );
    groups.push(atSource(property(name, group), declaration.source));
  }
  return object(groups);
}

export function retireNativeTasks(program: TsProgram, groups: ts.Expression): ts.Statement[] {
  return [...program.taskKeys.values()].map((name) =>
    f.createExpressionStatement(call(member(member(groups, name), 'dispose')))
  );
}
