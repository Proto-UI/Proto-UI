/**
 * View tree, SVG geometry, child composition, and post-view validation lowering for prototypes.
 */
import ts from 'typescript';
import { isSvgTag, nativeControlIssue } from '../capabilities.ts';
import { DIAGNOSTIC_CODES } from '../diagnostic-catalog.ts';
import { unwrap } from '../frontend.ts';
import { isHtmlTag } from '../ir.ts';
import type * as IR from '../ir.ts';
import {
  calledMember,
  checkArguments,
  fail,
  literal,
  nodeOf,
  paramsOf,
  plain,
  readString,
  reads,
  rejectAnatomy,
  rejectSource,
  type CompBuilder,
  type ProducerHost,
  type StaticEnv,
  type StaticObj,
  type StaticVal,
} from './context.ts';

export function validateAnatomyClaims(
  host: ProducerHost,
  comp: CompBuilder,
  call: ts.CallExpression
): void {
  for (const cap of comp.capabilities) {
    if (cap.kind !== 'anatomy') continue;
    const capNode = comp.capNodes?.get(cap) ?? call;
    const famId = cap.meta?.family,
      roleName = cap.meta?.role;
    const fam = host.families.find((f) => f.id === famId);
    const roleSpec = fam?.roles.find((r) => r.name === roleName);
    if (!fam || !roleSpec)
      rejectAnatomy(
        DIAGNOSTIC_CODES.anatomyRole,
        capNode,
        'Anatomy usage requires a valid role claim.'
      );
    const missing = (what: string) =>
      rejectAnatomy(
        DIAGNOSTIC_CODES.anatomyContract,
        capNode,
        `Role ${roleSpec.name} requires exposed ${what}.`
      );
    for (const st of roleSpec.states) {
      const proj = comp.projections.find((p) => p.name === st.name);
      const beh = proj && comp.behaviors.find((b) => b.binding.id === proj.fn);
      if (!beh || beh.binding.type !== st.type) missing(`state ${st.name}: ${st.type}`);
    }
    for (const act of roleSpec.actions) {
      const expAct = comp.actions.find((a) => a.name === act.name);
      const beh = expAct && comp.behaviors.find((b) => b.binding.id === expAct.fn);
      if (
        !beh ||
        beh.params.length !== act.params.length ||
        beh.params.some((p, i) => p.type !== act.params[i])
      )
        missing(`action ${act.name}`);
    }
    if (roleSpec.focusSelf) {
      const foc = comp.capabilities.find((c) => c.kind === 'focus');
      if (foc?.meta?.command !== 'focusSelf') missing('method focusSelf');
    }
  }
}

export function lowerPrototypeView(
  host: ProducerHost,
  comp: CompBuilder,
  renderFn: ts.FunctionLikeDeclaration
): IR.RootView {
  const renderer = paramsOf(renderFn)[0]?.name;
  const renderSym = renderer && ts.isIdentifier(renderer) ? host.symOf(renderer) : undefined;
  const vRead = (n: string, e: ts.Expression, t: IR.ValueType, rEnv: StaticEnv) =>
    host.withEnv(new Map([...host.staticEnv, ...rEnv]), () => {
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

  /**
   * Reads an option as the expression it is written as in its entry, lowered at the call: a handle is named there, while
   * evalStatic folds a handle const to the call that made it. Only an entry written in the scope being lowered names its
   * handles: one a folded call wrote names that call's bindings, which comp.env may hold for another call. An entry the
   * renderer's own body wrote lowers there, wherever a helper forwards it.
   */
  const lo = (n: string, v: StaticVal, rEnv: StaticEnv, t?: IR.ValueType) => {
    if (v.kind === 'value') {
      const value = literal(v.value),
        type: IR.ValueType | undefined =
          t ??
          (value?.kind === 'numbers' ? host.internNumberList(host.spanOf(v.node)) : value?.kind);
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
    return vRead(n, e, t ?? host.exprType(e), at);
  };
  const odd = (st: ts.Statement) =>
    fail('producer/view', st, 'The compiler cannot read this statement.');
  const optRead = (
    o: StaticObj | undefined,
    k: string,
    t: IR.ValueType,
    rEnv: StaticEnv,
    n = k
  ) => {
    const v = host.opt(o, k);
    return host.absent(v) ? undefined : lo(n, v!, rEnv, t);
  };
  const optReads = (o: StaticObj | undefined, pre: string, rEnv: StaticEnv) =>
    host.entries(o).map(([name, v]) => ({
      name,
      fn: lo(pre + name, v, rEnv),
      source: host.spanOf(v.at!),
    }));

  const evalRenderArg = (arg: ts.Expression, callerEnv: StaticEnv): StaticVal => {
    const st = host.evalStatic(arg, callerEnv);
    return st?.kind !== 'expr'
      ? (st ?? { kind: 'expr', node: unwrap(arg), env: callerEnv })
      : { ...st, env: st.env ?? callerEnv };
  };
  let slotCount = 0;
  const childExprs = new Map<IR.ChildView, ts.Expression>();

  const isRenderer = (e: ts.Expression, rEnv: StaticEnv, seen = new Set<ts.Symbol>()): boolean => {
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
      isRenderer(value.node, value.env ?? rEnv, seen)
    );
  };

  // `view.svg` or a binding of that capability, never a same-named member of another object.
  const isSvg = (e: ts.Expression, rEnv: StaticEnv): boolean => {
    const expression = unwrap(e),
      value = ts.isIdentifier(expression) && rEnv.get(host.symOf(expression)!);
    return ts.isPropertyAccessExpression(expression)
      ? expression.name.text === 'svg' && isRenderer(expression.expression, rEnv)
      : !!value &&
          value.kind === 'expr' &&
          value.node !== expression &&
          isSvg(value.node, value.env ?? rEnv);
  };

  // Only SVG child positions accept recursively nested geometry lists.
  // Each item keeps the environment of the call that constructed it.
  const geometryItems = (value: StaticVal, env: StaticEnv): IR.Geometry[] => {
    if (value.kind === 'arr') return value.items.flatMap((item) => geometryItems(item, env));
    if (value.kind === 'expr') {
      const nodes = inlineShape(value.node, value.env ?? env, true).svgNodes;
      if (nodes) return nodes;
    }
    fail('producer/svg', nodeOf(value), 'Expected view.svg.*.');
  };

  const inlineShape = (
    expr: ts.Expression,
    rEnv: StaticEnv,
    nestedSvg = false
  ): { svgNodes?: IR.Geometry[]; viewNode?: IR.ViewNode } => {
    const u = unwrap(expr);
    if (nestedSvg && ts.isArrayLiteralExpression(u)) {
      const list = host.evalStatic(u, rEnv);
      if (list?.kind === 'arr') return { svgNodes: geometryItems(list, rEnv) };
      fail('producer/svg', u, 'The compiler cannot determine the SVG child list.');
    }
    if (ts.isIdentifier(u)) {
      const s = host.symOf(u);
      const v = s ? (rEnv.get(s) ?? host.evalStatic(u, rEnv)) : undefined;
      if (nestedSvg && v?.kind === 'arr') return { svgNodes: geometryItems(v, rEnv) };
      if (v?.kind === 'expr' && v.node !== u) return inlineShape(v.node, v.env ?? rEnv, nestedSvg);
    }
    if (ts.isCallExpression(u)) {
      const pa = calledMember(u);
      if (pa && isSvg(pa.expression, rEnv))
        return { svgNodes: [lowerSvgTag(pa.name.text, u, rEnv, nestedSvg)] };
      if (
        pa &&
        isRenderer(pa.expression, rEnv) &&
        /^(el|slot|child|nativeControl)$/.test(pa.name.text)
      )
        return { viewNode: lowerView(u, rEnv) };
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
          selector: vRead(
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
                ? geometryItems(result, rEnv)
                : result?.kind === 'expr' && result.node !== u
                  ? inlineShape(result.node, result.env ?? rEnv, nestedSvg).svgNodes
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
      if (nestedSvg && v && v.kind === 'arr') return { svgNodes: geometryItems(v, rEnv) };
      if (v && v.kind === 'expr' && v.node !== u)
        return inlineShape(v.node, v.env ?? rEnv, nestedSvg);
    }
    return {};
  };

  const lowerSvgTag = (
    rawTag: string,
    expr: ts.CallExpression,
    rEnv: StaticEnv,
    nested = false
  ): IR.Geometry => {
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
      attributes: optReads(host.opts(expr.arguments[0], rEnv), 'svg_', rEnv),
      children: childArg
        ? (inlineShape(childArg, rEnv, true).svgNodes ??
          fail('producer/svg', childArg, 'Expected view.svg.*.'))
        : [],
    };
  };

  const lowerChildView = (expr: ts.CallExpression, rEnv: StaticEnv): IR.ChildView => {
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
        optRead(opts, 'key', 'text', rEnv, 'child_key') ??
        fail('producer/child', expr, 'The compiler cannot read a key for this child.');
    host.checkOptions(opts, ['key', 'props'], 'child');
    const node: IR.ChildView = {
      kind: 'child',
      component: cid,
      key,
      props: optReads(host.obj(host.opt(opts, 'props')), 'cp_', rEnv),
      source: host.spanOf(expr),
    };
    childExprs.set(node, expr);
    return node;
  };

  const lowerElView = (expr: ts.CallExpression, rEnv: StaticEnv): IR.HtmlView => {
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
      !ka || host.absent(evalRenderArg(ka, rEnv))
        ? []
        : ts.isArrayLiteralExpression(ka)
          ? ka.elements
          : fail('producer/view', ka, 'The compiler cannot read these children.');
    const children: IR.ViewNode[] = kids.map((k) => {
      const ke = unwrap(k as ts.Expression),
        ex = ts.isCallExpression(ke) ? inlineShape(ke, rEnv) : {};
      return (
        ex.svgNodes?.[0] ??
        ex.viewNode ?? {
          kind: 'text',
          value: vRead('text', ke, 'text', rEnv),
          source: host.spanOf(ke),
        }
      );
    });
    return {
      kind: 'element',
      tag,
      children,
      source: host.spanOf(expr),
      style: optRead(opts, 'style', 'tokens', rEnv),
      disabled: optRead(opts, 'disabled', 'bool', rEnv),
      tabIndex: optRead(opts, 'tabIndex', 'number', rEnv),
    };
  };

  const lowerView = (raw: ts.Expression, rEnv: StaticEnv): IR.ViewNode => {
    const expr = unwrap(raw);
    if (ts.isIdentifier(expr)) {
      const s = host.symOf(expr);
      const v = s ? (rEnv.get(s) ?? host.evalStatic(expr, rEnv)) : undefined;
      if (v?.kind === 'expr') return lowerView(v.node, v.env ?? rEnv);
    }
    const member = ts.isCallExpression(expr) && calledMember(expr);
    if (ts.isCallExpression(expr) && member) {
      const method = member.name.text;
      if (isSvg(member.expression, rEnv)) return lowerSvgTag(method, expr, rEnv);
      if (!isRenderer(member.expression, rEnv)) {
        const helper = inlineShape(expr, rEnv).viewNode;
        return (
          helper ??
          fail('producer/view', expr, 'This call is not bound to the renderer capability.')
        );
      }
      if ((method === 'slot' || method === 'nativeControl') && expr.arguments.length)
        rejectSource(DIAGNOSTIC_CODES.viewArguments, 'view', expr, `${method} takes no arguments.`);
      if (method === 'slot') {
        if (++slotCount > 1)
          rejectSource(
            DIAGNOSTIC_CODES.slotDuplicate,
            'slot-duplicate',
            expr,
            'Component allows at most one view.slot().'
          );
        return { kind: 'slot', source: host.spanOf(expr) };
      }
      if (method === 'nativeControl') {
        return {
          kind: 'element',
          tag: 'native-control',
          children: [],
          source: host.spanOf(expr),
        };
      }
      if (method === 'child') return lowerChildView(expr, rEnv);
      if (method === 'el') return lowerElView(expr, rEnv);
    } else if (ts.isCallExpression(expr)) {
      const ex = inlineShape(expr, rEnv),
        n = ex.svgNodes?.[0] ?? ex.viewNode;
      if (n) return n;
    }
    fail('producer/view', expr, `Unsupported view ${expr.getText()}.`);
  };

  const topRenderEnv: StaticEnv = new Map(host.staticEnv);
  let rootExpr: ts.Expression | undefined;
  const renderBody = renderFn.body!;
  if (ts.isBlock(renderBody)) {
    for (const st of renderBody.statements) {
      if (ts.isVariableStatement(st) && st.declarationList.flags & ts.NodeFlags.Const) {
        host.bindConstants(st, topRenderEnv, (initExpr) => evalRenderArg(initExpr, topRenderEnv));
      } else if (ts.isReturnStatement(st) && st.expression) {
        rootExpr = st.expression;
        break;
      } else if (!plain(st)) odd(st);
    }
    if (!rootExpr) fail('producer/view', renderFn, 'Renderer missing return.');
  } else {
    rootExpr = renderBody;
  }
  const rootView =
    unwrap(rootExpr).kind === ts.SyntaxKind.NullKeyword
      ? ({
          kind: 'element',
          tag: 'div',
          children: [],
          source: host.spanOf(rootExpr),
        } satisfies IR.HtmlView)
      : (lowerView(rootExpr, topRenderEnv) as IR.RootView);
  const controlIssue = nativeControlIssue(comp.capabilities, rootView);
  if (controlIssue)
    rejectSource(DIAGNOSTIC_CODES.nativeRoot, 'native-control', rootExpr, controlIssue);
  if (comp.capabilities.some((c) => c.kind === 'trigger')) {
    let directTriggers = 0;
    const walkView = (n: IR.ViewNode) => {
      if (n.kind === 'child') {
        const target = host.components.find((c) => c.id === n.component);
        if (target?.capabilities.some((c) => c.kind === 'trigger') && ++directTriggers > 1) {
          rejectSource(
            DIAGNOSTIC_CODES.triggerBranch,
            'trigger-branch',
            childExprs.get(n) ?? rootExpr!,
            'Trigger cannot directly contain multiple trigger children.'
          );
        }
      } else if (n.kind === 'element') {
        n.children.forEach(walkView);
      }
    };
    walkView(rootView);
  }
  return rootView;
}
