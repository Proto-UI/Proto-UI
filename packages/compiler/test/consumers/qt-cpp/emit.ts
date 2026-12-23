/**
 * Bounded Qt Widgets C++ probe over the shared checked HIR and TaskPlan.
 *
 * This is a test-only extension probe: it consumes the realized statements,
 * checked commit boundaries and task continuations produced by analyzeComponent,
 * and emits a small C++ class plus a real Qt widget mapping. It refuses programs
 * outside its stated subset instead of silently dropping semantics.
 */
import { analyzeComponent } from '../../../src/middle.ts';
import type { TaskPlan } from '../../../src/middle.ts';
import { bitsToNumber } from '../../../src/ir.ts';
import type {
  Behavior,
  CommitEffect,
  ComponentBody,
  ComponentIR,
  ElementView,
  Expr,
  LiteralValue,
  SourceSpan,
  Stmt,
  ValueType,
} from '../../../src/ir.ts';
import {
  emitFlow,
  type FlowAwait,
  type FlowBranch,
  type FlowLeaf,
  type FlowOperations,
  type FlowScope,
} from '../../../src/emit/flow.ts';
import { reject } from '../../../src/targets/validate.ts';

const HOST = 'Qt C++ probe';

function refuse(source: SourceSpan | undefined, what: string): never {
  return reject('host-lowering', source, `The ${HOST} does not print this program: ${what}.`);
}

function safeId(text: string): string {
  let out = text.replace(/[^A-Za-z0-9_]/g, '_');
  if (!/^[A-Za-z_]/.test(out)) out = `_${out}`;
  return out || '_';
}

function allocator() {
  const used = new Set<string>([
    'state',
    'props',
    'state_',
    'props_',
    'next',
    'runtime_',
    'taskGroup_',
    'view_',
    'run',
  ]);
  return (prefix: string, hint: string): string => {
    let candidate = `${prefix}_${safeId(hint)}`;
    if (used.has(candidate)) {
      let suffix = 2;
      while (used.has(`${candidate}_${suffix}`)) suffix++;
      candidate = `${candidate}_${suffix}`;
    }
    used.add(candidate);
    return candidate;
  };
}

function cppType(type: ValueType, source: SourceSpan | undefined, what: string): string {
  switch (type) {
    case 'bool':
      return 'bool';
    case 'number':
      return 'double';
    case 'text':
      return 'QString';
    case 'tokens':
      return 'QStringList';
    default:
      return refuse(source, `${what} has composite type ${JSON.stringify(type)}`);
  }
}

function qstr(value: string): string {
  return `QString::fromUtf8(${JSON.stringify(value)})`;
}

function cppNumber(bits: string): string {
  const value = bitsToNumber(bits);
  if (Number.isNaN(value)) return 'std::numeric_limits<double>::quiet_NaN()';
  if (value === Infinity) return 'std::numeric_limits<double>::infinity()';
  if (value === -Infinity) return '-std::numeric_limits<double>::infinity()';
  if (Object.is(value, -0)) return '-0.0';
  let text = String(value);
  if (!/[.eE]/.test(text)) text += '.0';
  return text;
}

function cppLiteral(value: LiteralValue): string {
  switch (value.kind) {
    case 'unit':
      return '{}';
    case 'bool':
      return value.value ? 'true' : 'false';
    case 'number':
      return cppNumber(value.bits);
    case 'text':
      return qstr(value.value);
    case 'tokens':
    case 'texts':
      return `QStringList{${value.values.map(qstr).join(', ')}}`;
    case 'numbers':
      return `QList<double>{${value.values.map(cppNumber).join(', ')}}`;
  }
}

class Writer {
  readonly lines: string[] = [];
  indent = 0;

  line(text = ''): void {
    this.lines.push(`${'  '.repeat(this.indent)}${text}`);
  }

  block(open: string, body: () => void, close = '};'): void {
    this.line(open);
    this.indent++;
    try {
      body();
    } finally {
      this.indent--;
    }
    this.line(close);
  }

  toString(): string {
    return `${this.lines.join('\n')}\n`;
  }
}

interface SlotInfo {
  readonly name: string;
  readonly type: string;
}

interface Env {
  readonly state: string;
  readonly props: string;
  readonly locals: Map<string, string>;
  readonly slots: Map<string, SlotInfo>;
  readonly phase: 'pure' | 'action' | 'task';
  readonly runVar?: string;
}

interface Proposal {
  readonly componentName: string;
  readonly pure: Map<string, string>;
  readonly actions: Map<string, { name: string; base: string; behavior: Behavior }>;
  readonly actionByName: Map<string, { name: string; base: string; behavior: Behavior }>;
  readonly tasks: Map<
    string,
    { policy: string; key: string; base: string; behavior: Behavior; plan: TaskPlan }
  >;
  readonly fields: Map<string, { cpp: string; field: string; type: ValueType }>;
  readonly props: Map<
    string,
    {
      cpp: string;
      field: string;
      type: ValueType;
      input: { name: string; source: SourceSpan };
      behaviorName: string;
    }
  >;
  readonly signals: Map<
    string,
    { name: string; cpp: string; type: ValueType; listener: string; emit: string }
  >;
  readonly projections: Array<{ name: string; fn: string; type: ValueType; behavior: Behavior }>;
}

export interface QtCppProbeOptions {
  readonly support?: string;
}

/**
 * Emit one C++ header with a Qt Widgets host mapping and ProbeAdapter.
 * The shared middle-end supplies every commit, effect guard and task continuation.
 */
export function emitQtCppProbe(authored: ComponentIR, _options: QtCppProbeOptions = {}): string {
  if (authored.components.length) refuse(authored.source, 'it composes child components');
  if (authored.keys.length || authored.families?.length)
    refuse(authored.source, 'it uses Context or anatomy families');

  const unit = analyzeComponent(authored, 'react');
  const ir: ComponentBody = unit.ir;
  const facts = unit.bodies.get(ir.id)!;
  if (ir.capabilities.length) refuse(ir.source, 'it declares capabilities');
  if (ir.consumes.length || ir.provides.length) refuse(ir.source, 'it uses Context');
  if (ir.observers?.length || ir.connections?.length)
    refuse(ir.source, 'it declares observers or event connections');
  if (ir.created.length || ir.unmounted?.length) refuse(ir.source, 'it declares lifecycle actions');
  if (ir.controlled?.length || ir.domains?.length)
    refuse(ir.source, 'it declares controlled inputs or domains');
  if (ir.view.kind !== 'element' || ir.view.tag === 'native-control')
    refuse(ir.source, 'its root view is not an HTML element');

  const nameAlloc = allocator();
  const componentName = safeId(ir.name);
  const pure = new Map<string, string>();
  const actions = new Map<string, { name: string; base: string; behavior: Behavior }>();
  const actionByName = new Map<string, { name: string; base: string; behavior: Behavior }>();
  const tasks = new Map<
    string,
    { policy: string; key: string; base: string; behavior: Behavior; plan: TaskPlan }
  >();
  const fields = new Map<string, { cpp: string; field: string; type: ValueType }>();
  const fieldInits = new Map<string, string>();
  const props = new Map<
    string,
    {
      cpp: string;
      field: string;
      type: ValueType;
      input: { name: string; source: SourceSpan };
      behaviorName: string;
    }
  >();
  const signals = new Map<
    string,
    { name: string; cpp: string; type: ValueType; listener: string; emit: string }
  >();
  const projections: Proposal['projections'] = [];

  const behaviorById = new Map(ir.behaviors.map((behavior) => [behavior.binding.id, behavior]));
  for (const initial of ir.fields) {
    const binding = initial.binding;
    const field = nameAlloc('f', binding.name);
    fields.set(binding.id, { cpp: `state_.${field}`, field, type: binding.type });
    fieldInits.set(binding.id, initial.init);
  }
  for (const input of ir.props) {
    const field = nameAlloc('p', input.name);
    props.set(input.id, {
      cpp: `props_.${field}`,
      field,
      type: input.type,
      input: { name: input.name, source: input.source },
      behaviorName: input.name,
    });
  }
  for (const signal of ir.signals) {
    const name = signal.name;
    const cpp = nameAlloc('signal', name);
    signals.set(signal.id, {
      name,
      cpp,
      type: signal.type,
      listener: `on_${cpp}`,
      emit: `emit_${cpp}`,
    });
  }
  for (const behavior of ir.behaviors) {
    if (behavior.phase === 'pure' || behavior.phase === 'init') {
      pure.set(behavior.binding.id, nameAlloc('fn', behavior.binding.name));
    }
  }
  for (const action of ir.actions) {
    const behavior = behaviorById.get(action.fn);
    if (!behavior || behavior.phase !== 'action')
      refuse(authored.source, `action ${JSON.stringify(action.name)} is missing`);
    const base = nameAlloc('action', `${action.name}_impl`);
    const entry = { name: action.name, base, behavior };
    actions.set(action.fn, entry);
    actionByName.set(action.name, entry);
  }
  for (const task of ir.tasks) {
    const behavior = behaviorById.get(task.fn);
    if (!behavior || behavior.phase !== 'task')
      refuse(authored.source, `task ${JSON.stringify(task.fn)} is missing`);
    if (task.policy !== 'latest')
      refuse(task.source, `task policy ${JSON.stringify(task.policy)} is not latest`);
    if (!facts.behaviors.get(task.fn)?.task) refuse(task.source, 'a task has no checked TaskPlan');
    if (behavior.params.length || behavior.binding.type !== 'unit')
      refuse(behavior.binding.source, 'a task with parameters or a result');
    const key = behavior.binding.name;
    tasks.set(task.fn, {
      policy: task.policy,
      key,
      base: nameAlloc('task', key),
      behavior,
      plan: facts.behaviors.get(task.fn)!.task!,
    });
  }
  for (const projection of ir.projections) {
    const behavior = behaviorById.get(projection.fn);
    if (!behavior || (behavior.phase !== 'pure' && behavior.phase !== 'init'))
      refuse(
        projection.fn ? behavior?.binding.source : undefined,
        `projection ${JSON.stringify(projection.name)} is not pure`
      );
    projections.push({
      name: projection.name,
      fn: projection.fn,
      type: behavior.binding.type,
      behavior,
    });
  }

  const root = ir.view as ElementView & {
    kind: 'element';
    tag: string;
    children: readonly { kind: string; value?: string }[];
    style?: string;
    disabled?: string;
    activate?: string;
    tabIndex?: string;
  };
  if (
    root.tag !== 'button' &&
    root.tag !== 'div' &&
    root.tag !== 'section' &&
    root.tag !== 'span' &&
    root.tag !== 'i'
  )
    refuse(root.source, `root tag ${JSON.stringify(root.tag)}`);
  if (root.tabIndex) refuse(root.source, 'a root tabIndex');
  for (const child of root.children) {
    if (child.kind !== 'text') refuse(root.source, `a ${child.kind} view child`);
    if (!pure.has(child.value!))
      refuse(root.source, `text child ${JSON.stringify(child.value)} is not a pure behavior`);
  }

  const readExpr = (expr: Expr, env: Env): string => {
    switch (expr.kind) {
      case 'lit':
        return cppLiteral(expr.value);
      case 'state': {
        const field = fields.get(expr.id);
        if (!field) refuse(ir.source, `unknown state ${JSON.stringify(expr.id)}`);
        return `${env.state}.${field.field}`;
      }
      case 'prop': {
        const input = props.get(expr.id);
        if (!input) refuse(ir.source, `unknown prop ${JSON.stringify(expr.id)}`);
        return `${env.props}.${input.field}`;
      }
      case 'ref': {
        const local = env.locals.get(expr.id);
        if (!local) refuse(ir.source, `unknown local ${JSON.stringify(expr.id)}`);
        return local;
      }
      case 'prepared': {
        const slot = env.slots.get(expr.slot);
        if (!slot) refuse(ir.source, `unknown effect slot ${JSON.stringify(expr.slot)}`);
        return `(*${slot.name})`;
      }
      case 'bin': {
        const left = readExpr(expr.left, env);
        const right = readExpr(expr.right, env);
        if (expr.op === 'concat') return `(${left} + ${right})`;
        if (expr.op === 'and') return `(${left} && ${right})`;
        if (expr.op === 'or') return `(${left} || ${right})`;
        if (expr.op === 'mod') return `std::fmod(${left}, ${right})`;
        const op: Record<string, string> = {
          add: '+',
          sub: '-',
          mul: '*',
          div: '/',
          eq: '==',
          neq: '!=',
          lt: '<',
          lte: '<=',
          gt: '>',
          gte: '>=',
        };
        const symbol = op[expr.op];
        if (!symbol) refuse(ir.source, `binary operator ${JSON.stringify(expr.op)}`);
        return `(${left} ${symbol} ${right})`;
      }
      case 'unary': {
        const value = readExpr(expr.value, env);
        return expr.op === 'not' ? `(!${value})` : `(-${value})`;
      }
      case 'cond':
        return `(${readExpr(expr.test, env)} ? ${readExpr(expr.then, env)} : ${readExpr(expr.else, env)})`;
      case 'call': {
        const fn = pure.get(expr.fn);
        if (!fn) refuse(ir.source, `call to non-pure behavior ${JSON.stringify(expr.fn)}`);
        const args = expr.args.map((arg) => readExpr(arg, env));
        const extra = args.length ? `, ${args.join(', ')}` : '';
        return `${fn}(${env.state}, ${env.props}${extra})`;
      }
      default:
        return refuse(ir.source, `expression kind ${JSON.stringify(expr.kind)}`);
    }
  };

  const emitPureBody = (writer: Writer, body: readonly Stmt[], env: Env): void => {
    const emitStatements = (statements: readonly Stmt[]): void => {
      for (const statement of statements) {
        if (statement.kind === 'return') {
          if (statement.value === undefined) refuse(statement.source, 'a value-less pure return');
          writer.line(`return ${readExpr(statement.value, env)};`);
        } else if (statement.kind === 'let') {
          const name = nameAlloc('v', statement.binding.name);
          writer.line(`const auto ${name} = ${readExpr(statement.value, env)};`);
          env.locals.set(statement.binding.id, name);
        } else if (statement.kind === 'if') {
          writer.line(`if (${readExpr(statement.test, env)}) {`);
          writer.indent++;
          emitStatements(statement.then);
          writer.indent--;
          if (statement.else.length) {
            writer.line('} else {');
            writer.indent++;
            emitStatements(statement.else);
            writer.indent--;
          }
          writer.line('}');
        } else {
          refuse(statement.source, `pure statement ${JSON.stringify(statement.kind)}`);
        }
      }
    };
    emitStatements(body);
  };

  const emitEffect = (writer: Writer, effect: CommitEffect, env: Env): void => {
    if (effect.kind === 'emit') {
      const signal = signals.get(effect.target);
      if (!signal) refuse(effect.source, `unknown signal ${JSON.stringify(effect.target)}`);
      const call = `${signal.emit}(${readExpr(effect.value, env)});`;
      if (effect.guard) {
        const slot = env.slots.get(effect.guard);
        if (!slot) refuse(effect.source, `unknown effect guard ${JSON.stringify(effect.guard)}`);
        writer.block(
          `if (${slot.name}.has_value()) {`,
          () => {
            writer.line(call);
            writer.line(`${slot.name}.reset();`);
          },
          '}'
        );
      } else {
        writer.line(call);
      }
      return;
    }
    if (effect.kind === 'call') {
      if (effect.effect === 'cap') refuse(effect.source, 'a capability effect');
      const task = tasks.get(effect.fn);
      if (!task) refuse(effect.source, `call effect to non-task ${JSON.stringify(effect.fn)}`);
      if (effect.args.length) refuse(effect.source, 'a task call with arguments');
      if (effect.effect === 'start') writer.line(`${task.base}_start();`);
      else writer.line(`taskGroup_.cancel(${qstr(task.key)});`);
      return;
    }
    refuse(ir.source, 'an unknown commit effect');
  };

  const collectSlots = (writer: Writer, statements: readonly Stmt[], env: Env): void => {
    const walk = (list: readonly Stmt[]): void => {
      for (const statement of list) {
        if (statement.kind === 'effect-slot') {
          if (statement.operands.length !== 1)
            refuse(statement.source, 'an effect slot with more than one operand');
          const type = cppType(statement.operands[0]!, statement.source, 'effect slot');
          const name = nameAlloc('slot', statement.name);
          env.slots.set(statement.id, { name, type });
          writer.line(`std::optional<${type}> ${name};`);
        } else if (statement.kind === 'if') {
          walk(statement.then);
          walk(statement.else);
        }
      }
    };
    walk(statements);
  };

  const emitActionBody = (
    writer: Writer,
    behavior: Behavior,
    env: Env,
    statements: readonly Stmt[]
  ): void => {
    const emitStmt = (statement: Stmt): void => {
      switch (statement.kind) {
        case 'effect-slot':
          return;
        case 'let': {
          const name = nameAlloc('v', statement.binding.name);
          writer.line(`const auto ${name} = ${readExpr(statement.value, env)};`);
          env.locals.set(statement.binding.id, name);
          return;
        }
        case 'set': {
          const field = fields.get(statement.target);
          if (!field)
            refuse(statement.source, `set of non-state ${JSON.stringify(statement.target)}`);
          writer.line(`${env.state}.${field.field} = ${readExpr(statement.value, env)};`);
          return;
        }
        case 'prepare': {
          const slot = env.slots.get(statement.slot);
          if (!slot)
            refuse(statement.source, `prepare of unknown slot ${JSON.stringify(statement.slot)}`);
          if (statement.values.length !== 1)
            refuse(statement.source, 'a prepare with more than one operand');
          writer.line(`${slot.name} = ${readExpr(statement.values[0]!, env)};`);
          return;
        }
        case 'commit': {
          // The middle end already selected the exact committed fields and effects.
          for (const fieldId of statement.fields) {
            const field = fields.get(fieldId);
            if (!field) refuse(statement.source, `commit of non-state ${JSON.stringify(fieldId)}`);
            writer.line(`state_.${field.field} = ${env.state}.${field.field};`);
          }
          writer.line('updateView();');
          for (const effect of statement.effects) emitEffect(writer, effect, env);
          return;
        }
        case 'if': {
          writer.line(`if (${readExpr(statement.test, env)}) {`);
          writer.indent++;
          for (const inner of statement.then) emitStmt(inner);
          writer.indent--;
          if (statement.else.length) {
            writer.line('} else {');
            writer.indent++;
            for (const inner of statement.else) emitStmt(inner);
            writer.indent--;
          }
          writer.line('}');
          return;
        }
        case 'fail':
          writer.line(`return failedOutcome(${qstr(statement.reason)});`);
          return;
        case 'return':
          if (statement.value !== undefined)
            refuse(statement.source, 'an action with a return value');
          writer.line('return committedOutcome();');
          return;
        default:
          refuse(statement.source, `action statement ${JSON.stringify(statement.kind)}`);
      }
    };
    for (const statement of statements) emitStmt(statement);
  };

  const emitTaskBody = (
    writer: Writer,
    task: { key: string; base: string; behavior: Behavior; plan: TaskPlan },
    behavior: Behavior
  ): void => {
    if (
      behavior.body.some((statement) => statement.kind === 'effect-slot') ||
      behavior.body.some((statement) => statement.kind === 'let')
    )
      refuse(behavior.binding.source, 'a task with effect slots or locals');
    if (task.plan.splits.size) refuse(behavior.binding.source, 'a task with an awaiting branch');
    const runName = 'run';
    const env: Env = {
      state: `${runName}->next`,
      props: 'props_',
      locals: new Map(),
      slots: new Map(),
      phase: 'task',
      runVar: runName,
    };
    type TaskContext = { writer: Writer; env: Env; behavior: Behavior };
    const context: TaskContext = { writer, env, behavior };
    const ops: FlowOperations<TaskContext, undefined> = {
      leaf: (statement, ctx) => {
        switch (statement.kind) {
          case 'set': {
            const field = fields.get(statement.target);
            if (!field)
              refuse(statement.source, `set of non-state ${JSON.stringify(statement.target)}`);
            ctx.writer.line(
              `${ctx.env.state}.${field.field} = ${readExpr(statement.value, ctx.env)};`
            );
            return;
          }
          case 'commit': {
            for (const fieldId of statement.fields) {
              const field = fields.get(fieldId);
              if (!field)
                refuse(statement.source, `commit of non-state ${JSON.stringify(fieldId)}`);
              ctx.writer.line(`state_.${field.field} = ${ctx.env.state}.${field.field};`);
            }
            ctx.writer.line('updateView();');
            for (const effect of statement.effects) emitEffect(ctx.writer, effect, ctx.env);
            return;
          }
          case 'return':
            if (statement.value !== undefined)
              refuse(statement.source, 'a task with a return value');
            ctx.writer.line('taskGroup_.complete(run->token);');
            ctx.writer.line('return committedOutcome();');
            return;
          case 'fail':
            refuse(statement.source, 'a failing task');
          default:
            refuse(statement.source, `task statement ${JSON.stringify(statement.kind)}`);
        }
      },
      scope: (statement, ctx, body) => {
        refuse(statement.source, 'a labeled task scope');
      },
      branch: (statement, ctx, split, join, arm) => {
        if (split) refuse(statement.source, 'a task branch with a suspension');
        if (statement.kind !== 'if') refuse(statement.source, 'a match in a task');
        const test = readExpr(statement.test, ctx.env);
        ctx.writer.line(`if (${test}) {`);
        ctx.writer.indent++;
        const thenTerminal = bodyArm(statement.then, ctx, arm);
        ctx.writer.indent--;
        let elseTerminal = false;
        if (statement.else.length) {
          ctx.writer.line('} else {');
          ctx.writer.indent++;
          elseTerminal = bodyArm(statement.else, ctx, arm);
          ctx.writer.indent--;
        }
        ctx.writer.line('}');
        return thenTerminal && (statement.else.length ? elseTerminal : false);
      },
      task: {
        plan: task.plan,
        join: () => refuse(behavior.binding.source, 'a task join with an awaiting branch'),
        suspend: (statement, continuation, ctx, join, body) => {
          if (continuation.locals.length) refuse(statement.source, 'locals crossing an await');
          const extern = unit.ir.externs.find((item) => item.binding.id === statement.extern);
          if (!extern || extern.intrinsic !== 'delay' || extern.params.length !== 1)
            refuse(statement.source, 'a non-delay await');
          if (statement.args.length !== 1)
            refuse(statement.source, 'an await with a non-delay argument');
          const ms = readExpr(statement.args[0]!, ctx.env);
          ctx.writer.line(`const double delayMs = ${ms};`);
          ctx.writer.block(
            `QTimer::singleShot(static_cast<int>(delayMs > 0 ? delayMs : 0), this, [this, run]() {`,
            () => {
              ctx.writer.line('if (run->token->canceled) return;');
              ctx.writer.block(
                `runtime_.dispatch([this, run]() -> ActionOutcome {`,
                () => {
                  body(ctx);
                  ctx.writer.line('return committedOutcome();');
                },
                '});'
              );
            },
            '});'
          );
        },
        finish: (context) => {
          context.writer.line('taskGroup_.complete(run->token);');
        },
      },
    };
    const bodyArm = (
      statements: readonly Stmt[],
      ctx: TaskContext,
      arm: (statements: readonly Stmt[], context: TaskContext) => boolean
    ): boolean => {
      // `emitFlow` calls `arm` with the statements and context; its return says terminal.
      return arm(statements, ctx);
    };
    emitFlow(behavior.body, context, ops, true);
  };

  const writer = new Writer();
  writer.line('// Generated by the bounded Qt C++ probe. Do not edit.');
  writer.line('#pragma once');
  writer.line('#include "proto_support.h"');
  writer.line('#include <QJsonObject>');
  writer.line('#include <QLabel>');
  writer.line('#include <QPushButton>');
  writer.line('#include <QTimer>');
  writer.line('#include <functional>');
  writer.line('#include <optional>');
  writer.line('#include <vector>');
  writer.line('');
  writer.block(
    'struct ProbeState {',
    () => {
      for (const { binding } of ir.fields) {
        const field = fields.get(binding.id)!;
        writer.line(
          `${cppType(binding.type, binding.source, `state ${binding.name}`)} ${field.field}{};`
        );
      }
    },
    '};'
  );
  writer.line('');
  writer.block(
    'struct ProbeProps {',
    () => {
      for (const input of ir.props) {
        const field = props.get(input.id)!;
        const type = cppType(input.type, input.source, `prop ${input.name}`);
        const initial = input.default ? ` = ${cppLiteral(input.default)}` : '';
        writer.line(`${type} ${field.field}${initial};`);
      }
    },
    '};'
  );
  writer.line('');
  for (const task of tasks.values()) {
    writer.block(
      `struct ${task.base}_run {`,
      () => {
        writer.line('std::shared_ptr<TaskToken> token;');
        writer.line('ProbeState next;');
      },
      '};'
    );
    writer.line('');
  }
  writer.block(
    `class ${componentName} : public QObject {`,
    () => {
      writer.line('public:');
      writer.indent++;
      writer.line(
        `explicit ${componentName}(const QJsonObject& initialProps, QObject* parent = nullptr);`
      );
      writer.line('~' + componentName + '() override = default;');
      writer.line('QWidget* widget() { return view_; }');
      writer.line('ProbeState state_;');
      writer.line('ProbeProps props_;');
      writer.line('ActionRuntime runtime_;');
      writer.line('TaskGroup taskGroup_;');
      writer.line('QWidget* view_ = nullptr;');
      for (const signal of signals.values()) {
        const type = cppType(signal.type, ir.source, `signal ${signal.name}`);
        writer.line(`std::vector<std::function<void(${type})>> ${signal.cpp}_listeners_;`);
      }
      writer.line('');
      // Pure and init behaviors.
      for (const behavior of ir.behaviors) {
        if (behavior.phase !== 'pure' && behavior.phase !== 'init') continue;
        const fn = pure.get(behavior.binding.id)!;
        const result = cppType(
          behavior.binding.type,
          behavior.binding.source,
          `behavior ${behavior.binding.name}`
        );
        const params = behavior.params.map((param) => {
          const name = nameAlloc('param', param.name);
          return { binding: param, name };
        });
        const paramSig = params.length
          ? `, ${params.map((param) => `const ${cppType(param.binding.type, param.binding.source, param.binding.name)}& ${param.name}`).join(', ')}`
          : '';
        writer.block(
          `${result} ${fn}(const ProbeState& state, const ProbeProps& props${paramSig}) const {`,
          () => {
            const env: Env = {
              state: 'state',
              props: 'props',
              locals: new Map(params.map((param) => [param.binding.id, param.name])),
              slots: new Map(),
              phase: 'pure',
            };
            emitPureBody(writer, behavior.body, env);
          },
          '}'
        );
        writer.line('');
      }
      // Action implementations and public dispatch wrappers.
      for (const action of actions.values()) {
        const behavior = action.behavior;
        const params = behavior.params.map((param) => {
          const name = nameAlloc('param', param.name);
          return { binding: param, name };
        });
        const paramSig = params.length
          ? params
              .map(
                (param) =>
                  `const ${cppType(param.binding.type, param.binding.source, param.binding.name)}& ${param.name}`
              )
              .join(', ')
          : '';
        writer.block(
          `ActionOutcome ${action.base}(${paramSig}) {`,
          () => {
            const env: Env = {
              state: 'next',
              props: 'props_',
              locals: new Map(params.map((param) => [param.binding.id, param.name])),
              slots: new Map(),
              phase: 'action',
            };
            writer.line('ProbeState next = state_;');
            collectSlots(writer, behavior.body, env);
            emitActionBody(writer, behavior, env, behavior.body);
            writer.line('return committedOutcome();');
          },
          '}'
        );
        const capture = params.length
          ? `[this, ${params.map((param) => param.name).join(', ')}]`
          : '[this]';
        const callArgs = params.map((param) => param.name).join(', ');
        writer.line(`ActionOutcome ${action.base.replace(/_impl$/, '')}(${paramSig}) {`);
        writer.indent++;
        writer.line(
          `return runtime_.dispatch(${capture}() -> ActionOutcome { return ${action.base}(${callArgs}); });`
        );
        writer.indent--;
        writer.line('}');
        writer.line('');
      }
      // Task start methods.
      for (const task of tasks.values()) {
        writer.block(
          `void ${task.base}_start() {`,
          () => {
            writer.line(`auto run = std::make_shared<${task.base}_run>();`);
            writer.block(
              `taskGroup_.startLatest(${qstr(task.key)}, [this, run](const std::shared_ptr<TaskToken>& token) {`,
              () => {
                writer.line('run->token = token;');
                writer.line('run->next = state_;');
                writer.block(
                  'runtime_.dispatch([this, run]() -> ActionOutcome {',
                  () => {
                    emitTaskBody(writer, task, task.behavior);
                    writer.line('return committedOutcome();');
                  },
                  '});'
                );
              },
              '});'
            );
          },
          '}'
        );
        writer.line('');
      }
      // Widget creation, view refresh and signals.
      writer.line('QWidget* createView() {');
      writer.indent++;
      if (root.tag === 'button') writer.line('view_ = new QPushButton();');
      else writer.line('view_ = new QLabel();');
      if (root.activate) {
        const action = actions.get(root.activate);
        if (!action)
          refuse(root.source, `root activation ${JSON.stringify(root.activate)} is not an action`);
        if (action.behavior.params.length) refuse(root.source, 'root activation with parameters');
        writer.line(
          `QObject::connect(qobject_cast<QPushButton*>(view_), &QPushButton::clicked, this, [this] { ${action.base.replace(/_impl$/, '')}(); });`
        );
      }
      writer.line('updateView();');
      writer.line('return view_;');
      writer.indent--;
      writer.line('}');
      writer.line('');
      writer.line('QString widgetText() const {');
      writer.indent++;
      writer.line(
        'if (auto* button = qobject_cast<const QPushButton*>(view_)) return button->text();'
      );
      writer.line('if (auto* label = qobject_cast<const QLabel*>(view_)) return label->text();');
      writer.line('return QString();');
      writer.indent--;
      writer.line('}');
      writer.line('');
      writer.line('void updateView() {');
      writer.indent++;
      writer.line('if (!view_) return;');
      const viewEnv: Env = {
        state: 'state_',
        props: 'props_',
        locals: new Map(),
        slots: new Map(),
        phase: 'pure',
      };
      for (const child of root.children) {
        const fn = pure.get(child.value!)!;
        writer.line(`const QString text = ${fn}(state_, props_);`);
        writer.line('if (auto* button = qobject_cast<QPushButton*>(view_)) button->setText(text);');
        writer.line('else if (auto* label = qobject_cast<QLabel*>(view_)) label->setText(text);');
      }
      if (root.style) {
        const fn = pure.get(root.style);
        if (!fn) refuse(root.source, `style ${JSON.stringify(root.style)} is not pure`);
        writer.line(`const QStringList tokens = ${fn}(state_, props_);`);
        writer.line('view_->setProperty("tokens", QVariant::fromValue(tokens));');
      }
      if (root.disabled) {
        const fn = pure.get(root.disabled);
        if (!fn) refuse(root.source, `disabled ${JSON.stringify(root.disabled)} is not pure`);
        writer.line(`view_->setEnabled(!${fn}(state_, props_));`);
      }
      writer.indent--;
      writer.line('}');
      writer.line('');
      // Signal plumbing.
      for (const signal of signals.values()) {
        const type = cppType(signal.type, ir.source, `signal ${signal.name}`);
        writer.block(
          `void ${signal.listener}(std::function<void(${type})> callback) {`,
          () => {
            writer.line(`${signal.cpp}_listeners_.push_back(std::move(callback));`);
          },
          '}'
        );
        writer.block(
          `void ${signal.emit}(const ${type}& value) {`,
          () => {
            writer.line(`for (auto& listener : ${signal.cpp}_listeners_) listener(value);`);
          },
          '}'
        );
      }
      writer.line('');
      // Adapter surface.
      writer.line('QJsonObject snapshot() const {');
      writer.indent++;
      writer.line('QJsonObject out;');
      for (const projection of projections) {
        const fn = pure.get(projection.behavior.binding.id)!;
        const type = cppType(
          projection.type,
          projection.behavior.binding.source,
          `projection ${projection.name}`
        );
        writer.line(`out.insert(${qstr(projection.name)}, jsonValue(${fn}(state_, props_)));`);
      }
      writer.line('out.insert(QStringLiteral("text"), widgetText());');
      if (root.style) {
        writer.line(
          'out.insert(QStringLiteral("tone"), view_->property("tokens").toStringList().join(QStringLiteral(" ")));'
        );
      }
      if (root.disabled)
        writer.line('out.insert(QStringLiteral("disabled"), !view_->isEnabled());');
      writer.line('return out;');
      writer.indent--;
      writer.line('}');
      writer.line('');
      writer.line('ActionOutcome callAction(const QString& name, const QJsonArray& args) {');
      writer.indent++;
      for (const action of actions.values()) {
        const params = action.behavior.params;
        const converted = params.map((param, index) => {
          const type = cppType(param.type, param.source, `action parameter ${param.name}`);
          if (type === 'bool') return `args.at(${index}).toBool()`;
          if (type === 'double') return `args.at(${index}).toDouble()`;
          if (type === 'QString') return `args.at(${index}).toString()`;
          return `args.at(${index}).toVariant().toStringList()`;
        });
        writer.line(
          `if (name == ${qstr(action.name)}) return ${action.base.replace(/_impl$/, '')}(${converted.join(', ')});`
        );
      }
      writer.line('return failedOutcome(QStringLiteral("unknown-action"));');
      writer.indent--;
      writer.line('}');
      writer.line('');
      writer.line('void setProp(const QString& name, const QJsonValue& value) {');
      writer.indent++;
      for (const entry of props.values()) {
        const type = cppType(entry.type, entry.input.source, `prop ${entry.input.name}`);
        const converted =
          type === 'bool'
            ? 'value.toBool()'
            : type === 'double'
              ? 'value.toDouble()'
              : type === 'QString'
                ? 'value.toString()'
                : 'value.toVariant().toStringList()';
        writer.line(
          `if (name == ${qstr(entry.behaviorName)}) { props_.${entry.field} = ${converted}; updateView(); return; }`
        );
      }
      writer.indent--;
      writer.line('}');
      writer.line('');
      writer.line('void click() {');
      writer.indent++;
      writer.line('if (auto* button = qobject_cast<QPushButton*>(view_)) button->click();');
      writer.indent--;
      writer.line('}');
      writer.line('');
      writer.line('QStringList signalNames() const {');
      writer.indent++;
      const sigNames = [...signals.values()].map((signal) => qstr(signal.name));
      writer.line(`return QStringList{${sigNames.join(', ')}};`);
      writer.indent--;
      writer.line('}');
      writer.line('');
      writer.line(
        'void connectSignal(const QString& name, std::function<void(const QJsonValue&)> callback) {'
      );
      writer.indent++;
      for (const signal of signals.values()) {
        const type = cppType(signal.type, ir.source, `signal ${signal.name}`);
        const toJson =
          type === 'bool'
            ? 'QVariant(v).toBool()'
            : type === 'double'
              ? 'QVariant(v).toDouble()'
              : type === 'QString'
                ? 'v'
                : 'v';
        const valType = type === 'QStringList' ? 'QVariant' : type;
        writer.line(`if (name == ${qstr(signal.name)}) {`);
        writer.indent++;
        writer.line(
          `${signal.listener}([callback](const ${valType}& v) { callback(QJsonValue(${toJson})); });`
        );
        writer.line('return;');
        writer.indent--;
        writer.line('}');
      }
      writer.indent--;
      writer.line('}');
      writer.line('');
      writer.line('QJsonArray eventRecord(const QString& signal, const QJsonValue& value) const {');
      writer.indent++;
      writer.line('QJsonArray out; out.append(signal); out.append(value);');
      const valueProjection = projections.find((projection) => projection.name === 'value');
      if (valueProjection) {
        const fn = pure.get(valueProjection.behavior.binding.id)!;
        writer.line(`out.append(jsonValue(${fn}(state_, props_)));`);
      }
      const countProjection = projections.find((projection) => projection.name === 'count');
      if (countProjection) {
        const fn = pure.get(countProjection.behavior.binding.id)!;
        writer.line(`out.append(jsonValue(${fn}(state_, props_)));`);
      }
      writer.line('return out;');
      writer.indent--;
      writer.line('}');
      writer.line('');
      writer.line('QString reenterAction() const {');
      writer.indent++;
      writer.line(
        actionByName.has('silent') ? 'return QStringLiteral("silent");' : 'return QString();'
      );
      writer.indent--;
      writer.line('}');
      writer.line('');
      writer.line('QJsonArray nestedRecord(const QString& status) const {');
      writer.indent++;
      writer.line('QJsonArray out; out.append(QStringLiteral("nested")); out.append(status);');
      const nestedCount = projections.find((projection) => projection.name === 'count');
      if (nestedCount) {
        const fn = pure.get(nestedCount.behavior.binding.id)!;
        writer.line(`out.append(jsonValue(${fn}(state_, props_)));`);
      }
      writer.line('return out;');
      writer.indent--;
      writer.line('}');
      writer.line('');
      writer.indent--;
    },
    '};'
  );
  writer.line('');
  // Constructor body.
  writer.block(
    `${componentName}::${componentName}(const QJsonObject& initialProps, QObject* parent) : QObject(parent) {`,
    () => {
      for (const entry of props.values()) {
        const type = cppType(entry.type, entry.input.source, `prop ${entry.input.name}`);
        const read =
          type === 'bool'
            ? 'initialProps.value(QStringLiteral("' + entry.behaviorName + '")).toBool()'
            : type === 'double'
              ? 'initialProps.value(QStringLiteral("' + entry.behaviorName + '")).toDouble()'
              : type === 'QString'
                ? 'initialProps.value(QStringLiteral("' + entry.behaviorName + '")).toString()'
                : 'initialProps.value(QStringLiteral("' +
                  entry.behaviorName +
                  '")).toVariant().toStringList()';
        writer.line(`props_.${entry.field} = ${read};`);
      }
      for (const { binding } of ir.fields) {
        const field = fields.get(binding.id)!;
        const initFn = pure.get(fieldInits.get(binding.id)!);
        if (!initFn)
          refuse(binding.source, `field ${JSON.stringify(binding.name)} has no init behavior`);
        writer.line(`state_.${field.field} = ${initFn}(state_, props_);`);
      }
      writer.line('view_ = createView();');
    },
    '}'
  );
  writer.line('');
  writer.block(
    `class ${componentName}Adapter final : public ProbeAdapter {`,
    () => {
      writer.line(`${componentName} component_;`);
      writer.line('public:');
      writer.indent++;
      writer.line(
        `explicit ${componentName}Adapter(const QJsonObject& props) : component_(props, nullptr) {}`
      );
      writer.line('QWidget* widget() override { return component_.widget(); }');
      writer.line('QJsonObject snapshot() override { return component_.snapshot(); }');
      writer.line(
        'ActionOutcome call(const QString& name, const QJsonArray& args) override { return component_.callAction(name, args); }'
      );
      writer.line(
        'void setProp(const QString& name, const QJsonValue& value) override { component_.setProp(name, value); }'
      );
      writer.line('void click() override { component_.click(); }');
      writer.line('QStringList signalNames() const override { return component_.signalNames(); }');
      writer.line(
        'void connectSignal(const QString& name, std::function<void(const QJsonValue&)> callback) override { component_.connectSignal(name, std::move(callback)); }'
      );
      writer.line(
        'QJsonArray eventRecord(const QString& signal, const QJsonValue& value) const override { return component_.eventRecord(signal, value); }'
      );
      writer.line('QString reenterAction() const override { return component_.reenterAction(); }');
      writer.line(
        'QJsonArray nestedRecord(const QString& status) const override { return component_.nestedRecord(status); }'
      );
      writer.indent--;
    },
    '};'
  );
  writer.line('');
  writer.line(
    'std::unique_ptr<ProbeAdapter> createProbeAdapter(const QJsonObject& initialProps, QWidget*) {'
  );
  writer.indent++;
  writer.line(`return std::make_unique<${componentName}Adapter>(initialProps);`);
  writer.indent--;
  writer.line('}');
  return writer.toString();
}
