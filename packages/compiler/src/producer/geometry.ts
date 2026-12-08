import ts from 'typescript';
import type { Geometry, SvgView, ValueType } from '../targets/component-ir.ts';
import { requiredGeometry, svgAttribute, svgTag } from '../targets/svg.ts';
import {
  argumentsIn,
  capabilityParameter,
  checkedFunction,
  declarationOnly,
  isConstDeclaration,
  memberAccess,
  memberValue,
  objectMembers,
  operand,
  sourceFunction,
  type SourceFunction,
} from './component-syntax.ts';
import type { Allocation } from './modules.ts';
import type { SourceContext } from './source.ts';

type Resolve = (node: ts.Expression) => ts.Expression | undefined;

/** Inline only reached shape builders. Arguments remain source expressions so pure reads keep their render phase. */
export function geometryProducer(
  source: SourceContext,
  isRenderer: (node: ts.Expression) => boolean,
  read: (
    node: ts.Expression,
    name: string,
    path: string,
    resolve: Resolve,
    type?: ValueType
  ) => string,
  localOrigin: Resolve
) {
  type Scope = Allocation['scope'];
  const bound = new Map<ts.Symbol, { node: ts.Expression; scope?: Scope }>();
  const active = new Set<SourceFunction>();
  let captureScope: Scope | undefined;
  const frames: Set<ts.Expression>[] = [];

  // A call or write in an unused argument still executes in the authored program.
  function track(node: ts.Node, pending: Set<ts.Expression>): void {
    if (ts.isFunctionLike(node) || ts.isTypeNode(node)) return;
    if (
      ts.isCallExpression(node) ||
      ts.isNewExpression(node) ||
      ts.isDeleteExpression(node) ||
      ts.isPostfixUnaryExpression(node) ||
      (ts.isPrefixUnaryExpression(node) &&
        [ts.SyntaxKind.PlusPlusToken, ts.SyntaxKind.MinusMinusToken].includes(node.operator)) ||
      (ts.isBinaryExpression(node) &&
        node.operatorToken.kind >= ts.SyntaxKind.FirstAssignment &&
        node.operatorToken.kind <= ts.SyntaxKind.LastAssignment) ||
      (ts.isPropertyAccessExpression(node) &&
        source.checker
          .getSymbolAtLocation(node.name)
          ?.declarations?.some(ts.isGetAccessorDeclaration))
    )
      pending.add(node);
    ts.forEachChild(node, (child) => track(child, pending));
  }
  function consumed(node: ts.Expression): void {
    for (const pending of frames) pending.delete(node);
  }
  const path: (string | number)[] = [];

  function resolve(
    input: ts.Expression,
    seen = new Set<ts.Expression>(),
    bindFunction?: (scope: Scope) => void
  ): ts.Expression {
    const node = operand(input);
    if (
      input !== node &&
      !source.checker.isTypeAssignableTo(
        source.checker.getTypeAtLocation(node),
        source.checker.getTypeAtLocation(input)
      )
    ) {
      return source.invalid(
        input,
        'PUI_GEOMETRY_ASSERTION',
        'A type assertion cannot narrow a geometry input without a value proof.'
      );
    }
    if (seen.has(node))
      return source.missing(
        node,
        'geometry-binding',
        'A shape binding must have a finite immutable origin.'
      );
    seen.add(node);
    const captured = captureScope
      ? source.modules.captured(node, captureScope, bindFunction)
      : source.captured?.(node, bindFunction);
    const binding = ts.isIdentifier(node) && bound.get(source.symbol(node));
    if (binding && binding.scope) bindFunction?.(binding.scope);
    const next =
      captured ?? (binding ? binding.node : ts.isIdentifier(node) ? localOrigin(node) : undefined);
    if (next && operand(next) !== node) return resolve(next, seen, bindFunction);
    const follow = (next: ts.Expression) => resolve(next, seen, bindFunction);
    const access = memberAccess(node);
    if (access) {
      const obj = resolve(access.object, seen);
      if (ts.isObjectLiteralExpression(obj)) {
        const field = objectMembers(source, obj, 'geometry-record').get(access.key);
        if (!field)
          return source.invalid(
            node,
            'PUI_GEOMETRY_MEMBER',
            `Missing shape record member ${access.key}.`
          );
        return follow(memberValue(source, field, 'geometry-record'));
      }
      if (ts.isArrayLiteralExpression(obj) && /^\d+$/.test(access.key)) {
        const flatten = (
          arr: ts.ArrayLiteralExpression,
          visited: Set<ts.Expression>
        ): ts.Expression[] | null => {
          const items: ts.Expression[] = [];
          for (const el of arr.elements) {
            if (ts.isSpreadElement(el)) {
              const target = resolve(el.expression, new Set(visited));
              if (!ts.isArrayLiteralExpression(target) || visited.has(target)) return null;
              visited.add(target);
              const nested = flatten(target, visited);
              if (!nested) return null;
              items.push(...nested);
            } else {
              items.push(el);
            }
          }
          return items;
        };
        const items = flatten(obj, new Set(seen));
        const item = items?.[Number(access.key)];
        if (item) return follow(item);
      }
    }
    if (!access && ts.isElementAccessExpression(node)) {
      const key = resolve(node.argumentExpression, new Set(seen));
      if (ts.isStringLiteralLike(key) || ts.isNumericLiteral(key)) {
        const record = resolve(node.expression, seen);
        if (ts.isObjectLiteralExpression(record)) {
          const field = objectMembers(source, record, 'geometry-record').get(key.text);
          if (!field)
            return source.invalid(
              node,
              'PUI_GEOMETRY_MEMBER',
              `Missing shape record member ${key.text}.`
            );
          return follow(memberValue(source, field, 'geometry-record'));
        }
      }
    }
    if (ts.isIdentifier(node)) {
      const decl = source.symbol(node).valueDeclaration;
      if (
        decl &&
        isConstDeclaration(decl) &&
        decl.initializer &&
        ts.isSourceFile(decl.parent.parent.parent)
      )
        return follow(decl.initializer);
    }
    return node;
  }
  function argument(expression: ts.Expression) {
    let scope = captureScope;
    const node = resolve(expression, undefined, (captured) => {
      scope = captured;
    });
    return { node, scope };
  }
  const substitution: Resolve = (node) => {
    const resolved = resolve(node);
    consumed(resolved);
    return resolved !== operand(node) ? resolved : undefined;
  };
  function scalar(node: ts.Expression, name: string, type?: ValueType) {
    return read(resolve(node), name, JSON.stringify(path), substitution, type);
  }
  function isGeometryType(type: ts.Type): boolean {
    if (
      type
        .getSymbol()
        ?.declarations?.some(
          (d) => ts.isInterfaceDeclaration(d) && source.intrinsic(d.name, 'SvgNode')
        )
    )
      return true;
    if (source.checker.isArrayType(type) || source.checker.isTupleType(type)) {
      return source.checker.getTypeArguments(type as ts.TypeReference).every(isGeometryType);
    }
    return false;
  }
  function invoke(call: ts.CallExpression, callee: ReturnType<typeof argument>): Geometry[] {
    const fn = checkedFunction(source, callee.node, 'geometry-builder');
    if (active.has(fn))
      return source.invalid(
        call,
        'PUI_GEOMETRY_CYCLE',
        'Shape builders require a finite call graph.'
      );
    argumentsIn(source, call, fn.parameters.length, fn.parameters.length, 'geometry-builder');
    active.add(fn);
    path.push(source.span(call).file, call.pos);
    const saved = new Map(bound);
    const previousScope = captureScope;
    const args = call.arguments.map(argument);
    captureScope = callee.scope;
    fn.parameters.forEach((param, i) =>
      bound.set(source.symbol(capabilityParameter(source, param, 'geometry-parameter')), args[i]!)
    );
    const pending = new Set<ts.Expression>();
    for (const arg of call.arguments) track(arg, pending);
    frames.push(pending);
    function returned(expression: ts.Expression): Geometry[] {
      const result = children(expression);
      const first = pending.values().next().value;
      if (first)
        return source.missing(
          first,
          'geometry-evaluation',
          'This evaluated geometry argument or local has no proved pure use.'
        );
      return result;
    }
    try {
      if (!ts.isBlock(fn.body!)) return returned(fn.body! as ts.Expression);
      for (const statement of (fn.body as ts.Block).statements) {
        if (declarationOnly(statement)) continue;
        if (ts.isReturnStatement(statement) && statement.expression)
          return returned(statement.expression);
        if (
          ts.isVariableStatement(statement) &&
          statement.declarationList.flags & ts.NodeFlags.Const
        ) {
          for (const decl of statement.declarationList.declarations) {
            if (!ts.isIdentifier(decl.name) || !decl.initializer)
              return source.missing(
                decl,
                'geometry-local',
                'A geometry local needs an immutable value.'
              );
            track(decl.initializer, pending);
            bound.set(source.symbol(decl.name), argument(decl.initializer));
          }
          continue;
        }
        return source.missing(
          statement,
          'geometry-builder',
          'A shape builder requires pure, statically resolved geometry.'
        );
      }
      return source.missing(fn, 'geometry-return', 'The shape builder must return its geometry.');
    } finally {
      frames.pop();
      captureScope = previousScope;
      bound.clear();
      for (const [symbol, expr] of saved) bound.set(symbol, expr);
      path.splice(-2);
      active.delete(fn);
    }
  }
  function children(input: ts.Expression): Geometry[] {
    const node = resolve(input);
    if (ts.isArrayLiteralExpression(node))
      return node.elements.flatMap((item) =>
        children(ts.isSpreadElement(item) ? item.expression : item)
      );
    const result = shapes(node);
    if (!result)
      return source.invalid(
        node,
        'PUI_SVG_CHILD',
        'SVG children must be vector geometry from this renderer.'
      );
    return result;
  }
  function shapes(input: ts.Expression): Geometry[] | undefined {
    const node = resolve(input);
    if (!ts.isCallExpression(node)) return undefined;
    consumed(node);
    const method = memberAccess(node.expression);
    if (method && source.method(node, 'SvgFactories', method.key)) {
      const receiver = memberAccess(resolve(method.object));
      if (receiver?.key !== 'svg' || !isRenderer(resolve(receiver.object)))
        return source.invalid(
          node,
          'PUI_SVG_ORIGIN',
          'SVG factories must come from the current renderer.'
        );
      const tag = method.key === 'root' ? 'svg' : method.key;
      if (!svgTag(tag)) return source.invalid(node, 'PUI_SVG_TAG', `Unknown SVG tag ${tag}.`);
      argumentsIn(source, node, tag === 'g' ? 0 : 1, tag === 'g' || tag === 'svg' ? 2 : 1, 'svg');
      const attrs = node.arguments[0]
        ? objectMembers(source, resolve(node.arguments[0]), 'svg-attributes')
        : new Map();
      const attributes: SvgView['attributes'][number][] = [];
      for (const [name, field] of attrs) {
        const expression = resolve(memberValue(source, field, 'svg-attribute'));
        const checked = source.checker.getTypeAtLocation(expression);
        const isStringLiteralUnion =
          checked.isUnion() &&
          checked.types.length > 0 &&
          checked.types.every((t) => t.isStringLiteral() && !(t.flags & ts.TypeFlags.EnumLike));
        const type =
          checked.flags & ts.TypeFlags.NumberLike
            ? 'number'
            : checked.flags & ts.TypeFlags.StringLike || isStringLiteralUnion
              ? 'text'
              : source.data.type(expression);
        if (!svgAttribute(tag, name, type))
          return source.invalid(
            field,
            'PUI_SVG_ATTRIBUTE',
            `Invalid ${tag} attribute ${name} of type ${type}.`
          );
        attributes.push({ name, fn: scalar(expression, name, type), source: source.span(field) });
      }
      if (requiredGeometry(tag).some((name) => !attrs.has(name)))
        return source.invalid(node, 'PUI_SVG_ATTRIBUTE', `Missing required ${tag} geometry.`);
      const nested = node.arguments[1] ? children(node.arguments[1]) : [];
      if (nested.some((child) => child.kind === 'svg' && child.tag === 'svg'))
        return source.invalid(
          node,
          'PUI_SVG_CHILD',
          'An SVG shape cannot contain another viewport.'
        );
      return [{ kind: 'svg', tag, attributes, children: nested, source: source.span(node) }];
    }
    if (!isGeometryType(source.checker.getTypeAtLocation(node))) return undefined;
    const callable = argument(node.expression);
    const callee = callable.node;
    if (ts.isElementAccessExpression(callee)) {
      const record = resolve(callee.expression);
      if (!ts.isObjectLiteralExpression(record))
        return source.invalid(
          callee,
          'PUI_GEOMETRY_REGISTRY',
          'A dynamic shape lookup requires a constant record of builders.'
        );
      const key = resolve(callee.argumentExpression);
      const domain = source.checker.getTypeAtLocation(key);
      const keys = domain.isUnion() ? domain.types : [domain];
      const members = objectMembers(source, record, 'geometry-registry');
      const cases = keys.map((type) => {
        if (!type.isStringLiteral() || !members.has(type.value))
          return source.invalid(
            key,
            'PUI_GEOMETRY_KEY',
            'Every possible shape key must select an own entry of a finite constant registry.'
          );
        path.push(type.value);
        const field = members.get(type.value)!;
        const branch = invoke(node, argument(memberValue(source, field, 'geometry-builder')));
        path.pop();
        return { key: type.value, children: branch };
      });
      return [
        {
          kind: 'geometry-choice',
          selector: scalar(key, 'shapeKey', 'text'),
          cases,
          source: source.span(callee),
        },
      ];
    }
    if (!sourceFunction(source, callee))
      return source.missing(
        callee,
        'geometry-builder',
        'The geometry call needs a constant source builder.'
      );
    return invoke(node, callable);
  }
  return { shapes, isGeometryType };
}
