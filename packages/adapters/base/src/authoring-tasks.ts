import type * as TS from 'typescript';

/**
 * Lower the async callbacks passed to `def.task` into owned generators.
 *
 * Native Promise reactions do not carry an owner identity. Core therefore
 * installs only the generator returned by `taskOperators.body`. Other async
 * functions in the module stay native and cannot acquire a task segment.
 *
 * An async helper declared inside a task callback is lowered into a generator
 * composed with `yield*` when every reference to it is an owned `await` or
 * `return` call. Its awaits and `task.await` commands then share the callback's
 * scheduler segment instead of losing ownership across native Promise
 * reactions. Helpers with any other reference, and those whose parameters or
 * `try` blocks would settle at another time, stay native and keep their
 * original Promise semantics.
 */
export function authoringTasks(
  ts: typeof TS,
  program: TS.Program
): TS.TransformerFactory<TS.SourceFile> {
  const checker = program.getTypeChecker();
  // Compare the resolved declaration, including method aliases. A method called task on
  // any other receiver must keep its original async callback and Promise.
  const declarations = new Set<TS.Declaration>();
  for (const file of program.getSourceFiles()) {
    for (const item of file.statements) {
      if (
        !(ts.isImportDeclaration(item) || ts.isExportDeclaration(item)) ||
        !item.moduleSpecifier ||
        !ts.isStringLiteral(item.moduleSpecifier) ||
        item.moduleSpecifier.text !== '@proto.ui/core/authoring'
      )
        continue;
      const module = checker.getSymbolAtLocation(item.moduleSpecifier);
      if (!module) continue;
      const definition = checker
        .getExportsOfModule(module)
        .find((symbol) => symbol.name === 'Definition');
      if (!definition) continue;
      const type = checker.getDeclaredTypeOfSymbol(
        definition.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(definition) : definition
      );
      for (const declaration of type.getProperty('task')?.declarations ?? [])
        declarations.add(declaration);
    }
  }
  return (context) => (source) => {
    const f = context.factory;
    const operators = f.createUniqueName('taskOperators');
    let used = false;

    const operator = (name: string, args: readonly TS.Expression[]) =>
      f.createCallExpression(f.createPropertyAccessExpression(operators, name), undefined, args);

    type HelperNode = TS.FunctionDeclaration | TS.ArrowFunction | TS.FunctionExpression;

    const isWrapper = (node: TS.Node): boolean =>
      ts.isParenthesizedExpression(node) ||
      ts.isAsExpression(node) ||
      ts.isTypeAssertionExpression(node) ||
      ts.isSatisfiesExpression(node) ||
      ts.isNonNullExpression(node);

    function unwrapNode(expr: TS.Expression): TS.Expression {
      let current = expr;
      while (isWrapper(current)) current = (current as TS.ParenthesizedExpression).expression;
      return current;
    }

    function skipWrappers(node: TS.Node): TS.Node {
      let current = node;
      while (current.parent && isWrapper(current.parent)) current = current.parent;
      return current;
    }

    function canLower(node: HelperNode): boolean {
      const async = node.modifiers?.some((m) => m.kind === ts.SyntaxKind.AsyncKeyword);
      const asterisk = (node as { asteriskToken?: TS.Node }).asteriskToken;
      if (async !== true || asterisk !== undefined) return false;
      // The inner name of a function expression is a second reference to the helper.
      if (ts.isFunctionExpression(node) && node.name) return false;
      // An async function rejects when a default or a pattern throws. A generator throws at the call.
      return node.parameters.every(
        (parameter) => ts.isIdentifier(parameter.name) && !parameter.initializer
      );
    }

    function checkArrowCaptures(callback: TS.ArrowFunction) {
      // A generator owns its this/arguments/new.target. Do not silently move
      // lexical reads (including those inside nested arrows) across that boundary.
      function check(node: TS.Node): void {
        if (ts.isFunctionLike(node) && !ts.isArrowFunction(node)) return;
        if (
          node.kind === ts.SyntaxKind.ThisKeyword ||
          node.kind === ts.SyntaxKind.SuperKeyword ||
          (ts.isMetaProperty(node) && node.keywordToken === ts.SyntaxKind.NewKeyword) ||
          (ts.isIdentifier(node) &&
            node.text === 'arguments' &&
            !(ts.isPropertyAccessExpression(node.parent) && node.parent.name === node) &&
            !(ts.isPropertyAssignment(node.parent) && node.parent.name === node))
        ) {
          throw new Error(
            `${source.fileName}:${node.getStart(source)}: lexical ${node.getText(source)} requires Adapter task capture`
          );
        }
        ts.forEachChild(node, check);
      }
      check(callback);
    }

    interface HelperCandidate {
      readonly symbol: TS.Symbol;
      readonly node: HelperNode;
      readonly nameNode: TS.Node;
    }
    interface HelperReference {
      readonly owned: boolean;
      readonly enclosing: HelperCandidate | null | undefined;
      readonly inFunction: boolean;
    }

    function collectCandidates(body: TS.ConciseBody): Map<TS.Symbol, HelperCandidate> {
      const candidates = new Map<TS.Symbol, HelperCandidate>();
      const add = (node: HelperNode, nameNode: TS.Node) => {
        const symbol = checker.getSymbolAtLocation(nameNode);
        if (!symbol || candidates.has(symbol)) return;
        candidates.set(symbol, { symbol, node, nameNode });
      };
      const walk = (node: TS.Node): void => {
        if (ts.isFunctionDeclaration(node)) {
          if (canLower(node) && node.body) {
            add(node, node.name ?? node);
            walk(node.body);
          }
          return;
        }
        if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer) {
          const init = unwrapNode(node.initializer);
          if ((ts.isArrowFunction(init) || ts.isFunctionExpression(init)) && canLower(init)) {
            add(init, node.name);
            walk(init.body);
            return;
          }
        }
        if (ts.isFunctionLike(node)) return;
        ts.forEachChild(node, walk);
      };
      walk(body);
      return candidates;
    }

    function isOwnedCallReference(identifier: TS.Identifier): boolean {
      const callee = skipWrappers(identifier);
      const call = callee.parent;
      if (!call || !ts.isCallExpression(call) || call.expression !== callee) return false;
      const outer = skipWrappers(call);
      const parent = outer.parent;
      if (!parent) return false;
      if (ts.isAwaitExpression(parent) && parent.expression === outer) return true;
      if (!ts.isReturnStatement(parent) || parent.expression !== outer) return false;
      // A returned Promise settles after `catch` and `finally`. A `yield*` would settle inside them.
      for (let node = parent.parent; node && !ts.isFunctionLike(node); node = node.parent)
        if (ts.isTryStatement(node)) return false;
      return true;
    }

    function computeLowered(
      body: TS.ConciseBody,
      candidates: Map<TS.Symbol, HelperCandidate>,
      byNode: Map<TS.Node, HelperCandidate>
    ): Set<TS.Symbol> {
      const references = new Map<TS.Symbol, HelperReference[]>();
      const stack: (HelperCandidate | null)[] = [];
      const walk = (node: TS.Node): void => {
        // `extends save(h)` and `h<T>` are type nodes that hold an expression of the program.
        if (ts.isExpressionWithTypeArguments(node)) return walk(node.expression);
        if (
          ts.isTypeNode(node) ||
          ts.isInterfaceDeclaration(node) ||
          ts.isTypeAliasDeclaration(node)
        )
          return;
        if (ts.isFunctionLike(node)) {
          stack.push(byNode.get(node) ?? null);
          ts.forEachChild(node, walk);
          stack.pop();
          return;
        }
        if (ts.isIdentifier(node)) {
          // In `{ helper }` the location names the property, and the value is the helper.
          const symbol = ts.isShorthandPropertyAssignment(node.parent)
            ? checker.getShorthandAssignmentValueSymbol(node.parent)
            : checker.getSymbolAtLocation(node);
          const candidate = symbol ? candidates.get(symbol) : undefined;
          if (symbol && candidate && node !== candidate.nameNode) {
            const list = references.get(symbol) ?? [];
            list.push({
              owned: isOwnedCallReference(node),
              enclosing: stack.length > 0 ? stack[stack.length - 1] : undefined,
              inFunction: stack.length > 0,
            });
            references.set(symbol, list);
          }
        }
        ts.forEachChild(node, walk);
      };
      walk(body);

      const lowered = new Set<TS.Symbol>();
      for (const candidate of candidates.values()) {
        if ((references.get(candidate.symbol)?.length ?? 0) > 0) lowered.add(candidate.symbol);
      }
      let changed = true;
      while (changed) {
        changed = false;
        for (const symbol of [...lowered]) {
          const refs = references.get(symbol) ?? [];
          const keep = refs.every((ref) => {
            if (!ref.owned) return false;
            if (!ref.inFunction) return true;
            return ref.enclosing != null && lowered.has(ref.enclosing.symbol);
          });
          if (!keep) {
            lowered.delete(symbol);
            changed = true;
          }
        }
      }
      return lowered;
    }

    function lowerBody(
      body: TS.ConciseBody,
      execution: TS.Identifier,
      visit: (node: TS.Node) => TS.VisitResult<TS.Node>
    ): TS.Block {
      const visited = ts.isBlock(body)
        ? ts.visitNode(body, visit, ts.isBlock)
        : f.createBlock(
            [f.createReturnStatement(ts.visitNode(body, visit, ts.isExpression))],
            true
          );
      if (!visited || !ts.isBlock(visited))
        throw new Error(`${source.fileName}: failed to lower the task body`);
      return visited;
    }

    function lowerOwnedBody(body: TS.ConciseBody, execution: TS.Identifier): TS.Block {
      const candidates = collectCandidates(body);
      const byNode = new Map<TS.Node, HelperCandidate>();
      for (const candidate of candidates.values()) byNode.set(candidate.node, candidate);
      const lowered = computeLowered(body, candidates, byNode);

      const loweredHelperCall = (call: TS.CallExpression): boolean => {
        const callee = unwrapNode(call.expression);
        if (!ts.isIdentifier(callee)) return false;
        const symbol = checker.getSymbolAtLocation(callee);
        return symbol !== undefined && lowered.has(symbol);
      };

      let visit: (node: TS.Node) => TS.VisitResult<TS.Node> = (node) => node;

      const lowerHelperCall = (call: TS.CallExpression): TS.CallExpression => {
        const args = call.arguments.map((arg) => ts.visitNode(arg, visit, ts.isExpression) ?? arg);
        return f.updateCallExpression(call, call.expression, call.typeArguments, args);
      };

      const lowerHelperNode = (node: HelperNode): TS.Node => {
        const helperBody = lowerBody(node.body!, execution, visit);
        if (ts.isFunctionDeclaration(node)) {
          return f.updateFunctionDeclaration(
            node,
            undefined,
            f.createToken(ts.SyntaxKind.AsteriskToken),
            node.name,
            node.typeParameters,
            node.parameters,
            undefined,
            helperBody
          );
        }
        if (ts.isFunctionExpression(node)) {
          return f.updateFunctionExpression(
            node,
            undefined,
            f.createToken(ts.SyntaxKind.AsteriskToken),
            node.name,
            node.typeParameters,
            node.parameters,
            undefined,
            helperBody
          );
        }
        if (ts.isArrowFunction(node)) checkArrowCaptures(node);
        return f.createFunctionExpression(
          undefined,
          f.createToken(ts.SyntaxKind.AsteriskToken),
          undefined,
          node.typeParameters,
          node.parameters,
          undefined,
          helperBody
        );
      };

      visit = (node: TS.Node): TS.VisitResult<TS.Node> => {
        if (ts.isFunctionLike(node)) {
          const candidate = byNode.get(node);
          if (candidate && lowered.has(candidate.symbol)) return lowerHelperNode(candidate.node);
          // Nested helpers outside the owned set retain their native calls and Promise reactions.
          return node;
        }
        if (ts.isForOfStatement(node) && node.awaitModifier) {
          throw new Error(
            `${source.fileName}:${node.getStart(source)}: for-await is unsupported in an owned task`
          );
        }
        if (
          ts.isVariableDeclarationList(node) &&
          (node.flags & ts.NodeFlags.AwaitUsing) === ts.NodeFlags.AwaitUsing
        ) {
          throw new Error(
            `${source.fileName}:${node.getStart(source)}: await-using is unsupported in an owned task`
          );
        }
        if (ts.isAwaitExpression(node)) {
          const inner = unwrapNode(node.expression);
          if (ts.isCallExpression(inner) && loweredHelperCall(inner)) {
            const delegated = f.createYieldExpression(
              f.createToken(ts.SyntaxKind.AsteriskToken),
              operator('delegate', [lowerHelperCall(inner)])
            );
            return f.createYieldExpression(undefined, operator('suspend', [execution, delegated]));
          }
          const operand = ts.visitNode(node.expression, visit, ts.isExpression);
          if (!operand)
            throw new Error(`${source.fileName}:${node.getStart(source)}: missing await operand`);
          return f.createYieldExpression(undefined, operator('suspend', [execution, operand]));
        }
        if (ts.isReturnStatement(node) && node.expression) {
          const inner = unwrapNode(node.expression);
          if (ts.isCallExpression(inner) && loweredHelperCall(inner)) {
            const call = lowerHelperCall(inner);
            return f.createReturnStatement(
              f.createYieldExpression(f.createToken(ts.SyntaxKind.AsteriskToken), call)
            );
          }
        }
        return ts.visitEachChild(node, visit, context);
      };

      return lowerBody(body, execution, visit);
    }

    function lowerCallback(node: TS.ArrowFunction | TS.FunctionExpression): TS.Expression {
      if (node.asteriskToken)
        throw new Error(
          `${source.fileName}:${node.getStart(source)}: async generators are unsupported in owned tasks`
        );
      if (ts.isArrowFunction(node)) checkArrowCaptures(node);
      const execution = f.createUniqueName('execution');
      const body = lowerOwnedBody(node.body, execution);
      const generator = f.createFunctionExpression(
        undefined,
        f.createToken(ts.SyntaxKind.AsteriskToken),
        ts.isFunctionExpression(node) ? node.name : undefined,
        node.typeParameters,
        node.parameters,
        undefined,
        body
      );
      used = true;
      return operator('body', [
        f.createArrowFunction(
          undefined,
          undefined,
          [f.createParameterDeclaration(undefined, undefined, execution)],
          undefined,
          undefined,
          generator
        ),
      ]);
    }

    const visit = (node: TS.Node): TS.VisitResult<TS.Node> => {
      if (ts.isCallExpression(node) && node.arguments.length === 3) {
        const target = checker.getResolvedSignature(node)?.declaration;
        if (target && declarations.has(target)) {
          let callback = node.arguments[2]!;
          while (
            ts.isParenthesizedExpression(callback) ||
            ts.isAsExpression(callback) ||
            ts.isSatisfiesExpression(callback) ||
            ts.isNonNullExpression(callback) ||
            ts.isTypeAssertionExpression(callback)
          )
            callback = callback.expression;
          if (
            !(ts.isArrowFunction(callback) || ts.isFunctionExpression(callback)) ||
            !callback.modifiers?.some((modifier) => modifier.kind === ts.SyntaxKind.AsyncKeyword)
          ) {
            // Non-inline async callbacks execute through Core's native async task scheduler.
            return ts.visitEachChild(node, visit, context);
          }
          return f.updateCallExpression(node, node.expression, node.typeArguments, [
            node.arguments[0]!,
            node.arguments[1]!,
            lowerCallback(callback),
          ]);
        }
      }
      return ts.visitEachChild(node, visit, context);
    };

    const result = ts.visitNode(source, visit, ts.isSourceFile);
    if (!used || !result) return result;
    const importSpecifier = f.createImportSpecifier(
      false,
      f.createIdentifier('taskOperators'),
      operators
    );
    const importDeclaration = f.createImportDeclaration(
      undefined,
      f.createImportClause(false, undefined, f.createNamedImports([importSpecifier])),
      f.createStringLiteral('@proto.ui/core/internal')
    );
    return f.updateSourceFile(result, [importDeclaration, ...result.statements]);
  };
}
