/** Editor integration helper mapping Proto-UI frontend diagnostics to LSP ranges. */
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type ts from 'typescript';
import { analyzeProtoProgram, createProtoProgram, type ProtoTarget } from './frontend.ts';

export interface ProtoEditorInput {
  fileName: string;
  text: string;
  rootNames?: readonly string[];
  sourceOverrides?: Readonly<Record<string, string>>;
  project?: string;
  compilerOptions?: ts.CompilerOptions;
  currentDirectory?: string;
  target?: ProtoTarget;
}

export interface ProtoEditorDiagnostic {
  uri?: string;
  range?: {
    start: { line: number; character: number };
    end: { line: number; character: number };
  };
  severity: 1 | 2 | 3;
  code: string;
  source: 'proto';
  message: string;
  data: {
    category: string;
    criterion: readonly string[];
    analysisComplete: boolean;
    sourceValid: boolean | null;
  };
}

export function analyzeProtoDocument(input: ProtoEditorInput) {
  const cwd = input.currentDirectory ?? process.cwd();
  const filePath = path.resolve(cwd, input.fileName);
  const program = createProtoProgram({
    rootNames: [...new Set([...(input.rootNames ?? []), filePath])],
    project: input.project,
    compilerOptions: input.compilerOptions,
    currentDirectory: cwd,
    sourceOverrides: { ...input.sourceOverrides, [filePath]: input.text },
  });
  const analysis = analyzeProtoProgram(program, { target: input.target });
  const diagnostics: ProtoEditorDiagnostic[] = analysis.diagnostics.map((diag) => {
    const loc = diag.location;
    const sourceFile = loc ? program.getSourceFile(loc.file) : undefined;
    const startOffset =
      loc && sourceFile
        ? sourceFile.getPositionOfLineAndCharacter(loc.line - 1, loc.column - 1)
        : 0;
    return {
      ...(loc ? { uri: pathToFileURL(loc.file).href } : {}),
      ...(loc && sourceFile
        ? {
            range: {
              start: sourceFile.getLineAndCharacterOfPosition(startOffset),
              end: sourceFile.getLineAndCharacterOfPosition(
                Math.min(sourceFile.text.length, startOffset + loc.length)
              ),
            },
          }
        : {}),
      severity: diag.severity === 'error' ? 1 : diag.severity === 'warning' ? 2 : 3,
      code: diag.ruleId,
      source: 'proto',
      message: diag.message,
      data: {
        category: diag.category,
        criterion: diag.criterion,
        analysisComplete: analysis.analysisComplete,
        sourceValid: analysis.sourceValid,
      },
    };
  });
  return { analysis, diagnostics };
}
