// @vitest-environment node
import { spawnSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

import { COMPONENT_REGISTRY } from '../src/registry/components';
import { renderHostIndex } from '../src/services/codegen';

function collectTopLevelImportBindings(source: string): {
  bindings: Array<{ importPath: string; imported: string; local: string }>;
  syntaxDiagnostics: string[];
} {
  const sf = ts.createSourceFile(
    'index.ts',
    source,
    ts.ScriptTarget.ES2022,
    true,
    ts.ScriptKind.TS
  );
  const parseDiagnostics = ((sf as unknown as { parseDiagnostics?: ts.Diagnostic[] })
    .parseDiagnostics ?? []) as ts.Diagnostic[];
  const syntaxDiagnostics = parseDiagnostics.map((d) =>
    ts.flattenDiagnosticMessageText(d.messageText, '\n')
  );
  const bindings: Array<{ importPath: string; imported: string; local: string }> = [];
  for (const stmt of sf.statements) {
    if (!ts.isImportDeclaration(stmt) || !ts.isStringLiteral(stmt.moduleSpecifier)) continue;
    const importPath = stmt.moduleSpecifier.text;
    const clause = stmt.importClause?.namedBindings;
    if (!clause || !ts.isNamedImports(clause)) continue;
    for (const element of clause.elements) {
      const imported = element.propertyName ? element.propertyName.text : element.name.text;
      const local = element.name.text;
      bindings.push({ importPath, imported, local });
    }
  }
  return { bindings, syntaxDiagnostics };
}

function collectDuplicateLocalIdentifiers(source: string): string[] {
  const sf = ts.createSourceFile(
    'index.ts',
    source,
    ts.ScriptTarget.ES2022,
    true,
    ts.ScriptKind.TS
  );
  const seen = new Set<string>();
  const duplicates: string[] = [];
  const record = (name: string) => {
    if (seen.has(name)) duplicates.push(name);
    else seen.add(name);
  };
  for (const stmt of sf.statements) {
    if (ts.isImportDeclaration(stmt) && stmt.importClause) {
      if (stmt.importClause.name) record(stmt.importClause.name.text);
      const named = stmt.importClause.namedBindings;
      if (named && ts.isNamespaceImport(named)) record(named.name.text);
      if (named && ts.isNamedImports(named)) {
        for (const el of named.elements) record(el.name.text);
      }
    } else if (ts.isVariableStatement(stmt)) {
      for (const decl of stmt.declarationList.declarations) {
        if (ts.isIdentifier(decl.name)) record(decl.name.text);
      }
    } else if (ts.isClassDeclaration(stmt) && stmt.name) {
      record(stmt.name.text);
    }
  }
  return duplicates;
}

describe('codegen cross-family prototype import aliasing', () => {
  it.each(['wc', 'react', 'vue', 'vue2'] as const)(
    'aliases colliding prototypeImport identifiers across families for %s',
    async (host) => {
      for (const componentIds of [
        ['base-label', 'shadcn-label'],
        ['base-accordion', 'shadcn-accordion'],
        ['base-collapsible', 'shadcn-collapsible', 'brutalist-collapsible'],
      ]) {
        for (const language of ['ts', 'js'] as const) {
          const source = renderHostIndex(host, componentIds, language);
          const { bindings, syntaxDiagnostics } = collectTopLevelImportBindings(source);
          expect(syntaxDiagnostics).toEqual([]);
          expect(collectDuplicateLocalIdentifiers(source)).toEqual([]);

          const protoBindings = bindings.filter((b) =>
            b.importPath.startsWith('@proto.ui/prototypes-')
          );
          const uniqueLocals = new Set(protoBindings.map((b) => b.local));
          expect(uniqueLocals.size).toBe(protoBindings.length);
          expect(protoBindings.every((b) => b.local !== b.imported)).toBe(true);

          if (language === 'js') {
            const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'pui-codegen-alias-'));
            try {
              const file = path.join(dir, 'index.mjs');
              await fs.writeFile(file, source, 'utf8');
              const check = spawnSync(process.execPath, ['--check', file], { encoding: 'utf8' });
              expect(check.status, check.stderr).toBe(0);
            } finally {
              await fs.rm(dir, { recursive: true, force: true });
            }
          }
        }
      }
    }
  );

  it('binds each family export to its own aliased prototype import across all hosts', () => {
    const react = renderHostIndex('react', ['base-label', 'shadcn-label']);
    expect(react).toContain(
      "import { labelRoot as baseLabelRoot } from '@proto.ui/prototypes-base/label';"
    );
    expect(react).toContain(
      "import { labelRoot as shadcnLabelRoot } from '@proto.ui/prototypes-shadcn/label';"
    );
    expect(react).toContain('export const BaseLabelRoot = adapt(baseLabelRoot);');
    expect(react).toContain('export const ShadcnLabelRoot = adapt(shadcnLabelRoot);');

    const wc = renderHostIndex('wc', ['base-label', 'shadcn-label']);
    expect(wc).toContain(
      "export const BaseLabelRootElement = AdaptToWebComponent(baseLabelRoot, { registerAs: 'proto-ui-base-label' });"
    );
    expect(wc).toContain(
      "export const ShadcnLabelRootElement = AdaptToWebComponent(shadcnLabelRoot, { registerAs: 'proto-ui-shadcn-label' });"
    );

    // Deterministic regardless of input component order.
    const reversed = renderHostIndex('react', ['shadcn-label', 'base-label']);
    expect(reversed).toContain(
      "import { labelRoot as baseLabelRoot } from '@proto.ui/prototypes-base/label';"
    );
    expect(reversed).toContain(
      "import { labelRoot as shadcnLabelRoot } from '@proto.ui/prototypes-shadcn/label';"
    );
  });

  it('keeps non-colliding single-family imports completely unaliased', () => {
    for (const host of ['wc', 'react', 'vue', 'vue2'] as const) {
      const single = renderHostIndex(host, ['shadcn-label']);
      expect(single).toContain("import { labelRoot } from '@proto.ui/prototypes-shadcn/label';");
      expect(single).not.toContain('labelRoot as ');

      const singleAccordion = renderHostIndex(host, ['shadcn-accordion']);
      expect(singleAccordion).toContain(
        "import { accordionContent, accordionHeading, accordionItem, accordionRoot, accordionTrigger } from '@proto.ui/prototypes-shadcn/accordion';"
      );
      const { bindings } = collectTopLevelImportBindings(singleAccordion);
      const protoBindings = bindings.filter((b) =>
        b.importPath.startsWith('@proto.ui/prototypes-')
      );
      expect(protoBindings.every((b) => b.local === b.imported)).toBe(true);
    }
  });

  it('generates duplicate-free valid code when every public registry component is combined', () => {
    const allPublicIds = Object.keys(COMPONENT_REGISTRY);
    for (const host of ['wc', 'react', 'vue', 'vue2'] as const) {
      const source = renderHostIndex(host, allPublicIds, 'js');
      const { syntaxDiagnostics } = collectTopLevelImportBindings(source);
      expect(syntaxDiagnostics).toEqual([]);
      expect(collectDuplicateLocalIdentifiers(source)).toEqual([]);
    }
  });
});
