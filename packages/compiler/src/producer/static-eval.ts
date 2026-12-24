/**
 * Compile-time static expression folding and options reading for the HIR producer.
 */
import ts from 'typescript';
import { DIAGNOSTIC_CODES } from '../diagnostic-catalog.ts';
import { staticPropertyName, unalias, unwrap } from '../frontend.ts';
import {
  SK,
  TF,
  fail,
  leaf,
  local,
  nodeOf,
  paramsOf,
  plain,
  readBool,
  readNumber,
  readString,
  rejectSource,
  scalarOf,
  unionOf,
  type ProducerHost,
  type StaticEnv,
  type StaticObj,
  type StaticVal,
} from './context.ts';

export function known(host: ProducerHost, expr: ts.Expression, what: string): unknown {
  return data(host, evalStatic(host, expr, host.staticEnv) ?? { kind: 'expr', node: expr }, what);
}

/** The plain data a static value holds, undefined when absent; compiler-missing at the first part not known at compile time. */
export function data(host: ProducerHost, v: StaticVal | undefined, what: string): unknown {
  if (v?.kind === 'value') return host.dataOf(v.value, what, v.node);
  if (v?.kind === 'obj' && !v.partial)
    return Object.fromEntries([...v.props].map(([k, x]) => [k, data(host, x, what)]));
  if (v?.kind === 'arr') return v.items.map((x) => data(host, x, what));
  const n = leaf(v);
  return absent(host, v)
    ? undefined
    : (readString(n) ??
        readNumber(n) ??
        readBool(n) ??
        (n?.kind === SK.NullKeyword
          ? null
          : fail('producer/static', nodeOf(v!), `${what} is not known at compile time.`)));
}

/** Options as the runtime builds them at the call; what the compiler cannot fold is compiler-missing, not fewer keys. */
export function opts(
  host: ProducerHost,
  arg: ts.Expression | undefined,
  env: StaticEnv
): StaticObj | undefined {
  return arg && obj(host, evalStatic(host, arg, env) ?? { kind: 'expr', node: arg }, arg);
}

export function obj(
  host: ProducerHost,
  v: StaticVal | undefined,
  at?: ts.Node
): StaticObj | undefined {
  return v?.kind === 'obj'
    ? v
    : absent(host, v)
      ? undefined
      : fail('producer/options', at ?? nodeOf(v!), 'The compiler cannot read these options.');
}

export function opt(o: StaticObj | undefined, key: string): StaticVal | undefined {
  return (
    o?.props.get(key) ??
    (o?.partial &&
      fail(
        'producer/options',
        o.partial,
        `The compiler cannot tell whether this entry sets ${key}.`
      ))
  );
}

export function entries(o: StaticObj | undefined): [string, StaticVal][] {
  return o?.partial
    ? fail('producer/options', o.partial, 'The compiler cannot read this entry.')
    : [...(o?.props ?? [])];
}

export function checkOptions(
  o: StaticObj | undefined,
  keys: readonly string[],
  what: string
): void {
  for (const [key, value] of entries(o)) {
    if (!keys.includes(key))
      rejectSource(
        DIAGNOSTIC_CODES.unknownOption,
        'options',
        value.at ?? nodeOf(value),
        `${what} has no option ${key}.`
      );
  }
}

export function setupOptions(
  host: ProducerHost,
  o: unknown,
  keys: readonly string[],
  at: ts.Node,
  what: string,
  optional = true
): [string, unknown][] {
  if (o === undefined && optional) return [];
  if (o === null || typeof o !== 'object' || Array.isArray(o) || !host.isData(o))
    rejectSource(
      DIAGNOSTIC_CODES.options,
      'options',
      at,
      `${what} requires a plain options record.`
    );
  for (const key of Reflect.ownKeys(o)) {
    if (typeof key !== 'string' || !keys.includes(key))
      rejectSource(
        DIAGNOSTIC_CODES.unknownOption,
        'options',
        typeof key === 'string' ? host.at(o, key, at) : at,
        `${what} has no option ${String(key)}.`
      );
  }
  return Object.entries(o);
}

/** Only a function held by the callee can be lowered. The caller diagnoses an unresolved call. */
export function calleeOf(
  host: ProducerHost,
  call: ts.CallExpression
): Extract<StaticVal, { kind: 'fn' }> | undefined {
  const value = evalStatic(host, call.expression, host.staticEnv);
  return value?.kind === 'fn' ? value : undefined;
}

export function absent(host: ProducerHost, v: StaticVal | undefined): boolean {
  if (!v || v.kind === 'value') return !v || v.value === undefined;
  const n = leaf(v);
  return !!n && n.kind !== SK.NullKeyword && nil(host, n);
}

/** Spreads as nothing: `null`, the global `undefined` or `void` of a literal. */
export function nil(host: ProducerHost, n?: ts.Node): boolean {
  return (
    !!n &&
    (n.kind === SK.NullKeyword ||
      (ts.isVoidExpression(n)
        ? ts.isLiteralExpression(unwrap(n.expression))
        : ts.isIdentifier(n) && n.text === 'undefined' && !host.symOf(n)?.declarations?.length))
  );
}

export function staticString(
  host: ProducerHost,
  expr?: ts.Expression,
  env = host.staticEnv
): string | undefined {
  const value = scalarOf(expr && evalStatic(host, expr, env));
  return typeof value === 'string' ? value : undefined;
}

export function keyOf(
  host: ProducerHost,
  name: ts.PropertyName,
  env = host.staticEnv,
  depth = 0
): string | undefined {
  if (!ts.isComputedPropertyName(name)) return staticPropertyName(name);
  const v = evalStatic(host, name.expression, env, depth + 1),
    n = v?.kind === 'expr' ? unwrap(v.node) : undefined,
    e = unwrap(name.expression);
  const m = ts.isPropertyAccessExpression(e) ? host.symOf(e.name)?.valueDeclaration : undefined;
  const k =
    scalarOf(v) ??
    (n && (readString(n) ?? readNumber(n))) ??
    (m && ts.isEnumMember(m) ? host.checker.getConstantValue(m) : undefined);
  return typeof k === 'string' || typeof k === 'number' ? String(k) : undefined;
}

/** What a name holds, read through its declaration, never its type; undefined when it can change or is not readable. */
export function symVal(
  host: ProducerHost,
  sym: ts.Symbol,
  env: StaticEnv,
  ev: (x: ts.Expression) => StaticVal | undefined
): StaticVal | undefined {
  const d = sym.declarations?.find(local) ?? sym.valueDeclaration;
  const bound = (b: ts.Node): StaticVal | undefined => {
    if (ts.isVariableDeclaration(b))
      return b.initializer && b.parent.flags & ts.NodeFlags.Const ? ev(b.initializer) : undefined;
    const key =
      ts.isBindingElement(b) &&
      ts.isObjectBindingPattern(b.parent) &&
      !b.initializer &&
      !b.dotDotDotToken
        ? b.propertyName
          ? keyOf(host, b.propertyName, env)
          : ts.isIdentifier(b.name)
            ? b.name.text
            : undefined
        : undefined;
    return key === undefined ? undefined : member(host, bound(b.parent.parent), key, env, ev);
  };
  if (d && ts.isExportAssignment(d)) return d.isExportEquals ? undefined : ev(d.expression);
  if (local(d)) return { kind: 'fn', decl: d, env };
  if (d && (ts.isSourceFile(d) || ts.isModuleDeclaration(d))) return { kind: 'mod', sym };
  return d && bound(d);
}

export function member(
  host: ProducerHost,
  base: StaticVal | undefined,
  key: string,
  env: StaticEnv,
  ev: (x: ts.Expression) => StaticVal | undefined
): StaticVal | undefined {
  if (base?.kind === 'obj') return base.props.get(key);
  const x =
    base?.kind === 'mod'
      ? host.checker.getExportsOfModule(base.sym).find((s) => s.name === key)
      : undefined;
  return x && symVal(host, unalias(host.checker, x)!, env, ev);
}

export function evalStatic(
  host: ProducerHost,
  expr: ts.Expression,
  env: StaticEnv,
  depth = 0,
  active = new Set<ts.FunctionLikeDeclaration>(),
  selectedCallee?: Extract<StaticVal, { kind: 'fn' }>
): StaticVal | undefined {
  if (depth > 24) return undefined;
  const inner = unwrap(expr);
  if (ts.isVoidExpression(inner) && !nil(host, inner))
    fail('producer/void', inner, 'Folding void here would discard evaluation of its operand.');
  const ev = (x: ts.Expression) => evalStatic(host, x, env, depth + 1, active);
  if (ts.isIdentifier(inner)) {
    const sym = host.symOf(inner);
    return sym && (env.get(sym) ?? symVal(host, sym, env, ev));
  }
  if (ts.isFunctionExpression(inner) || ts.isArrowFunction(inner))
    return inner.body ? { kind: 'fn', decl: inner, env } : undefined;
  if (ts.isObjectLiteralExpression(inner)) {
    // Later entries win; an entry the compiler cannot read hides the ones before it and leaves the object `partial`.
    const props = new Map<string, StaticVal>();
    let partial: ts.Node | undefined;
    for (const p of inner.properties) {
      const k = p.name && keyOf(host, p.name, env, depth),
        v = ts.isPropertyAssignment(p)
          ? p.initializer
          : ts.isShorthandPropertyAssignment(p)
            ? p.name
            : undefined;
      const spread = ts.isSpreadAssignment(p)
        ? (ev(p.expression) ?? { kind: 'expr' as const, node: p.expression })
        : undefined;
      // `__proto__:` sets the prototype, which the compiler does not follow.
      if (k !== undefined && k !== '__proto__' && v)
        props.set(k, { ...(ev(v) ?? { kind: 'expr', node: v, env }), at: p, atEnv: env });
      else if (k !== undefined && ts.isMethodDeclaration(p) && p.body)
        props.set(k, { kind: 'fn', decl: p, env, at: p });
      else if (spread?.kind === 'obj' && !spread.partial)
        spread.props.forEach((x, key) => props.set(key, x));
      else if (
        !spread ||
        !(nil(host, leaf(spread)) || (spread.kind === 'value' && spread.value == null))
      ) {
        if (k === undefined) props.clear();
        else props.delete(k);
        partial = p;
      }
    }
    return { kind: 'obj', props, partial, node: inner };
  }
  if (ts.isArrayLiteralExpression(inner)) {
    const items: StaticVal[] = [];
    for (const el of inner.elements) {
      const spread = ts.isSpreadElement(el) ? ev(el.expression) : undefined;
      if (spread?.kind === 'arr') items.push(...spread.items);
      // A spread of unknown length leaves every later index unknown.
      else if (ts.isSpreadElement(el)) return { kind: 'expr', node: inner, env };
      else items.push(ev(el) ?? { kind: 'expr', node: el, env });
    }
    return { kind: 'arr', items, node: inner };
  }
  if (ts.isPropertyAccessExpression(inner))
    return member(host, ev(inner.expression), inner.name.text, env, ev);
  if (ts.isElementAccessExpression(inner)) {
    const base = ev(inner.expression),
      idxV = ev(inner.argumentExpression);
    const index = scalarOf(idxV);
    const key = typeof index === 'string' ? index : undefined;
    if (base?.kind === 'arr') return typeof index === 'number' ? base.items[index] : undefined;
    return key === undefined ? undefined : member(host, base, key, env, ev);
  }
  if (ts.isCallExpression(inner)) {
    // Fold the body the callee holds, not the checker's type-picked signature.
    const callee = selectedCallee ?? ev(inner.expression),
      body = callee?.kind === 'fn' ? callee.decl.body : undefined;
    if (callee?.kind === 'fn' && body) {
      const sig = callee.decl,
        baseEnv = callee.env;
      // Arguments bind as at runtime; under a default, an argument whose type admits undefined
      // leaves the parameter unknown. The svg factories are a made-up node with no type.
      const args: StaticVal[] = [];
      const mayUnset = (v?: StaticVal) =>
        !!leaf(v) &&
        leaf(v)!.pos >= 0 &&
        unionOf(host.typeOf(leaf(v)!)).some(
          (t) => t.flags & (TF.Undefined | TF.Void | TF.Any | TF.Unknown | TF.TypeVariable)
        );
      for (const a of inner.arguments) {
        const v = ev(ts.isSpreadElement(a) ? a.expression : a) ?? { kind: 'expr', node: a, env };
        if (!ts.isSpreadElement(a)) args.push(v);
        else if (v.kind === 'arr') args.push(...v.items);
        else return { kind: 'expr', node: inner, env };
      }
      if (active.has(sig))
        rejectSource(
          DIAGNOSTIC_CODES.renderCycle,
          'view',
          inner,
          'Recursive helper call is unsupported.'
        );
      active.add(sig);
      try {
        const sub = new Map(baseEnv),
          fold = (x: ts.Expression): StaticVal =>
            evalStatic(host, x, sub, depth + 1, active) ?? { kind: 'expr', node: x, env: sub },
          names = (n: ts.BindingName): ts.Identifier[] =>
            ts.isIdentifier(n)
              ? [n]
              : n.elements.flatMap((e) => (ts.isBindingElement(e) ? names(e.name) : []));
        paramsOf(sig).forEach((p, i) => {
          // Parameters bind afresh: an unknown one hides another call's binding in the env.
          for (const id of names(p.name))
            sub.set(host.symOf(id)!, { kind: 'expr', node: id, env: new Map() });
          const ps = ts.isIdentifier(p.name) ? host.symOf(p.name) : undefined;
          // A missing argument is `undefined`.
          const v = p.dotDotDotToken
            ? { kind: 'arr' as const, items: args.slice(i), node: p.name }
            : (args[i] ?? { kind: 'value' as const, value: undefined, node: inner });
          if (ps && p.initializer && absent(host, v)) sub.set(ps, fold(p.initializer));
          else if (ps && v && !(p.initializer && mayUnset(v))) sub.set(ps, v);
        });
        if (ts.isBlock(body)) {
          for (const st of body.statements) {
            if (ts.isVariableStatement(st) && st.declarationList.flags & ts.NodeFlags.Const) {
              bindConstants(host, st, sub, fold);
            } else if (ts.isReturnStatement(st) && st.expression) {
              return fold(st.expression);
            } else if (!plain(st)) return undefined;
          }
          return undefined;
        }
        return fold(body);
      } finally {
        active.delete(sig);
      }
    }
  }
  return { kind: 'expr', node: inner, env };
}

export function bindConstants(
  host: ProducerHost,
  st: ts.VariableStatement,
  env: StaticEnv,
  evaluate: (e: ts.Expression) => StaticVal
): void {
  for (const d of st.declarationList.declarations) {
    if (!ts.isIdentifier(d.name) || !d.initializer)
      fail('producer/decl', d, 'This declaration needs a direct identifier and initializer.');
    const sym = host.symOf(d.name);
    if (!sym) fail('producer/decl', d.name, 'The compiler cannot resolve this binding.');
    env.set(sym, evaluate(unwrap(d.initializer)));
  }
}
