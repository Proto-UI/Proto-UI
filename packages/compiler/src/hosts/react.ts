/** React bindings for an already compiled local TypeScript module. */
import ts from 'typescript';
import type { DeclarationBinding, LocalHost, LocalHostContext } from '../emit/typescript-local.ts';
import { factory as f, identifier as id } from '../emit/typescript-ast.ts';
import { tsVariable as variable } from '../emit/typescript-flow.ts';
import {
  createReactAnatomyBinding,
  createReactContextBindings,
  createReactHostEnv,
} from './react/context.ts';
import {
  createReactInputBindings,
  createReactStorageBindings,
} from './react/inputs-and-storage.ts';
import {
  createReactChildBindings,
  createReactCommitBindings,
  createReactElementBinding,
  createReactPortalBinding,
} from './react/view.ts';
import { createReactDeclarationsBinding, createReactModuleBinding } from './react/module.ts';

export const reactDeclarations: DeclarationBinding = ({ names, imports, declarations }) => ({
  contextKey(key, value, imported) {
    const local = imported ?? names.take(key.binding.name);
    if (!imported) {
      const text = key.binding.type === 'text';
      const identity = names.take(`${local}Id`),
        native = id(
          imports.add(
            '@proto.ui/compiler/support/react',
            text ? 'createTextContext' : 'createNativeContext'
          )
        );
      declarations.push(
        variable(identity, f.createCallExpression(id('Symbol'), undefined, [])),
        variable(
          local,
          f.createCallExpression(
            native,
            text ? undefined : [value.type(), f.createTypeQueryNode(id(identity))],
            [
              id(identity),
              f.createStringLiteral(key.debugName),
              ...(text ? [] : [value.check(), value.same()]),
            ]
          )
        )
      );
    }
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
    const domain = id(
      imports.add('@proto.ui/compiler/support/anatomy', 'PartScope', 'PartScope', true)
    );
    declarations.push(
      variable(
        channel,
        f.createCallExpression(
          id(imports.add('react', 'createContext')),
          [
            f.createUnionTypeNode([
              f.createTypeReferenceNode(domain, [f.createTypeReferenceNode(table)]),
              f.createKeywordTypeNode(ts.SyntaxKind.UndefinedKeyword),
            ]),
          ],
          [id('undefined')]
        )
      )
    );
    return id(channel);
  },
});

export function reactLocalBinding(
  {
    names,
    imports,
    declarations,
    localName,
    propsName,
    props,
    hasChildren,
    hasOwner,
    needsRetentionMarker,
    hasAuthoredRetirement,
    trustedHostTypes,
  }: LocalHostContext,
  earlier = true
): LocalHost {
  const declare = reactDeclarations({ names, imports, declarations });
  const env = createReactHostEnv(
    {
      names,
      imports,
      localName,
      propsName,
      props,
      hasChildren,
      hasOwner,
      needsRetentionMarker,
      hasAuthoredRetirement,
      trustedHostTypes,
    },
    earlier,
    declare
  );
  return {
    ...createReactInputBindings(env),
    ...createReactContextBindings(env),
    ...createReactStorageBindings(env),
    ...createReactCommitBindings(env),
    ...createReactPortalBinding(env),
    ...createReactChildBindings(env),
    ...createReactElementBinding(env),
    ...createReactAnatomyBinding(env),
    ...createReactDeclarationsBinding(env),
    ...createReactModuleBinding(env),
  };
}
