import path from 'node:path';
import ts from 'typescript';

import { getAdapter } from '../registry/adapters.js';
import { getComponentEntry } from '../registry/components.js';
import { removeFileIfExists, writeTextFile } from '../utils/fs.js';
import { factory, printGeneratedSource } from './emission/typescript-printer.js';
import { renderPresetStatements } from './emission/preset-emission.js';
import type { ConfigPaths, CliConfig } from '../config/project-config.js';
import type { GeneratedSourceLanguage } from './project-language.js';

interface ResolvedImports {
  importsByPath: Map<string, Array<{ imported: string; local: string }>>;
  localNameOf(importPath: string, prototypeImport: string): string;
}

function toCamelCaseIdentifier(name: string): string {
  if (!name) return 'prototype';
  return name[0].toLowerCase() + name.slice(1);
}

function getHostReservedIdentifiers(host: string): Set<string> {
  if (host === 'react') return new Set(['createReactAdapter', 'React', 'createPortal', 'adapt']);
  if (host === 'vue') return new Set(['createVueAdapter', 'Vue', 'adapt']);
  if (host === 'vue2') return new Set(['createVue2Adapter', 'Vue', 'adapt']);
  if (host === 'wc') return new Set(['AdaptToWebComponent']);
  return new Set();
}

function resolveImports(host: string, componentIds: string[]): ResolvedImports {
  const reserved = getHostReservedIdentifiers(host);
  const importPathsByName = new Map<string, Set<string>>();
  const bindingsByKey = new Map<
    string,
    { importPath: string; imported: string; exportBaseName: string }
  >();
  const orderedPaths: string[] = [];
  const seenPaths = new Set<string>();

  for (const componentId of componentIds) {
    const entry = getComponentEntry(componentId);
    if (!entry) continue;

    if (!seenPaths.has(entry.importPath)) {
      seenPaths.add(entry.importPath);
      orderedPaths.push(entry.importPath);
    }

    for (const item of entry.items) {
      if (host === 'react') reserved.add(item.reactExport);
      else if (host === 'vue' || host === 'vue2') reserved.add(item.vueExport);
      else if (host === 'wc') reserved.add(item.wcExport);

      const paths = importPathsByName.get(item.prototypeImport) ?? new Set<string>();
      paths.add(entry.importPath);
      importPathsByName.set(item.prototypeImport, paths);

      const key = `${entry.importPath}\0${item.prototypeImport}`;
      if (!bindingsByKey.has(key)) {
        bindingsByKey.set(key, {
          importPath: entry.importPath,
          imported: item.prototypeImport,
          exportBaseName: item.reactExport,
        });
      }
    }

    if (entry.preset) {
      if (host === 'wc') {
        reserved.add(`${entry.preset.exportName}Element`);
      } else {
        reserved.add(entry.preset.exportName);
        if (host === 'react') reserved.add(`${entry.preset.exportName}Props`);
      }
    }
  }

  const localNamesByKey = new Map<string, string>();
  const usedIdentifiers = new Set(reserved);
  const collidingKeys: string[] = [];

  for (const [key, binding] of bindingsByKey) {
    const needsAlias =
      (importPathsByName.get(binding.imported)?.size ?? 0) > 1 || reserved.has(binding.imported);
    if (needsAlias) {
      collidingKeys.push(key);
    } else {
      localNamesByKey.set(key, binding.imported);
      usedIdentifiers.add(binding.imported);
    }
  }

  collidingKeys.sort((a, b) => {
    const left = bindingsByKey.get(a)!;
    const right = bindingsByKey.get(b)!;
    if (left.importPath !== right.importPath) {
      return left.importPath < right.importPath ? -1 : 1;
    }
    return left.imported < right.imported ? -1 : left.imported > right.imported ? 1 : 0;
  });

  for (const key of collidingKeys) {
    const binding = bindingsByKey.get(key)!;
    const baseCandidate = toCamelCaseIdentifier(binding.exportBaseName);
    let candidate = baseCandidate;
    if (candidate === binding.imported || usedIdentifiers.has(candidate)) {
      candidate = `${baseCandidate}Proto`;
      let suffix = 2;
      while (usedIdentifiers.has(candidate)) {
        candidate = `${baseCandidate}Proto${suffix}`;
        suffix += 1;
      }
    }
    usedIdentifiers.add(candidate);
    localNamesByKey.set(key, candidate);
  }

  const importsByPath = new Map<string, Array<{ imported: string; local: string }>>();
  for (const importPath of orderedPaths) {
    importsByPath.set(importPath, []);
  }
  for (const [key, binding] of bindingsByKey) {
    importsByPath.get(binding.importPath)!.push({
      imported: binding.imported,
      local: localNamesByKey.get(key)!,
    });
  }
  for (const list of importsByPath.values()) {
    list.sort((a, b) => (a.imported < b.imported ? -1 : a.imported > b.imported ? 1 : 0));
  }

  return {
    importsByPath,
    localNameOf(importPath: string, prototypeImport: string): string {
      return localNamesByKey.get(`${importPath}\0${prototypeImport}`) ?? prototypeImport;
    },
  };
}

const f = factory;

function namedImportDeclaration(
  importPath: string,
  names: readonly string[]
): ts.ImportDeclaration {
  return f.createImportDeclaration(
    undefined,
    f.createImportClause(
      undefined,
      undefined,
      f.createNamedImports(
        names.map((name) => f.createImportSpecifier(false, undefined, f.createIdentifier(name)))
      )
    ),
    f.createStringLiteral(importPath)
  );
}

function createHostImportStatements(host: string): ts.Statement[] {
  if (host === 'react') {
    return [
      namedImportDeclaration('@proto.ui/adapter-react', ['createReactAdapter']),
      f.createImportDeclaration(
        undefined,
        f.createImportClause(
          undefined,
          undefined,
          f.createNamespaceImport(f.createIdentifier('React'))
        ),
        f.createStringLiteral('react')
      ),
      namedImportDeclaration('react-dom', ['createPortal']),
    ];
  }
  if (host === 'vue') {
    return [
      namedImportDeclaration('@proto.ui/adapter-vue', ['createVueAdapter']),
      f.createImportDeclaration(
        undefined,
        f.createImportClause(
          undefined,
          undefined,
          f.createNamespaceImport(f.createIdentifier('Vue'))
        ),
        f.createStringLiteral('vue')
      ),
    ];
  }
  if (host === 'vue2') {
    return [
      namedImportDeclaration('@proto.ui/adapter-vue2', ['createVue2Adapter']),
      f.createImportDeclaration(
        undefined,
        f.createImportClause(undefined, f.createIdentifier('Vue'), undefined),
        f.createStringLiteral('vue')
      ),
    ];
  }
  return [namedImportDeclaration('@proto.ui/adapter-web-component', ['AdaptToWebComponent'])];
}

function bindProperty(target: string, property: string): ts.CallExpression {
  return f.createCallExpression(
    f.createPropertyAccessExpression(
      f.createPropertyAccessExpression(f.createIdentifier(target), f.createIdentifier(property)),
      f.createIdentifier('bind')
    ),
    undefined,
    [f.createIdentifier(target)]
  );
}

function createHostAdapterStatement(host: string): ts.Statement | null {
  if (host === 'wc') return null;
  let initializer: ts.Expression;
  if (host === 'react') {
    initializer = f.createCallExpression(f.createIdentifier('createReactAdapter'), undefined, [
      f.createObjectLiteralExpression(
        [
          f.createSpreadAssignment(f.createIdentifier('React')),
          f.createShorthandPropertyAssignment(f.createIdentifier('createPortal')),
        ],
        false
      ),
    ]);
  } else if (host === 'vue') {
    initializer = f.createCallExpression(f.createIdentifier('createVueAdapter'), undefined, [
      f.createIdentifier('Vue'),
    ]);
  } else {
    initializer = f.createCallExpression(f.createIdentifier('createVue2Adapter'), undefined, [
      f.createObjectLiteralExpression(
        [
          f.createPropertyAssignment('extend', bindProperty('Vue', 'extend')),
          f.createPropertyAssignment('nextTick', bindProperty('Vue', 'nextTick')),
          f.createPropertyAssignment('set', bindProperty('Vue', 'set')),
          f.createPropertyAssignment('delete', bindProperty('Vue', 'delete')),
        ],
        true
      ),
    ]);
  }
  return f.createVariableStatement(
    undefined,
    f.createVariableDeclarationList(
      [f.createVariableDeclaration(f.createIdentifier('adapt'), undefined, undefined, initializer)],
      ts.NodeFlags.Const
    )
  );
}

function createPrototypeImportStatement(
  importPath: string,
  imports: ReadonlyArray<{ imported: string; local: string }>
): ts.Statement {
  return f.createImportDeclaration(
    undefined,
    f.createImportClause(
      undefined,
      undefined,
      f.createNamedImports(
        imports.map(({ imported, local }) =>
          f.createImportSpecifier(
            false,
            imported === local ? undefined : f.createIdentifier(imported),
            f.createIdentifier(local)
          )
        )
      )
    ),
    f.createStringLiteral(importPath)
  );
}

function createExportConst(name: string, initializer: ts.Expression): ts.Statement {
  return f.createVariableStatement(
    [f.createModifier(ts.SyntaxKind.ExportKeyword)],
    f.createVariableDeclarationList(
      [f.createVariableDeclaration(f.createIdentifier(name), undefined, undefined, initializer)],
      ts.NodeFlags.Const
    )
  );
}

interface HostIndexOptions {
  sourceMode?: 'installed' | 'workspace';
  language?: GeneratedSourceLanguage;
}

function normalizeHostIndexOptions(
  input: GeneratedSourceLanguage | HostIndexOptions
): Required<HostIndexOptions> {
  if (
    typeof input !== 'string' &&
    (input === null || typeof input !== 'object' || Array.isArray(input))
  ) {
    throw new Error('invalid generated source options');
  }
  const options = typeof input === 'string' ? { language: input } : input;
  const language = options.language === undefined ? 'ts' : options.language;
  const sourceMode = options.sourceMode === undefined ? 'installed' : options.sourceMode;
  if (language !== 'js' && language !== 'ts') {
    throw new Error('invalid generated source language; use js or ts');
  }
  if (sourceMode !== 'installed' && sourceMode !== 'workspace') {
    throw new Error('invalid generated source mode; use installed or workspace');
  }
  return { language, sourceMode };
}

export function renderHostIndex(
  host: string,
  componentIds: string[],
  input: GeneratedSourceLanguage | HostIndexOptions = {}
): string {
  const { language, sourceMode } = normalizeHostIndexOptions(input);
  const adapter = getAdapter(host);
  if (!adapter) throw new Error(`unsupported host "${host}"`);

  for (const componentId of componentIds) {
    if (getComponentEntry(componentId)?.sourceOnly && sourceMode !== 'workspace') {
      throw new Error(
        `${componentId} is workspace-source-only and has no installed-consumer package; use explicit workspace source generation`
      );
    }
  }

  const statements: ts.Statement[] = [];
  if (componentIds.length === 0) {
    statements.push(
      f.createExportDeclaration(undefined, false, f.createNamedExports([]), undefined)
    );
    return printGeneratedSource(statements);
  }

  statements.push(...createHostImportStatements(host));

  const resolvedImports = resolveImports(host, componentIds);
  for (const [importPath, imports] of resolvedImports.importsByPath) {
    statements.push(createPrototypeImportStatement(importPath, imports));
  }

  const adapterStatement = createHostAdapterStatement(host);
  if (adapterStatement) statements.push(adapterStatement);

  for (const componentId of componentIds) {
    const entry = getComponentEntry(componentId);
    if (!entry) continue;

    for (const item of entry.items) {
      const localImport = resolvedImports.localNameOf(entry.importPath, item.prototypeImport);
      if (host === 'react' || host === 'vue' || host === 'vue2') {
        const exportName = host === 'react' ? item.reactExport : item.vueExport;
        statements.push(
          createExportConst(
            exportName,
            f.createCallExpression(f.createIdentifier('adapt'), undefined, [
              f.createIdentifier(localImport),
            ])
          )
        );
      } else {
        statements.push(
          createExportConst(
            item.wcExport,
            f.createCallExpression(f.createIdentifier('AdaptToWebComponent'), undefined, [
              f.createIdentifier(localImport),
              f.createObjectLiteralExpression(
                [f.createPropertyAssignment('registerAs', f.createStringLiteral(item.elementName))],
                false
              ),
            ])
          )
        );
      }
    }
    if (entry.preset) {
      statements.push(...renderPresetStatements(host, entry.preset, language));
    }
  }

  return printGeneratedSource(statements);
}

export function renderRootIndex(
  componentsByHost: Record<string, string[]>,
  language: GeneratedSourceLanguage = 'ts'
): string {
  const statements: ts.Statement[] = [];
  let wrote = false;

  for (const host of Object.keys(componentsByHost).sort()) {
    const adapter = getAdapter(host);
    if (!adapter) {
      throw new Error(`unsupported host "${host}" in Proto UI config`);
    }
    const componentIds = componentsByHost[host] ?? [];
    const importPath = getHostImportPath(host, language);

    const addExport = (exportName: string, alias?: string): void => {
      const specifier =
        alias === undefined
          ? f.createExportSpecifier(false, undefined, f.createIdentifier(exportName))
          : f.createExportSpecifier(
              false,
              f.createIdentifier(exportName),
              f.createIdentifier(alias)
            );
      statements.push(
        f.createExportDeclaration(
          undefined,
          false,
          f.createNamedExports([specifier]),
          f.createStringLiteral(importPath)
        )
      );
      wrote = true;
    };

    for (const componentId of componentIds) {
      const entry = getComponentEntry(componentId);
      if (!entry) continue;

      for (const item of entry.items) {
        if (host === 'wc') {
          addExport(item.wcExport);
          continue;
        }

        const exportName = host === 'react' ? item.reactExport : item.vueExport;
        addExport(exportName, `${adapter.rootAliasPrefix}${exportName}`);
      }
      if (entry.preset) {
        const exportName =
          host === 'wc' ? `${entry.preset.exportName}Element` : entry.preset.exportName;
        addExport(
          exportName,
          host === 'wc' ? undefined : `${adapter.rootAliasPrefix}${exportName}`
        );
      }
    }
  }

  if (!wrote) {
    statements.push(
      f.createExportDeclaration(undefined, false, f.createNamedExports([]), undefined)
    );
  }

  return printGeneratedSource(statements);
}

function getHostImportPath(host: string, language: GeneratedSourceLanguage): string {
  return language === 'js' ? `./${host}/index.js` : `./${host}`;
}

async function writeGeneratedIndex(
  directory: string,
  content: string,
  language: GeneratedSourceLanguage
): Promise<void> {
  const extension = language === 'ts' ? 'ts' : 'js';
  const oppositeExtension = language === 'ts' ? 'js' : 'ts';
  await writeTextFile(path.join(directory, `index.${extension}`), content);
  await removeFileIfExists(path.join(directory, `index.${oppositeExtension}`));
}

export async function writeGeneratedIndexes(
  paths: ConfigPaths,
  config: CliConfig,
  language: GeneratedSourceLanguage
): Promise<void> {
  const componentsByHost = config.components ?? {};
  for (const host of Object.keys(componentsByHost)) {
    const componentIds = componentsByHost[host] ?? [];
    await writeGeneratedIndex(
      path.join(paths.componentsDir, host),
      renderHostIndex(host, componentIds, language),
      language
    );
  }

  await writeGeneratedIndex(
    paths.componentsDir,
    renderRootIndex(componentsByHost, language),
    language
  );
}
