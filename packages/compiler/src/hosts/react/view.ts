import ts from 'typescript';
import type { LocalHost } from '../../emit/typescript-local.ts';
import {
  call,
  factory as f,
  identifier as id,
  member,
  property,
  withStyleVariables,
} from '../../emit/typescript-ast.ts';
import {
  tsBlock as block,
  tsParam as param,
  tsVariable as variable,
} from '../../emit/typescript-flow.ts';
import { arrow, type ReactHostEnv } from './context.ts';

export function createReactCommitBindings(
  env: ReactHostEnv
): Pick<LocalHost, 'geometryEffects' | 'viewCommit' | 'sync'> {
  const { names, react } = env;
  return {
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
          ...(revision ? [variable(revision.name, revision.render(), revision.type)] : []),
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
  };
}

export function createReactPortalBinding(env: ReactHostEnv): Pick<LocalHost, 'portal'> {
  const { names, imports, react, h } = env;
  return {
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
  };
}

export function createReactChildBindings(
  env: ReactHostEnv
): Pick<LocalHost, 'keyedChild' | 'child' | 'reattachableRoot'> {
  const { h } = env;
  return {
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
    reattachableRoot: (epoch) => member(epoch, 'view'),
  };
}

export function createReactElementBinding(
  env: ReactHostEnv
): Pick<LocalHost, 'textareaDefaultValue' | 'element' | 'rootClassName' | 'decorationInert'> {
  const { react, h, props, earlier, imports } = env;
  return {
    textareaDefaultValue: true,
    ...(earlier && {
      decorationInert: () =>
        id(imports.add('@proto.ui/compiler/support/react/earlier', 'ownedDecorationInert')),
    }),
    element(tag, _svg, attributes, children) {
      const narrowAriaEnum = (name: string, value: ts.Expression): ts.Expression => {
        if (
          (name === 'aria-autocomplete' ||
            name === 'aria-checked' ||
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
    rootClassName(styleClassName) {
      const forwarded = member(id(props), 'className');
      if (!styleClassName) return forwarded;
      return call(
        member(
          call(member(f.createArrayLiteralExpression([styleClassName, forwarded]), 'filter'), [
            id('Boolean'),
          ]),
          'join'
        ),
        [f.createStringLiteral(' ')]
      );
    },
  };
}
