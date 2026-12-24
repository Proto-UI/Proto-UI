/**
 * Shared TypeScript AST, symbol, location, and authoring-binding helpers
 * used across the Proto 0.4 frontend and IR producer.
 */
import ts from 'typescript';
import {
  AUTHORING_DECLARATIONS,
  isCanonicalTsPath,
  isTrustedRuntimeImplementationSource,
  type ProtoSourceLocation,
} from './types.ts';

export const isWrapperNode = (node: ts.Node): boolean =>
  ts.isParenthesizedExpression(node) ||
  ts.isAsExpression(node) ||
  ts.isTypeAssertionExpression(node) ||
  ts.isSatisfiesExpression(node) ||
  ts.isNonNullExpression(node);

export const unwrapParent = (node: ts.Node): ts.Node => {
  while (node.parent && isWrapperNode(node.parent)) node = node.parent;
  return node;
};

export const unwrap = (expr: ts.Expression): ts.Expression => {
  while (isWrapperNode(expr)) expr = (expr as ts.ParenthesizedExpression).expression;
  return expr;
};

export const unalias = (checker: ts.TypeChecker, sym?: ts.Symbol) =>
  !sym ? undefined : sym.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(sym) : sym;

export const hasMod = (node: ts.Node, kind: ts.SyntaxKind) =>
  ts.canHaveModifiers(node) && (ts.getModifiers(node)?.some((mod) => mod.kind === kind) ?? false);

export const enclosingFunction = (node: ts.Node): ts.Node | undefined => {
  for (let cur = node.parent; cur; cur = cur.parent) if (ts.isFunctionLike(cur)) return cur;
  return undefined;
};

export const targetSymbol = (checker: ts.TypeChecker, id: ts.Identifier) =>
  unalias(
    checker,
    ts.isShorthandPropertyAssignment(id.parent)
      ? checker.getShorthandAssignmentValueSymbol(id.parent)
      : checker.getSymbolAtLocation(id)
  );

const isRuntimeHandleType = (type: ts.Type, checker: ts.TypeChecker): boolean => {
  const symbol = type.aliasSymbol ?? type.getSymbol();
  return (
    /(?:Handle|Handles)(?:<|$)/.test(checker.typeToString(type)) &&
    symbol?.declarations?.some((decl) =>
      isTrustedRuntimeImplementationSource(decl.getSourceFile().fileName)
    ) === true
  );
};

export const isAuthHandle = (type: ts.Type, checker: ts.TypeChecker) => {
  const parts = type.isUnion()
    ? type.types.filter(
        (part) => !(part.flags & (ts.TypeFlags.Null | ts.TypeFlags.Undefined | ts.TypeFlags.Void))
      )
    : [type];
  if (parts.length > 0 && parts.every((part) => isRuntimeHandleType(part, checker))) return true;
  return parts.some((part) =>
    checker
      .getPropertiesOfType(part)
      .some(
        (prop) =>
          String(prop.escapedName).startsWith('__@kind@') &&
          prop.declarations?.some(
            (decl) =>
              isCanonicalTsPath(decl.getSourceFile().fileName, AUTHORING_DECLARATIONS) ||
              isTrustedRuntimeImplementationSource(decl.getSourceFile().fileName)
          ) === true
      )
  );
};

export const locationOf = (
  file: ts.SourceFile,
  start: number,
  length: number
): ProtoSourceLocation => {
  const pos = file.getLineAndCharacterOfPosition(Math.min(start, file.text.length));
  return { file: file.fileName, line: pos.line + 1, column: pos.character + 1, length };
};

export const nodeLoc = (node: ts.Node) =>
  locationOf(node.getSourceFile(), node.getStart(), node.getWidth());

export const nodeAt = (file: ts.SourceFile, start: number): ts.Node => {
  let best: ts.Node = file;
  const find = (n: ts.Node) => {
    if (n.pos <= start && n.end > start) {
      best = n;
      n.forEachChild(find);
    }
  };
  find(file);
  return best;
};

export const accessAt = (
  node: ts.Node
): ts.PropertyAccessExpression | ts.ElementAccessExpression | undefined => {
  for (let cur: ts.Node | undefined = node; cur && !ts.isSourceFile(cur); cur = cur.parent) {
    if (ts.isPropertyAccessExpression(cur) || ts.isElementAccessExpression(cur)) return cur;
    if (ts.isStatement(cur)) return undefined;
  }
  return undefined;
};

export function staticPropertyName(name: ts.PropertyName): string | undefined {
  if (ts.isIdentifier(name) || ts.isStringLiteralLike(name) || ts.isNumericLiteral(name))
    return name.text;
  if (ts.isComputedPropertyName(name)) {
    const inner = unwrap(name.expression);
    if (ts.isStringLiteralLike(inner) || ts.isNumericLiteral(inner)) return inner.text;
  }
  return undefined;
}

export function getAuthoringExports(program: ts.Program): Map<ts.Symbol, string> {
  const map = new Map<ts.Symbol, string>(),
    checker = program.getTypeChecker();
  const authFile = program.getSourceFile(AUTHORING_DECLARATIONS),
    authMod = authFile && checker.getSymbolAtLocation(authFile);
  if (authMod)
    for (const sym of checker.getExportsOfModule(authMod)) {
      const target = unalias(checker, sym);
      if (target) map.set(target, sym.name);
    }
  return map;
}

// The source gate runs before setup. Follow immutable bindings, including the value of a
// shorthand property and the implementation behind an overload. Never execute a factory.
export function sourceBinding(
  checker: ts.TypeChecker,
  expression: ts.Expression,
  key?: string
): ts.Node | undefined {
  const active = new Set<ts.Node>();
  function declaration(sym?: ts.Symbol): ts.Node | undefined {
    if (!sym) return undefined;
    const d =
      sym.declarations?.find((n) => ts.isFunctionDeclaration(n) && n.body) ?? sym.valueDeclaration;
    if (!d || active.has(d)) return undefined;
    active.add(d);
    try {
      if (ts.isExportAssignment(d)) return d.isExportEquals ? undefined : read(d.expression);
      if (ts.isVariableDeclaration(d) && d.initializer)
        return d.parent.flags & ts.NodeFlags.Const ? read(d.initializer) : undefined;
      if (
        ts.isBindingElement(d) &&
        ts.isObjectBindingPattern(d.parent) &&
        !d.initializer &&
        !d.dotDotDotToken
      ) {
        const owner = d.parent.parent,
          name = d.propertyName ?? (ts.isIdentifier(d.name) ? d.name : undefined);
        const field = name && staticPropertyName(name);
        if (
          ts.isVariableDeclaration(owner) &&
          owner.initializer &&
          owner.parent.flags & ts.NodeFlags.Const &&
          field !== undefined
        )
          return member(owner.initializer, field) ?? undefined;
      }
      return d;
    } finally {
      active.delete(d);
    }
  }
  // null proves a spread lacks the key. An unknown spread can override every previous entry.
  function member(receiver: ts.Expression, name: string): ts.Node | null | undefined {
    const base = read(receiver);
    if (base && ts.isObjectLiteralExpression(base)) {
      if (active.has(base)) return undefined;
      active.add(base);
      try {
        for (let i = base.properties.length - 1; i >= 0; i--) {
          const prop = base.properties[i]!;
          if (ts.isSpreadAssignment(prop)) {
            const value = member(prop.expression, name);
            if (value !== null) return value;
            continue;
          }
          const label = staticPropertyName(prop.name);
          if (label === undefined) return undefined;
          if (label !== name) continue;
          if (ts.isMethodDeclaration(prop)) return prop;
          if (ts.isPropertyAssignment(prop)) return read(prop.initializer);
          return ts.isShorthandPropertyAssignment(prop) ? read(prop.name) : undefined;
        }
        return null;
      } finally {
        active.delete(base);
      }
    }
    if (base && ts.isSourceFile(base)) {
      const mod = checker.getSymbolAtLocation(base);
      return (
        mod &&
        declaration(
          unalias(
            checker,
            checker.getExportsOfModule(mod).find((s) => s.name === name)
          )
        )
      );
    }
    // The authoring prelude declares operations without executable bodies. Only those
    // declarations may classify an operation through a receiver's checked interface.
    const decl = checker.getPropertyOfType(
      checker.getTypeAtLocation(receiver),
      name
    )?.valueDeclaration;
    return isCanonicalTsPath(decl?.getSourceFile().fileName ?? '', AUTHORING_DECLARATIONS)
      ? decl
      : undefined;
  }
  function read(expr: ts.Expression): ts.Node | undefined {
    const inner = unwrap(expr);
    if (ts.isIdentifier(inner)) return declaration(targetSymbol(checker, inner));
    if (ts.isPropertyAccessExpression(inner))
      return member(inner.expression, inner.name.text) ?? undefined;
    if (ts.isElementAccessExpression(inner)) {
      const index = unwrap(inner.argumentExpression);
      return ts.isStringLiteralLike(index)
        ? (member(inner.expression, index.text) ?? undefined)
        : undefined;
    }
    return inner;
  }
  return key === undefined ? read(expression) : (member(expression, key) ?? undefined);
}

export function getAuthoringName(
  checker: ts.TypeChecker,
  authExports: ReadonlyMap<ts.Symbol, string>,
  expr: ts.Expression
): string | undefined {
  const d = sourceBinding(checker, expr);
  if (!d || !(ts.isFunctionDeclaration(d) || ts.isVariableDeclaration(d)) || !d.name)
    return undefined;
  const symbol = checker.getSymbolAtLocation(d.name);
  if (isCanonicalTsPath(d.getSourceFile().fileName, AUTHORING_DECLARATIONS))
    return symbol && authExports.get(symbol);
  const name = ts.isIdentifier(d.name) ? d.name.text : undefined;
  if (
    !isTrustedRuntimeImplementationSource(d.getSourceFile().fileName) ||
    name === undefined ||
    ![...authExports.values()].includes(name)
  )
    return undefined;
  return name;
}
