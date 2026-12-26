/**
 * Write-target extraction, composite mutation detection, and persistent-capture
 * analysis across synchronous execution segments.
 */
import ts from 'typescript';
import {
  enclosingFunction,
  getAuthoringName,
  hasMod,
  isWrapperNode,
  sourceBinding,
  targetSymbol,
  unwrap,
  unwrapParent,
} from './ast-utils.ts';
import { isTrustedRuntimeImplementationSource } from './types.ts';

const SK = ts.SyntaxKind;

function isDestructuringLhs(expr: ts.Expression): boolean {
  for (let cur: ts.Node = expr; cur.parent; ) {
    const parent = cur.parent;
    if (isWrapperNode(parent) || ts.isArrayLiteralExpression(parent)) cur = parent;
    else if (
      (ts.isPropertyAssignment(parent) && parent.initializer === cur) ||
      ((ts.isSpreadAssignment(parent) || ts.isSpreadElement(parent)) && parent.expression === cur)
    )
      cur = parent.parent;
    else
      return (
        (ts.isBinaryExpression(parent) &&
          parent.operatorToken.kind === SK.EqualsToken &&
          parent.left === cur) ||
        ((ts.isForInStatement(parent) || ts.isForOfStatement(parent)) && parent.initializer === cur)
      );
  }
  return false;
}

function collectWriteTargets(expr: ts.Expression, into: ts.Expression[]): void {
  const inner = unwrap(expr);
  if (ts.isObjectLiteralExpression(inner)) {
    for (const prop of inner.properties) {
      if (ts.isPropertyAssignment(prop))
        collectWriteTargets(
          ts.isBinaryExpression(prop.initializer) &&
            prop.initializer.operatorToken.kind === SK.EqualsToken
            ? prop.initializer.left
            : prop.initializer,
          into
        );
      else if (ts.isShorthandPropertyAssignment(prop)) into.push(prop.name);
      else if (ts.isSpreadAssignment(prop)) collectWriteTargets(prop.expression, into);
    }
  } else if (ts.isArrayLiteralExpression(inner)) {
    for (const elem of inner.elements)
      if (!ts.isOmittedExpression(elem))
        collectWriteTargets(
          ts.isSpreadElement(elem)
            ? elem.expression
            : ts.isBinaryExpression(elem) && elem.operatorToken.kind === SK.EqualsToken
              ? elem.left
              : elem,
          into
        );
  } else into.push(inner);
}

export function writtenTargets(node: ts.Node): ts.Expression[] {
  let root: ts.Expression | undefined;
  if (
    ts.isBinaryExpression(node) &&
    node.operatorToken.kind >= SK.FirstAssignment &&
    node.operatorToken.kind <= SK.LastAssignment
  ) {
    const parent = node.parent;
    if (
      node.operatorToken.kind === SK.EqualsToken &&
      ((ts.isPropertyAssignment(parent) &&
        parent.initializer === node &&
        ts.isObjectLiteralExpression(parent.parent) &&
        isDestructuringLhs(parent.parent)) ||
        (ts.isArrayLiteralExpression(parent) && isDestructuringLhs(parent)))
    )
      return [];
    root = node.left;
  } else if (
    (ts.isPrefixUnaryExpression(node) || ts.isPostfixUnaryExpression(node)) &&
    (node.operator === SK.PlusPlusToken || node.operator === SK.MinusMinusToken)
  )
    root = node.operand;
  else if (
    (ts.isForInStatement(node) || ts.isForOfStatement(node)) &&
    !ts.isVariableDeclarationList(node.initializer)
  )
    root = node.initializer;
  if (!root) return [];
  const targets: ts.Expression[] = [];
  collectWriteTargets(root, targets);
  return targets;
}

export function mutatedMember(node: ts.Node): ts.Expression | undefined {
  if (ts.isDeleteExpression(node)) {
    const inner = unwrap(node.expression);
    return ts.isPropertyAccessExpression(inner) || ts.isElementAccessExpression(inner)
      ? inner
      : undefined;
  }
  return writtenTargets(node).find(
    (target) => ts.isPropertyAccessExpression(target) || ts.isElementAccessExpression(target)
  );
}

const NON_VALUE_PARENTS = new Set([
  SK.FunctionDeclaration,
  SK.FunctionExpression,
  SK.ClassDeclaration,
  SK.VariableDeclaration,
  SK.Parameter,
  SK.BindingElement,
  SK.MethodDeclaration,
  SK.PropertyAssignment,
  SK.PropertyAccessExpression,
  SK.ImportSpecifier,
  SK.ImportClause,
  SK.NamespaceImport,
]);

const isNonValueId = (id: ts.Identifier) => {
  const parent = id.parent;
  return Boolean(
    parent &&
    (('name' in parent && parent.name === id && NON_VALUE_PARENTS.has(parent.kind)) ||
      ts.isExportSpecifier(parent) ||
      ((ts.isBindingElement(parent) || ts.isImportSpecifier(parent)) &&
        parent.propertyName === id) ||
      ((ts.isLabeledStatement(parent) ||
        ts.isBreakStatement(parent) ||
        ts.isContinueStatement(parent)) &&
        parent.label === id))
  );
};

const collectBindSyms = (checker: ts.TypeChecker, name: ts.BindingName, out: Set<ts.Symbol>) => {
  if (ts.isIdentifier(name)) {
    const sym = checker.getSymbolAtLocation(name);
    if (sym) out.add(sym);
  } else
    for (const elem of name.elements)
      if (!ts.isOmittedExpression(elem)) collectBindSyms(checker, elem.name, out);
};

function sameSegmentFunctions(
  checker: ts.TypeChecker,
  scope: ts.Node
): ReadonlySet<ts.Node | undefined> {
  interface Candidate {
    fn: ts.FunctionLikeDeclaration;
    site?: ts.CallExpression;
    callers: Set<ts.Node | undefined>;
    escaped: boolean;
  }
  const candidates = new Map<ts.Node, Candidate>(),
    bySymbol = new Map<ts.Symbol, Candidate>(),
    aliases: ts.VariableDeclaration[] = [];
  const skipType = (node: ts.Node) =>
    ts.isTypeNode(node) || ts.isTypeAliasDeclaration(node) || ts.isInterfaceDeclaration(node);
  const register = (
    fn: ts.FunctionLikeDeclaration,
    syms: (ts.Symbol | undefined)[],
    site?: ts.CallExpression
  ) => {
    const cand: Candidate = {
      fn,
      site,
      callers: new Set(site ? [enclosingFunction(site)] : []),
      escaped: false,
    };
    candidates.set(fn, cand);
    for (const sym of syms) if (sym) bySymbol.set(sym, cand);
  };
  const scan = (node: ts.Node) => {
    if (skipType(node)) return;
    if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.initializer &&
      ts.isVariableDeclarationList(node.parent) &&
      node.parent.flags & ts.NodeFlags.Const &&
      !(ts.isVariableStatement(node.parent.parent) && hasMod(node.parent.parent, SK.ExportKeyword))
    )
      aliases.push(node);
    if (
      node !== scope &&
      (ts.isFunctionDeclaration(node) ||
        ts.isFunctionExpression(node) ||
        ts.isArrowFunction(node)) &&
      !node.asteriskToken &&
      !hasMod(node, SK.AsyncKeyword)
    ) {
      const ownSym =
        (ts.isFunctionDeclaration(node) || ts.isFunctionExpression(node)) && node.name
          ? checker.getSymbolAtLocation(node.name)
          : undefined;
      if (ts.isFunctionDeclaration(node)) {
        if (!hasMod(node, SK.ExportKeyword) && ownSym) register(node, [ownSym]);
      } else {
        const wrapped = unwrapParent(node),
          parent = wrapped.parent;
        if (parent && ts.isCallExpression(parent) && parent.expression === wrapped)
          register(node, [ownSym], parent);
        else if (
          parent &&
          ts.isVariableDeclaration(parent) &&
          parent.initializer === wrapped &&
          ts.isIdentifier(parent.name) &&
          ts.isVariableDeclarationList(parent.parent) &&
          ts.isVariableStatement(parent.parent.parent) &&
          !hasMod(parent.parent.parent, SK.ExportKeyword)
        ) {
          const holderSym = checker.getSymbolAtLocation(parent.name);
          if (holderSym) register(node, [holderSym, ownSym]);
        }
      }
    }
    ts.forEachChild(node, scan);
  };
  scan(scope);
  if (bySymbol.size > 0) {
    const aliasInits = new Set<ts.Identifier>();
    for (let added = true; added; ) {
      added = false;
      for (const decl of aliases) {
        const aliasSym = checker.getSymbolAtLocation(decl.name),
          init = unwrap(decl.initializer!);
        if (!aliasSym || bySymbol.has(aliasSym) || !ts.isIdentifier(init)) continue;
        const cand = bySymbol.get(targetSymbol(checker, init)!);
        if (cand) {
          bySymbol.set(aliasSym, cand);
          aliasInits.add(init);
          cand.callers.add(enclosingFunction(decl));
          added = true;
        }
      }
    }
    const inspect = (node: ts.Node) => {
      if (skipType(node)) return;
      if (ts.isExportSpecifier(node) && !node.isTypeOnly && !node.parent.parent.isTypeOnly) {
        const exported = node.propertyName ?? node.name,
          cand = ts.isIdentifier(exported)
            ? bySymbol.get(targetSymbol(checker, exported)!)
            : undefined;
        if (cand) cand.escaped = true;
      } else if (ts.isIdentifier(node) && !isNonValueId(node) && !aliasInits.has(node)) {
        const cand = bySymbol.get(targetSymbol(checker, node)!);
        if (cand) {
          const wrapped = unwrapParent(node);
          if (
            wrapped.parent &&
            ts.isCallExpression(wrapped.parent) &&
            wrapped.parent.expression === wrapped
          )
            cand.callers.add(enclosingFunction(wrapped.parent));
          else cand.escaped = true;
        }
      }
      ts.forEachChild(node, inspect);
    };
    inspect(scope);
  }
  const same = new Set<ts.Node | undefined>([ts.isSourceFile(scope) ? undefined : scope]);
  for (const cand of candidates.values()) if (!cand.escaped) same.add(cand.fn);
  for (let changed = true; changed; ) {
    changed = false;
    for (const cand of candidates.values()) {
      if (
        same.has(cand.fn) &&
        (!same.has(enclosingFunction(cand.fn)) ||
          (cand.site && !same.has(enclosingFunction(cand.site))) ||
          [...cand.callers].some((c) => !same.has(c)))
      ) {
        same.delete(cand.fn);
        changed = true;
      }
    }
  }
  return same;
}

interface Capture {
  write: ts.Node;
  target: ts.Identifier;
  order: number;
}

function indexCapturedWrites(checker: ts.TypeChecker, scope: ts.Node) {
  const same = sameSegmentFunctions(checker, scope);
  const writes = new Map<ts.Symbol, Capture>();
  const walk = (node: ts.Node) => {
    for (const target of writtenTargets(node)) {
      if (!ts.isIdentifier(target) || same.has(enclosingFunction(node))) continue;
      const symbol = targetSymbol(checker, target);
      if (symbol && !writes.has(symbol))
        writes.set(symbol, { write: node, target, order: writes.size });
    }
    ts.forEachChild(node, walk);
  };
  walk(scope);
  return writes;
}

/** Index each scope once per checker. A destructuring list reports its first write in
 * traversal order, even when its bindings were declared in a different order. */
export function createCaptureLookup(checker: ts.TypeChecker) {
  const scopes = new WeakMap<ts.Node, Map<ts.Symbol, Capture>>();
  return (list: ts.VariableDeclarationList, scope: ts.Node) => {
    const symbols = new Set<ts.Symbol>();
    list.declarations.forEach((decl) => collectBindSyms(checker, decl.name, symbols));
    if (symbols.size === 0) return undefined;
    let writes = scopes.get(scope);
    if (!writes) {
      writes = indexCapturedWrites(checker, scope);
      scopes.set(scope, writes);
    }
    let first: Capture | undefined;
    for (const symbol of symbols) {
      const capture = writes.get(symbol);
      if (capture && (!first || capture.order < first.order)) first = capture;
    }
    return first;
  };
}

function describeClosure(fn?: ts.Node): string {
  if (!fn) return 'module initialization';
  const parent = fn.parent,
    kinds: Record<string, string> = {
      action: 'action',
      task: 'task',
      derive: 'derivation',
      provide: 'Context provider',
    };
  if (
    ts.isCallExpression(parent) &&
    parent.arguments.includes(fn as ts.Expression) &&
    ts.isPropertyAccessExpression(parent.expression) &&
    kinds[parent.expression.name.text]
  ) {
    const label = kinds[parent.expression.name.text]!;
    return parent.arguments[0] && ts.isStringLiteralLike(parent.arguments[0])
      ? `${label} "${parent.arguments[0].text}"`
      : label;
  }
  const fnName = (node: ts.Node) => {
    const own = (node as ts.FunctionLikeDeclaration).name;
    if (own && (ts.isIdentifier(own) || ts.isStringLiteralLike(own))) return own.text;
    const holder = node.parent;
    return (ts.isVariableDeclaration(holder) || ts.isPropertyAssignment(holder)) &&
      holder.initializer === node &&
      (ts.isIdentifier(holder.name) || ts.isStringLiteralLike(holder.name))
      ? holder.name.text
      : undefined;
  };
  if (
    ts.isReturnStatement(parent) &&
    enclosingFunction(parent) &&
    fnName(enclosingFunction(parent)!) === 'setup'
  )
    return 'the view';
  const name = fnName(fn);
  return name === 'setup'
    ? 'setup'
    : name
      ? `function "${name}"`
      : `the closure on line ${fn.getSourceFile().getLineAndCharacterOfPosition(fn.getStart()).line + 1}`;
}

export function persistentCaptureMessage(
  checker: ts.TypeChecker,
  capture: { write: ts.Node; target: ts.Identifier }
): string {
  const migration = 'Declare it with def.state.define and write it through run.set or task.set.';
  const sym = targetSymbol(checker, capture.target),
    decl = sym?.valueDeclaration;
  if (!sym || !decl) return `This binding outlives the writing invocation. ${migration}`;
  const owner = enclosingFunction(decl),
    writer = enclosingFunction(capture.write),
    declName = (decl as ts.VariableDeclaration).name,
    readers: (ts.Node | undefined)[] = [];
  const isAssignLhs = (ref: ts.Identifier) => {
    let cur: ts.Node = ts.isShorthandPropertyAssignment(ref.parent) ? ref.parent : ref;
    for (;;) {
      const parent = cur.parent;
      if (
        isWrapperNode(parent) ||
        ts.isObjectLiteralExpression(parent) ||
        ts.isArrayLiteralExpression(parent) ||
        (ts.isPropertyAssignment(parent) && parent.initializer === cur)
      )
        cur = parent;
      else
        return (
          ts.isBinaryExpression(parent) &&
          parent.operatorToken.kind === SK.EqualsToken &&
          parent.left === cur
        );
    }
  };
  const scan = (node: ts.Node) => {
    if (
      ts.isIdentifier(node) &&
      node !== declName &&
      !isAssignLhs(node) &&
      targetSymbol(checker, node) === sym
    )
      readers.push(enclosingFunction(node));
    ts.forEachChild(node, scan);
  };
  scan(decl.getSourceFile());
  const otherReader = readers.find((reader) => reader !== writer && reader !== owner);
  const readPart =
    otherReader !== undefined
      ? ` and read by ${describeClosure(otherReader)}`
      : readers.includes(writer)
        ? ' and read by its next invocation'
        : '';
  return `${owner ? 'Setup binding' : 'Module binding'} "${capture.target.text}" is written by ${describeClosure(writer)}${readPart}, so it outlives one synchronous segment. ${migration}`;
}

export function collectSetupFunctions(
  program: ts.Program,
  authExports: ReadonlyMap<ts.Symbol, string>
): ReadonlySet<ts.Node> {
  const checker = program.getTypeChecker(),
    setups = new Set<ts.Node>();
  const visit = (node: ts.Node) => {
    if (
      ts.isCallExpression(node) &&
      node.arguments.length >= 1 &&
      /^(definePrototype|defineAsHook)$/.test(
        getAuthoringName(checker, authExports, node.expression) ?? ''
      )
    ) {
      const fn = sourceBinding(checker, node.arguments[0]!, 'setup');
      if (fn && ts.isFunctionLike(fn)) setups.add(fn);
    }
    ts.forEachChild(node, visit);
  };
  for (const file of program.getSourceFiles())
    if (!file.isDeclarationFile && !isTrustedRuntimeImplementationSource(file.fileName))
      visit(file);
  return setups;
}
