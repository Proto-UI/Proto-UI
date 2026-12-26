import ts from 'typescript';
import { factory as f, numberExpression, printSourceFile } from './typescript-printer.js';

type PresetValue =
  | string
  | number
  | readonly PresetValue[]
  | { readonly [key: string]: PresetValue };
type PresetExport = { name: string } & (
  | { form: 'tokens'; value: readonly string[] }
  | { form: 'string'; value: string }
  | { form: 'freeze'; value: Readonly<Record<string, PresetValue>> }
  | { form: 'as-const'; value: Readonly<Record<string, PresetValue>>; satisfies?: ts.TypeNode }
);

function literal(text: string): ts.StringLiteral {
  return ts.setEmitFlags(f.createStringLiteral(text), ts.EmitFlags.NoAsciiEscaping);
}

function valueNode(value: PresetValue): ts.Expression {
  if (typeof value === 'string') return literal(value);
  if (typeof value === 'number') return numberExpression(value);
  if (Array.isArray(value)) return f.createArrayLiteralExpression(value.map(valueNode), true);
  return f.createObjectLiteralExpression(
    Object.entries(value).map(([key, item]) =>
      f.createPropertyAssignment(literal(key), valueNode(item))
    ),
    true
  );
}

function declaration(entry: PresetExport): ts.VariableStatement {
  let initializer = valueNode(entry.value);
  let type: ts.TypeNode | undefined;
  if (entry.form === 'tokens') {
    type = f.createArrayTypeNode(f.createKeywordTypeNode(ts.SyntaxKind.StringKeyword));
  } else if (entry.form === 'as-const') {
    initializer = f.createAsExpression(initializer, f.createTypeReferenceNode('const'));
    if (entry.satisfies) initializer = f.createSatisfiesExpression(initializer, entry.satisfies);
  } else if (entry.form === 'freeze') {
    initializer = f.createCallExpression(
      f.createPropertyAccessExpression(f.createIdentifier('Object'), 'freeze'),
      undefined,
      [initializer]
    );
  }
  return f.createVariableStatement(
    [f.createModifier(ts.SyntaxKind.ExportKeyword)],
    f.createVariableDeclarationList(
      [f.createVariableDeclaration(entry.name, undefined, type, initializer)],
      ts.NodeFlags.Const
    )
  );
}

function print(statements: readonly ts.Statement[]): string {
  return printSourceFile(
    f.createSourceFile(statements, f.createToken(ts.SyntaxKind.EndOfFileToken), ts.NodeFlags.None)
  );
}

export function presetHeader(source: string, generator: string): string {
  return [
    '*',
    ` * Generated from ${source} by`,
    ` * ${generator}.`,
    ' * Do not edit by hand.',
    ' ',
  ].join('\n');
}

export function printPresetManifest(options: {
  comments: readonly string[];
  blankLineAfterHeader?: boolean;
  typeAliases?: readonly ts.TypeAliasDeclaration[];
  declarations: readonly [PresetExport, ...PresetExport[]];
}): string {
  const statements: ts.Statement[] = options.declarations.map(declaration);
  if (options.typeAliases) statements.unshift(...options.typeAliases);
  const header = options.blankLineAfterHeader
    ? f.createNotEmittedStatement(f.createEmptyStatement())
    : statements[0]!;
  for (const comment of options.comments) {
    ts.addSyntheticLeadingComment(header, ts.SyntaxKind.MultiLineCommentTrivia, comment, true);
  }
  // The LF printer coalesces consecutive line breaks within a single statement list.
  return options.blankLineAfterHeader
    ? [print([header]), print(statements)].join('\n')
    : print(statements);
}
