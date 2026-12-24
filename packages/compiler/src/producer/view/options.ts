import ts from 'typescript';
import type * as IR from '../../ir.ts';
import { unwrap } from '../../frontend.ts';
import {
  fail,
  literal,
  nodeOf,
  paramsOf,
  reads,
  type StaticEnv,
  type StaticObj,
  type StaticVal,
} from '../context.ts';
import type { ViewLoweringContext } from './context.ts';

export function readRenderValue(
  ctx: ViewLoweringContext,
  n: string,
  e: ts.Expression,
  t: IR.ValueType,
  rEnv: StaticEnv
) {
  const { host, comp, renderSym, renderFn } = ctx;
  return host.withEnv(new Map([...host.staticEnv, ...rEnv]), () => {
    const h = !renderSym ? host.lookupHandle(comp, e) : undefined;
    if (h && reads(h)) return host.readOf(comp, n, h, t, e);
    const id = comp.nextId(n);
    comp.behaviors.push(
      host.lowerBody(
        comp,
        id,
        n,
        'pure',
        { body: e, parameters: renderSym ? paramsOf(renderFn) : [], at: e },
        t,
        { ctxSyms: new Set(renderSym ? [renderSym] : []) }
      )
    );
    return id;
  });
}

export function readRenderOption(
  ctx: ViewLoweringContext,
  n: string,
  v: StaticVal,
  rEnv: StaticEnv,
  t?: IR.ValueType
) {
  const { host, comp, topRenderEnv } = ctx;
  if (v.kind === 'value') {
    const value = literal(v.value),
      type: IR.ValueType | undefined =
        t ?? (value?.kind === 'numbers' ? host.internNumberList(host.spanOf(v.node)) : value?.kind);
    if (!type) fail('producer/options', v.node, 'The compiler cannot infer this option value.');
    return host.readOf(comp, n, host.asHandle(v.value), type, v.node);
  }
  const at = v.atEnv === topRenderEnv ? v.atEnv : rEnv,
    p = v.atEnv === at ? v.at : undefined;
  const e =
    p && ts.isPropertyAssignment(p)
      ? p.initializer
      : p && ts.isShorthandPropertyAssignment(p)
        ? p.name
        : fail('producer/options', nodeOf(v), 'The compiler cannot read this option.');
  return readRenderValue(ctx, n, e, t ?? host.exprType(e), at);
}

export function readOptionalRenderOption(
  ctx: ViewLoweringContext,
  o: StaticObj | undefined,
  k: string,
  t: IR.ValueType,
  rEnv: StaticEnv,
  n = k
) {
  const { host } = ctx;
  const v = host.opt(o, k);
  return host.absent(v) ? undefined : readRenderOption(ctx, n, v!, rEnv, t);
}

export function readRenderOptions(
  ctx: ViewLoweringContext,
  o: StaticObj | undefined,
  pre: string,
  rEnv: StaticEnv
) {
  const { host } = ctx;
  return host.entries(o).map(([name, v]) => ({
    name,
    fn: readRenderOption(ctx, pre + name, v, rEnv),
    source: host.spanOf(v.at!),
  }));
}

export function evalRenderArg(
  ctx: ViewLoweringContext,
  arg: ts.Expression,
  callerEnv: StaticEnv
): StaticVal {
  const { host } = ctx;
  const st = host.evalStatic(arg, callerEnv);
  return st?.kind !== 'expr'
    ? (st ?? { kind: 'expr', node: unwrap(arg), env: callerEnv })
    : { ...st, env: st.env ?? callerEnv };
}

export function isRendererExpression(
  ctx: ViewLoweringContext,
  e: ts.Expression,
  rEnv: StaticEnv,
  seen = new Set<ts.Symbol>()
): boolean {
  const { host, renderSym } = ctx;
  const expression = unwrap(e);
  if (!ts.isIdentifier(expression)) return false;
  const symbol = host.symOf(expression);
  if (!symbol || seen.has(symbol)) return false;
  if (symbol === renderSym) return true;
  seen.add(symbol);
  const value = rEnv.get(symbol);
  return (
    value?.kind === 'expr' &&
    value.node !== expression &&
    isRendererExpression(ctx, value.node, value.env ?? rEnv, seen)
  );
}

export function isSvgExpression(
  ctx: ViewLoweringContext,
  e: ts.Expression,
  rEnv: StaticEnv
): boolean {
  const { host } = ctx;
  const expression = unwrap(e),
    value = ts.isIdentifier(expression) && rEnv.get(host.symOf(expression)!);
  return ts.isPropertyAccessExpression(expression)
    ? expression.name.text === 'svg' && isRendererExpression(ctx, expression.expression, rEnv)
    : !!value &&
        value.kind === 'expr' &&
        value.node !== expression &&
        isSvgExpression(ctx, value.node, value.env ?? rEnv);
}
