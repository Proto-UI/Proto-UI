import ts from 'typescript';
import {
  PROTO_SHADOW_STYLE_ARTIFACT_KIND,
  PROTO_SHADOW_STYLE_ARTIFACT_VERSION,
  PROTO_SHADOW_STYLE_ENVIRONMENT,
  renderProtoShadowSplitStyleArtifact,
  renderProtoStyleTokenCss,
  type ShadowStyleTokenUsage,
} from './proto-style-css';
import { factory, printSourceFile } from './emission/typescript-printer.js';

function printWithHeader(statements: readonly ts.Statement[], header: string): string {
  const body = [...statements];
  ts.addSyntheticLeadingComment(body[0]!, ts.SyntaxKind.SingleLineCommentTrivia, header, true);
  return printSourceFile(
    factory.createSourceFile(
      body,
      factory.createToken(ts.SyntaxKind.EndOfFileToken),
      ts.NodeFlags.None
    )
  );
}

/** Internal serializer shared by F1 CLI delivery and controlled consumer fixtures.
 * No package-root builder export; the CLI fixes its generated export name. */
export function renderShadowStyleDelivery(
  tokens: readonly string[],
  exportName: string,
  usage?: ShadowStyleTokenUsage
) {
  if (!/^[A-Za-z_$][\w$]*$/.test(exportName) || exportName === 'default') {
    throw new Error('[shadow delivery] expected a named JavaScript export identifier');
  }
  const closure = [...tokens];
  const artifact = renderProtoShadowSplitStyleArtifact(closure, usage);

  const moduleStatements: ts.Statement[] = [
    factory.createVariableStatement(
      undefined,
      factory.createVariableDeclarationList(
        [
          factory.createVariableDeclaration(
            'artifact',
            undefined,
            undefined,
            factory.createCallExpression(
              factory.createPropertyAccessExpression(factory.createIdentifier('Object'), 'freeze'),
              undefined,
              [
                factory.createObjectLiteralExpression(
                  [
                    factory.createPropertyAssignment(
                      factory.createStringLiteral('kind'),
                      factory.createStringLiteral(artifact.kind)
                    ),
                    factory.createPropertyAssignment(
                      factory.createStringLiteral('version'),
                      factory.createNumericLiteral(artifact.version)
                    ),
                    factory.createPropertyAssignment(
                      factory.createStringLiteral('environment'),
                      factory.createStringLiteral(artifact.environment)
                    ),
                    factory.createPropertyAssignment(
                      factory.createStringLiteral('cssText'),
                      factory.createStringLiteral(artifact.cssText)
                    ),
                  ],
                  false
                ),
              ]
            )
          ),
        ],
        ts.NodeFlags.Const
      )
    ),
    factory.createExportDeclaration(
      undefined,
      false,
      factory.createNamedExports([factory.createExportSpecifier(false, 'artifact', exportName)])
    ),
  ];

  const declarationStatements: ts.Statement[] = [
    factory.createVariableStatement(
      [factory.createModifier(ts.SyntaxKind.DeclareKeyword)],
      factory.createVariableDeclarationList(
        [
          factory.createVariableDeclaration(
            'artifact',
            undefined,
            factory.createTypeReferenceNode('Readonly', [
              factory.createTypeLiteralNode([
                factory.createPropertySignature(
                  undefined,
                  'kind',
                  undefined,
                  factory.createLiteralTypeNode(
                    factory.createStringLiteral(PROTO_SHADOW_STYLE_ARTIFACT_KIND)
                  )
                ),
                factory.createPropertySignature(
                  undefined,
                  'version',
                  undefined,
                  factory.createLiteralTypeNode(
                    factory.createNumericLiteral(PROTO_SHADOW_STYLE_ARTIFACT_VERSION)
                  )
                ),
                factory.createPropertySignature(
                  undefined,
                  'environment',
                  undefined,
                  factory.createLiteralTypeNode(
                    factory.createStringLiteral(PROTO_SHADOW_STYLE_ENVIRONMENT)
                  )
                ),
                factory.createPropertySignature(
                  undefined,
                  'cssText',
                  undefined,
                  factory.createKeywordTypeNode(ts.SyntaxKind.StringKeyword)
                ),
              ]),
            ]),
            undefined
          ),
        ],
        ts.NodeFlags.Const
      )
    ),
    factory.createExportDeclaration(
      undefined,
      false,
      factory.createNamedExports([factory.createExportSpecifier(false, 'artifact', exportName)])
    ),
  ];

  // `<` is never part of a printer escape sequence, so escaping it here only affects
  // string literal text and keeps inline '</script>' sequences out of the module.
  const shadowModule = printWithHeader(
    moduleStatements,
    ' Generated by Proto UI. Do not edit; no DOM or runtime renderer dependency.'
  ).replaceAll('<', '\\u003c');
  const shadowDeclaration = printWithHeader(
    declarationStatements,
    ' Generated by Proto UI. Regenerate with the JavaScript companion.'
  );
  return Object.freeze({
    documentCss: renderProtoStyleTokenCss(closure),
    shadowModule,
    shadowDeclaration,
  });
}
