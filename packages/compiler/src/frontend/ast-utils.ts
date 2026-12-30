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

// In `({ value = fallback } = input)`, only `value` names the shorthand binding.
export const shorthandOf = (node: ts.Node) => {
  const parent = node.parent;
  return parent && ts.isShorthandPropertyAssignment(parent) && parent.name === node
    ? parent
    : undefined;
};

const lexicalSymbol = (checker: ts.TypeChecker, node: ts.Node) => {
  const shorthand = shorthandOf(node);
  return shorthand
    ? checker.getShorthandAssignmentValueSymbol(shorthand)
    : checker.getSymbolAtLocation(node);
};

export const targetSymbol = (checker: ts.TypeChecker, node: ts.Node) =>
  unalias(checker, lexicalSymbol(checker, node));

const isRuntimeHandleType = (type: ts.Type, checker: ts.TypeChecker): boolean => {
  const symbol = type.aliasSymbol ?? type.getSymbol();
  return (
    /(?:Handle|Handles)(?:<|$)/.test(checker.typeToString(type)) &&
    symbol?.declarations?.some((decl) =>
      isTrustedRuntimeImplementationSource(decl.getSourceFile())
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
              isTrustedRuntimeImplementationSource(decl.getSourceFile())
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

const SETUP_AUTHORING_NAMES = new Set(['definePrototype', 'defineAsHook']);
const CALLBACK_METHOD_NAMES = new Set(['derive', 'provide', 'on', 'onGlobal']);

function buildAuthoringIndex(checker: ts.TypeChecker, module: ts.Symbol | undefined) {
  const bySymbol = new Map<ts.Symbol, string>();
  if (module)
    for (const sym of checker.getExportsOfModule(module)) {
      const target = unalias(checker, sym);
      if (target) bySymbol.set(target, sym.name);
    }
  // Several aliases can resolve to the same symbol. Only its final name is visible.
  const names = new Set(bySymbol.values());
  const lookup = Object.freeze({
    get: (symbol: ts.Symbol) => bySymbol.get(symbol),
    nameOf: (expr: ts.Expression) => authoringName(checker, bySymbol, expr, names),
    nameOfSetup: (expr: ts.Expression) =>
      authoringName(checker, bySymbol, expr, SETUP_AUTHORING_NAMES, (e) =>
        setupBinding(checker, e)
      ),
  });
  return {
    module,
    bySymbol,
    lookup,
    bindings: new WeakMap<ts.Expression, ts.Node | null>(),
    keyedBindings: new WeakMap<ts.Expression, Map<string, ts.Node | null>>(),
    setupBindings: new WeakMap<ts.Expression, ts.Node | null>(),
    callbackBindings: new WeakMap<ts.Expression, ts.Node | null>(),
  };
}

const authoringIndexes = new WeakMap<ts.TypeChecker, ReturnType<typeof buildAuthoringIndex>>();

function authoringIndex(program: ts.Program) {
  const checker = program.getTypeChecker();
  const file = program.getSourceFile(AUTHORING_DECLARATIONS);
  const module = file && checker.getSymbolAtLocation(file);
  const cached = authoringIndexes.get(checker);
  if (cached && cached.module === module) return cached;
  const index = buildAuthoringIndex(checker, module);
  authoringIndexes.set(checker, index);
  return index;
}

/** Setup discovery and production share the same checker-bound queries. */
export function getAuthoringLookup(program: ts.Program) {
  return authoringIndex(program).lookup;
}

export function getAuthoringExports(program: ts.Program): Map<ts.Symbol, string> {
  return new Map(authoringIndex(program).bySymbol);
}

// The source gate runs before setup. Follow immutable bindings, including the value of a
// shorthand property and the implementation behind an overload. Never execute a factory.
export function sourceBinding(
  checker: ts.TypeChecker,
  expression: ts.Expression,
  key?: string
): ts.Node | undefined {
  // Programs can share parsed expressions while resolving imports differently. Keep only
  // finished root reads on this checker. Nested reads depend on the active path. Each
  // top-level call starts with an empty active set, and keyed entries live under their key.
  const index = authoringIndexes.get(checker);
  if (key === undefined) {
    const bindings = index?.bindings,
      cached = bindings?.get(expression);
    if (cached !== undefined) return cached ?? undefined;
    const result = resolveSourceBinding(checker, expression, undefined);
    bindings?.set(expression, result ?? null);
    return result;
  }
  const entry = index?.keyedBindings.get(expression),
    hit = entry?.get(key);
  if (hit !== undefined) return hit ?? undefined;
  const result = resolveSourceBinding(checker, expression, key);
  if (entry) entry.set(key, result ?? null);
  else if (index) index.keyedBindings.set(expression, new Map([[key, result ?? null]]));
  return result;
}

function setupBinding(checker: ts.TypeChecker, expression: ts.Expression): ts.Node | undefined {
  const index = authoringIndexes.get(checker);
  const cached = index?.setupBindings.get(expression);
  if (cached !== undefined) return cached ?? undefined;
  const result = resolveSourceBinding(checker, expression, undefined, (name, _receiver, base) => {
    // Setup discovery only accepts definePrototype/defineAsHook. A receiver type can
    // resolve an authoring operation, but for setup calls the declaration must come
    // from an imported namespace/reexport. Skip the checker type fallback for ordinary
    // member calls such as `value.map(...)` or `def.derive(...)`.
    if (SETUP_AUTHORING_NAMES.has(name)) return true;
    return base === undefined && ts.isIdentifier(unwrap(_receiver));
  });
  index?.setupBindings.set(expression, result ?? null);
  return result;
}

/**
 * Resolve a call target when the caller only inspects authoring callback methods.
 * Keeping the receiver type fallback to those method names avoids checking every
 * ordinary method call in authored sources.
 */
export function callbackBinding(
  checker: ts.TypeChecker,
  expression: ts.Expression
): ts.Node | undefined {
  const index = authoringIndexes.get(checker);
  const cached = index?.callbackBindings.get(expression);
  if (cached !== undefined) return cached ?? undefined;
  const result = resolveSourceBinding(checker, expression, undefined, (name) =>
    CALLBACK_METHOD_NAMES.has(name)
  );
  index?.callbackBindings.set(expression, result ?? null);
  return result;
}

function resolveSourceBinding(
  checker: ts.TypeChecker,
  expression: ts.Expression,
  key: string | undefined,
  fallback?: (name: string, receiver: ts.Expression, base: ts.Node | undefined) => boolean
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
    if (fallback && !fallback(name, receiver, base)) return undefined;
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
  return authoringName(checker, authExports, expr);
}

function authoringName(
  checker: ts.TypeChecker,
  authExports: ReadonlyMap<ts.Symbol, string>,
  expr: ts.Expression,
  names?: ReadonlySet<string>,
  resolve: (expr: ts.Expression) => ts.Node | undefined = (e) => sourceBinding(checker, e)
): string | undefined {
  const d = resolve(expr);
  if (!d || !(ts.isFunctionDeclaration(d) || ts.isVariableDeclaration(d)) || !d.name)
    return undefined;
  const file = d.getSourceFile();
  if (isCanonicalTsPath(file.fileName, AUTHORING_DECLARATIONS)) {
    const symbol = checker.getSymbolAtLocation(d.name);
    return symbol && authExports.get(symbol);
  }
  if (!ts.isIdentifier(d.name) || !isTrustedRuntimeImplementationSource(file)) return undefined;
  const name = d.name.text;
  if (names) return names.has(name) ? name : undefined;
  for (const candidate of authExports.values()) if (candidate === name) return name;
  return undefined;
}
