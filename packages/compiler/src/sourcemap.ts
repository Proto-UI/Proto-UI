/** Node source-file lookup over the shared, browser-safe Source Map v3 codec. */
import path from 'node:path';
import type ts from 'typescript';

export * from './source-map.ts';

const compareCanonical = (left: string, right: string): number =>
  left < right ? -1 : left > right ? 1 : 0;

/**
 * Canonical source-file name recorded by ModuleProducer: relative POSIX path
 * inside `currentDirectory`, or basename for external files.
 */
export function canonicalSpanFileName(fileName: string, currentDirectory: string): string {
  const rel = path.relative(currentDirectory, fileName);
  return rel && !rel.startsWith('..') && !path.isAbsolute(rel)
    ? rel.split(path.sep).join('/')
    : path.basename(fileName);
}

/**
 * Resolve an IR SourceSpan file name back to the unique matching SourceFile in
 * `program`. ModuleProducer records in-root files relative to `currentDirectory`
 * and external files by basename (`canonicalSpanFileName`). Returns `undefined`
 * when `name` is empty or matches zero or multiple SourceFiles, so an ambiguous
 * external basename is never attributed to one of several loaded files.
 */
export function findSpanSourceFile(
  program: ts.Program,
  currentDirectory: string,
  name: string | undefined
): ts.SourceFile | undefined {
  if (!name) return undefined;
  let match: ts.SourceFile | undefined;
  for (const file of program.getSourceFiles()) {
    if (canonicalSpanFileName(file.fileName, currentDirectory) !== name) continue;
    if (match) return undefined;
    match = file;
  }
  return match;
}

/**
 * Extract a deterministic `spanFile -> text` lookup map from a Proto `ts.Program`.
 * Ambiguous external basenames are omitted rather than misattributed.
 */
export function sourceTextsFromProgram(
  program: ts.Program,
  currentDirectory = program.getCurrentDirectory()
): ReadonlyMap<string, string> {
  const buckets = new Map<string, string | undefined>();
  for (const sf of program.getSourceFiles()) {
    if (sf.isDeclarationFile) continue;
    const key = canonicalSpanFileName(sf.fileName, currentDirectory);
    buckets.set(key, buckets.has(key) ? undefined : sf.text);
  }
  const map = new Map<string, string>();
  for (const key of [...buckets.keys()].sort(compareCanonical)) {
    const text = buckets.get(key);
    if (text !== undefined) map.set(key, text);
  }
  return map;
}
