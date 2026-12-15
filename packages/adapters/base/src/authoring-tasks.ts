import type * as TS from 'typescript';

/**
 * Lower the async callbacks passed to `def.task` into owned generators.
 *
 * Native Promise reactions do not carry an owner identity. Core therefore
 * installs only the generator returned by `taskOperators.body`. Other async
 * functions in the module stay native and cannot acquire a task segment.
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

    function lowerBody(body: TS.ConciseBody, execution: TS.Identifier): TS.Block {
      const visit = (node: TS.Node): TS.VisitResult<TS.Node> => {
        // Nested helpers retain their own native calls and Promise reactions.
        if (ts.isFunctionLike(node)) return node;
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
          const operand = ts.visitNode(node.expression, visit, ts.isExpression);
          if (!operand)
            throw new Error(`${source.fileName}:${node.getStart(source)}: missing await operand`);
          return f.createYieldExpression(undefined, operator('suspend', [execution, operand]));
        }
        return ts.visitEachChild(node, visit, context);
      };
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

    function lowerCallback(node: TS.ArrowFunction | TS.FunctionExpression): TS.Expression {
      if (node.asteriskToken)
        throw new Error(
          `${source.fileName}:${node.getStart(source)}: async generators are unsupported in owned tasks`
        );
      if (ts.isArrowFunction(node)) checkArrowCaptures(node);
      const execution = f.createUniqueName('execution');
      const body = lowerBody(node.body, execution);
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
            throw new Error(
              `${source.fileName}:${callback.getStart(source)}: Adapter lowering requires an inline async task callback`
            );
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
