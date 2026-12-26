/** Static dependencies and source emission for the setup sandbox. */
import ts from 'typescript';

export function containsAccessor(node: ts.Node): boolean {
  return (
    ts.isGetAccessor(node) ||
    ts.isSetAccessor(node) ||
    ts.isAutoAccessorPropertyDeclaration(node) ||
    !!ts.forEachChild(node, containsAccessor)
  );
}

export function collectSpecifiers(sf: ts.SourceFile): Map<string, ts.StringLiteral> {
  const specifiers = new Map<string, ts.StringLiteral>();
  for (const statement of sf.statements) {
    if (
      (ts.isImportDeclaration(statement) || ts.isExportDeclaration(statement)) &&
      statement.moduleSpecifier &&
      ts.isStringLiteral(statement.moduleSpecifier) &&
      !specifiers.has(statement.moduleSpecifier.text)
    )
      specifiers.set(statement.moduleSpecifier.text, statement.moduleSpecifier);
  }
  return specifiers;
}

export function transpileSetupModule(
  sf: ts.SourceFile,
  tagger: ts.TransformerFactory<ts.SourceFile>
): string {
  const result = ts.transform(sf, [tagger]);
  try {
    const input = ts.createPrinter().printFile(result.transformed[0]!);
    return ts.transpileModule(input, {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText;
  } finally {
    result.dispose();
  }
}
