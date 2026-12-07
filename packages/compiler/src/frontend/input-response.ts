import ts from 'typescript';
import { AUTHORING_DECLARATIONS } from './input-profile.ts';

/** Follow calls from the predicate, including authored helpers. A declaration alone
 * grants no host capability inside the input deadline. */
export function checkInputResponse(
  checker: ts.TypeChecker,
  call: ts.CallExpression,
  report: (node: ts.Node, message: string) => void
): void {
  const options = call.arguments[2];
  if (!options) return;
  const registration = checker.getResolvedSignature(call)?.declaration;
  if (
    !registration ||
    registration.getSourceFile().fileName !== AUTHORING_DECLARATIONS ||
    !ts.isMethodSignature(registration) ||
    !ts.isInterfaceDeclaration(registration.parent) ||
    registration.parent.name.text !== 'EventDefinition'
  )
    return;

  const field = checker.getTypeAtLocation(options).getProperty('preventDefault');
  if (!field) return;
  const predicate = checker
    .getTypeOfSymbolAtLocation(field, options)
    .getCallSignatures()[0]?.declaration;
  const visited = new Set<ts.Node>();
  function check(fn: ts.SignatureDeclaration | ts.JSDocSignature | undefined, site: ts.Node): void {
    if (
      !fn ||
      !ts.isFunctionLike(fn) ||
      !('body' in fn) ||
      !fn.body ||
      fn.getSourceFile().isDeclarationFile
    ) {
      report(site, 'An input response may only call checked pure code and read committed state.');
      return;
    }
    if (visited.has(fn)) return;
    visited.add(fn);
    if (ts.getModifiers(fn)?.some((m) => m.kind === ts.SyntaxKind.AsyncKeyword))
      report(fn, 'An input response must finish synchronously.');
    function visit(node: ts.Node): void {
      if (ts.isFunctionLike(node)) return;
      if (ts.isAwaitExpression(node)) report(node, 'An input response cannot await.');
      if (ts.isCallExpression(node)) {
        const target = checker.getResolvedSignature(node)?.declaration;
        if (target?.getSourceFile().fileName === AUTHORING_DECLARATIONS) {
          const pure =
            ts.isMethodSignature(target) &&
            ts.isInterfaceDeclaration(target.parent) &&
            ((['InputReadContext', 'ReadContext'].includes(target.parent.name.text) &&
              target.name.getText() === 'get') ||
              (target.parent.name.text === 'TextOperations' &&
                ['fold', 'contains'].includes(target.name.getText())));
          if (
            !pure &&
            !(
              ts.isFunctionDeclaration(target) && ['equals', 'tw'].includes(target.name?.text ?? '')
            )
          )
            report(
              node,
              'An input response cannot write state, emit, schedule tasks or call host commands.'
            );
        } else check(target, node);
      }
      ts.forEachChild(node, visit);
    }
    visit(fn.body);
  }
  check(predicate, options);
}
