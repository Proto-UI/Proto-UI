import type {
  Behavior,
  Binding,
  Block,
  ComponentBody,
  DataRef,
  Edge,
  ExternIR,
  ValueType,
} from '../../targets/component-ir.ts';
import type { Names } from '../../targets/typescript/ast.ts';
import { Printer, atom, type Callee, type Dialect, type TypedLocal } from '../print.ts';
import type { DartData } from './data.ts';
import { dartString, refuse } from './names.ts';

export interface ResolvedExternCall {
  readonly extern: ExternIR;
  readonly prefix: string;
  readonly callName: string;
}

export interface CfgContext {
  readonly ir: ComponentBody;
  readonly dialect: Dialect;
  readonly data: DartData;
  readonly behaviors: ReadonlyMap<string, Behavior>;
  readonly members: ReadonlyMap<string, string>;
  readonly rendered: ReadonlySet<string>;
  readonly signals: ReadonlyMap<string, Binding>;
  readonly callback: (signal: string) => string;
  readonly inputsMember: string;
  readonly read: (id: string) => string;
  readonly typeOf: (id: string) => ValueType;
  readonly callee: (fn: string) => Callee;
  readonly locals: () => Names;
  readonly taskGroups: ReadonlyMap<string, string>;
  readonly taskEntries: ReadonlyMap<string, string>;
  readonly helperActions: ReadonlyMap<string, string>;
  readonly externs: ReadonlyMap<string, ResolvedExternCall>;
  readonly usedExternPrefixes: Set<string>;
}

function synchronousSubgraph(blocksById: ReadonlyMap<string, Block>, startId: string): Block[] {
  const ordered: Block[] = [];
  const visited = new Set<string>();
  function visit(id: string): void {
    if (visited.has(id)) return;
    visited.add(id);
    const block = blocksById.get(id)!;
    ordered.push(block);
    const end = block.end;
    switch (end.kind) {
      case 'jump':
        visit(end.to.block);
        break;
      case 'branch':
        visit(end.yes.block);
        visit(end.no.block);
        break;
      case 'presence':
        visit(end.present.block);
        visit(end.omitted.block);
        break;
      case 'match':
        for (const arm of end.cases) visit(arm.to.block);
        break;
      case 'return':
      case 'fail':
      case 'await':
        break;
    }
  }
  visit(startId);
  return ordered;
}

function emitSynchronousStep(
  ctx: CfgContext,
  behavior: Behavior,
  startBlock: Block,
  methodName: string,
  mode: 'task' | 'action-entry' | 'action-helper',
  stepMethods?: ReadonlyMap<string, string>
): string[] {
  const { ir, dialect, data } = ctx;
  const blocksById = new Map(behavior.blocks.map((b) => [b.id, b]));
  const stepBlocks = synchronousSubgraph(blocksById, startBlock.id);
  const blockIndex = new Map(stepBlocks.map((b, i) => [b.id, i]));
  const names = ctx.locals();
  const printer = new Printer(dialect, {
    read: ctx.read,
    typeOf: ctx.typeOf,
    behavior: ctx.callee,
  });

  const writtenSet = new Set<string>();
  let canFail = false;
  let hasEffects = false;
  for (const block of stepBlocks) {
    for (const op of block.instructions) {
      if (op.kind === 'write') writtenSet.add(op.target);
      if (op.kind === 'emit') hasEffects = true;
      if ((op.kind === 'start' || op.kind === 'cancel') && ctx.taskGroups.has(op.task)) {
        hasEffects = true;
      }
      if (op.kind === 'invoke') {
        canFail = true;
        hasEffects = true;
      }
    }
    if (block.end.kind === 'fail') canFail = true;
  }
  // If a helper fails, the caller restores all fields the body could write.
  if (
    mode === 'action-entry' &&
    stepBlocks.some((b) => b.instructions.some((op) => op.kind === 'invoke'))
  ) {
    for (const field of ir.fields) {
      if (field.kind === 'state') writtenSet.add(field.binding.id);
    }
  }
  const writtenFields = [...writtenSet];
  const writesRendered = mode !== 'action-helper' && writtenFields.some((f) => ctx.rendered.has(f));

  const paramLocals = new Map<string, TypedLocal>();
  const origParamNames: string[] = [];
  const signatureParts: string[] = [];
  for (const param of behavior.params) {
    const pName = names.take(param.name);
    origParamNames.push(pName);
    paramLocals.set(param.id, { printed: atom(pName), type: param.type });
    signatureParts.push(`${data.slotType(param.type, param.source)} ${pName}`);
  }
  if (startBlock.id !== behavior.entry) {
    for (const param of startBlock.params) {
      const pName = names.take(param.name);
      paramLocals.set(param.id, { printed: atom(pName), type: param.type });
      signatureParts.push(`${data.slotType(param.type, param.source)} ${pName}`);
    }
  }
  let effectsVar: string | undefined;
  let dirtyHelperVar: string | undefined;
  if (mode === 'action-helper') {
    effectsVar = names.take('$effects');
    dirtyHelperVar = names.take('$dirtyBox');
    signatureParts.push(`List<void Function()> ${effectsVar}`, `List<bool> ${dirtyHelperVar}`);
  } else if (hasEffects) {
    effectsVar = names.take('$effects');
  }

  const savedVars = new Map<string, string>();
  const body: string[] = [];
  if (canFail && mode !== 'action-helper') {
    for (const field of writtenFields) {
      const sName = names.take(`saved_${ctx.members.get(field)!.slice(1)}`);
      savedVars.set(field, sName);
      body.push(`final ${sName} = ${ctx.members.get(field)!};`);
    }
  }
  const dirtyVar = writesRendered ? names.take('$dirty') : undefined;
  if (dirtyVar) body.push(`var ${dirtyVar} = false;`);
  if (hasEffects && mode !== 'action-helper') {
    body.push(`final ${effectsVar!} = <void Function()>[];`);
  }

  const blockParamSlots = new Map<string, string[]>();
  if (stepBlocks.length > 1) {
    for (const block of stepBlocks.slice(1)) {
      const slots = block.params.map((param) => {
        const slot = names.take(param.name);
        body.push(`late ${data.slotType(param.type, param.source)} ${slot};`);
        return slot;
      });
      blockParamSlots.set(block.id, slots);
    }
  }

  const blockVar = stepBlocks.length > 1 ? names.take('$block') : undefined;
  if (blockVar) {
    body.push(`var ${blockVar} = 0;`, 'while (true) {', `switch (${blockVar}) {`);
  }

  const taskRetDart = data.returnType(behavior.binding.type, behavior.binding.source);

  for (const [bi, block] of stepBlocks.entries()) {
    const scope = names.scope();
    const blockLocals = new Map(paramLocals);
    if (bi > 0) {
      const slots = blockParamSlots.get(block.id)!;
      for (const [pi, param] of block.params.entries()) {
        blockLocals.set(param.id, { printed: atom(slots[pi]!), type: param.type });
      }
    }
    const lines: string[] = [];

    for (const op of block.instructions) {
      switch (op.kind) {
        case 'let': {
          const lName = scope.take(op.binding.name);
          lines.push(`final ${lName} = ${printer.value(op.value, blockLocals, op.source)};`);
          blockLocals.set(op.binding.id, { printed: atom(lName), type: op.binding.type });
          break;
        }
        case 'write': {
          lines.push(
            `${ctx.members.get(op.target)!} = ${printer.value(op.value, blockLocals, op.source)};`
          );
          if (ctx.rendered.has(op.target)) {
            if (dirtyVar) lines.push(`${dirtyVar} = true;`);
            if (dirtyHelperVar) lines.push(`${dirtyHelperVar}[0] = true;`);
          }
          break;
        }
        case 'emit': {
          const signal = ctx.signals.get(op.target)!;
          const evaluated = printer.eval(op.value, blockLocals, op.source);
          if (signal.type === 'unit') {
            lines.push(`${evaluated.printed.text};`);
            lines.push(
              `${effectsVar!}.add(() => ${ctx.inputsMember}.${ctx.callback(op.target)}?.call());`
            );
          } else {
            const pName = scope.take('payload');
            lines.push(`final ${pName} = ${evaluated.printed.text};`);
            lines.push(
              `${effectsVar!}.add(() => ${ctx.inputsMember}.${ctx.callback(op.target)}?.call(${pName}));`
            );
          }
          break;
        }
        case 'start': {
          const group = ctx.taskGroups.get(op.task);
          const entry = ctx.taskEntries.get(op.task);
          const argLocals = op.args.map((arg) => {
            const aName = scope.take('arg');
            lines.push(`final ${aName} = ${printer.value(arg, blockLocals, op.source)};`);
            return aName;
          });
          if (group !== undefined && entry !== undefined) {
            lines.push(
              `${effectsVar!}.add(() => observeNativeTask(${group}.start(() => ${entry}(${argLocals.join(', ')}))));`
            );
          }
          break;
        }
        case 'cancel': {
          const group = ctx.taskGroups.get(op.task);
          if (group !== undefined) {
            lines.push(`${effectsVar!}.add(() => ${group}.cancel());`);
          }
          break;
        }
        case 'invoke': {
          const helper = ctx.helperActions.get(op.fn)!;
          const callArgs = op.args.map((arg) => printer.value(arg, blockLocals, op.source));
          const failLocal = scope.take('$fail');
          const dirtyBox = dirtyHelperVar ?? scope.take('$helperDirty');
          if (!dirtyHelperVar) lines.push(`final ${dirtyBox} = <bool>[false];`);
          lines.push(
            `final ${failLocal} = ${helper}(${[...callArgs, effectsVar!, dirtyBox].join(', ')});`,
            `if (${failLocal} != null) {`
          );
          if (mode === 'action-helper') {
            lines.push(`return ${failLocal};`, '}');
          } else {
            for (const field of writtenFields) {
              lines.push(`${ctx.members.get(field)!} = ${savedVars.get(field)!};`);
            }
            lines.push(`return ActionFailed(${failLocal});`, '}');
            if (dirtyVar) lines.push(`if (${dirtyBox}[0]) { ${dirtyVar} = true; }`);
          }
          break;
        }
      }
    }

    const transfer = (edge: Edge, implicitFirst?: string): string[] => {
      const targetIdx = blockIndex.get(edge.block)!;
      const slots = blockParamSlots.get(edge.block)!;
      const moves: string[] = [];
      let offset = 0;
      if (implicitFirst !== undefined) {
        moves.push(`${slots[0]!} = ${implicitFirst};`);
        offset = 1;
      }
      for (const [ai, arg] of edge.args.entries()) {
        moves.push(
          `${slots[offset + ai]!} = ${printer.value(arg, blockLocals, block.end.source)};`
        );
      }
      moves.push(`${blockVar!} = ${targetIdx};`, 'continue;');
      return moves;
    };

    const end = block.end;
    switch (end.kind) {
      case 'jump':
        lines.push(...transfer(end.to));
        break;
      case 'branch':
        lines.push(
          `if (${printer.value(end.condition, blockLocals, end.source)}) {`,
          ...transfer(end.yes),
          '} else {',
          ...transfer(end.no),
          '}'
        );
        break;
      case 'presence': {
        const matched = scope.take('matched');
        lines.push(
          `final ${matched} = ${printer.value(end.value, blockLocals, end.source)};`,
          `if (${matched} != null) {`,
          ...transfer(end.present, matched),
          '} else {',
          ...transfer(end.omitted),
          '}'
        );
        break;
      }
      case 'match': {
        const subject = printer.eval(end.value, blockLocals, end.source);
        const arms = end.cases.map((arm) => {
          const armScope = scope.scope();
          const targetBlock = blocksById.get(arm.to.block)!;
          const needsPayload = targetBlock.params.length > arm.to.args.length;
          const payloadName = needsPayload ? armScope.take('payload') : undefined;
          return {
            tag: arm.tag,
            payload: payloadName,
            body: transfer(arm.to, payloadName),
            fallsThrough: false,
          };
        });
        lines.push(...data.match(subject.printed.text, subject.type as DataRef, arms, end.source));
        break;
      }
      case 'fail':
        if (mode === 'action-helper') {
          lines.push(`return ${dartString(end.reason)};`);
        } else {
          for (const field of writtenFields) {
            lines.push(`${ctx.members.get(field)!} = ${savedVars.get(field)!};`);
          }
          lines.push(
            mode === 'task'
              ? `return const TaskStepFailed(${dartString(end.reason)});`
              : `return const ActionFailed(${dartString(end.reason)});`
          );
        }
        break;
      case 'return': {
        let retLocal: string | undefined;
        if (mode === 'task' && end.value !== undefined) {
          retLocal = scope.take('$ret');
          lines.push(`final ${retLocal} = ${printer.value(end.value, blockLocals, end.source)};`);
        }
        if (dirtyVar) {
          lines.push(`if (${dirtyVar} && mounted) { setState(() {}); }`);
        }
        if (mode === 'action-helper') {
          lines.push('return null;');
        } else if (mode === 'action-entry') {
          lines.push(
            hasEffects
              ? `return sendSignals(this, ${effectsVar!});`
              : 'return const ActionCommitted();'
          );
        } else {
          if (hasEffects) {
            const delivery = scope.take('$delivery');
            lines.push(
              `final ${delivery} = sendSignals(this, ${effectsVar!});`,
              `if (${delivery} is ActionEffectFailed) { return TaskStepEffectFailed(${delivery}.errors); }`
            );
          }
          lines.push(
            retLocal !== undefined
              ? `return TaskStepComplete<${taskRetDart}>(${retLocal});`
              : 'return const TaskStepComplete<void>(null);'
          );
        }
        break;
      }
      case 'await': {
        if (mode !== 'task' || !stepMethods) {
          refuse(ir, 'await outside a task behavior', end.source);
        }
        const ext = ctx.externs.get(end.extern)!;
        ctx.usedExternPrefixes.add(ext.prefix);
        const unitOutcome = ext.extern.binding.type === 'unit';
        const extRetDart = unitOutcome
          ? 'Null'
          : data.valueType(ext.extern.binding.type, ext.extern.binding.source);
        const extArgs = end.args.map((arg) => {
          const aName = scope.take('extArg');
          lines.push(`final ${aName} = ${printer.value(arg, blockLocals, end.source)};`);
          return aName;
        });
        const resArgs = end.resume.args.map((arg) => {
          const rName = scope.take('resArg');
          lines.push(`final ${rName} = ${printer.value(arg, blockLocals, end.source)};`);
          return rName;
        });
        if (dirtyVar) {
          lines.push(`if (${dirtyVar} && mounted) { setState(() {}); }`);
        }
        if (hasEffects) {
          const delivery = scope.take('$delivery');
          lines.push(
            `final ${delivery} = sendSignals(this, ${effectsVar!});`,
            `if (${delivery} is ActionEffectFailed) { return TaskStepEffectFailed(${delivery}.errors); }`
          );
        }
        const outcomeName = scope.take('$outcome');
        const resumeMethod = stepMethods.get(end.resume.block)!;
        const outcomeValue = unitOutcome ? 'null' : outcomeName;
        const resumeCallArgs = [...origParamNames, outcomeValue, ...resArgs].join(', ');
        const futureExpr = unitOutcome
          ? `() => Future<void>.sync(() => ${ext.prefix}.${ext.callName}(${extArgs.join(', ')})).then<Null>((_) => null)`
          : `() => Future<${extRetDart}>.sync(() => ${ext.prefix}.${ext.callName}(${extArgs.join(', ')}))`;
        lines.push(
          `return TaskStepWait<${taskRetDart}, ${extRetDart}>(`,
          `${futureExpr},`,
          `(${outcomeName}) => ${resumeMethod}(${resumeCallArgs}),`,
          ');'
        );
        break;
      }
    }

    if (blockVar) {
      const label = bi < stepBlocks.length - 1 ? `case ${bi}:` : 'default:';
      body.push(label, '{', ...lines, '}');
    } else {
      body.push(...lines);
    }
  }

  if (blockVar) {
    body.push('}', '}');
  }

  const returnHeader =
    mode === 'task'
      ? `TaskStep<${taskRetDart}>`
      : mode === 'action-helper'
        ? 'String?'
        : 'ActionDispatch';
  if (mode === 'action-entry') {
    return [
      '',
      `ActionDispatch ${methodName}(${signatureParts.join(', ')}) {`,
      'return dispatchAction(this, () {',
      ...body,
      '});',
      '}',
    ];
  }
  return ['', `${returnHeader} ${methodName}(${signatureParts.join(', ')}) {`, ...body, '}'];
}

export function collectTaskStepBlocks(behavior: Behavior): Block[] {
  const blocksById = new Map(behavior.blocks.map((b) => [b.id, b]));
  const entryBlocks: Block[] = [];
  const seenEntries = new Set<string>();
  const queue = [behavior.entry];
  while (queue.length > 0) {
    const startId = queue.shift()!;
    if (seenEntries.has(startId)) continue;
    seenEntries.add(startId);
    const startBlock = blocksById.get(startId)!;
    entryBlocks.push(startBlock);
    for (const block of synchronousSubgraph(blocksById, startId)) {
      if (block.end.kind === 'await' && !seenEntries.has(block.end.resume.block)) {
        queue.push(block.end.resume.block);
      }
    }
  }
  return entryBlocks;
}

export function emitTaskMethods(
  ctx: CfgContext,
  behavior: Behavior,
  stepMethods: ReadonlyMap<string, string>
): string[] {
  const out: string[] = [];
  for (const stepBlock of collectTaskStepBlocks(behavior)) {
    out.push(
      ...emitSynchronousStep(
        ctx,
        behavior,
        stepBlock,
        stepMethods.get(stepBlock.id)!,
        'task',
        stepMethods
      )
    );
  }
  return out;
}

export function emitBlockedActionMethod(
  ctx: CfgContext,
  behavior: Behavior,
  methodName: string,
  mode: 'action-entry' | 'action-helper'
): string[] {
  const blocksById = new Map(behavior.blocks.map((b) => [b.id, b]));
  return emitSynchronousStep(ctx, behavior, blocksById.get(behavior.entry)!, methodName, mode);
}
