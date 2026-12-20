// C51: AST-based generated-code mutation testing suite.
//
// Parses generated TypeScript/TSX target modules via TypeScript's real parser (`ts.createSourceFile`),
// applies structured `ts.transform` AST mutations across all seven required C51 semantic domains
// plus explicit equivalent mutants, prints back via `ts.createPrinter`, and verifies them using
// the independent differential/trace oracle (never production self-checks!).
//
// Explicitly classifies and reports every mutant as:
//   - killed: non-equivalent mutant caught by independent trace/differential oracle
//   - equivalent: semantics-preserving AST mutant verified to produce zero trace diffs
//   - survived: non-equivalent mutant missed by oracle (asserted === 0)
//   - unrun: target/mutant explicitly skipped with documented reason (e.g., native SDK absent in PR lane)
import ts from 'typescript';

const f = ts.factory;
const printer = ts.createPrinter({ newLine: ts.NewLineKind.LineFeed });

function transformTsCode(code, target, visitorFactory) {
  const isTsx = target === 'react';
  const sf = ts.createSourceFile(
    `mutant.${isTsx ? 'tsx' : 'ts'}`,
    code,
    ts.ScriptTarget.ES2022,
    true,
    isTsx ? ts.ScriptKind.TSX : ts.ScriptKind.TS
  );
  const state = { applied: 0 };
  const transformer = (context) => (rootNode) => {
    const visit = visitorFactory(context, state, rootNode);
    return ts.visitNode(rootNode, visit);
  };
  const result = ts.transform(sf, [transformer]);
  const printed = printer.printFile(result.transformed[0]);
  result.dispose();
  return { code: printed, applied: state.applied };
}

function isFunctionBoundary(node) {
  return (
    ts.isArrowFunction(node) ||
    ts.isFunctionExpression(node) ||
    ts.isFunctionDeclaration(node) ||
    ts.isMethodDeclaration(node)
  );
}

function containsCallTo(node, fnName, { stopAtFunctions = false } = {}) {
  let found = false;
  const walk = (n) => {
    if (found) return;
    if (stopAtFunctions && n !== node && isFunctionBoundary(n)) return;
    if (ts.isCallExpression(n)) {
      if (ts.isIdentifier(n.expression) && n.expression.text === fnName) {
        found = true;
        return;
      }
      if (ts.isPropertyAccessExpression(n.expression) && n.expression.name.text === fnName) {
        found = true;
        return;
      }
    }
    ts.forEachChild(n, walk);
  };
  walk(node);
  return found;
}

function findCallTo(node, fnName, { stopAtFunctions = false } = {}) {
  let found = null;
  const walk = (n) => {
    if (found) return;
    if (stopAtFunctions && n !== node && isFunctionBoundary(n)) return;
    if (ts.isCallExpression(n)) {
      if (ts.isIdentifier(n.expression) && n.expression.text === fnName) {
        found = n;
        return;
      }
    }
    ts.forEachChild(n, walk);
  };
  walk(node);
  return found;
}

function getPropertyNameText(name) {
  if (ts.isIdentifier(name) || ts.isStringLiteral(name) || ts.isNumericLiteral(name)) {
    return name.text;
  }
  return null;
}

/**
 * 1. Commit order (`commit-order`):
 * Finds the generated commit block that publishes state writes before calling `sendSignals(...)`
 * in its return statement, and hoists `sendSignals(...)` BEFORE the state publication statements
 * so external signal listeners observe pre-commit state.
 */
export function mutateCommitOrder(code, target) {
  return transformTsCode(code, target, (context, state) => {
    const isCommitStart = (stmt) => {
      if (ts.isVariableStatement(stmt)) {
        return stmt.declarationList.declarations.some(
          (decl) => ts.isIdentifier(decl.name) && /^previous(_\d+|\d*)$/.test(decl.name.text)
        );
      }
      return false;
    };
    const visit = (node) => {
      if (state.applied === 0 && ts.isBlock(node) && node.statements.length >= 2) {
        const last = node.statements[node.statements.length - 1];
        if (
          ts.isReturnStatement(last) &&
          last.expression &&
          containsCallTo(last.expression, 'sendSignals', { stopAtFunctions: true })
        ) {
          const sendCall = findCallTo(last.expression, 'sendSignals', { stopAtFunctions: true });
          if (sendCall) {
            let insertAt = node.statements.findIndex(isCommitStart);
            if (insertAt < 0) {
              // Fallback: insert right after the last `if` statement (before the commit tail).
              let lastIf = -1;
              for (let i = 0; i < node.statements.length - 1; i += 1) {
                if (ts.isIfStatement(node.statements[i])) lastIf = i;
              }
              insertAt = lastIf >= 0 ? lastIf + 1 : 0;
            }
            if (insertAt < node.statements.length - 1) {
              state.applied += 1;
              const tmpId = f.createIdentifier('$mutatedEarlySignals');
              const hoisted = f.createVariableStatement(
                undefined,
                f.createVariableDeclarationList(
                  [f.createVariableDeclaration(tmpId, undefined, undefined, sendCall)],
                  ts.NodeFlags.Const
                )
              );
              const replaceSend = (n) =>
                n === sendCall ? tmpId : ts.visitEachChild(n, replaceSend, context);
              const newReturn = f.createReturnStatement(ts.visitNode(last.expression, replaceSend));
              return f.createBlock(
                [
                  ...node.statements.slice(0, insertAt),
                  hoisted,
                  ...node.statements.slice(insertAt, -1),
                  newReturn,
                ],
                true
              );
            }
          }
        }
      }
      return ts.visitEachChild(node, visit, context);
    };
    return visit;
  });
}

/**
 * 2. Missed observer notification (`missed-observer`):
 * Finds `if (changed) observeCallback(...)` and replaces the condition with `false`
 * so observer notifications are dropped.
 */
export function mutateMissedObserver(code, target) {
  return transformTsCode(code, target, (context, state) => {
    const visit = (node) => {
      if (
        ts.isIfStatement(node) &&
        containsCallTo(node.thenStatement, 'observeCallback') &&
        !node.elseStatement
      ) {
        state.applied += 1;
        return f.createIfStatement(f.createFalse(), node.thenStatement, undefined);
      }
      return ts.visitEachChild(node, visit, context);
    };
    return visit;
  });
}

/**
 * 3. Stale owner / view-epoch guard (`stale-owner-epoch`):
 * Finds `bindViewEpoch(attach, cleanup)` / `bindReattachableViewEpoch(attach, cleanup)`
 * and replaces the cleanup callback with an empty arrow `() => {}`, breaking view-epoch retirement.
 */
export function mutateStaleOwnerEpoch(code, target) {
  return transformTsCode(code, target, (context, state) => {
    const visit = (node) => {
      if (
        ts.isCallExpression(node) &&
        ts.isIdentifier(node.expression) &&
        (node.expression.text === 'bindViewEpoch' ||
          node.expression.text === 'bindReattachableViewEpoch') &&
        node.arguments.length >= 2
      ) {
        state.applied += 1;
        const noopCleanup = f.createArrowFunction(
          undefined,
          undefined,
          [],
          undefined,
          undefined,
          f.createBlock([], false)
        );
        return f.createCallExpression(node.expression, node.typeArguments, [
          node.arguments[0],
          noopCleanup,
          ...node.arguments.slice(2),
        ]);
      }
      return ts.visitEachChild(node, visit, context);
    };
    return visit;
  });
}

/**
 * 4. Capture identity (`capture-identity`):
 * Finds the generated `get captured()` and `get liveTag()` getters and replaces the body of
 * `get captured()` with `get liveTag()`'s body so mount-latched capture identity tracks live prop updates.
 */
export function mutateCaptureIdentity(code, target) {
  return transformTsCode(code, target, (context, state) => {
    const rewriteContainer = (members) => {
      const liveGetter = members.find(
        (m) => ts.isGetAccessorDeclaration(m) && getPropertyNameText(m.name) === 'liveTag' && m.body
      );
      if (!liveGetter) return null;
      let changed = false;
      const updated = members.map((m) => {
        if (ts.isGetAccessorDeclaration(m) && getPropertyNameText(m.name) === 'captured' && m.body) {
          changed = true;
          state.applied += 1;
          return f.createGetAccessorDeclaration(
            m.modifiers,
            m.name,
            m.parameters,
            m.type,
            liveGetter.body
          );
        }
        return m;
      });
      return changed ? updated : null;
    };

    const visit = (node) => {
      if (ts.isObjectLiteralExpression(node)) {
        const nextProps = rewriteContainer(node.properties);
        if (nextProps) {
          return f.createObjectLiteralExpression(
            nextProps.map((p) => ts.visitNode(p, visit)),
            true
          );
        }
      }
      if (ts.isClassDeclaration(node)) {
        const nextMembers = rewriteContainer(node.members);
        if (nextMembers) {
          return f.createClassDeclaration(
            node.modifiers,
            node.name,
            node.typeParameters,
            node.heritageClauses,
            nextMembers.map((m) => ts.visitNode(m, visit))
          );
        }
      }
      return ts.visitEachChild(node, visit, context);
    };
    return visit;
  });
}

/**
 * 5. Response deadline (`response-deadline`):
 * Finds `<sample>.preventDefault()` inside the generated input listener and defers it into
 * `Promise.resolve().then(() => <sample>.preventDefault())`, missing the synchronous DOM event deadline.
 */
export function mutateResponseDeadline(code, target) {
  return transformTsCode(code, target, (context, state) => {
    const visit = (node) => {
      if (
        ts.isExpressionStatement(node) &&
        ts.isCallExpression(node.expression) &&
        ts.isPropertyAccessExpression(node.expression.expression) &&
        node.expression.expression.name.text === 'preventDefault'
      ) {
        state.applied += 1;
        const deferred = f.createCallExpression(
          f.createPropertyAccessExpression(
            f.createCallExpression(
              f.createPropertyAccessExpression(f.createIdentifier('Promise'), 'resolve'),
              undefined,
              []
            ),
            'then'
          ),
          undefined,
          [f.createArrowFunction(undefined, undefined, [], undefined, undefined, node.expression)]
        );
        return f.createExpressionStatement(deferred);
      }
      return ts.visitEachChild(node, visit, context);
    };
    return visit;
  });
}

/**
 * 6. Task continuation / cancellation policy (`task-continuation`):
 * Finds `new OwnedTaskGroup("latest", ...)` and replaces `"latest"` with `"parallel"`,
 * allowing superseded runs' late await continuations to write concurrently.
 */
export function mutateTaskContinuationPolicy(code, target) {
  return transformTsCode(code, target, (context, state) => {
    const visit = (node) => {
      if (
        ts.isNewExpression(node) &&
        ts.isIdentifier(node.expression) &&
        node.expression.text === 'OwnedTaskGroup' &&
        node.arguments &&
        node.arguments.length >= 1 &&
        ts.isStringLiteral(node.arguments[0]) &&
        node.arguments[0].text === 'latest'
      ) {
        state.applied += 1;
        return f.createNewExpression(node.expression, node.typeArguments, [
          f.createStringLiteral('parallel'),
          ...node.arguments.slice(1),
        ]);
      }
      return ts.visitEachChild(node, visit, context);
    };
    return visit;
  });
}

/**
 * 7a. Value semantics - Object.is -> === (`value-semantics-signed-zero`):
 * Replaces `Object.is(a, b)` with `a === b`, collapsing `-0` and `+0` (and breaking NaN identity)
 * in observer/state equality gating.
 */
export function mutateValueObjectIs(code, target) {
  return transformTsCode(code, target, (context, state) => {
    const visit = (node) => {
      if (
        ts.isCallExpression(node) &&
        ts.isPropertyAccessExpression(node.expression) &&
        ts.isIdentifier(node.expression.expression) &&
        node.expression.expression.text === 'Object' &&
        node.expression.name.text === 'is' &&
        node.arguments.length === 2
      ) {
        state.applied += 1;
        return f.createBinaryExpression(
          node.arguments[0],
          ts.SyntaxKind.EqualsEqualsEqualsToken,
          node.arguments[1]
        );
      }
      return ts.visitEachChild(node, visit, context);
    };
    return visit;
  });
}

/**
 * 7b. Value semantics - structural equals -> reference === (`value-semantics-structural-eq`):
 * Replaces generated structural equality calls `equalData*(a, b)` with `a === b`,
 * breaking structural value equality for records and lists.
 */
export function mutateValueStructuralEquals(code, target) {
  return transformTsCode(code, target, (context, state) => {
    const visit = (node) => {
      if (
        ts.isCallExpression(node) &&
        ts.isIdentifier(node.expression) &&
        /^equalData\d+$/.test(node.expression.text) &&
        node.arguments.length === 2
      ) {
        state.applied += 1;
        return f.createBinaryExpression(
          node.arguments[0],
          ts.SyntaxKind.EqualsEqualsEqualsToken,
          node.arguments[1]
        );
      }
      return ts.visitEachChild(node, visit, context);
    };
    return visit;
  });
}

/**
 * 8a. Equivalent mutant - boolean tautology guard (`equiv-boolean-tautology`):
 * Wraps the first `if (cond)` condition in `true && (cond)`. Alters generated AST/text
 * while preserving exact runtime semantics across all traces.
 */
export function mutateEquivalentBooleanTautology(code, target) {
  return transformTsCode(code, target, (context, state) => {
    const visit = (node) => {
      if (state.applied === 0 && ts.isIfStatement(node)) {
        state.applied += 1;
        const wrapped = f.createBinaryExpression(
          f.createTrue(),
          ts.SyntaxKind.AmpersandAmpersandToken,
          f.createParenthesizedExpression(node.expression)
        );
        return f.createIfStatement(wrapped, node.thenStatement, node.elseStatement);
      }
      return ts.visitEachChild(node, visit, context);
    };
    return visit;
  });
}

/**
 * 8b. Equivalent mutant - string literal concatenation (`equiv-string-concat`):
 * Replaces string literal `'C;'` with `('C' + ';')`. Alters generated AST/text while
 * preserving exact observer log value across all traces.
 */
export function mutateEquivalentStringSplit(code, target) {
  return transformTsCode(code, target, (context, state) => {
    const visit = (node) => {
      if (ts.isStringLiteral(node) && node.text === 'C;') {
        state.applied += 1;
        return f.createParenthesizedExpression(
          f.createBinaryExpression(
            f.createStringLiteral('C'),
            ts.SyntaxKind.PlusToken,
            f.createStringLiteral(';')
          )
        );
      }
      return ts.visitEachChild(node, visit, context);
    };
    return visit;
  });
}

/** Build structured summary report for C51 auditability. */
export function summarizeMutationResults(records) {
  const counts = {
    total: records.length,
    killed: 0,
    equivalent: 0,
    survived: 0,
    unrun: 0,
  };
  const byCategory = {};
  for (const rec of records) {
    counts[rec.status] += 1;
    byCategory[rec.category] ??= { killed: 0, equivalent: 0, survived: 0, unrun: 0 };
    byCategory[rec.category][rec.status] += 1;
  }
  return { counts, byCategory, records };
}
