import type * as TS from 'typescript';

/**
 * Lower the async callbacks passed to `def.task` into owned generators.
 *
 * Native Promise reactions do not carry an owner identity. Core therefore
 * installs only the generator returned by `taskOperators.body`. Other async
 * functions in the module stay native and cannot acquire a task segment.
 */
export function authoringTasks(ts: typeof TS): TS.TransformerFactory<TS.SourceFile> {
  return (context) => (source) => {
    const f = context.factory;
    const operators = f.createUniqueName('taskOperators');
    let used = false;

    const operator = (name: string, args: readonly TS.Expression[]) =>
      f.createCallExpression(f.createPropertyAccessExpression(operators, name), undefined, args);

    function hasAwait(node: TS.Node): boolean {
      let found = false;
      const visit = (child: TS.Node): TS.VisitResult<TS.Node> => {
        if (ts.isAwaitExpression(child) ||
            (ts.isForOfStatement(child) && child.awaitModifier) ||
            (ts.isVariableDeclarationList(child) &&
              (child.flags & ts.NodeFlags.AwaitUsing) === ts.NodeFlags.AwaitUsing)) {
          found = true;
          return child;
        }
        if (child !== node && ts.isFunctionLike(child)) return child;
        return ts.visitEachChild(child, visit, context);
      };
      visit(node);
      return found;
    }

    function lowerBody(body: TS.ConciseBody, execution: TS.Identifier): TS.Block {
      const visit = (node: TS.Node): TS.VisitResult<TS.Node> => {
        if (ts.isFunctionLike(node)) {
          if (hasAwait(node)) {
            throw new Error(`${source.fileName}:${node.getStart(source)}: nested async task helpers require their own Adapter lowering`);
          }
          return node;
        }
        if (ts.isForOfStatement(node) && node.awaitModifier) {
          throw new Error(`${source.fileName}:${node.getStart(source)}: for-await is unsupported in an owned task`);
        }
        if (ts.isVariableDeclarationList(node) &&
            (node.flags & ts.NodeFlags.AwaitUsing) === ts.NodeFlags.AwaitUsing) {
          throw new Error(`${source.fileName}:${node.getStart(source)}: await-using is unsupported in an owned task`);
        }
        if (ts.isAwaitExpression(node)) {
          const operand = ts.visitNode(node.expression, visit, ts.isExpression);
          if (!operand) throw new Error(`${source.fileName}:${node.getStart(source)}: missing await operand`);
          return f.createYieldExpression(undefined, operator('suspend', [execution, operand]));
        }
        return ts.visitEachChild(node, visit, context);
      };
      const visited = ts.isBlock(body)
        ? ts.visitNode(body, visit, ts.isBlock)
        : f.createBlock([f.createReturnStatement(ts.visitNode(body, visit, ts.isExpression))], true);
      if (!visited || !ts.isBlock(visited))
        throw new Error(`${source.fileName}: failed to lower the task body`);
      return visited;
    }

    function lowerCallback(node: TS.ArrowFunction | TS.FunctionExpression): TS.Expression {
      if (!node.modifiers?.some((modifier) => modifier.kind === ts.SyntaxKind.AsyncKeyword)) return node;
      if (node.asteriskToken) throw new Error(`${source.fileName}:${node.getStart(source)}: async generators are unsupported in owned tasks`);
      const execution = f.createUniqueName('execution');
      const body = lowerBody(node.body, execution);
      const generator = f.createFunctionExpression(
        undefined,
        f.createToken(ts.SyntaxKind.AsteriskToken),
        ts.isFunctionExpression(node) ? node.name : undefined,
        node.typeParameters,
        node.parameters,
        undefined,
        body,
      );
      used = true;
      return operator('body', [f.createArrowFunction(
        undefined,
        undefined,
        [f.createParameterDeclaration(undefined, undefined, execution)],
        undefined,
        undefined,
        generator,
      )]);
    }

    const visit = (node: TS.Node): TS.VisitResult<TS.Node> => {
      if (ts.isCallExpression(node)) {
        const expression = ts.visitNode(node.expression, visit, ts.isExpression);
        const argumentsList = node.arguments.map((argument) => ts.visitNode(argument, visit, ts.isExpression));
        const isTask = ts.isPropertyAccessExpression(expression) && expression.name.text === 'task';
        const last = argumentsList.at(-1);
        if (isTask && last && (ts.isArrowFunction(last) || ts.isFunctionExpression(last))) {
          argumentsList[argumentsList.length - 1] = lowerCallback(last);
        }
        return f.updateCallExpression(node, expression, node.typeArguments, argumentsList);
      }
      return ts.visitEachChild(node, visit, context);
    };

    const result = ts.visitNode(source, visit, ts.isSourceFile);
    if (!used || !result) return result;
    const importSpecifier = f.createImportSpecifier(false, f.createIdentifier('taskOperators'), operators);
    const importDeclaration = f.createImportDeclaration(
      undefined,
      f.createImportClause(false, undefined, f.createNamedImports([importSpecifier])),
      f.createStringLiteral('@proto.ui/core/internal'),
    );
    return f.updateSourceFile(result, [importDeclaration, ...result.statements]);
  };
}
