import ts from 'typescript';
import type { Binding, Block, Edge, Instruction, SourceSpan, Value } from '../component-ir.ts';
import {
  arrow,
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
  quotedCommentText,
  str,
  typeRef,
  type Names,
} from './ast.ts';
import {
  actionFailure,
  emitValueBehavior,
  hasEffects,
  invoke,
  printStructured,
  valuePrinter,
  type Environment,
  type LocalBinding,
} from './behavior.ts';
import { edgeOf, partEffect } from './anatomy.ts';
import type { FunctionPlan, TsProgram } from './program.ts';

/** Read the inputs and fields of one behavior invocation. */
export function fieldsAndProps(
  program: TsProgram,
  inputs: ts.Expression,
  fields: ts.Expression,
  render = false
): Environment {
  return {
    inputs,
    fields,
    read(binding) {
      const prop = program.props.get(binding);
      if (prop) return member(program.hostInputs(inputs), prop.name);
      const consumed = program.contexts.get(binding);
      if (consumed)
        return render
          ? id(consumed.valueName)
          : call(member(member(inputs, consumed.sourceName), 'getSnapshot'));
      return member(fields, program.fieldKeys.get(binding)!);
    },
  };
}

export function emitBehavior(
  program: TsProgram,
  plan: FunctionPlan,
  taskBlock?: Block,
  nativeFields = false
): ts.FunctionDeclaration {
  const { fn } = plan;
  if (plan.structured && fn.phase !== 'action' && fn.phase !== 'task')
    return emitValueBehavior(program, plan);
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
    parameters.unshift(
      param('$view', taskTypes![0]),
      param('$task', program.useType('TaskControl', ...taskTypes!))
    );
    const view = (name: string) => member(id('$view'), name);
    const draft = nativeFields ? undefined : view('draft');
    const fields = plan.writes && draft ? member(draft, 'current') : view('fields');
    const read = fieldsAndProps(program, view('inputs'), fields);
    environment = {
      ...read,
      draft,
      signals: view('signals'),
      ...(tasks && { tasks: view('tasks') }),
    };
    // A native step reads each Context value the host read for this resume.
    if (nativeFields) {
      environment.read = (binding) => {
        const consumed = program.contexts.get(binding);
        return consumed ? member(view('contexts'), consumed.viewKey) : read.read(binding);
      };
    }
  } else if (fn.phase === 'action') {
    const fields = plan.writes ? member(id('$draft'), 'current') : id('$fields');
    environment = {
      ...fieldsAndProps(program, id('$inputs'), fields),
      draft: id('$draft'),
      signals: id('$signals'),
      ...(tasks && { tasks }),
    };
    if (plan.inputs) parameters.push(param('$inputs', typeRef(program.inputsType)));
    if (plan.fields) {
      const type = typeRef(program.fieldsType);
      parameters.push(
        plan.writes ? param('$draft', program.useType('FieldDraft', type)) : param('$fields', type)
      );
    }
    if (effects)
      parameters.push(
        param('$signals', program.useType('SignalQueue', typeRef(program.inputsType)))
      );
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
  function effect(
    op: Exclude<Instruction, { kind: 'let' }>,
    value: (expr: Value) => ts.Expression
  ): ts.Statement | undefined {
    switch (op.kind) {
      case 'part-effect': {
        const edge = edgeOf(program, op.edge);
        const params = edge.params.map((t, i) => param(`arg${i}`, program.data.type(t)));
        const prepare = arrow(
          params,
          arrow(
            [],
            partEffect(
              edge,
              params.map((p) => p.name as ts.Identifier)
            )
          )
        );
        return f.createExpressionStatement(
          call(
            member(environment.signals!, 'afterCommit'),
            call(f.createParenthesizedExpression(prepare), ...op.args.map(value))
          )
        );
      }
      case 'write': {
        const writable = environment.draft
          ? call(member(environment.draft, 'edit'))
          : environment.fields!;
        const target = member(writable, program.fieldKeys.get(op.target)!);
        return f.createExpressionStatement(f.createAssignment(target, value(op.value)));
      }
      case 'emit': {
        const listener = id(program.listeners.get(op.target)!);
        return f.createExpressionStatement(
          call(member(environment.signals!, 'send'), listener, value(op.value))
        );
      }
      case 'invoke':
        return f.createExpressionStatement(
          invoke(program.functions.get(op.fn)!, op.args.map(value), environment)
        );
      case 'start':
      case 'cancel': {
        const group = program.taskKeys.get(op.task);
        if (group === undefined) return undefined;
        const after = member(environment.signals!, 'afterCommit');
        const args: ts.Expression[] = [after];
        if (op.kind === 'start') {
          const task = program.functions.get(op.task)!;
          const boundArgs = task.fn.params.map((binding) => scope.take(binding.name));
          const first = arrow(
            [param('$view'), param('$task')],
            call(id(task.name), id('$view'), id('$task'), ...boundArgs.map(id))
          );
          if (boundArgs.length) {
            // Capture only immutable native arguments, outside the working view.
            const groupType = program.useType(
              'OwnedTaskGroup',
              typeRef(task.taskView!),
              program.data.type(task.fn.binding.type)
            );
            const params = [
              param('$group', groupType),
              param('$afterCommit', program.useType('PostCommit')),
              ...task.fn.params.map((p, i) => param(boundArgs[i], program.data.type(p.type))),
            ];
            const stage = arrow(
              params,
              call(
                member(id('$group'), 'start'),
                id('$afterCommit'),
                first,
                program.use('observeNativeTask')
              )
            );
            return f.createExpressionStatement(
              call(
                f.createParenthesizedExpression(stage),
                member(environment.tasks!, group),
                after,
                ...op.args.map(value)
              )
            );
          }
          args.push(first, program.use('observeNativeTask'));
        }
        return f.createExpressionStatement(
          call(member(member(environment.tasks!, group), op.kind), ...args)
        );
      }
    }
  }
  const failure = (reason: string, source: SourceSpan) => actionFailure(program, reason, source);

  // Structured bodies print as an author would write them: nested conditions,
  // early returns and block-scoped names, with no labels.
  if (!taskBlock && plan.structured) {
    const statements = printStructured(
      program,
      environment,
      scope,
      argumentsById,
      plan.structured,
      (item, value) => {
        const printed = effect(item as Exclude<Instruction, { kind: 'let' }>, value);
        return printed ? [printed] : [];
      }
    );
    return atSource(declaration(plan.name, parameters, result, statements), fn.binding.source);
  }

  const blockParameters = new Map<string, LocalBinding[]>();
  const declarations: ts.VariableDeclaration[] = [];
  const labelNames = program.names.scope();
  const blocks = taskBlock ? [taskBlock] : plan.blocks;
  for (const entry of blocks) {
    blockParameters.set(
      entry.id,
      entry.params.map((binding) => {
        const name = scope.take(binding.name);
        // All incoming edges assign this slot before entering its block.
        if (taskBlock) parameters.push(param(name, program.data.type(binding.type)));
        else
          declarations.push(
            f.createVariableDeclaration(
              name,
              f.createToken(ts.SyntaxKind.ExclamationToken),
              program.data.type(binding.type)
            )
          );
        return { binding, name };
      })
    );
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
      regions.push({
        start: covered[0].start,
        statements: [f.createLabeledStatement(label.name, body)],
      });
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
      expression: (key) => id(localBinding(key).name),
      type: (key) => localBinding(key).binding.type,
    });
    function transfer(edge: Edge, payload?: ts.Expression): ts.Statement[] {
      const values = edge.args.map(value);
      if (payload) values.unshift(payload);
      if (taskBlock) {
        const next = plan.taskBlocks!.get(edge.block)!;
        return [
          f.createReturnStatement(
            call(
              id(next.name),
              id('$view'),
              id('$task'),
              ...originalArgs(next.originalParams),
              ...values
            )
          ),
        ];
      }
      const params = blockParameters.get(edge.block)!;
      const moves: ts.Statement[] = values.map((arg, i) =>
        f.createExpressionStatement(f.createAssignment(id(params[i].name), arg))
      );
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
      return params.map((binding) => id(argumentsById.get(binding.id)!.name));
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
        statements.push(
          atSource(
            f.createReturnStatement(
              taskBlock
                ? call(member(id('$task'), 'complete'), returned ?? id('undefined'))
                : returned
            ),
            end.source
          )
        );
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
          branch = f.createIfStatement(
            f.createPrefixUnaryExpression(ts.SyntaxKind.ExclamationToken, condition),
            block(no)
          );
        } else {
          branch = f.createExpressionStatement(condition);
        }
        statements.push(atSource(branch, end.source));
        break;
      }
      case 'presence': {
        const test = (localsScope ??= scope.scope()).take('matched');
        const condition = f.createBinaryExpression(
          member(id(test), 'kind'),
          ts.SyntaxKind.EqualsEqualsEqualsToken,
          str('present')
        );
        const present = transfer(end.present, member(id(test), 'value'));
        const omitted = transfer(end.omitted);
        const branch = f.createIfStatement(
          condition,
          block(present),
          omitted.length ? block(omitted) : undefined
        );
        statements.push(atSource(block([constDecl(test, value(end.value)), branch]), end.source));
        break;
      }
      case 'match': {
        const test = id((localsScope ??= scope.scope()).take('matched'));
        const type = typeOf(end.value);
        const { discriminant, cases } = program.data.tagged(type);
        let select: ts.Statement = f.createThrowStatement(
          f.createNewExpression(id('Error'), undefined, [str('Unreachable checked match case.')])
        );
        for (const { tag, to } of [...end.cases].reverse()) {
          const declared = cases.find((c) => c.tag === tag)!;
          const fields = program.data.record(declared.payload).fields;
          const payload = frozenRecord(
            fields.map((field) => property(field.name, member(test, field.name)))
          );
          const condition = f.createBinaryExpression(
            member(test, discriminant),
            ts.SyntaxKind.EqualsEqualsEqualsToken,
            str(tag)
          );
          select = f.createIfStatement(condition, block(transfer(to, payload)), select);
        }
        const operand = f.createAsExpression(value(end.value), program.data.type(type));
        statements.push(atSource(block([constDecl(test, operand), select]), end.source));
        break;
      }
      case 'await': {
        const { extern, name, localResult } = program.unit.externs.get(end.extern)!;
        const next = plan.taskBlocks!.get(end.resume.block)!;
        const bind = (binding: Binding) =>
          param(scope.take(binding.name), program.data.type(binding.type));
        const commandParams = extern.params.map(bind);
        const originalParams = next.originalParams.map(bind);
        const edgeParams = next.block.params.slice(1).map(bind);
        const paramNames = (params: ts.ParameterDeclaration[]) =>
          params.map((p) => p.name as ts.Identifier);
        const commandArgs = [...paramNames(commandParams), id('$signal')];
        const commandResult = typeRef(localResult);
        const origin = str(`${extern.name} result`);
        const validate = arrow(
          [param('$outcome')],
          program.data.read(extern.binding.type, id('$outcome'), origin)
        );
        const read = f.createCallExpression(
          program.use('checkTaskResult'),
          [commandResult],
          [call(id(name), ...commandArgs), validate]
        );
        const command = arrow([param('$signal')], read);
        const resume = arrow(
          [param('$view'), param('$task'), param('$outcome')],
          call(
            id(next.name),
            id('$view'),
            id('$task'),
            ...paramNames(originalParams),
            id('$outcome'),
            ...paramNames(edgeParams)
          )
        );
        const wait = f.createCallExpression(
          member(id('$task'), 'await'),
          [commandResult],
          [command, resume]
        );
        const suspend = arrow(
          [
            param('$task', program.useType('TaskControl', ...taskTypes!)),
            ...commandParams,
            ...originalParams,
            ...edgeParams,
          ],
          wait
        );
        const start = call(
          f.createParenthesizedExpression(suspend),
          id('$task'),
          ...end.args.map(value),
          ...originalArgs(next.originalParams),
          ...end.resume.args.map(value)
        );
        statements.push(atSource(f.createReturnStatement(start), end.source));
        break;
      }
      case 'fail':
        statements.push(atSource(failure(end.reason, end.source), end.source));
        break;
    }
    const needsScope =
      plan.blocks.length > 1 && current.instructions.some((op) => op.kind === 'let');
    const region = needsScope ? [block(statements)] : statements;
    if (plan.blocks.length > 1 && region.length) {
      ts.addSyntheticLeadingComment(
        region[0],
        ts.SyntaxKind.SingleLineCommentTrivia,
        ` block ${quotedCommentText(current.id)}`,
        true
      );
    }
    regions.push({ start: index, statements: region });
  }
  const statements = regions.flatMap((region) => region.statements);
  if (declarations.length)
    statements.unshift(
      f.createVariableStatement(
        undefined,
        f.createVariableDeclarationList(declarations, ts.NodeFlags.Let)
      )
    );
  const name = blockPlan?.name ?? plan.name;
  return atSource(
    declaration(
      name,
      parameters,
      taskTypes ? program.useType('TaskExit', ...taskTypes) : result,
      statements
    ),
    taskBlock?.end.source ?? fn.binding.source
  );
}
