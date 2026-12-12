/** Target-independent helper expansion and synchronous transaction realization. */
import {
  lookupDataType,
  type Behavior,
  type CommitEffect,
  type ComponentBody,
  type ComponentIR,
  type Expr,
  type SourceSpan,
  type Stmt,
  type ValueType,
} from './ir.ts';
import { reject, validateComponent } from './targets/validate.ts';

/** Every expression occurrence owns its identity; ownership analysis must never see a shared ref. */
export function copyExpr(expr: Expr, bindings: ReadonlyMap<string, Expr> = new Map()): Expr {
  if (expr.kind === 'ref' && bindings.has(expr.id)) return copyExpr(bindings.get(expr.id)!);
  switch (expr.kind) {
    case 'bin':
      return {
        ...expr,
        left: copyExpr(expr.left, bindings),
        right: copyExpr(expr.right, bindings),
      };
    case 'unary':
    case 'field':
    case 'tag':
    case 'hasValue':
      return { ...expr, value: copyExpr(expr.value, bindings) };
    case 'record':
      return {
        ...expr,
        fields: expr.fields.map((field) => ({ ...field, value: copyExpr(field.value, bindings) })),
      };
    case 'tagged':
      return { ...expr, payload: copyExpr(expr.payload, bindings) };
    case 'list':
      return { ...expr, items: expr.items.map((item) => copyExpr(item, bindings)) };
    case 'cond':
      return {
        ...expr,
        test: copyExpr(expr.test, bindings),
        then: copyExpr(expr.then, bindings),
        else: copyExpr(expr.else, bindings),
      };
    case 'call':
    case 'capOp':
      return { ...expr, args: expr.args.map((arg) => copyExpr(arg, bindings)) };
    default:
      return { ...expr };
  }
}

const MAX_REALIZATION_STATEMENTS = 100_000;

/** Copy live trees by occurrence, including pure and initializer bodies from direct IR callers. */
export function ownExpressionOccurrences(
  ir: ComponentIR,
  checkedTypes?: ReadonlyMap<Expr, ValueType>
): ComponentIR {
  const statements = (list: readonly Stmt[]): { body: Stmt[]; terminal: boolean } => {
    const body: Stmt[] = [];
    let terminal = false;
    for (const stmt of list) {
      if (stmt.kind === 'let' || stmt.kind === 'set' || stmt.kind === 'emit')
        body.push({ ...stmt, value: copyExpr(stmt.value) });
      else if (stmt.kind === 'return') {
        body.push({ ...stmt, ...(stmt.value ? { value: copyExpr(stmt.value) } : {}) });
        terminal = true;
      } else if (stmt.kind === 'fail') {
        body.push({ ...stmt });
        terminal = true;
      } else if (stmt.kind === 'call' || stmt.kind === 'await')
        body.push({ ...stmt, args: stmt.args.map((arg) => copyExpr(arg)) });
      else if (stmt.kind === 'if') {
        const then = statements(stmt.then),
          otherwise = statements(stmt.else);
        body.push({
          ...stmt,
          test: copyExpr(stmt.test),
          then: then.body,
          else: otherwise.body,
        });
        terminal = then.terminal && otherwise.terminal;
      } else if (stmt.kind === 'match') {
        const arms = stmt.cases.map((arm) => ({ arm, ...statements(arm.body) }));
        const type = checkedTypes?.get(stmt.value);
        const schema = type ? lookupDataType(ir.types, type) : undefined;
        const tags =
          stmt.mode === 'presence' && schema?.kind === 'presence'
            ? ['present', 'omitted']
            : stmt.mode === 'tagged' && schema?.kind === 'tagged'
              ? schema.cases.map((arm) => arm.tag)
              : [];
        body.push({
          ...stmt,
          value: copyExpr(stmt.value),
          cases: arms.map(({ arm, body }) => ({ ...arm, body })),
        });
        terminal =
          tags.length > 0 &&
          tags.every((tag) => arms.some(({ arm }) => arm.tag === tag)) &&
          arms.every((arm) => arm.terminal);
      } else if (stmt.kind === 'commit')
        body.push({
          ...stmt,
          effects: stmt.effects.map((effect) =>
            effect.kind === 'emit'
              ? { ...effect, value: copyExpr(effect.value) }
              : { ...effect, args: effect.args.map((arg) => copyExpr(arg)) }
          ),
        });
      if (terminal) break;
    }
    return { body, terminal };
  };
  const body = (value: ComponentBody): ComponentBody => ({
    ...value,
    behaviors: value.behaviors.map((fn) => ({ ...fn, body: statements(fn.body).body })),
  });
  return { ...ir, ...body(ir), components: ir.components.map(body) };
}

/**
 * Inline action calls without copying their callers' remaining statements into every branch.
 * A lexical helper exit resumes the caller; failure still exits the complete transaction.
 */
export function expandActionHelpers(
  ir: ComponentIR,
  checkedTypes?: ReadonlyMap<Expr, ValueType>
): ComponentIR {
  const expressionTypes = checkedTypes ?? new Map<Expr, ValueType>();
  if (!checkedTypes)
    validateComponent(ir, { expressionTypes: expressionTypes as Map<Expr, ValueType> });
  let sequence = 0;
  const transform = (body: ComponentBody): ComponentBody => {
    const functions = new Map(body.behaviors.map((fn) => [fn.binding.id, fn]));
    let count = 0;
    interface Block {
      body: Stmt[];
      fallsThrough: boolean;
      exits: Set<string>;
    }
    const rewrite = (
      list: readonly Stmt[],
      bindings: Map<string, Expr>,
      active: ReadonlySet<string>,
      helper?: { label: string; type: ValueType }
    ): Block => {
      const out: Stmt[] = [],
        exits = new Set<string>();
      let fallsThrough = true;
      const expression = (expr: Expr) => copyExpr(expr, bindings);
      const include = (block: Block) => {
        for (const label of block.exits) exits.add(label);
        return block.fallsThrough;
      };
      for (const original of list) {
        if (++count > MAX_REALIZATION_STATEMENTS)
          reject(
            'segment-complexity',
            original.source,
            'Action expansion exceeds the compiler realization limit.',
            [],
            'compiler-missing'
          );
        // A diamond of calls must expand the callee once. Select the arguments lazily, before
        // the common body. Only a bound boolean can be reused across several conditionals.
        let stmt = original;
        if (original.kind === 'if' && original.then.length === 1 && original.else.length === 1) {
          const left = original.then[0]!, right = original.else[0]!;
          if (
            left.kind === 'call' && right.kind === 'call' && left.fn === right.fn &&
            (left.effect ?? 'invoke') === 'invoke' && (right.effect ?? 'invoke') === 'invoke' &&
            functions.get(left.fn)?.phase === 'action' &&
            (left.args.length <= 1 || original.test.kind === 'ref')
          ) {
            if (!left.args.length)
              out.push({ ...original, test: expression(original.test), then: [], else: [] });
            stmt = {
              ...left,
              args: left.args.map((arg, i) => ({
                kind: 'cond', test: original.test, then: arg, else: right.args[i]!,
              })),
            };
          }
        }
        if (stmt.kind === 'return') {
          const value = stmt.value ? expression(stmt.value) : undefined;
          if (helper) {
            if (value)
              out.push({
                kind: 'let',
                binding: {
                  id: `inline:${++sequence}:result`,
                  name: 'ignoredResult',
                  type: helper.type,
                  source: stmt.source,
                },
                value,
                source: stmt.source,
              });
            out.push({ kind: 'exit', label: helper.label, source: stmt.source });
            exits.add(helper.label);
          } else out.push({ ...stmt, ...(value ? { value } : {}) });
          fallsThrough = false;
        } else if (stmt.kind === 'fail') {
          out.push({ ...stmt });
          fallsThrough = false;
        } else if (stmt.kind === 'if') {
          const then = rewrite(stmt.then, new Map(bindings), active, helper);
          const otherwise = rewrite(stmt.else, new Map(bindings), active, helper);
          out.push({ ...stmt, test: expression(stmt.test), then: then.body, else: otherwise.body });
          const t = include(then),
            e = include(otherwise);
          fallsThrough = t || e;
        } else if (stmt.kind === 'match') {
          const type = expressionTypes.get(stmt.value);
          const schema = type ? lookupDataType(ir.types, type) : undefined;
          const tags =
            stmt.mode === 'presence'
              ? ['present', 'omitted']
              : schema?.kind === 'tagged'
                ? schema.cases.map((arm) => arm.tag)
                : [];
          if (!tags.length)
            reject('ir-shape', stmt.source, 'A match has no validated discriminant domain.');
          const cases = [
            ...stmt.cases,
            ...tags
              .filter((tag) => !stmt.cases.some((arm) => arm.tag === tag))
              .map((tag) => ({ tag, body: [] as readonly Stmt[], binding: undefined })),
          ];
          fallsThrough = false;
          out.push({
            ...stmt,
            value: expression(stmt.value),
            cases: cases.map((arm) => {
              const nested = new Map(bindings);
              const binding = arm.binding
                ? { ...arm.binding, id: `inline:${++sequence}:${arm.binding.id}` }
                : undefined;
              if (binding && arm.binding)
                nested.set(arm.binding.id, { kind: 'ref', id: binding.id });
              const block = rewrite(arm.body, nested, active, helper);
              if (include(block)) fallsThrough = true;
              return { ...arm, ...(binding ? { binding } : {}), body: block.body };
            }),
          });
        } else if (
          stmt.kind === 'call' &&
          (!stmt.effect || stmt.effect === 'invoke') &&
          functions.get(stmt.fn)?.phase === 'action'
        ) {
          const callee = functions.get(stmt.fn)!;
          if (active.has(stmt.fn))
            reject(
              'recursive-action',
              stmt.source,
              'Recursive action helpers cannot be realized.',
              [...active, stmt.fn],
              'compiler-missing'
            );
          const nested = new Map<string, Expr>();
          callee.params.forEach((parameter, index) => {
            const value = expression(stmt.args[index]!);
            if (
              value.kind === 'lit' ||
              value.kind === 'ref' ||
              value.kind === 'prop' ||
              value.kind === 'capture'
            )
              nested.set(parameter.id, value);
            else {
              const binding = {
                ...parameter,
                id: `inline:${++sequence}:${parameter.id}`,
                source: stmt.source,
              };
              out.push({ kind: 'let', binding, value, source: stmt.source });
              nested.set(parameter.id, { kind: 'ref', id: binding.id });
            }
          });
          const label = `inline:${++sequence}:exit`;
          const block = rewrite(callee.body, nested, new Set([...active, stmt.fn]), {
            label,
            type: callee.binding.type,
          });
          const returns = block.exits.delete(label);
          // A trailing exit has exactly the same meaning as falling out of this block.
          if (
            block.body.at(-1)?.kind === 'exit' &&
            (block.body.at(-1) as Extract<Stmt, { kind: 'exit' }>).label === label
          ) {
            block.body.pop();
            block.fallsThrough = true;
          }
          const hasExit = (list: readonly Stmt[]): boolean =>
            list.some((s) =>
              s.kind === 'exit'
                ? s.label === label
                : s.kind === 'if'
                  ? hasExit(s.then) || hasExit(s.else)
                  : s.kind === 'match'
                    ? s.cases.some((arm) => hasExit(arm.body))
                    : s.kind === 'scope' && hasExit(s.body)
            );
          if (returns && hasExit(block.body))
            out.push({ kind: 'scope', label, body: block.body, source: stmt.source });
          else for (const s of block.body) out.push(s);
          fallsThrough = include(block) || returns;
        } else if (stmt.kind === 'let') {
          const value = expression(stmt.value);
          const binding = { ...stmt.binding, id: `inline:${++sequence}:${stmt.binding.id}` };
          bindings.set(stmt.binding.id, { kind: 'ref', id: binding.id });
          out.push({ ...stmt, binding, value });
        } else if (stmt.kind === 'await') {
          const args = stmt.args.map(expression);
          const binding = stmt.binding
            ? { ...stmt.binding, id: `inline:${++sequence}:${stmt.binding.id}` }
            : undefined;
          if (binding && stmt.binding)
            bindings.set(stmt.binding.id, { kind: 'ref', id: binding.id });
          out.push({ ...stmt, args, ...(binding ? { binding } : {}) });
        } else if (stmt.kind === 'set' || stmt.kind === 'emit')
          out.push({ ...stmt, value: expression(stmt.value) });
        else if (stmt.kind === 'call') out.push({ ...stmt, args: stmt.args.map(expression) });
        else reject('ir-shape', stmt.source, 'Semantic action contains a realization statement.');
        if (!fallsThrough) break;
      }
      return { body: out, fallsThrough, exits };
    };
    return {
      ...body,
      behaviors: body.behaviors.map((fn) =>
        fn.phase === 'action' || fn.phase === 'task'
          ? { ...fn, body: rewrite(fn.body, new Map(), new Set([fn.binding.id])).body }
          : fn
      ),
    };
  };
  return { ...ir, ...transform(ir), components: ir.components.map(transform) };
}

/** Resolve structured actions once, joining deferred effect sites instead of copying suffixes. */
export function resolveSegments(
  ir: ComponentIR,
  expressionTypes: ReadonlyMap<Expr, ValueType>
): ComponentIR {
  let sequence = 0;
  const transform = (body: ComponentBody): ComponentBody => {
    const resolve = (fn: Behavior): Behavior => {
      if (fn.phase !== 'action' && fn.phase !== 'task') return fn;
      let count = 0;
      const structured = fn.body.some(
        (s) => s.kind === 'if' || s.kind === 'match' || s.kind === 'scope'
      );
      const slots: Stmt[] = [],
        order = new Map<string, number>();
      interface State {
        effects: Map<string, CommitEffect>;
        writes: Set<string>;
      }
      interface Block {
        body: Stmt[];
        state?: State;
      }
      const empty = (): State => ({ effects: new Map(), writes: new Set() });
      const clone = (s: State): State => ({
        effects: new Map(s.effects),
        writes: new Set(s.writes),
      });
      const join = (states: readonly (State | undefined)[]): State | undefined => {
        const live = states.filter((s): s is State => s !== undefined);
        if (!live.length) return undefined;
        const result = empty();
        for (const s of live) {
          for (const [id, effect] of s.effects) result.effects.set(id, effect);
          for (const field of s.writes) result.writes.add(field);
        }
        result.effects = new Map(
          [...result.effects].sort(([a], [b]) => order.get(a)! - order.get(b)!)
        );
        return result;
      };
      const exits = new Map<string, State[]>();
      const walk = (list: readonly Stmt[], initial: State): Block => {
        const out: Stmt[] = [];
        let state = clone(initial);
        const capture = (value: Expr, source: SourceSpan): Expr => {
          if (value.kind === 'lit') return copyExpr(value);
          const type = expressionTypes.get(value);
          if (!type) reject('ir-shape', source, 'Segment operand has no validated type.');
          const id = `segment:${++sequence}`;
          out.push({
            kind: 'let',
            binding: { id, name: 'operand', type, source },
            value: copyExpr(value),
            source,
          });
          return { kind: 'ref', id };
        };
        const commit = (source: SourceSpan): Stmt => ({
          kind: 'commit',
          fields: [...state.writes],
          effects: [...state.effects.values()].map((effect) =>
            effect.kind === 'emit'
              ? { ...effect, value: copyExpr(effect.value) }
              : { ...effect, args: effect.args.map((arg) => copyExpr(arg)) }
          ),
          source,
        });
        const prepare = (effect: CommitEffect) => {
          const id = `segment:${++sequence}:effect`;
          order.set(id, order.size);
          const values: Expr[] = [],
            operands: ValueType[] = [];
          const operand = (value: Expr): Expr => {
            if (!structured) return capture(value, effect.source);
            if (value.kind === 'lit') return copyExpr(value);
            const type = expressionTypes.get(value);
            if (!type) reject('ir-shape', effect.source, 'Effect operand has no validated type.');
            const index = values.length;
            values.push(copyExpr(value));
            operands.push(type);
            return { kind: 'prepared', slot: id, index };
          };
          const lowered: CommitEffect =
            effect.kind === 'emit'
              ? { ...effect, value: operand(effect.value) }
              : { ...effect, args: effect.args.map(operand) };
          if (structured) {
            slots.push({
              kind: 'effect-slot',
              id,
              name: 'pendingEffect',
              operands,
              source: effect.source,
            });
            out.push({ kind: 'prepare', slot: id, values, source: effect.source });
            state.effects.set(id, { ...lowered, guard: id });
          }
          if (!structured) state.effects.set(id, lowered);
        };
        for (const stmt of list) {
          if (++count > MAX_REALIZATION_STATEMENTS)
            reject(
              'segment-complexity',
              stmt.source,
              'Segment resolution exceeds the compiler realization limit.',
              [fn.binding.id],
              'compiler-missing'
            );
          if (stmt.kind === 'if' || stmt.kind === 'match') {
            const blocks =
              stmt.kind === 'if'
                ? [walk(stmt.then, state), walk(stmt.else, state)]
                : stmt.cases.map((arm) => walk(arm.body, state));
            if (stmt.kind === 'if')
              out.push({
                ...stmt,
                test: copyExpr(stmt.test),
                then: blocks[0]!.body,
                else: blocks[1]!.body,
              });
            else
              out.push({
                ...stmt,
                value: copyExpr(stmt.value),
                cases: stmt.cases.map((arm, index) => ({ ...arm, body: blocks[index]!.body })),
              });
            const next = join(blocks.map((block) => block.state));
            if (!next) return { body: out };
            state = next;
          } else if (stmt.kind === 'scope') {
            const leaves: State[] = [];
            exits.set(stmt.label, leaves);
            const block = walk(stmt.body, state);
            exits.delete(stmt.label);
            out.push({ ...stmt, body: block.body });
            const next = join([block.state, ...leaves]);
            if (!next) return { body: out };
            state = next;
          } else if (stmt.kind === 'exit') {
            const leaves = exits.get(stmt.label);
            if (!leaves) reject('ir-shape', stmt.source, 'A helper exit has no lexical scope.');
            leaves.push(clone(state));
            out.push({ ...stmt });
            return { body: out };
          } else if (stmt.kind === 'emit') prepare({ ...stmt, kind: 'emit' });
          else if (stmt.kind === 'call' && stmt.effect && stmt.effect !== 'invoke')
            prepare({ ...stmt, effect: stmt.effect });
          else if (stmt.kind === 'return') {
            const value = stmt.value ? capture(stmt.value, stmt.source) : undefined;
            out.push(commit(stmt.source), { ...stmt, ...(value ? { value } : {}) });
            return { body: out };
          } else if (stmt.kind === 'fail') {
            out.push({ ...stmt });
            return { body: out };
          } else if (stmt.kind === 'await' && fn.phase === 'task') {
            const args = stmt.args.map((arg) => capture(arg, stmt.source));
            out.push(commit(stmt.source), { ...stmt, args });
            state = empty();
          } else if (stmt.kind === 'let' || stmt.kind === 'set') {
            if (stmt.kind === 'set') state.writes.add(stmt.target);
            out.push({ ...stmt, value: copyExpr(stmt.value) });
          } else if (stmt.kind === 'call')
            out.push({ ...stmt, args: stmt.args.map((arg) => copyExpr(arg)) });
          else reject('ir-shape', stmt.source, 'Unresolved statement in synchronous segment.');
        }
        return { body: out, state };
      };
      const block = walk(fn.body, empty());
      if (block.state)
        block.body.push(
          {
            kind: 'commit',
            fields: [...block.state.writes],
            effects: [...block.state.effects.values()].map((effect) =>
              effect.kind === 'emit'
                ? { ...effect, value: copyExpr(effect.value) }
                : { ...effect, args: effect.args.map((arg) => copyExpr(arg)) }
            ),
            source: fn.binding.source,
          },
          { kind: 'return', source: fn.binding.source }
        );
      return { ...fn, body: [...slots, ...block.body] };
    };
    return { ...body, behaviors: body.behaviors.map(resolve) };
  };
  return { ...ir, ...transform(ir), components: ir.components.map(transform) };
}
