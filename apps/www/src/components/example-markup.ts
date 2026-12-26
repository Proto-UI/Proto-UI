import ts from 'typescript';

const f = ts.factory;
const markupPrinter = ts.createPrinter({ newLine: ts.NewLineKind.LineFeed });
const markupFile = f.createSourceFile(
  [],
  f.createToken(ts.SyntaxKind.EndOfFileToken),
  ts.NodeFlags.None
);

export function printMarkup(node: ts.JsxChild | ts.JsxAttributes): string {
  return markupPrinter.printNode(ts.EmitHint.Unspecified, node, markupFile);
}

export function escapeMarkup(value: string) {
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

export function printMarkupList(nodes: readonly ts.JsxChild[]): string {
  return markupPrinter.printList(
    ts.ListFormat.JsxElementOrFragmentChildren,
    f.createNodeArray(nodes),
    markupFile
  );
}

export function markupAttribute(
  name: string,
  value?: string,
  singleQuote = false
): ts.JsxAttribute {
  return f.createJsxAttribute(
    f.createIdentifier(name),
    value === undefined ? undefined : f.createStringLiteral(escapeMarkup(value), singleQuote)
  );
}

export function markupElement(name: string, attrs: ts.JsxAttributes, children: ts.JsxChild[]) {
  const tag = f.createIdentifier(name);
  return f.createJsxElement(
    f.createJsxOpeningElement(tag, undefined, attrs),
    children,
    f.createJsxClosingElement(tag)
  );
}
