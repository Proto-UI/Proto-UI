/** React bindings for an already compiled local TypeScript module. */
import ts from 'typescript';
import type {
  LocalHostBinding,
  NativeContextRead,
  NativeContextProvider,
  NativeLifecycle,
  NativeSignal,
  NativeTaskGroup,
} from '../emit/typescript-local.ts';
import { eventPropName } from '../emit/ts-common.ts';
import {
  call,
  factory as f,
  identifier as id,
  member,
  property,
  propertyName,
} from '../emit/typescript-ast.ts';
import {
  tsVariable as variable,
  tsParam as param,
  tsBlock as block,
} from '../emit/typescript-flow.ts';
import type { LocalPublicHandle } from '../emit/typescript-local.ts';

export const reactLocalBinding: LocalHostBinding = ({
  names,
  imports,
  localName,
  publicName,
  propsName,
  props,
  hasChildren,
}) => {
  const react = (name: string, typeOnly = false) => id(imports.add('react', name, name, typeOnly));
  const h = react('createElement');
  const owner = names.take('$owner');
  const ownerExpr = id(owner);
  const inputProperties: ts.PropertySignature[] = [];
  const contextDeclarations: ts.Statement[] = [];
  return {
    inputAbsence: 'own-property',
    hasOwnInput(name) {
      return call(member(id('Object'), 'hasOwn'), [id(props), f.createStringLiteral(name)]);
    },
    input(spec) {
      inputProperties.push(
        f.createPropertySignature(
          [f.createModifier(ts.SyntaxKind.ReadonlyKeyword)],
          propertyName(spec.name),
          spec.optional ? f.createToken(ts.SyntaxKind.QuestionToken) : undefined,
          spec.type
        )
      );
      return member(id(props), spec.name);
    },
    signal(spec: NativeSignal, origin) {
      const name = eventPropName(spec.name, 'onCamelCase');
      inputProperties.push(
        f.createPropertySignature(
          [f.createModifier(ts.SyntaxKind.ReadonlyKeyword)],
          propertyName(name),
          f.createToken(ts.SyntaxKind.QuestionToken),
          f.createFunctionTypeNode(
            undefined,
            spec.unit ? [] : [param('value', spec.type)],
            f.createKeywordTypeNode(ts.SyntaxKind.VoidKeyword)
          )
        )
      );
      const readCallback = id(imports.add('@proto.ui/compiler/support/values', 'readCallback'));
      return call(readCallback, [member(id(props), name), f.createStringLiteral(origin)]);
    },
    contextKey(key, type, check, same) {
      const local = names.take(key.binding.name),
        identity = names.take(`${local}Id`),
        native = id(imports.add('@proto.ui/compiler/support/react', 'createNativeContext'));
      contextDeclarations.push(
        variable(identity, f.createCallExpression(id('Symbol'), undefined, [])),
        variable(
          local,
          f.createCallExpression(
            native,
            [type, f.createTypeQueryNode(id(identity))],
            [id(identity), f.createStringLiteral(key.debugName), check, same]
          )
        )
      );
      if (key.exportName)
        contextDeclarations.push(
          f.createExportDeclaration(
            undefined,
            false,
            f.createNamedExports([f.createExportSpecifier(false, id(local), id(key.exportName))])
          )
        );
      return id(local);
    },
    contextRead(key, _type, _debugName, origin): NativeContextRead {
      const required = id(imports.add('@proto.ui/compiler/support/react', 'useRequiredContext')),
        snapshot = id(imports.add('@proto.ui/compiler/support/react', 'useContextSnapshot'));
      return {
        initialize: call(snapshot, [call(required, [key, f.createStringLiteral(origin)])]),
        value: (reference) => reference,
      };
    },
    contextProvide(key, value, _origin): NativeContextProvider {
      const provided = names.take('contextValue'),
        useProvided = id(imports.add('@proto.ui/compiler/support/react', 'useProvidedContext'));
      return {
        setup: [
          variable(
            provided,
            call(useProvided, [
              key,
              value,
              f.createArrowFunction(undefined, undefined, [], undefined, undefined, value),
            ])
          ),
        ],
        wrap(view) {
          return call(h, [
            member(key, 'Provider'),
            f.createObjectLiteralExpression([property('value', id(provided))], true),
            view,
          ]);
        },
      };
    },
    appearance(type, origin) {
      inputProperties.push(
        f.createPropertySignature(
          [f.createModifier(ts.SyntaxKind.ReadonlyKeyword)],
          propertyName('appearance'),
          f.createToken(ts.SyntaxKind.QuestionToken),
          f.createFunctionTypeNode(
            undefined,
            [param('projection', type)],
            f.createTypeReferenceNode(react('CSSProperties', true))
          )
        )
      );
      const readCallback = id(imports.add('@proto.ui/compiler/support/values', 'readCallback'));
      return call(readCallback, [
        member(id(props), 'appearance'),
        f.createStringLiteral(origin || `${publicName}.appearance`),
      ]);
    },
    storage(name, type, writable, hint) {
      const setter = writable ? names.take(`set_${hint}`) : undefined;
      const ref = writable ? names.take(`${hint}Ref`) : undefined;
      const live = ref ? member(id(ref), 'current') : id(name);
      return {
        live,
        rendered: id(name),
        initialize(value) {
          const bindings = [name, ...(setter ? [setter] : [])].map((n) =>
            f.createBindingElement(undefined, undefined, n)
          );
          return [
            variable(
              f.createArrayBindingPattern(bindings),
              f.createCallExpression(
                react('useState'),
                [type],
                [f.createArrowFunction(undefined, undefined, [], undefined, undefined, value)]
              )
            ),
            ...(ref ? [variable(ref, call(react('useRef'), [id(name)]))] : []),
          ];
        },
        write(value) {
          if (!setter) throw new TypeError('Cannot write a readonly React storage place.');
          return [f.createExpressionStatement(call(id(setter), [f.createAssignment(live, value)]))];
        },
      };
    },
    slot: () => member(id(props), 'children'),
    publicOwner: {
      expression: ownerExpr,
      initialize(inputs) {
        const usePublished = id(
          imports.add('@proto.ui/compiler/support/react', 'usePublishedInputs')
        );
        return [variable(owner, call(usePublished, [inputs]))];
      },
    },
    lifecycle(created, unmounted): NativeLifecycle {
      const useEffect = react('useEffect'),
        effect: ts.Statement[] = [];
      if (created) effect.push(f.createExpressionStatement(created));
      if (unmounted)
        effect.push(
          f.createReturnStatement(
            f.createArrowFunction(
              undefined,
              undefined,
              [],
              undefined,
              undefined,
              block([f.createExpressionStatement(unmounted)])
            )
          )
        );
      return {
        setup: [
          f.createExpressionStatement(
            call(useEffect, [
              f.createArrowFunction(undefined, undefined, [], undefined, undefined, block(effect)),
              f.createArrayLiteralExpression(),
            ])
          ),
        ],
      };
    },
    taskGroup(name, initializer): NativeTaskGroup {
      const group = id(name),
        retire = names.take(`${name}Retire`),
        useState = react('useState'),
        useTaskLifetime = id(
          imports.add('@proto.ui/compiler/support/react/retained', 'useTaskLifetime')
        ),
        dispose = f.createArrowFunction(
          undefined,
          undefined,
          [],
          undefined,
          undefined,
          block([f.createExpressionStatement(call(member(group, 'dispose')))])
        );
      return {
        expression: group,
        setup: [
          variable(
            f.createArrayBindingPattern([f.createBindingElement(undefined, undefined, name)]),
            call(useState, [
              f.createArrowFunction(undefined, undefined, [], undefined, undefined, initializer),
            ])
          ),
          variable(
            f.createArrayBindingPattern([f.createBindingElement(undefined, undefined, retire)]),
            call(useState, [
              f.createArrowFunction(undefined, undefined, [], undefined, undefined, dispose),
            ])
          ),
          f.createExpressionStatement(call(useTaskLifetime, [id(retire)])),
        ],
      };
    },
    element(tag, _svg, attributes, children) {
      return call(h, [
        f.createStringLiteral(tag),
        attributes.length
          ? f.createObjectLiteralExpression(
              attributes.map(([n, v]) => property(n, v)),
              true
            )
          : f.createNull(),
        ...children,
      ]);
    },
    declarations() {
      return [
        ...contextDeclarations,
        f.createInterfaceDeclaration(
          [f.createModifier(ts.SyntaxKind.ExportKeyword)],
          propsName,
          undefined,
          undefined,
          [
            ...inputProperties,
            ...(hasChildren
              ? [
                  f.createPropertySignature(
                    [f.createModifier(ts.SyntaxKind.ReadonlyKeyword)],
                    'children',
                    f.createToken(ts.SyntaxKind.QuestionToken),
                    f.createTypeReferenceNode(react('ReactNode', true))
                  ),
                ]
              : []),
          ]
        ),
      ];
    },
    module(body, view, _rootSlot, handle?: LocalPublicHandle, _lifecycle?: NativeLifecycle) {
      if (handle) {
        const useRetained = id(
          imports.add('@proto.ui/compiler/support/react/retained', 'useRetainedHandle')
        );
        const ref = names.take('ref'),
          propsParam = param(props, f.createTypeReferenceNode(propsName)),
          refParam = param(
            ref,
            f.createTypeReferenceNode(react('Ref', true), [
              f.createTypeReferenceNode(handle.typeName),
            ])
          ),
          createHandle = f.createArrowFunction(
            undefined,
            undefined,
            [],
            undefined,
            undefined,
            call(member(id('Object'), 'freeze'), [
              f.createObjectLiteralExpression(handle.properties, true),
            ])
          ),
          rendered = call(useRetained, [
            handle.owner,
            id(ref),
            createHandle,
            f.createArrayLiteralExpression([handle.owner]),
            view,
          ]);
        return [
          f.createVariableStatement(
            undefined,
            f.createVariableDeclarationList(
              [
                f.createVariableDeclaration(
                  localName,
                  undefined,
                  undefined,
                  f.createCallExpression(
                    react('forwardRef'),
                    [
                      f.createTypeReferenceNode(handle.typeName),
                      f.createTypeReferenceNode(propsName),
                    ],
                    [
                      f.createArrowFunction(
                        undefined,
                        undefined,
                        [propsParam, refParam],
                        undefined,
                        undefined,
                        block([...body, f.createReturnStatement(rendered)])
                      ),
                    ]
                  )
                ),
              ],
              ts.NodeFlags.Const
            )
          ),
        ];
      }
      return [
        f.createFunctionDeclaration(
          undefined,
          undefined,
          localName,
          undefined,
          [param(props, f.createTypeReferenceNode(propsName))],
          undefined,
          block([...body, f.createReturnStatement(view)])
        ),
      ];
    },
  };
};
