import ts from 'typescript';

import { getAdapter } from '../../registry/adapters.js';
import { factory } from './typescript-printer.js';

const f = factory;

const HOST_ADAPTER_FACTORY_NAMES: Readonly<Record<string, string>> = Object.freeze({
  react: 'createReactAdapter',
  vue: 'createVueAdapter',
  vue2: 'createVue2Adapter',
  wc: 'AdaptToWebComponent',
});

/** Named export of the host's Adapter package that constructs an adapter instance. */
export function getHostAdapterFactoryName(host: string): string {
  if (!Object.hasOwn(HOST_ADAPTER_FACTORY_NAMES, host)) {
    throw new Error(`unsupported host "${host}"`);
  }
  return HOST_ADAPTER_FACTORY_NAMES[host]!;
}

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

/** Adapter factory import plus host runtime imports, shared by facades and app files. */
export function createHostImportStatements(host: string): ts.Statement[] {
  const adapter = getAdapter(host);
  if (!adapter) throw new Error(`unsupported host "${host}"`);
  const factoryImport = namedImportDeclaration(adapter.packageName, [
    getHostAdapterFactoryName(host),
  ]);
  if (host === 'react') {
    return [
      factoryImport,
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
      factoryImport,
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
      factoryImport,
      f.createImportDeclaration(
        undefined,
        f.createImportClause(undefined, f.createIdentifier('Vue'), undefined),
        f.createStringLiteral('vue')
      ),
    ];
  }
  return [factoryImport];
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

function createAdaptConstStatement(factoryName: string, argument: ts.Expression): ts.Statement {
  return f.createVariableStatement(
    undefined,
    f.createVariableDeclarationList(
      [
        f.createVariableDeclaration(
          f.createIdentifier('adapt'),
          undefined,
          undefined,
          f.createCallExpression(f.createIdentifier(factoryName), undefined, [argument])
        ),
      ],
      ts.NodeFlags.Const
    )
  );
}

/** Facade `const adapt = ...` statement (`null` for Web Components). */
export function createHostAdapterStatement(host: string): ts.Statement | null {
  const adapter = getAdapter(host);
  if (!adapter) throw new Error(`unsupported host "${host}"`);
  if (host === 'wc') return null;

  const factoryName = getHostAdapterFactoryName(host);
  let argument: ts.Expression;
  if (host === 'react') {
    argument = f.createObjectLiteralExpression(
      [
        f.createSpreadAssignment(f.createIdentifier('React')),
        f.createShorthandPropertyAssignment(f.createIdentifier('createPortal')),
      ],
      false
    );
  } else if (host === 'vue') {
    argument = f.createIdentifier('Vue');
  } else {
    argument = f.createObjectLiteralExpression(
      [
        f.createPropertyAssignment('extend', bindProperty('Vue', 'extend')),
        f.createPropertyAssignment('nextTick', bindProperty('Vue', 'nextTick')),
        f.createPropertyAssignment('set', bindProperty('Vue', 'set')),
        f.createPropertyAssignment('delete', bindProperty('Vue', 'delete')),
      ],
      true
    );
  }
  return createAdaptConstStatement(factoryName, argument);
}

/** Application-level `const adapt = ...` statement (`null` for Web Components). */
export function createAppAdapterStatement(host: string): ts.Statement | null {
  if (host !== 'vue2') return createHostAdapterStatement(host);

  const factoryName = getHostAdapterFactoryName(host);
  const argument = f.createAsExpression(
    f.createAsExpression(
      f.createIdentifier('Vue'),
      f.createKeywordTypeNode(ts.SyntaxKind.UnknownKeyword)
    ),
    f.createIndexedAccessTypeNode(
      f.createTypeReferenceNode(f.createIdentifier('Parameters'), [
        f.createTypeQueryNode(f.createIdentifier(factoryName)),
      ]),
      f.createLiteralTypeNode(f.createNumericLiteral(0))
    )
  );
  return createAdaptConstStatement(factoryName, argument);
}
