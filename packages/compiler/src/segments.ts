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
 * Ordinary action helpers share the caller's transaction. Expand every invoke, regardless of
 * helper size. A helper return resumes its caller, while a failure exits the entire segment.
 * Continuations are compile-time functions; no interpreter or runtime helper stack is emitted.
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
    type Continuation = () => Stmt[];
    const rewrite = (
      list: readonly Stmt[],
      bindings: Map<string, Expr>,
      active: ReadonlySet<string>,
      leave: (stmt: Extract<Stmt, { kind: 'return' }>) => Stmt[],
      done: Continuation
    ): Stmt[] => {
      if (!list.length) return done();
      const [stmt, ...rest] = list as [Stmt, ...Stmt[]];
      if (++count > MAX_REALIZATION_STATEMENTS)
        reject(
          'segment-complexity',
          stmt.source,
          'Action expansion exceeds the compiler realization limit.',
          [],
          'compiler-missing'
        );
      const expression = (expr: Expr) => copyExpr(expr, bindings);
      const next = () => rewrite(rest, new Map(bindings), active, leave, done);
      if (stmt.kind === 'return')
        return leave({ ...stmt, ...(stmt.value ? { value: expression(stmt.value) } : {}) });
      if (stmt.kind === 'fail') return [{ ...stmt }];
      if (stmt.kind === 'if')
        return [
          {
            ...stmt,
            test: expression(stmt.test),
            then: rewrite(stmt.then, new Map(bindings), active, leave, next),
            else: rewrite(stmt.else, new Map(bindings), active, leave, next),
          },
        ];
      if (stmt.kind === 'match') {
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
        return [
          {
            ...stmt,
            value: expression(stmt.value),
            cases: cases.map((arm) => {
              const nested = new Map(bindings);
              const binding = arm.binding
                ? { ...arm.binding, id: `inline:${++sequence}:${arm.binding.id}` }
                : undefined;
              if (binding && arm.binding)
                nested.set(arm.binding.id, { kind: 'ref', id: binding.id });
              return {
                ...arm,
                ...(binding ? { binding } : {}),
                body: rewrite(arm.body, nested, active, leave, next),
              };
            }),
          },
        ];
      }
      if (stmt.kind === 'call' && (!stmt.effect || stmt.effect === 'invoke')) {
        const callee = functions.get(stmt.fn);
        if (callee?.phase === 'action') {
          if (active.has(stmt.fn))
            reject(
              'recursive-action',
              stmt.source,
              'Recursive action helpers cannot be realized.',
              [...active, stmt.fn],
              'compiler-missing'
            );
          const nested = new Map<string, Expr>();
          const arguments_: Stmt[] = [];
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
              arguments_.push({ kind: 'let', binding, value, source: stmt.source });
              nested.set(parameter.id, { kind: 'ref', id: binding.id });
            }
          });
          return [
            ...arguments_,
            ...rewrite(
              callee.body,
              nested,
              new Set([...active, stmt.fn]),
              (returned) => {
                if (!returned.value) return next();
                const binding = {
                  id: `inline:${++sequence}:result`,
                  name: 'ignoredResult',
                  type: callee.binding.type,
                  source: returned.source,
                };
                return [
                  { kind: 'let', binding, value: returned.value, source: returned.source },
                  ...next(),
                ];
              },
              next
            ),
          ];
        }
      }
      if (stmt.kind === 'let') {
        const value = expression(stmt.value);
        const binding = { ...stmt.binding, id: `inline:${++sequence}:${stmt.binding.id}` };
        bindings.set(stmt.binding.id, { kind: 'ref', id: binding.id });
        return [{ ...stmt, binding, value }, ...next()];
      }
      if (stmt.kind === 'await') {
        const args = stmt.args.map(expression);
        const binding = stmt.binding
          ? { ...stmt.binding, id: `inline:${++sequence}:${stmt.binding.id}` }
          : undefined;
        if (binding && stmt.binding) bindings.set(stmt.binding.id, { kind: 'ref', id: binding.id });
        return [{ ...stmt, args, ...(binding ? { binding } : {}) }, ...next()];
      }
      if (stmt.kind === 'set' || stmt.kind === 'emit')
        return [{ ...stmt, value: expression(stmt.value) }, ...next()];
      if (stmt.kind === 'call') return [{ ...stmt, args: stmt.args.map(expression) }, ...next()];
      reject('ir-shape', stmt.source, 'Semantic action contains a realization statement.');
    };
    return {
      ...body,
      behaviors: body.behaviors.map((fn) =>
        fn.phase === 'action' || fn.phase === 'task'
          ? {
              ...fn,
              body: rewrite(
                fn.body,
                new Map(),
                new Set([fn.binding.id]),
                (stmt) => [stmt],
                () => []
              ),
            }
          : fn
      ),
    };
  };
  return { ...ir, ...transform(ir), components: ir.components.map(transform) };
}

/** Resolve every action/task segment into prepared operands, staged writes and explicit commits. */
export function resolveSegments(
  ir: ComponentIR,
  expressionTypes: ReadonlyMap<Expr, ValueType>
): ComponentIR {
  let sequence = 0;
  const transform = (body: ComponentBody): ComponentBody => {
    const resolve = (fn: Behavior): Behavior => {
      if (fn.phase !== 'action' && fn.phase !== 'task') return fn;
      let count = 0;
      const walk = (
        list: readonly Stmt[],
        effects: readonly CommitEffect[],
        writes: ReadonlySet<string>
      ): Stmt[] => {
        const out: Stmt[] = [];
        const pending = [...effects],
          written = new Set(writes);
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
          fields: [...written],
          effects: pending.map((effect) =>
            effect.kind === 'emit'
              ? { ...effect, value: copyExpr(effect.value) }
              : { ...effect, args: effect.args.map((arg) => copyExpr(arg)) }
          ),
          source,
        });
        for (let index = 0; index < list.length; index++) {
          const stmt = list[index]!;
          if (++count > MAX_REALIZATION_STATEMENTS)
            reject(
              'segment-complexity',
              stmt.source,
              'Segment resolution exceeds the compiler realization limit.',
              [fn.binding.id],
              'compiler-missing'
            );
          const rest = list.slice(index + 1);
          if (stmt.kind === 'if') {
            out.push({
              ...stmt,
              test: copyExpr(stmt.test),
              then: walk([...stmt.then, ...rest], pending, written),
              else: walk([...stmt.else, ...rest], pending, written),
            });
            return out;
          }
          if (stmt.kind === 'match') {
            out.push({
              ...stmt,
              value: copyExpr(stmt.value),
              cases: stmt.cases.map((arm) => ({
                ...arm,
                body: walk([...arm.body, ...rest], pending, written),
              })),
            });
            return out;
          }
          if (stmt.kind === 'emit') {
            pending.push({ ...stmt, kind: 'emit', value: capture(stmt.value, stmt.source) });
          } else if (stmt.kind === 'call' && stmt.effect && stmt.effect !== 'invoke') {
            pending.push({
              ...stmt,
              effect: stmt.effect,
              args: stmt.args.map((arg) => capture(arg, stmt.source)),
            });
          } else if (stmt.kind === 'return') {
            const value = stmt.value ? capture(stmt.value, stmt.source) : undefined;
            out.push(commit(stmt.source), { ...stmt, ...(value ? { value } : {}) });
            return out;
          } else if (stmt.kind === 'fail') {
            out.push({ ...stmt });
            return out;
          } else if (stmt.kind === 'await' && fn.phase === 'task') {
            const args = stmt.args.map((arg) => capture(arg, stmt.source));
            out.push(commit(stmt.source), { ...stmt, args }, ...walk(rest, [], new Set()));
            return out;
          } else if (stmt.kind === 'await' || stmt.kind === 'commit') {
            reject(
              'ir-shape',
              stmt.source,
              'A synchronous action cannot contain await or an authored commit.'
            );
          } else {
            if (stmt.kind === 'set') written.add(stmt.target);
            if (stmt.kind === 'let' || stmt.kind === 'set')
              out.push({ ...stmt, value: copyExpr(stmt.value) });
            else if (stmt.kind === 'call')
              out.push({ ...stmt, args: stmt.args.map((arg) => copyExpr(arg)) });
            else reject('ir-shape', stmt.source, 'Unresolved statement in synchronous segment.');
          }
        }
        out.push(commit(fn.binding.source), { kind: 'return', source: fn.binding.source });
        return out;
      };
      return { ...fn, body: walk(fn.body, [], new Set()) };
    };
    return { ...body, behaviors: body.behaviors.map(resolve) };
  };
  return { ...ir, ...transform(ir), components: ir.components.map(transform) };
}
