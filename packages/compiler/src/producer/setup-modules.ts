/** Static module references and TypeScript emission for the setup sandbox. */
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

function typeOnly(
  statement: ts.ImportDeclaration | ts.ExportDeclaration | ts.ImportEqualsDeclaration
): boolean {
  if (ts.isImportEqualsDeclaration(statement)) return statement.isTypeOnly;
  const importing = ts.isImportDeclaration(statement);
  if (importing ? statement.importClause?.isTypeOnly : statement.isTypeOnly) return true;
  if (importing && statement.importClause?.name) return false;
  const bindings = importing ? statement.importClause?.namedBindings : statement.exportClause;
  return (
    !!bindings &&
    (ts.isNamedImports(bindings) || ts.isNamedExports(bindings)) &&
    bindings.elements.length > 0 &&
    bindings.elements.every((item) => item.isTypeOnly)
  );
}

export interface SetupBindings {
  readonly specifiers: Map<string, ts.StringLiteral>;
  aliases?: Map<ts.StringLiteral, string>;
}

function literalTexts(sf: ts.SourceFile): Set<string> {
  const reserved = new Set<string>();
  const visit = (node: ts.Node): void => {
    if (ts.isStringLiteralLike(node)) reserved.add(node.text);
    else ts.forEachChild(node, visit);
  };
  visit(sf);
  return reserved;
}

// Every site participates in the accessor walk. A type-only site can carry a different
// resolution-mode for the same text, so it cannot supply a surviving CommonJS require.
export function moduleSites(sf: ts.SourceFile, bindings?: SetupBindings): ts.StringLiteral[] {
  const sites: ts.StringLiteral[] = [];
  let reserved: Set<string> | undefined;
  let next = 0;
  for (const statement of sf.statements) {
    let ms: ts.Expression | undefined;
    if (ts.isImportEqualsDeclaration(statement)) {
      if (!ts.isExternalModuleReference(statement.moduleReference)) continue;
      ms = statement.moduleReference.expression;
    } else if (ts.isImportDeclaration(statement) || ts.isExportDeclaration(statement)) {
      ms = statement.moduleSpecifier;
    } else continue;
    if (!ms || !ts.isStringLiteral(ms)) continue;
    sites.push(ms);
    if (!bindings || typeOnly(statement)) continue;
    // CommonJS prints both import forms as require(text). Keep distinct checked sites
    // even when TypeScript later elides one of them or resolves them in different modes.
    let key = ms.text;
    if (bindings.specifiers.has(key)) {
      reserved ??= literalTexts(sf);
      do {
        key = `#setup:${next++}`;
      } while (reserved.has(key));
      (bindings.aliases ??= new Map()).set(ms, key);
    }
    bindings.specifiers.set(key, ms);
  }
  return sites;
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
