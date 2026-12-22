import ts from 'typescript';

/** Canonical TypeScript AST factory and LF printer leaf with no source parsing or compiler imports. */
export const factory = ts.factory;

const printer = ts.createPrinter({ newLine: ts.NewLineKind.LineFeed });

export function printSourceFile(file: ts.SourceFile): string {
  return printer.printFile(file);
}
