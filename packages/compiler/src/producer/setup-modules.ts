/** Static dependencies and source emission for the setup sandbox. */
import ts from 'typescript';
import type { ProgramRecord } from '../frontend/types.ts';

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
  tagger: ts.TransformerFactory<ts.SourceFile>,
  cache: NonNullable<ProgramRecord['commonJsEs2022']>
): string {
  // Tagging populates the current run's node and free-symbol tables. Even the same file
  // can print different IDs on another traversal. Keep only its last exact input/output.
  const result = ts.transform(sf, [tagger]);
  let input: string;
  try {
    const transformed = result.transformed[0];
    if (!transformed) throw new Error('Setup module transform produced no source file.');
    input = ts.createPrinter().printFile(transformed);
  } finally {
    result.dispose();
  }
  const cached = cache.get(sf);
  if (cached?.input === input) return cached.output;
  const output = ts.transpileModule(input, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  cache.set(sf, { input, output });
  return output;
}
