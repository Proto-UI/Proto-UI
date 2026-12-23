import ts from 'typescript';

import { factory } from './typescript-printer.js';
import type { ComponentPreset } from '../../registry/components.js';
import type { GeneratedSourceLanguage } from '../project-language.js';

const f = factory;

function id(name: string): ts.Identifier {
  return f.createIdentifier(name);
}

function str(text: string): ts.StringLiteral {
  return f.createStringLiteral(text);
}

function prop(expr: ts.Expression, name: string): ts.PropertyAccessExpression {
  return f.createPropertyAccessExpression(expr, name);
}

function optProp(expr: ts.Expression, name: string): ts.PropertyAccessChain {
  return f.createPropertyAccessChain(expr, f.createToken(ts.SyntaxKind.QuestionDotToken), name);
}

function optCall(expr: ts.Expression, args: readonly ts.Expression[]): ts.CallChain {
  return f.createCallChain(expr, f.createToken(ts.SyntaxKind.QuestionDotToken), undefined, args);
}

function call(expr: ts.Expression, args: readonly ts.Expression[]): ts.CallExpression {
  return f.createCallExpression(expr, undefined, args);
}

function arrow(
  params: readonly ts.ParameterDeclaration[],
  body: ts.Expression | ts.Block
): ts.ArrowFunction {
  return f.createArrowFunction(
    undefined,
    undefined,
    params,
    undefined,
    f.createToken(ts.SyntaxKind.EqualsGreaterThanToken),
    body
  );
}

function param(
  name: string | ts.BindingName,
  type?: ts.TypeNode,
  dotDotDot?: boolean
): ts.ParameterDeclaration {
  return f.createParameterDeclaration(
    undefined,
    dotDotDot ? f.createToken(ts.SyntaxKind.DotDotDotToken) : undefined,
    name,
    undefined,
    type
  );
}

function binding(name: string): ts.BindingElement {
  return f.createBindingElement(undefined, undefined, id(name));
}

function constDecl(name: string, initializer: ts.Expression): ts.Statement {
  return f.createVariableStatement(
    undefined,
    f.createVariableDeclarationList(
      [f.createVariableDeclaration(id(name), undefined, undefined, initializer)],
      ts.NodeFlags.Const
    )
  );
}

function exportConst(name: string, initializer: ts.Expression): ts.Statement {
  return f.createVariableStatement(
    [f.createModifier(ts.SyntaxKind.ExportKeyword)],
    f.createVariableDeclarationList(
      [f.createVariableDeclaration(id(name), undefined, undefined, initializer)],
      ts.NodeFlags.Const
    )
  );
}

function method(
  name: string,
  params: readonly ts.ParameterDeclaration[],
  statements: readonly ts.Statement[]
): ts.MethodDeclaration {
  return f.createMethodDeclaration(
    undefined,
    undefined,
    name,
    undefined,
    undefined,
    params,
    undefined,
    f.createBlock(statements, true)
  );
}

function anyType(): ts.KeywordTypeNode<ts.SyntaxKind.AnyKeyword> {
  return f.createKeywordTypeNode(ts.SyntaxKind.AnyKeyword);
}

function voidFnType(): ts.FunctionTypeNode {
  return f.createFunctionTypeNode(
    undefined,
    [],
    f.createKeywordTypeNode(ts.SyntaxKind.VoidKeyword)
  );
}

function reactComponentProps(rootName: string): ts.TypeReferenceNode {
  return f.createTypeReferenceNode(f.createQualifiedName(id('React'), id('ComponentProps')), [
    f.createTypeQueryNode(id(rootName)),
  ]);
}

function renderReactPreset(
  preset: ComponentPreset,
  language: GeneratedSourceLanguage
): ts.Statement[] {
  const { exportName, rootExport, defaultPartExport, inputName } = preset;
  const isTs = language === 'ts';

  const callbackParams = [
    param(
      f.createObjectBindingPattern([
        binding(inputName),
        binding('children'),
        f.createBindingElement(f.createToken(ts.SyntaxKind.DotDotDotToken), undefined, id('props')),
      ])
    ),
    param('ref'),
  ];

  const callbackBody = f.createBlock(
    [
      constDecl(
        'childList',
        call(prop(prop(id('React'), 'Children'), 'toArray'), [id('children')])
      ),
      constDecl(
        'hasDirectDefaultPart',
        call(prop(id('childList'), 'some'), [
          arrow(
            [param('child')],
            f.createBinaryExpression(
              call(prop(id('React'), 'isValidElement'), [id('child')]),
              ts.SyntaxKind.AmpersandAmpersandToken,
              f.createBinaryExpression(
                prop(id('child'), 'type'),
                ts.SyntaxKind.EqualsEqualsEqualsToken,
                id(defaultPartExport)
              )
            )
          ),
        ])
      ),
      constDecl(
        'resolvedDefaultPart',
        f.createConditionalExpression(
          f.createBinaryExpression(
            f.createBinaryExpression(
              id(inputName),
              ts.SyntaxKind.EqualsEqualsEqualsToken,
              f.createNull()
            ),
            ts.SyntaxKind.BarBarToken,
            id('hasDirectDefaultPart')
          ),
          undefined,
          f.createNull(),
          undefined,
          f.createBinaryExpression(
            id(inputName),
            ts.SyntaxKind.QuestionQuestionToken,
            call(prop(id('React'), 'createElement'), [id(defaultPartExport)])
          )
        )
      ),
      constDecl(
        'rootProps',
        f.createConditionalExpression(
          f.createBinaryExpression(id('ref'), ts.SyntaxKind.EqualsEqualsToken, f.createNull()),
          undefined,
          id('props'),
          undefined,
          f.createObjectLiteralExpression(
            [f.createSpreadAssignment(id('props')), f.createShorthandPropertyAssignment(id('ref'))],
            false
          )
        )
      ),
      f.createReturnStatement(
        call(prop(id('React'), 'createElement'), [
          id(rootExport),
          id('rootProps'),
          id('children'),
          id('resolvedDefaultPart'),
        ])
      ),
    ],
    true
  );

  const typeArguments = isTs
    ? [
        f.createTypeReferenceNode(f.createQualifiedName(id('React'), id('ComponentRef')), [
          f.createTypeQueryNode(id(rootExport)),
        ]),
        f.createTypeReferenceNode(id(`${exportName}Props`)),
      ]
    : undefined;

  const statements: ts.Statement[] = [];
  if (isTs) {
    const propsType = f.createIntersectionTypeNode([
      f.createTypeReferenceNode(id('Omit'), [
        reactComponentProps(rootExport),
        f.createLiteralTypeNode(str('children')),
      ]),
      f.createTypeLiteralNode([
        f.createPropertySignature(
          undefined,
          'children',
          f.createToken(ts.SyntaxKind.QuestionToken),
          f.createTypeReferenceNode(f.createQualifiedName(id('React'), id('ReactNode')))
        ),
        f.createPropertySignature(
          undefined,
          inputName,
          f.createToken(ts.SyntaxKind.QuestionToken),
          f.createUnionTypeNode([
            f.createTypeReferenceNode(f.createQualifiedName(id('React'), id('ReactElement')), [
              reactComponentProps(defaultPartExport),
              f.createTypeQueryNode(id(defaultPartExport)),
            ]),
            f.createLiteralTypeNode(f.createToken(ts.SyntaxKind.NullKeyword)),
          ])
        ),
      ]),
    ]);
    statements.push(
      f.createTypeAliasDeclaration(
        [f.createModifier(ts.SyntaxKind.ExportKeyword)],
        id(`${exportName}Props`),
        undefined,
        propsType
      )
    );
  }

  statements.push(
    exportConst(
      exportName,
      f.createCallExpression(prop(id('React'), 'forwardRef'), typeArguments, [
        arrow(callbackParams, callbackBody),
      ])
    ),
    f.createExpressionStatement(
      f.createBinaryExpression(
        prop(id(exportName), 'displayName'),
        ts.SyntaxKind.EqualsToken,
        str(exportName)
      )
    )
  );
  return statements;
}

function renderVuePreset(
  preset: ComponentPreset,
  language: GeneratedSourceLanguage
): ts.Statement[] {
  const { exportName, rootExport, defaultPartExport, inputName } = preset;
  const isTs = language === 'ts';
  const rootRefExpr = () => prop(id('root'), 'value');

  const rootInit = f.createCallExpression(prop(id('Vue'), 'ref'), isTs ? [anyType()] : undefined, [
    f.createNull(),
  ]);

  const exposeCall = call(id('expose'), [
    f.createObjectLiteralExpression(
      [
        f.createPropertyAssignment(
          'update',
          arrow([], optCall(optProp(rootRefExpr(), 'update'), []))
        ),
        f.createPropertyAssignment(
          'getExposes',
          arrow(
            [],
            f.createBinaryExpression(
              optCall(optProp(rootRefExpr(), 'getExposes'), []),
              ts.SyntaxKind.QuestionQuestionToken,
              f.createObjectLiteralExpression([], false)
            )
          )
        ),
        f.createPropertyAssignment(
          'invokeInCallbackScope',
          arrow(
            [param('fn', isTs ? voidFnType() : undefined)],
            optCall(optProp(rootRefExpr(), 'invokeInCallbackScope'), [id('fn')])
          )
        ),
      ],
      true
    ),
  ]);

  const slotInput = () => prop(id('slots'), inputName);
  const defaultPartCall = call(prop(id('Vue'), 'h'), [id(defaultPartExport)]);
  const renderBody = f.createBlock(
    [
      constDecl(
        'children',
        f.createBinaryExpression(
          optCall(prop(id('slots'), 'default'), []),
          ts.SyntaxKind.QuestionQuestionToken,
          f.createArrayLiteralExpression([], false)
        )
      ),
      constDecl(
        'hasDirectDefaultPart',
        call(prop(id('children'), 'some'), [
          arrow(
            [param('child')],
            f.createBinaryExpression(
              prop(id('child'), 'type'),
              ts.SyntaxKind.EqualsEqualsEqualsToken,
              id(defaultPartExport)
            )
          ),
        ])
      ),
      constDecl(
        'resolvedDefaultPart',
        f.createConditionalExpression(
          slotInput(),
          undefined,
          isTs ? call(f.createNonNullExpression(slotInput()), []) : call(slotInput(), []),
          undefined,
          f.createConditionalExpression(
            id('hasDirectDefaultPart'),
            undefined,
            f.createArrayLiteralExpression([], false),
            undefined,
            f.createArrayLiteralExpression([defaultPartCall], false)
          )
        )
      ),
      f.createReturnStatement(
        call(prop(id('Vue'), 'h'), [
          id(rootExport),
          f.createObjectLiteralExpression(
            [f.createSpreadAssignment(id('attrs')), f.createPropertyAssignment('ref', id('root'))],
            false
          ),
          f.createArrayLiteralExpression(
            [
              f.createSpreadElement(id('children')),
              f.createSpreadElement(id('resolvedDefaultPart')),
            ],
            false
          ),
        ])
      ),
    ],
    true
  );

  const componentOptions = f.createObjectLiteralExpression(
    [
      f.createPropertyAssignment('name', str(exportName)),
      f.createPropertyAssignment('inheritAttrs', f.createFalse()),
      method(
        'setup',
        [
          param('_props'),
          param(
            f.createObjectBindingPattern([binding('attrs'), binding('slots'), binding('expose')])
          ),
        ],
        [
          constDecl('root', rootInit),
          f.createExpressionStatement(exposeCall),
          f.createReturnStatement(arrow([], renderBody)),
        ]
      ),
    ],
    true
  );

  return [exportConst(exportName, call(prop(id('Vue'), 'defineComponent'), [componentOptions]))];
}

function normalizeVue2SlotList(rawName: string): ts.Expression {
  return f.createConditionalExpression(
    call(prop(id('Array'), 'isArray'), [id(rawName)]),
    undefined,
    id(rawName),
    undefined,
    f.createConditionalExpression(
      f.createBinaryExpression(
        f.createBinaryExpression(id(rawName), ts.SyntaxKind.ExclamationEqualsToken, f.createNull()),
        ts.SyntaxKind.AmpersandAmpersandToken,
        f.createBinaryExpression(
          id(rawName),
          ts.SyntaxKind.ExclamationEqualsEqualsToken,
          f.createFalse()
        )
      ),
      undefined,
      f.createArrayLiteralExpression([id(rawName)], false),
      undefined,
      f.createArrayLiteralExpression([], false)
    )
  );
}

function renderVue2Preset(
  preset: ComponentPreset,
  language: GeneratedSourceLanguage
): ts.Statement[] {
  const { exportName, rootExport, defaultPartExport, inputName } = preset;
  const isTs = language === 'ts';
  const thisExpr = () => f.createThis();
  const refsRoot = () => prop(prop(thisExpr(), '$refs'), 'root');
  const scopedSlots = () => prop(thisExpr(), '$scopedSlots');
  const slots = () => prop(thisExpr(), '$slots');

  const methodsObject = f.createObjectLiteralExpression(
    [
      method('update', isTs ? [param('this', anyType())] : [], [
        f.createExpressionStatement(optCall(optProp(refsRoot(), 'update'), [])),
      ]),
      method('getExposes', isTs ? [param('this', anyType())] : [], [
        f.createReturnStatement(
          f.createBinaryExpression(
            optCall(optProp(refsRoot(), 'getExposes'), []),
            ts.SyntaxKind.QuestionQuestionToken,
            f.createObjectLiteralExpression([], false)
          )
        ),
      ]),
      method(
        'invokeInCallbackScope',
        isTs ? [param('this', anyType()), param('fn', voidFnType())] : [param('fn')],
        [
          f.createExpressionStatement(
            optCall(optProp(refsRoot(), 'invokeInCallbackScope'), [id('fn')])
          ),
        ]
      ),
    ],
    true
  );

  const renderParams = isTs ? [param('this', anyType()), param('h', anyType())] : [param('h')];

  const componentOptions = f.createObjectLiteralExpression(
    [
      f.createPropertyAssignment('name', str(exportName)),
      f.createPropertyAssignment('inheritAttrs', f.createFalse()),
      f.createPropertyAssignment('methods', methodsObject),
      method('render', renderParams, [
        constDecl(
          'rawChildren',
          f.createBinaryExpression(
            optCall(optProp(scopedSlots(), 'default'), []),
            ts.SyntaxKind.QuestionQuestionToken,
            prop(slots(), 'default')
          )
        ),
        constDecl('children', normalizeVue2SlotList('rawChildren')),
        constDecl(
          'hasDirectDefaultPart',
          call(prop(id('children'), 'some'), [
            arrow(
              [param('child', isTs ? anyType() : undefined)],
              call(id('Boolean'), [
                f.createBinaryExpression(
                  id('child'),
                  ts.SyntaxKind.AmpersandAmpersandToken,
                  f.createBinaryExpression(
                    optProp(prop(id('child'), 'componentOptions'), 'Ctor'),
                    ts.SyntaxKind.EqualsEqualsEqualsToken,
                    id(defaultPartExport)
                  )
                ),
              ])
            ),
          ])
        ),
        constDecl(
          'hasNamedDefaultPart',
          call(id('Boolean'), [
            f.createBinaryExpression(
              optProp(scopedSlots(), inputName),
              ts.SyntaxKind.BarBarToken,
              prop(slots(), inputName)
            ),
          ])
        ),
        constDecl(
          'rawNamedDefaultPart',
          f.createBinaryExpression(
            optCall(optProp(scopedSlots(), inputName), []),
            ts.SyntaxKind.QuestionQuestionToken,
            prop(slots(), inputName)
          )
        ),
        constDecl('namedDefaultPart', normalizeVue2SlotList('rawNamedDefaultPart')),
        constDecl(
          'resolvedDefaultPart',
          f.createConditionalExpression(
            id('hasNamedDefaultPart'),
            undefined,
            id('namedDefaultPart'),
            undefined,
            f.createConditionalExpression(
              id('hasDirectDefaultPart'),
              undefined,
              f.createArrayLiteralExpression([], false),
              undefined,
              f.createArrayLiteralExpression([call(id('h'), [id(defaultPartExport)])], false)
            )
          )
        ),
        f.createReturnStatement(
          call(id('h'), [
            id(rootExport),
            f.createObjectLiteralExpression(
              [
                f.createPropertyAssignment('ref', str('root')),
                f.createPropertyAssignment(
                  'attrs',
                  f.createObjectLiteralExpression(
                    [f.createSpreadAssignment(prop(thisExpr(), '$attrs'))],
                    false
                  )
                ),
                f.createPropertyAssignment('on', prop(thisExpr(), '$listeners')),
              ],
              true
            ),
            f.createArrayLiteralExpression(
              [
                f.createSpreadElement(id('children')),
                f.createSpreadElement(id('resolvedDefaultPart')),
              ],
              false
            ),
          ])
        ),
      ]),
    ],
    true
  );

  return [exportConst(exportName, componentOptions)];
}

function renderWcPreset(
  preset: ComponentPreset,
  language: GeneratedSourceLanguage
): ts.Statement[] {
  const { exportName, rootExport, defaultPartElementName, elementName, omissionAttribute } = preset;
  const isTs = language === 'ts';
  const className = `${exportName}Element`;
  const baseName = `${rootExport}Element`;

  const prototypeExpr = prop(id(baseName), 'prototype');
  const invokeConnected = isTs
    ? (() => {
        const castExpr = f.createAsExpression(
          f.createParenthesizedExpression(
            f.createAsExpression(
              prototypeExpr,
              f.createKeywordTypeNode(ts.SyntaxKind.UnknownKeyword)
            )
          ),
          f.createTypeLiteralNode([
            f.createPropertySignature(
              undefined,
              'connectedCallback',
              f.createToken(ts.SyntaxKind.QuestionToken),
              voidFnType()
            ),
          ])
        );
        const parenCast = f.createParenthesizedExpression(castExpr);
        return f.createCallChain(
          f.createPropertyAccessChain(
            prop(parenCast, 'connectedCallback'),
            f.createToken(ts.SyntaxKind.QuestionDotToken),
            'call'
          ),
          undefined,
          undefined,
          [f.createThis()]
        );
      })()
    : f.createCallChain(
        f.createPropertyAccessChain(
          prop(prototypeExpr, 'connectedCallback'),
          f.createToken(ts.SyntaxKind.QuestionDotToken),
          'call'
        ),
        undefined,
        undefined,
        [f.createThis()]
      );

  const connectedBody = [
    constDecl(
      'hasDirectDefaultPart',
      call(prop(call(prop(id('Array'), 'from'), [prop(f.createThis(), 'children')]), 'some'), [
        arrow(
          [param('child')],
          f.createBinaryExpression(
            prop(id('child'), 'localName'),
            ts.SyntaxKind.EqualsEqualsEqualsToken,
            str(defaultPartElementName)
          )
        ),
      ])
    ),
    f.createExpressionStatement(invokeConnected),
    f.createIfStatement(
      f.createBinaryExpression(
        f.createPrefixUnaryExpression(ts.SyntaxKind.ExclamationToken, id('hasDirectDefaultPart')),
        ts.SyntaxKind.AmpersandAmpersandToken,
        f.createPrefixUnaryExpression(
          ts.SyntaxKind.ExclamationToken,
          call(prop(f.createThis(), 'hasAttribute'), [str(omissionAttribute)])
        )
      ),
      f.createBlock(
        [
          f.createExpressionStatement(
            call(prop(f.createThis(), 'append'), [
              call(prop(id('document'), 'createElement'), [str(defaultPartElementName)]),
            ])
          ),
        ],
        true
      ),
      undefined
    ),
  ];

  const classDecl = f.createClassDeclaration(
    [f.createModifier(ts.SyntaxKind.ExportKeyword)],
    id(className),
    undefined,
    [
      f.createHeritageClause(ts.SyntaxKind.ExtendsKeyword, [
        f.createExpressionWithTypeArguments(id(baseName), undefined),
      ]),
    ],
    [method('connectedCallback', [], connectedBody)]
  );
  ts.addSyntheticLeadingComment(
    classDecl,
    ts.SyntaxKind.MultiLineCommentTrivia,
    ` Style this composed host with '${elementName}' CSS selector. `,
    true
  );

  const registerIf = f.createIfStatement(
    f.createPrefixUnaryExpression(
      ts.SyntaxKind.ExclamationToken,
      call(prop(id('customElements'), 'get'), [str(elementName)])
    ),
    f.createBlock(
      [
        f.createExpressionStatement(
          call(prop(id('customElements'), 'define'), [str(elementName), id(className)])
        ),
      ],
      true
    ),
    undefined
  );

  return [classDecl, registerIf];
}

export function renderPresetStatements(
  host: string,
  preset: ComponentPreset,
  language: GeneratedSourceLanguage
): ts.Statement[] {
  if (host === 'react') return renderReactPreset(preset, language);
  if (host === 'vue') return renderVuePreset(preset, language);
  if (host === 'vue2') return renderVue2Preset(preset, language);
  if (host === 'wc') return renderWcPreset(preset, language);
  throw new Error(`unsupported host "${host}"`);
}
