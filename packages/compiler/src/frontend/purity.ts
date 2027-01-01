/**
 * Static type-domain classification, operator sets, and pure-callable checking
 * for Proto 0.4 frontend lint rules.
 */
import ts from 'typescript';
import { hasMod, isAuthHandle, sourceBinding } from './ast-utils.ts';
import { AUTHORING_DECLARATIONS, isCanonicalTsPath, PRELUDE_PATH } from './types.ts';

const SK = ts.SyntaxKind;
const TF = ts.TypeFlags;

export type Domain =
  | 'boolean'
  | 'number'
  | 'string'
  | 'bigint'
  | 'symbol'
  | 'null'
  | 'undefined'
  | 'object'
  | 'unknown'
  | 'never';

const PRIMITIVE_FLAGS =
  TF.BooleanLike |
  TF.NumberLike |
  TF.StringLike |
  TF.BigIntLike |
  TF.ESSymbolLike |
  TF.Null |
  TF.Undefined |
  TF.Void |
  TF.Never;

export function typeDomains(
  type: ts.Type,
  checker: ts.TypeChecker,
  seen = new Set<ts.Type>()
): Set<Domain> {
  if (seen.has(type)) return new Set(['unknown']);
  seen.add(type);
  if (type.isUnion())
    return new Set(type.types.flatMap((part) => [...typeDomains(part, checker, new Set(seen))]));
  if (type.isIntersection()) {
    const parts = type.types.map((part) => typeDomains(part, checker, new Set(seen)));
    return (
      parts.find((part) => [...part].some((dom) => dom !== 'object' && dom !== 'unknown')) ??
      new Set(['object'])
    );
  }
  const flags = type.flags;
  if (flags & TF.TypeParameter) {
    const constraint = checker.getBaseConstraintOfType(type);
    return constraint ? typeDomains(constraint, checker, seen) : new Set(['unknown']);
  }
  return new Set([
    flags & TF.BooleanLike
      ? 'boolean'
      : flags & TF.NumberLike
        ? 'number'
        : flags & TF.StringLike
          ? 'string'
          : flags & TF.BigIntLike
            ? 'bigint'
            : flags & TF.ESSymbolLike
              ? 'symbol'
              : flags & TF.Null
                ? 'null'
                : flags & (TF.Undefined | TF.Void)
                  ? 'undefined'
                  : flags & TF.Never
                    ? 'never'
                    : flags & TF.Object
                      ? 'object'
                      : 'unknown',
  ]);
}

export const isOnly = (doms: Set<Domain>, wanted: Domain) => doms.size === 1 && doms.has(wanted);
export const isUnknown = (doms: Set<Domain>) => doms.has('unknown') || doms.has('never');

export const isStringType = (type: ts.Type, checker: ts.TypeChecker): boolean =>
  isOnly(typeDomains(type, checker), 'string') ||
  (type.symbol?.getName() === 'String' &&
    type.symbol.declarations?.some((d) =>
      isCanonicalTsPath(d.getSourceFile().fileName, PRELUDE_PATH)
    ) === true);

const hasPrimitive = (type: ts.Type, seen = new Set<ts.Type>()): boolean =>
  seen.has(type)
    ? false
    : (seen.add(type),
      Boolean(type.flags & PRIMITIVE_FLAGS) ||
        (type.isIntersection()
          ? type.types.some((p) => hasPrimitive(p, new Set(seen)))
          : type.isUnion()
            ? type.types.every((p) => hasPrimitive(p, new Set(seen)))
            : false));

export const isCompositeOperand = (
  type: ts.Type,
  checker: ts.TypeChecker,
  seen = new Set<ts.Type>()
): boolean =>
  seen.has(type)
    ? false
    : (seen.add(type),
      type.isUnion()
        ? type.types.some((p) => isCompositeOperand(p, checker, new Set(seen)))
        : type.isIntersection()
          ? !isAuthHandle(type, checker) &&
            !hasPrimitive(type) &&
            type.types.some((p) => isCompositeOperand(p, checker, new Set(seen)))
          : type.flags & TF.TypeParameter
            ? type.getConstraint()
              ? isCompositeOperand(type.getConstraint()!, checker, seen)
              : false
            : Boolean(type.flags & TF.Object) && !isAuthHandle(type, checker));

export const NUMERIC_OPS = new Set([
  SK.MinusToken,
  SK.AsteriskToken,
  SK.SlashToken,
  SK.PercentToken,
  SK.AsteriskAsteriskToken,
  SK.MinusEqualsToken,
  SK.AsteriskEqualsToken,
  SK.SlashEqualsToken,
  SK.PercentEqualsToken,
  SK.AsteriskAsteriskEqualsToken,
  SK.AmpersandToken,
  SK.BarToken,
  SK.CaretToken,
  SK.LessThanLessThanToken,
  SK.GreaterThanGreaterThanToken,
  SK.GreaterThanGreaterThanGreaterThanToken,
  SK.AmpersandEqualsToken,
  SK.BarEqualsToken,
  SK.CaretEqualsToken,
  SK.LessThanLessThanEqualsToken,
  SK.GreaterThanGreaterThanEqualsToken,
  SK.GreaterThanGreaterThanGreaterThanEqualsToken,
]);

export const COMPARE_OPS = new Set([
  SK.LessThanToken,
  SK.GreaterThanToken,
  SK.LessThanEqualsToken,
  SK.GreaterThanEqualsToken,
]);

export const EQUALITY_OPS = new Set([
  SK.EqualsEqualsToken,
  SK.ExclamationEqualsToken,
  SK.EqualsEqualsEqualsToken,
  SK.ExclamationEqualsEqualsToken,
]);

export const DEFINITE_TS_ERRORS = new Set([
  2300, 2305, 2322, 2345, 2349, 2351, 2353, 2393, 2416, 2430, 2451, 2554, 2555,
]);

export function checkPureCallable(
  checker: ts.TypeChecker,
  decl: ts.Node | undefined,
  site: ts.Node,
  isResp: boolean,
  report: (node: ts.Node, msg: string, chain: readonly string[], sites: readonly ts.Node[]) => void
): void {
  const visited = new Set<ts.Node>();
  const labelOf = (fn: ts.Node | undefined, fallback: ts.Node): string => {
    if (fn && ts.isFunctionLike(fn)) {
      const own = fn.name;
      if (own && (ts.isIdentifier(own) || ts.isStringLiteralLike(own))) return own.text;
      const parent = fn.parent;
      if (
        parent &&
        (ts.isVariableDeclaration(parent) || ts.isPropertyAssignment(parent)) &&
        parent.initializer === fn &&
        (ts.isIdentifier(parent.name) || ts.isStringLiteralLike(parent.name))
      ) {
        return parent.name.text;
      }
    }
    if (ts.isCallExpression(fallback)) return fallback.expression.getText();
    return fallback.getText().slice(0, 40);
  };
  const check = (
    fn: ts.Node | undefined,
    at: ts.Node,
    chain: readonly string[],
    sites: readonly ts.Node[]
  ) => {
    if (
      !fn ||
      !ts.isFunctionLike(fn) ||
      !('body' in fn) ||
      !fn.body ||
      fn.getSourceFile().isDeclarationFile
    ) {
      if (isResp) report(at, 'Input response may only call checked pure code.', chain, sites);
      return;
    }
    if (visited.has(fn)) return;
    visited.add(fn);
    const nextChain = [...chain, labelOf(fn, at)];
    const nextSites = [...sites, at];
    if (hasMod(fn, SK.AsyncKeyword))
      report(
        fn,
        isResp ? 'Input response must be synchronous.' : 'Derivation must be synchronous.',
        nextChain,
        nextSites
      );
    const walk = (node: ts.Node) => {
      if (ts.isFunctionLike(node)) return;
      if (ts.isAwaitExpression(node))
        report(
          node,
          isResp ? 'Input response cannot await.' : 'Pure derivation cannot await.',
          nextChain,
          nextSites
        );
      if (ts.isCallExpression(node)) {
        const callee = sourceBinding(checker, node.expression);
        if (callee && isCanonicalTsPath(callee.getSourceFile().fileName, AUTHORING_DECLARATIONS)) {
          const iface =
            ts.isMethodSignature(callee) && ts.isInterfaceDeclaration(callee.parent)
              ? callee.parent.name.text
              : '';
          const method = ts.isMethodSignature(callee) ? callee.name.getText() : '';
          const ok =
            ((iface === 'InputReadContext' || iface === 'ReadContext') && method === 'get') ||
            iface === 'DataOperations' ||
            iface === 'TextOperations' ||
            iface === 'DateOperations' ||
            iface === 'NumberOperations' ||
            iface === 'ListOperations' ||
            (ts.isFunctionDeclaration(callee) && /^(equals|tw)$/.test(callee.name?.text ?? ''));
          if (!ok)
            report(
              node,
              'Pure function cannot perform side effects.',
              [...nextChain, method || node.expression.getText()],
              nextSites
            );
        } else if (
          !callee &&
          ts.isPropertyAccessExpression(node.expression) &&
          /^(set|emit|start|cancel)$/.test(node.expression.name.text)
        )
          report(
            node,
            'Pure function cannot perform side effects.',
            [...nextChain, node.expression.name.text],
            nextSites
          );
        else check(callee, node, nextChain, nextSites);
      }
      ts.forEachChild(node, walk);
    };
    walk(fn.body);
  };
  check(decl, site, [], []);
}
