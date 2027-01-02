import ts from 'typescript';
import type {
  LocalHost,
  LocalHostContext,
  NativeContextProvider,
  NativeContextRead,
} from '../../emit/typescript-local.ts';
import type { DeclarationHost } from '../../emit/typescript-local/types.ts';
import {
  call,
  factory as f,
  identifier as id,
  member,
  property,
  propertyName,
} from '../../emit/typescript-ast.ts';
import { tsVariable as variable } from '../../emit/typescript-flow.ts';

export const arrow = (body: ts.Expression | ts.Block) =>
  f.createArrowFunction(undefined, undefined, [], undefined, undefined, body);
export const prop = (name: string, type: ts.TypeNode, optional = true) =>
  f.createPropertySignature(
    [f.createModifier(ts.SyntaxKind.ReadonlyKeyword)],
    propertyName(name),
    optional ? f.createToken(ts.SyntaxKind.QuestionToken) : undefined,
    type
  );

function reactCallback(props: string, name: string, origin: string, read?: ts.Expression) {
  const value = member(id(props), name);
  return read ? call(read, [value, f.createStringLiteral(origin)]) : value;
}

export function reactInputState(
  hook: ts.Expression,
  cell: string,
  rendered: string,
  previous: string | undefined,
  inputs: ts.Expression,
  initial: ts.Expression,
  select: ts.Expression
) {
  const names = previous ? [cell, rendered, previous] : [cell, rendered];
  return variable(
    f.createArrayBindingPattern(names.map((n) => f.createBindingElement(undefined, undefined, n))),
    call(hook, [inputs, arrow(initial), select])
  );
}

export interface ReactHostInit {
  names: LocalHostContext['names'];
  imports: LocalHostContext['imports'];
  localName: string;
  propsName: string;
  props: string;
  hasChildren: boolean;
  hasOwner: boolean;
  needsRetentionMarker: boolean;
  hasAuthoredRetirement: boolean;
  trustedHostTypes: boolean;
}

export function createReactHostEnv(
  init: ReactHostInit,
  earlier: boolean,
  declare: DeclarationHost
) {
  const { names, imports, localName, propsName, props, hasChildren, hasOwner, trustedHostTypes } =
    init;
  const react = (name: string, typeOnly = false) => id(imports.add('react', name, name, typeOnly));
  const retained = earlier
    ? '@proto.ui/compiler/support/react/earlier'
    : '@proto.ui/compiler/support/react/retained';
  const h = react('createElement');
  const owner = names.take('$owner');
  const ownerExpr = id(owner);
  const stable = (name: string, initializer: ts.Expression) =>
    variable(
      f.createArrayBindingPattern([f.createBindingElement(undefined, undefined, name)]),
      call(react('useState'), [arrow(initializer)])
    );
  const inputProperties: ts.PropertySignature[] = [];
  function callback(
    name: string,
    origin: string,
    args: ts.ParameterDeclaration[],
    result: ts.TypeNode
  ) {
    inputProperties.push(prop(name, f.createFunctionTypeNode(undefined, args, result)));
    return reactCallback(
      props,
      name,
      origin,
      trustedHostTypes
        ? undefined
        : id(imports.add('@proto.ui/compiler/support/values', 'readCallback'))
    );
  }
  return {
    names,
    imports,
    localName,
    propsName,
    props,
    hasChildren,
    hasOwner,
    needsRetentionMarker: init.needsRetentionMarker,
    hasAuthoredRetirement: init.hasAuthoredRetirement,
    trustedHostTypes,
    earlier,
    react,
    retained,
    h,
    owner,
    ownerExpr,
    stable,
    inputProperties,
    callback,
    declare,
  };
}

export type ReactHostEnv = ReturnType<typeof createReactHostEnv>;

export function createReactContextBindings(
  env: ReactHostEnv
): Pick<LocalHost, 'contextKey' | 'contextRead' | 'contextProvide'> {
  const { imports, names, h, earlier, retained } = env;
  return {
    contextKey: env.declare.contextKey,
    contextRead(key, _type, _debugName, origin, optional): NativeContextRead {
      const snapshot = id(imports.add('@proto.ui/compiler/support/react', 'useContextSnapshot'));
      if (optional) {
        const opt = id(imports.add('@proto.ui/compiler/support/react', 'useOptionalContext'));
        return {
          initialize: call(opt, [key]),
          rendered: (source) => call(snapshot, [source]),
          value: (source) => call(member(source, 'getSnapshot')),
        };
      }
      const required = id(imports.add('@proto.ui/compiler/support/react', 'useRequiredContext'));
      return {
        initialize: call(required, [key, f.createStringLiteral(origin)]),
        rendered: (source) => call(snapshot, [source]),
        value: (source) => call(member(source, 'getSnapshot')),
      };
    },
    contextProvide(key, value, read): NativeContextProvider {
      const provided = names.take('contextValue'),
        useProvided = id(
          imports.add(earlier ? retained : '@proto.ui/compiler/support/react', 'useProvidedContext')
        );
      return {
        setup: [variable(provided, call(useProvided, [key, value, read]))],
        wrap(view) {
          return call(h, [
            member(key, 'Provider'),
            f.createObjectLiteralExpression([property('value', id(provided))], true),
            view,
          ]);
        },
      };
    },
  };
}

export function createReactAnatomyBinding(env: ReactHostEnv): Pick<LocalHost, 'anatomy'> {
  const { names, react, h } = env;
  return {
    anatomy: {
      family: env.declare.family,
      bind(channel, participant, hint) {
        const injected = names.take(hint);
        return [
          variable(injected, call(react('useContext'), [channel])),
          f.createExpressionStatement(
            call(react('useLayoutEffect'), [
              arrow(call(member(participant, 'bind'), [id(injected)])),
              f.createArrayLiteralExpression([id(injected)]),
            ])
          ),
        ];
      },
      provide(channel, domain, view) {
        return call(h, [
          member(channel, 'Provider'),
          f.createObjectLiteralExpression([property('value', domain)], true),
          view,
        ]);
      },
    },
  };
}
