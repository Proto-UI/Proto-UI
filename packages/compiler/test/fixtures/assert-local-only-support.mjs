import assert from 'node:assert/strict';
import ts from 'typescript';

/** Local-only bodies need layout attachment, never an owner or action runtime. */
export function assertLocalOnlySupport(code) {
  const file = ts.createSourceFile('local-only.ts', code, ts.ScriptTarget.Latest, true);
  const imports = file.statements.filter(
    (node) =>
      ts.isImportDeclaration(node) &&
      ts.isStringLiteral(node.moduleSpecifier) &&
      node.moduleSpecifier.text.startsWith('@proto.ui/compiler/support')
  );
  assert.equal(imports.length, 1, 'expected exactly one compiler-support import');
  const declaration = imports[0];
  assert.equal(declaration.moduleSpecifier.text, '@proto.ui/compiler/support/root-surface');
  const clause = declaration.importClause;
  assert.ok(
    clause && !clause.isTypeOnly && !clause.name && ts.isNamedImports(clause.namedBindings)
  );
  assert.deepEqual(
    clause.namedBindings.elements.map((binding) => ({
      imported: binding.propertyName?.text ?? binding.name.text,
      local: binding.name.text,
      typeOnly: binding.isTypeOnly,
    })),
    [{ imported: 'rootSurfaceLayoutRef', local: 'rootSurfaceLayoutRef', typeOnly: false }]
  );
  const body = code.slice(0, declaration.getStart(file)) + code.slice(declaration.end);
  assert.doesNotMatch(
    body,
    /@proto\.ui\/compiler\/support|dispatchAction|LiveInputs|\$owner|#_owner|Object\.freeze/
  );
}
