import ts from 'typescript';
import { isSvgTag } from '../../capabilities.ts';
import { DIAGNOSTIC_CODES } from '../../diagnostic-catalog.ts';
import { unwrap } from '../../frontend.ts';
import { isHtmlTag } from '../../ir.ts';
import type * as IR from '../../ir.ts';
import {
  calledMember,
  checkArguments,
  fail,
  nodeOf,
  plain,
  readString,
  rejectSource,
  type StaticEnv,
  type StaticVal,
} from '../context.ts';
import type { ViewLoweringContext } from './context.ts';
import {
  evalRenderArg,
  isRendererExpression,
  isSvgExpression,
  readOptionalRenderOption,
  readRenderOptions,
  readRenderValue,
} from './options.ts';

function lowerGeometryItems(
  ctx: ViewLoweringContext,
  value: StaticVal,
  env: StaticEnv
): IR.Geometry[] {
  if (value.kind === 'arr')
    return value.items.flatMap((item) => lowerGeometryItems(ctx, item, env));
  if (value.kind === 'expr') {
    const nodes = lowerInlineShape(ctx, value.node, value.env ?? env, true).svgNodes;
    if (nodes) return nodes;
  }
  fail('producer/svg', nodeOf(value), 'Expected view.svg.*.');
}

function lowerInlineShape(
  ctx: ViewLoweringContext,
  expr: ts.Expression,
  rEnv: StaticEnv,
  nestedSvg = false
): { svgNodes?: IR.Geometry[]; viewNode?: IR.ViewNode } {
  const { host } = ctx;
  const u = unwrap(expr);
  if (nestedSvg && ts.isArrayLiteralExpression(u)) {
    const list = host.evalStatic(u, rEnv);
    if (list?.kind === 'arr') return { svgNodes: lowerGeometryItems(ctx, list, rEnv) };
    fail('producer/svg', u, 'The compiler cannot determine the SVG child list.');
  }
  if (ts.isIdentifier(u)) {
    const s = host.symOf(u);
    const v = s ? (rEnv.get(s) ?? host.evalStatic(u, rEnv)) : undefined;
    if (nestedSvg && v?.kind === 'arr') return { svgNodes: lowerGeometryItems(ctx, v, rEnv) };
    if (v?.kind === 'expr' && v.node !== u)
      return lowerInlineShape(ctx, v.node, v.env ?? rEnv, nestedSvg);
  }
  if (ts.isCallExpression(u)) {
    const pa = calledMember(u);
    if (pa && isSvgExpression(ctx, pa.expression, rEnv))
      return { svgNodes: [lowerSvgTag(ctx, pa.name.text, u, rEnv, nestedSvg)] };
    if (
      pa &&
      isRendererExpression(ctx, pa.expression, rEnv) &&
      /^(el|slot|child|nativeControl|decoration)$/.test(pa.name.text)
    )
      return { viewNode: lowerView(ctx, u, rEnv) };
    const cal = ts.isIdentifier(u.expression)
      ? (rEnv.get(host.symOf(u.expression)!) ?? host.evalStatic(u.expression, rEnv))
      : host.evalStatic(u.expression, rEnv);
    // A geometry picked from a table of shape functions by a key known only at run time.
    const ea = cal?.kind === 'expr' ? unwrap(cal.node) : !cal && unwrap(u.expression),
      cEnv = (cal?.kind === 'expr' && cal.env) || rEnv;
    const tab =
      ea && ts.isElementAccessExpression(ea) && readString(ea.argumentExpression) === undefined
        ? host.evalStatic(ea.expression, cEnv)
        : undefined;
    if (
      ea &&
      ts.isElementAccessExpression(ea) &&
      tab?.kind === 'obj' &&
      !tab.partial &&
      tab.props.size
    ) {
      const sel = host.evalStatic(ea.argumentExpression, cEnv);
      const gc: IR.GeometryChoice = {
        kind: 'geometry-choice',
        selector: readRenderValue(
          ctx,
          'geo_sel',
          sel?.kind === 'expr' ? sel.node : ea.argumentExpression,
          'text',
          (sel?.kind === 'expr' && sel.env) || cEnv
        ),
        cases: [...tab.props].map(([key, entry]) => {
          if (entry.kind !== 'fn')
            fail('producer/view', ea, `Table entry ${key} must be a shape function.`);
          // Use the ordinary helper binder for captures, defaults, locals and all arguments.
          const result = host.evalStatic(u, rEnv, 0, new Set(), entry);
          const children =
            nestedSvg && result?.kind === 'arr'
              ? lowerGeometryItems(ctx, result, rEnv)
              : result?.kind === 'expr' && result.node !== u
                ? lowerInlineShape(ctx, result.node, result.env ?? rEnv, nestedSvg).svgNodes
                : undefined;
          return {
            key,
            children:
              children ??
              fail('producer/view', entry.decl, `Table entry ${key} must return SVG geometry.`),
          };
        }),
        source: host.spanOf(u),
      };
      return { svgNodes: [gc] };
    }
    // A helper the compiler reads through its declaration folds as any other call does.
    const v = cal?.kind === 'fn' && host.evalStatic(u, rEnv);
    if (nestedSvg && v && v.kind === 'arr') return { svgNodes: lowerGeometryItems(ctx, v, rEnv) };
    if (v && v.kind === 'expr' && v.node !== u)
      return lowerInlineShape(ctx, v.node, v.env ?? rEnv, nestedSvg);
  }
  return {};
}

function lowerSvgTag(
  ctx: ViewLoweringContext,
  rawTag: string,
  expr: ts.CallExpression,
  rEnv: StaticEnv,
  nested = false
): IR.Geometry {
  const { host } = ctx;
  const tag = (rawTag === 'root' ? 'svg' : rawTag) as IR.SvgTag;
  if (nested && tag === 'svg')
    rejectSource(
      DIAGNOSTIC_CODES.svgNested,
      'svg',
      expr,
      'Nested svg.root is not allowed inside SVG.'
    );
  if (!isSvgTag(tag)) fail('producer/svg', expr, `Unknown svg ${tag}.`);
  checkArguments(expr, tag === 'g' ? 0 : 1, tag === 'svg' || tag === 'g' ? 2 : 1);
  const childArg = expr.arguments[1] && unwrap(expr.arguments[1]);
  return {
    kind: 'svg',
    tag,
    source: host.spanOf(expr),
    attributes: readRenderOptions(ctx, host.opts(expr.arguments[0], rEnv), 'svg_', rEnv),
    children: childArg
      ? (lowerInlineShape(ctx, childArg, rEnv, true).svgNodes ??
        fail('producer/svg', childArg, 'Expected view.svg.*.'))
      : [],
  };
}

function lowerChildView(
  ctx: ViewLoweringContext,
  expr: ts.CallExpression,
  rEnv: StaticEnv
): IR.ChildView {
  const { host, comp, childExprs } = ctx;
  if (expr.arguments.length !== 2)
    rejectSource(
      DIAGNOSTIC_CODES.viewArguments,
      'view',
      expr,
      'child requires a prototype and options.'
    );
  // The prototype is a value the renderer or a render helper closes over, one a helper is handed, or the one a call
  // the evaluator folds to made.
  const argNode = unwrap(expr.arguments[0]!),
    sv = host.evalStatic(argNode, rEnv),
    at = sv?.kind === 'expr' ? sv.node : argNode;
  const v =
    (sv?.kind === 'value' ? sv.value : undefined) ??
    host.valueAt(comp, argNode) ??
    host.valueAt(comp, at) ??
    host.sites.get(at);
  const pm = host.madeOf(v, ['proto'], expr, 'producer/child', 'Expected Prototype.');
  if (host.begun.has(pm) && !host.lowered.has(pm))
    rejectSource(
      DIAGNOSTIC_CODES.renderCycle,
      'view',
      expr,
      'A component cannot compose itself, directly or through another one.'
    );
  const cid = host.once(pm, host.components, () =>
    host.compilePrototype(
      pm,
      ts.isIdentifier(argNode)
        ? (host.entryExports.get(host.symOf(argNode)!) ?? argNode.text)
        : undefined
    )
  ).id;
  const opts = host.opts(expr.arguments[1], rEnv),
    key =
      readOptionalRenderOption(ctx, opts, 'key', 'text', rEnv, 'child_key') ??
      fail('producer/child', expr, 'The compiler cannot read a key for this child.');
  host.checkOptions(opts, ['key', 'props'], 'child');
  const node: IR.ChildView = {
    kind: 'child',
    component: cid,
    key,
    props: readRenderOptions(ctx, host.obj(host.opt(opts, 'props')), 'cp_', rEnv),
    source: host.spanOf(expr),
  };
  childExprs.set(node, expr);
  return node;
}

function lowerElView(
  ctx: ViewLoweringContext,
  expr: ts.CallExpression,
  rEnv: StaticEnv
): IR.HtmlView {
  const { host } = ctx;
  if (expr.arguments.length < 1 || expr.arguments.length > 3)
    rejectSource(
      DIAGNOSTIC_CODES.viewArguments,
      'view',
      expr,
      'el requires a tag and accepts options and children.'
    );
  const tag = host.staticString(expr.arguments[0], rEnv);
  if (tag === undefined)
    fail(
      'producer/view-tag',
      expr.arguments[0]!,
      'The element tag must resolve to a supported portable element; dynamic tag lowering is not implemented.'
    );
  if (!isHtmlTag(tag) || tag === 'native-control')
    fail(
      'producer/view-tag',
      expr.arguments[0]!,
      `The compiler does not support portable element ${tag}.`
    );
  const opts = host.opts(expr.arguments[1], rEnv),
    ka = expr.arguments[2] && unwrap(expr.arguments[2]);
  host.checkOptions(opts, ['style', 'disabled', 'tabIndex'], 'el');
  const kids =
    !ka || host.absent(evalRenderArg(ctx, ka, rEnv)) ? [] : lowerViewChildren(ctx, ka, rEnv);
  return {
    kind: 'element',
    tag,
    children: kids,
    source: host.spanOf(expr),
    style: readOptionalRenderOption(ctx, opts, 'style', 'tokens', rEnv),
    disabled: readOptionalRenderOption(ctx, opts, 'disabled', 'bool', rEnv),
    tabIndex: readOptionalRenderOption(ctx, opts, 'tabIndex', 'number', rEnv),
  };
}

function lowerViewChildren(
  ctx: ViewLoweringContext,
  raw: ts.Expression,
  rEnv: StaticEnv
): IR.ViewNode[] {
  const expr = unwrap(raw);
  if (expr.kind === ts.SyntaxKind.NullKeyword) return [];
  if (ts.isConditionalExpression(expr)) return [lowerViewChoice(ctx, expr, rEnv)];
  if (!ts.isArrayLiteralExpression(expr)) return [lowerChildNode(ctx, expr, rEnv)];
  return expr.elements.flatMap((item) => lowerChildItems(ctx, item as ts.Expression, rEnv));
}

function lowerChildItems(
  ctx: ViewLoweringContext,
  raw: ts.Expression,
  rEnv: StaticEnv
): IR.ViewNode[] {
  const expr = unwrap(raw);
  if (expr.kind === ts.SyntaxKind.NullKeyword) return [];
  if (ts.isConditionalExpression(expr)) return [lowerViewChoice(ctx, expr, rEnv)];
  if (ts.isArrayLiteralExpression(expr)) return lowerViewChildren(ctx, expr, rEnv);
  return [lowerChildNode(ctx, expr, rEnv)];
}

function lowerViewChoice(
  ctx: ViewLoweringContext,
  expr: ts.ConditionalExpression,
  rEnv: StaticEnv
): IR.ViewChoice {
  const { host } = ctx;
  const base = ctx.state.slotCount;
  ctx.state.slotCount = base;
  const whenTrue = lowerViewChildren(ctx, expr.whenTrue, rEnv);
  const trueCount = ctx.state.slotCount;
  ctx.state.slotCount = base;
  const whenFalse = lowerViewChildren(ctx, expr.whenFalse, rEnv);
  const falseCount = ctx.state.slotCount;
  ctx.state.slotCount = base + Math.max(trueCount - base, falseCount - base);
  return {
    kind: 'view-choice',
    selector: readRenderValue(ctx, 'view_cond', expr.condition, 'bool', rEnv),
    whenTrue,
    whenFalse,
    source: host.spanOf(expr),
  };
}

function readChildText(ctx: ViewLoweringContext, expr: ts.Expression, env: StaticEnv): string {
  const { host, comp } = ctx;
  if (host.exprType(expr) !== 'number') return readRenderValue(ctx, 'text', expr, 'text', env);
  const number = readRenderValue(ctx, 'number', expr, 'number', env);
  const id = comp.nextId('text');
  const source = host.spanOf(expr);
  comp.behaviors.push({
    binding: { id, name: 'text', type: 'text', source },
    phase: 'pure',
    params: [],
    dependencies: [number],
    body: [
      {
        kind: 'return',
        value: {
          kind: 'capOp',
          cap: 'text',
          op: 'fromNumber',
          args: [{ kind: 'call', fn: number, args: [] }],
          source,
        },
        source,
      },
    ],
  });
  return id;
}

function lowerChildNode(
  ctx: ViewLoweringContext,
  raw: ts.Expression,
  rEnv: StaticEnv
): IR.ViewNode {
  const { host } = ctx;
  const ke = unwrap(raw),
    ex = ts.isCallExpression(ke) || ts.isIdentifier(ke) ? lowerInlineShape(ctx, ke, rEnv) : {};
  return (
    ex.svgNodes?.[0] ??
    ex.viewNode ?? {
      kind: 'text',
      value: readChildText(ctx, ke, rEnv),
      source: host.spanOf(ke),
    }
  );
}

function lowerView(ctx: ViewLoweringContext, raw: ts.Expression, rEnv: StaticEnv): IR.ViewNode {
  const { host } = ctx;
  const expr = unwrap(raw);
  if (ts.isIdentifier(expr)) {
    const s = host.symOf(expr);
    const v = s ? (rEnv.get(s) ?? host.evalStatic(expr, rEnv)) : undefined;
    if (v?.kind === 'expr') return lowerView(ctx, v.node, v.env ?? rEnv);
  }
  const member = ts.isCallExpression(expr) && calledMember(expr);
  if (ts.isCallExpression(expr) && member) {
    const method = member.name.text;
    if (isSvgExpression(ctx, member.expression, rEnv)) return lowerSvgTag(ctx, method, expr, rEnv);
    if (!isRendererExpression(ctx, member.expression, rEnv)) {
      const helper = lowerInlineShape(ctx, expr, rEnv).viewNode;
      return (
        helper ?? fail('producer/view', expr, 'This call is not bound to the renderer capability.')
      );
    }
    if (method === 'slot' && expr.arguments.length)
      rejectSource(DIAGNOSTIC_CODES.viewArguments, 'view', expr, `${method} takes no arguments.`);
    if (method === 'slot') {
      if (++ctx.state.slotCount > 1)
        rejectSource(
          DIAGNOSTIC_CODES.slotDuplicate,
          'slot-duplicate',
          expr,
          'Component allows at most one view.slot().'
        );
      return { kind: 'slot', source: host.spanOf(expr) };
    }
    if (method === 'decoration') {
      const value = expr.arguments.length === 1 && host.evalStatic(expr.arguments[0]!, rEnv);
      const target = value && value.kind === 'value' && ctx.comp.decorations?.get(value.value);
      if (!target)
        rejectSource(
          DIAGNOSTIC_CODES.ruleTarget,
          'rule',
          expr,
          'Expected an owned decoration target.'
        );
      return {
        kind: 'element',
        tag: 'span',
        decoration: target,
        children: [],
        source: host.spanOf(expr),
      };
    }
    if (method === 'nativeControl')
      rejectSource(
        DIAGNOSTIC_CODES.nativeRoot,
        'native-control',
        expr,
        'Declare the native Root Surface tag and return null TemplateChildren; renderer.nativeControl() is retired.'
      );
    if (method === 'child') return lowerChildView(ctx, expr, rEnv);
    if (method === 'el') return lowerElView(ctx, expr, rEnv);
  } else if (ts.isCallExpression(expr)) {
    const ex = lowerInlineShape(ctx, expr, rEnv),
      n = ex.svgNodes?.[0] ?? ex.viewNode;
    if (n) return n;
  }
  fail('producer/view', expr, `Unsupported view ${expr.getText()}.`);
}

export function lowerRenderRoot(ctx: ViewLoweringContext): {
  rootExpr: ts.Expression;
  rootView: IR.RootView;
} {
  const { host, renderFn, topRenderEnv } = ctx;
  const odd = (st: ts.Statement) =>
    fail('producer/view', st, 'The compiler cannot read this statement.');
  let rootExpr: ts.Expression | undefined;
  const renderBody = renderFn.body!;
  if (ts.isBlock(renderBody)) {
    for (const st of renderBody.statements) {
      if (ts.isVariableStatement(st) && st.declarationList.flags & ts.NodeFlags.Const) {
        host.bindConstants(st, topRenderEnv, (initExpr) =>
          evalRenderArg(ctx, initExpr, topRenderEnv)
        );
      } else if (ts.isReturnStatement(st) && st.expression) {
        rootExpr = st.expression;
        break;
      } else if (!plain(st)) odd(st);
    }
    if (!rootExpr) fail('producer/view', renderFn, 'Renderer missing return.');
  } else {
    rootExpr = renderBody;
  }
  const children = lowerViewChildren(ctx, rootExpr, topRenderEnv);
  const only = children.length === 1 ? children[0] : undefined;
  const rootView: IR.RootView = !children.length
    ? { kind: 'empty', source: host.spanOf(rootExpr) }
    : only && (only.kind === 'element' || only.kind === 'svg' || only.kind === 'slot')
      ? only
      : { kind: 'fragment', children, source: host.spanOf(rootExpr) };
  return { rootExpr, rootView };
}
