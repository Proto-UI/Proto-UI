// @vitest-environment node
import { readFileSync } from 'node:fs';
import { dirname, resolve, relative } from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

const root = process.cwd();
const lucide = resolve(root, 'packages/prototypes/lucide/src');
const loaders = resolve(root, 'apps/www/src/components/PrototypePreviewer/prototype-modules.ts');
const configFile = ts.readConfigFile(resolve(root, 'tsconfig.json'), ts.sys.readFile);
if (configFile.error) throw new Error('failed to read root tsconfig.json');
const compilerOptions = ts.parseJsonConfigFileContent(configFile.config, ts.sys, root).options;

const source = (file: string) =>
  ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);

const ALLOWED_PROTOCOL_LEAVES = new Set(['@proto.ui/core', '@proto.ui/core/authoring']);

const resolveModule = (file: string, specifier: string): string => {
  const resolved = ts.resolveModuleName(specifier, file, compilerOptions, ts.sys).resolvedModule;
  if (!resolved || resolved.isExternalLibraryImport) {
    throw new Error(`Unresolved non-leaf module: ${file} -> ${specifier}`);
  }
  return resolve(resolved.resolvedFileName);
};

function loaderEntry(id: string): string {
  let entry: string | undefined;
  const visit = (node: ts.Node) => {
    if (ts.isPropertyAssignment(node) && ts.isStringLiteral(node.name) && node.name.text === id) {
      const imports = (child: ts.Node) => {
        if (ts.isCallExpression(child) && child.expression.kind === ts.SyntaxKind.ImportKeyword) {
          const argument = child.arguments[0];
          if (!argument || !ts.isStringLiteral(argument))
            throw new Error('Expected an explicit loader');
          if (entry) throw new Error(`Expected exactly one module for ${id}`);
          entry = resolveModule(loaders, argument.text);
        }
        ts.forEachChild(child, imports);
      };
      imports(node.initializer);
    }
    ts.forEachChild(node, visit);
  };
  visit(source(loaders));
  if (!entry) throw new Error(`Missing loader: ${id}`);
  return entry;
}

/** Real authored entry graph via ts.resolveModuleName, without tree-shaking or import mocks.
 * Type-only edges cannot evaluate code; @proto.ui/core and /authoring are the protocol leaves. */
function runtimeClosure(entry: string): string[] {
  const visited = new Set<string>();
  const visit = (file: string) => {
    if (visited.has(file)) return;
    visited.add(file);
    for (const statement of source(file).statements) {
      if (!ts.isImportDeclaration(statement) && !ts.isExportDeclaration(statement)) continue;
      if (ts.isImportDeclaration(statement) && statement.importClause?.isTypeOnly) continue;
      if (ts.isExportDeclaration(statement) && statement.isTypeOnly) continue;
      const specifier = statement.moduleSpecifier;
      if (!specifier || !ts.isStringLiteral(specifier)) continue;
      if (ALLOWED_PROTOCOL_LEAVES.has(specifier.text)) continue;
      visit(resolveModule(file, specifier.text));
    }
  };
  visit(entry);
  return [...visited];
}

describe('website fixed icon dependency boundary', () => {
  it.each([
    ['lucide-search-icon', ['search']],
    ['lucide-x-icon', ['x']],
    ['lucide-arrow-right-icon', ['arrow-right']],
    ['lucide-chevron-down-icon', ['chevron-down']],
    ['lucide-copy-icon', ['copy']],
    ['lucide-loader-circle-icon', ['loader-circle']],
    ['lucide-check-icon', ['check']],
    ['lucide-circle-alert-icon', ['circle-alert']],
    ['lucide-bold-icon', ['bold']],
    ['lucide-italic-icon', ['italic']],
    ['lucide-underline-icon', ['underline']],
    ['lucide-strikethrough-icon', ['strikethrough']],
  ] as const)(
    '%s reaches exactly its declared fixed glyphs, never the generic catalog',
    (id, glyphs) => {
      const files = runtimeClosure(loaderEntry(id));
      const icons = files.filter((file) => file.startsWith(`${lucide}/icons/`));
      expect(
        icons.map((file) => relative(`${lucide}/icons`, file).replace(/\.ts$/, '')).sort()
      ).toEqual([...glyphs]);
      expect(
        files
          .filter((file) => file.startsWith(`${lucide}/icon/`))
          .map((file) => relative(lucide, file))
          .sort()
      ).toEqual(['icon/fixed.ts', 'icon/render-shape.ts', 'icon/render.ts']);
      expect(files).not.toContain(resolve(lucide, 'generated/icon-registry.ts'));
      expect(files).not.toContain(resolve(lucide, 'generated/manifest.ts'));
      expect(files).not.toContain(resolve(lucide, 'icon/render-icon.ts'));
      expect(files).not.toContain(resolve(lucide, 'icon/icon.proto.ts'));
    }
  );

  it('keeps the full name-based catalog available to actual library/demo consumers', () => {
    expect(loaderEntry('lucide-icon')).toBe(resolve(lucide, 'icon/index.ts'));
    const fullCatalog = source(resolve(lucide, 'generated/icon-registry.ts'));
    const shapeImports = fullCatalog.statements.filter(
      (statement) =>
        ts.isImportDeclaration(statement) &&
        ts.isStringLiteral(statement.moduleSpecifier) &&
        statement.moduleSpecifier.text.startsWith('../shapes/')
    );
    expect(shapeImports.length).toBeGreaterThan(1500);
    // Name-based icon entry must reach the full registry; fixed icon entries above must not.
    expect(runtimeClosure(loaderEntry('lucide-icon'))).toContain(
      resolve(lucide, 'generated/icon-registry.ts')
    );
  });
});
