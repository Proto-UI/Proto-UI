/** Vue context key and anatomy family declaration bindings (Vue 3 typed InjectionKey, Vue 2 Symbol). */
import ts from 'typescript';
import type { DeclarationBinding } from '../../emit/typescript-local.ts';
import { factory as f, identifier as id } from '../../emit/typescript-ast.ts';
import { tsVariable as variable } from '../../emit/typescript-flow.ts';

export const contextChecks = new WeakMap<ts.Expression, () => ts.Expression>();
export const anatomyTables = new WeakMap<ts.Expression, string>();

/** Create the declaration-level binding for Vue 3 (typed InjectionKey) or Vue 2 (untyped Symbol). */
export function createVueDeclarationBinding(legacy: boolean): DeclarationBinding {
  return ({ names, imports, declarations }) => {
    // Vue 2 has no typed injection key.
    const declare = (local: string, debugName: string, type: () => ts.TypeNode) =>
      declarations.push(
        variable(
          local,
          f.createCallExpression(id('Symbol'), undefined, [f.createStringLiteral(debugName)]),
          legacy
            ? undefined
            : f.createTypeReferenceNode(
                id(imports.add('vue', 'InjectionKey', 'InjectionKey', true)),
                [type()]
              )
        )
      );
    return {
      contextKey(key, value, imported) {
        const local = imported ?? names.take(key.binding.name);
        if (!imported)
          declare(local, key.debugName, () =>
            f.createFunctionTypeNode(undefined, [], value.type())
          );
        if (key.exportName)
          declarations.push(
            f.createExportDeclaration(
              undefined,
              false,
              f.createNamedExports([f.createExportSpecifier(false, id(local), id(key.exportName))])
            )
          );
        return id(local);
      },
      family(table, channel, imported) {
        if (imported) return id(channel);
        declare(channel, channel, () =>
          f.createUnionTypeNode([
            f.createTypeReferenceNode(
              id(
                imports.add('@proto.ui/compiler/support/anatomy', 'PartDomain', 'PartDomain', true)
              ),
              [f.createTypeReferenceNode(table)]
            ),
            f.createKeywordTypeNode(ts.SyntaxKind.UndefinedKeyword),
          ])
        );
        return id(channel);
      },
    };
  };
}
