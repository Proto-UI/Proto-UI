/** React bindings for an already compiled local TypeScript module. */
import ts from 'typescript';
import type {
  LocalHost,
  DeclarationBinding,
  LocalHostContext,
  NativeContextRead,
  NativeContextProvider,
  NativeSignal,
} from '../emit/typescript-local.ts';
import { eventPropName } from '../targets/host-props.ts';
import {
  call,
  factory as f,
  identifier as id,
  member,
  property,
  propertyName,
  withStyleVariables,
} from '../emit/typescript-ast.ts';
import {
  tsVariable as variable,
  tsParam as param,
  tsBlock as block,
} from '../emit/typescript-flow.ts';

const arrow = (body: ts.Expression | ts.Block) =>
  f.createArrowFunction(undefined, undefined, [], undefined, undefined, body);
const prop = (name: string, type: ts.TypeNode, optional = true) =>
  f.createPropertySignature(
    [f.createModifier(ts.SyntaxKind.ReadonlyKeyword)],
    propertyName(name),
    optional ? f.createToken(ts.SyntaxKind.QuestionToken) : undefined,
    type
  );

export function reactCallback(props: string, name: string, origin: string, read?: ts.Expression) {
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

export const reactDeclarations: DeclarationBinding = ({ names, imports, declarations }) => ({
  contextKey(key, value, imported) {
    const local = imported ?? names.take(key.binding.name);
    if (!imported) {
      const identity = names.take(`${local}Id`),
        native = id(imports.add('@proto.ui/compiler/support/react', 'createNativeContext'));
      declarations.push(
        variable(identity, f.createCallExpression(id('Symbol'), undefined, [])),
        variable(
          local,
          f.createCallExpression(
            native,
            [value.type(), f.createTypeQueryNode(id(identity))],
            [id(identity), f.createStringLiteral(key.debugName), value.check(), value.same()]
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
      imports.add('@proto.ui/compiler/support/anatomy', 'PartDomain', 'PartDomain', true)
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
    trustedHostTypes,
  }: LocalHostContext,
  earlier = true
): LocalHost {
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
  const declare = reactDeclarations({ names, imports, declarations });
  return {
    inputAbsence: 'own-property',
    hasOwnInput(name) {
      return call(member(id('Object'), 'hasOwn'), [id(props), f.createStringLiteral(name)]);
    },
    input(spec) {
      inputProperties.push(prop(spec.name, spec.type, spec.optional));
      return member(id(props), spec.name);
    },
    signal(spec: NativeSignal, component) {
      const name = eventPropName(spec.name, 'onCamelCase');
      return callback(
        name,
        `${component}.${name}`,
        [param('value', spec.type)],
        f.createKeywordTypeNode(ts.SyntaxKind.VoidKeyword)
      );
    },
    contextKey: declare.contextKey,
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
    styleProjection(type, origin) {
      return callback(
        'styleProjection',
        origin,
        [param('projection', type)],
        f.createTypeReferenceNode(react('CSSProperties', true))
      );
    },
    storage(name, type, writable, hint, select) {
      if (select) {
        const cell = names.take(`${hint}Cell`);
        const live = member(id(cell), 'current');
        const previous = select.previous ? names.take(`${hint}Before`) : undefined;
        return {
          live,
          rendered: id(name),
          ...(previous && { previous: id(previous) }),
          initialize: (value) => [
            reactInputState(
              id(imports.add('@proto.ui/compiler/support/react', 'useInputState')),
              cell,
              name,
              previous,
              select.inputs,
              value,
              select.value
            ),
          ],
          write: (value) => [f.createExpressionStatement(f.createAssignment(live, value))],
        };
      }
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
              f.createCallExpression(react('useState'), [type], [arrow(value)])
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
    windowRenderItem() {
      inputProperties.push(
        prop(
          'renderItem',
          f.createFunctionTypeNode(
            undefined,
            [param('key', f.createKeywordTypeNode(ts.SyntaxKind.StringKeyword))],
            f.createTypeReferenceNode(react('ReactNode', true))
          ),
          false
        )
      );
      return member(id(props), 'renderItem');
    },
    publicOwner: {
      expression: ownerExpr,
      admit(read, check) {
        return call(
          id(imports.add('@proto.ui/compiler/support/react', 'useFixedInputs')),
          check ? [id(props), read, check] : [id(props), read]
        );
      },
      initialize(inputs) {
        const useInputs = id(imports.add(retained, 'useRetainedInputs'));
        return [variable(owner, call(useInputs, [inputs]))];
      },
      published(inputs, accept, dependencies) {
        return f.createExpressionStatement(
          call(id(imports.add('@proto.ui/compiler/support/react', 'useInputPublication')), [
            inputs,
            accept,
            f.createArrayLiteralExpression([...dependencies]),
          ])
        );
      },
    },
    stable,
    geometryEffects({ beforePaint, afterLayout }) {
      return [
        f.createExpressionStatement(
          call(react('useInsertionEffect'), [arrow(block([...beforePaint]))])
        ),
        f.createExpressionStatement(
          call(react('useLayoutEffect'), [arrow(block([...afterLayout]))])
        ),
      ];
    },
    portal() {
      const portalOwner = names.take('$portalOwner'),
        setPortalOwner = names.take('$setPortalOwner'),
        owner = id(portalOwner);
      return {
        setup: [
          variable(
            f.createArrayBindingPattern([
              f.createBindingElement(undefined, undefined, portalOwner),
              f.createBindingElement(undefined, undefined, setPortalOwner),
            ]),
            f.createCallExpression(
              react('useState'),
              [
                f.createUnionTypeNode([
                  f.createTypeReferenceNode('HTMLElement'),
                  f.createLiteralTypeNode(f.createNull()),
                ]),
              ],
              [f.createNull()]
            )
          ),
        ],
        wrap(view, overlay) {
          return call(h, [
            react('Fragment'),
            f.createNull(),
            call(h, [
              f.createStringLiteral('span'),
              f.createObjectLiteralExpression(
                [
                  property('ref', id(setPortalOwner)),
                  property(
                    'style',
                    f.createObjectLiteralExpression(
                      [property('display', f.createStringLiteral('contents'))],
                      true
                    )
                  ),
                ],
                true
              ),
            ]),
            f.createConditionalExpression(
              owner,
              undefined,
              call(id(imports.add('react-dom', 'createPortal', 'createPortal')), [
                view,
                call(member(overlay, 'target'), [owner]),
              ]),
              undefined,
              f.createNull()
            ),
          ]);
        },
      };
    },
    viewCommit: {
      refresh() {
        const refresh = names.take('$refresh');
        return {
          setup: [
            variable(
              refresh,
              f.createElementAccessExpression(
                call(react('useReducer'), [
                  f.createArrowFunction(
                    undefined,
                    undefined,
                    [param('v', f.createKeywordTypeNode(ts.SyntaxKind.NumberKeyword))],
                    undefined,
                    undefined,
                    f.createBinaryExpression(
                      id('v'),
                      ts.SyntaxKind.PlusToken,
                      f.createNumericLiteral(1)
                    )
                  ),
                  f.createNumericLiteral(0),
                ]),
                1
              )
            ),
          ],
          trigger: id(refresh),
        };
      },
      commit(publish, layout, revision) {
        return [
          ...(revision ? [variable(revision.name, revision.render())] : []),
          ...(publish.length
            ? [
                f.createExpressionStatement(
                  call(react('useInsertionEffect'), [arrow(block(publish))])
                ),
              ]
            : []),
          f.createExpressionStatement(call(react('useLayoutEffect'), [arrow(block(layout))])),
        ];
      },
    },
    sync: (dependencies, effect) => [
      f.createExpressionStatement(
        call(react('useLayoutEffect'), [effect, f.createArrayLiteralExpression([...dependencies])])
      ),
    ],
    commitView({ renderRevision, renderPublish, commit }) {
      const revision = names.take('$revision');
      return {
        setup: [
          variable(revision, renderRevision()),
          f.createExpressionStatement(
            call(react('useInsertionEffect'), [arrow(block([renderPublish()]))])
          ),
          f.createExpressionStatement(
            call(react('useLayoutEffect'), [arrow(block([commit(id(revision))]))])
          ),
        ],
      };
    },
    keyedChild(component, key, entries = []) {
      return call(h, [
        component,
        f.createObjectLiteralExpression([
          property('key', typeof key === 'string' ? f.createStringLiteral(key) : key),
          ...entries.map(([name, value]) => property(name, value)),
        ]),
      ]);
    },
    child(component, key, props) {
      return call(h, [
        component,
        f.createObjectLiteralExpression([
          property('key', key),
          ...props.map(([name, value]) => property(name, value)),
        ]),
      ]);
    },
    anatomy: {
      family: declare.family,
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
    reattachableRoot: (epoch) => member(epoch, 'view'),
    textareaDefaultValue: true,
    element(tag, _svg, attributes, children) {
      const narrowAriaEnum = (name: string, value: ts.Expression): ts.Expression => {
        if (
          (name === 'aria-checked' ||
            name === 'aria-haspopup' ||
            name === 'aria-live' ||
            name === 'aria-orientation') &&
          !ts.isConditionalExpression(value) &&
          !ts.isStringLiteral(value)
        ) {
          return f.createAsExpression(
            value,
            f.createIndexedAccessTypeNode(
              f.createTypeReferenceNode(react('AriaAttributes', true)),
              f.createLiteralTypeNode(f.createStringLiteral(name))
            )
          );
        }
        return value;
      };
      return call(h, [
        f.createStringLiteral(tag),
        attributes.length
          ? f.createObjectLiteralExpression(
              withStyleVariables(attributes).map(([n, v]) =>
                property(
                  n,
                  n === 'style' && ts.isObjectLiteralExpression(v)
                    ? f.createAsExpression(
                        v,
                        f.createTypeReferenceNode(react('CSSProperties', true))
                      )
                    : narrowAriaEnum(n, v)
                )
              ),
              true
            )
          : f.createNull(),
        ...children,
      ]);
    },
    declarations() {
      return [
        f.createInterfaceDeclaration(
          [f.createModifier(ts.SyntaxKind.ExportKeyword)],
          propsName,
          undefined,
          undefined,
          [
            ...inputProperties,
            ...(hasChildren
              ? [prop('children', f.createTypeReferenceNode(react('ReactNode', true)))]
              : []),
          ]
        ),
      ];
    },
    module(body, view, rootSlot, handle, lifecycle) {
      const { bind, created, retire } = lifecycle ?? { created: [], retire: [] };
      const end = retire.length ? names.take('$retireTasks') : undefined;
      const setup: ts.Statement[] = [];
      // Retire a still-bound root before releasing its accepted input lease: this
      // insertion effect precedes the owner's. React isolates each effect cleanup
      // (18.3 through 19.x call every destroy in its own try/catch), so a failing view
      // cleanup cannot skip the owner release or useTaskLifetime that follow.
      if (bind) {
        const cleanup = arrow(call(id(bind.name), [f.createNull()]));
        setup.push(
          stable(bind.name, bind.initializer),
          f.createExpressionStatement(
            call(react('useInsertionEffect'), [
              arrow(cleanup),
              f.createArrayLiteralExpression([id(bind.name)]),
            ])
          )
        );
      }
      setup.push(...body);
      if (end) {
        setup.push(
          stable(end, arrow(block(retire))),
          f.createExpressionStatement(call(id(imports.add(retained, 'useTaskLifetime')), [id(end)]))
        );
      }
      if (created.length)
        setup.push(
          f.createExpressionStatement(
            call(
              id(imports.add('@proto.ui/compiler/support/react/retained', 'useCreatedActions')),
              [ownerExpr, arrow(block(created))]
            )
          )
        );
      // A slot root is ReactNode, while retained views require a single ReactElement.
      const renderedView =
        rootSlot && (handle || retire.length)
          ? call(h, [react('Fragment'), f.createNull(), view])
          : view;

      if (handle) {
        inputProperties.push(
          prop(
            'ref',
            f.createTypeReferenceNode(react('Ref', true), [
              f.createTypeReferenceNode(handle.typeName),
            ])
          )
        );
        const useRetained = id(imports.add(retained, 'useRetainedHandle')),
          ref = names.take('ref'),
          cache = names.take('$handle'),
          handleType = f.createTypeReferenceNode(handle.typeName),
          cacheType = f.createUnionTypeNode([handleType, f.createLiteralTypeNode(f.createNull())]),
          handleRef = variable(
            cache,
            f.createCallExpression(react('useRef'), [cacheType], [f.createNull()])
          ),
          createHandle = arrow(
            f.createBinaryExpression(
              member(id(cache), 'current'),
              ts.SyntaxKind.QuestionQuestionEqualsToken,
              call(member(id('Object'), 'freeze'), [
                f.createObjectLiteralExpression(handle.properties, true),
              ])
            )
          ),
          rendered = call(useRetained, [
            handle.owner,
            id(ref),
            createHandle,
            f.createArrayLiteralExpression([handle.owner]),
            renderedView,
            ...(retire.length ? [f.createTrue()] : []),
          ]);
        return [
          variable(
            localName,
            f.createCallExpression(
              react('forwardRef'),
              [handleType, f.createTypeReferenceNode(propsName)],
              [
                f.createArrowFunction(
                  undefined,
                  undefined,
                  [param(props), param(ref)],
                  undefined,
                  undefined,
                  block([...setup, handleRef, f.createReturnStatement(rendered)])
                ),
              ]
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
          block([
            ...setup,
            f.createReturnStatement(
              hasOwner && retire.length
                ? call(id(imports.add(retained, 'useRetainedView')), [ownerExpr, renderedView])
                : renderedView
            ),
          ])
        ),
      ];
    },
  };
}
