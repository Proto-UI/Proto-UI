/**
 * Source closure digest calculation and settled-program semantic diagnostics
 * for closed-world Proto 0.4 TypeScript programs.
 */
import path from 'node:path';
import ts from 'typescript';
import { isPreludeDeclaration, programRecords } from './program.ts';
import {
  canonicalJson,
  compareCanonicalText,
  COMPILER_VERSION,
  isTrustedRuntimeImplementationSource,
  LANGUAGE_VERSION,
  PRELUDE_PATH,
  PROTO_TARGETS,
  RULE_SET_VERSION,
  sha256,
  type FileSnapshot,
  type ProtoClosureFile,
  type ProtoSourceClosure,
} from './types.ts';

/** A module that declares nothing outside itself. */
const isSelfContainedModule = (file: ts.SourceFile): boolean =>
  ts.isExternalModule(file) &&
  !file.statements.some(
    (statement) =>
      ts.isNamespaceExportDeclaration(statement) ||
      (ts.isModuleDeclaration(statement) &&
        (ts.isStringLiteral(statement.name) ||
          (statement.flags & ts.NodeFlags.GlobalAugmentation) !== 0))
  );

/**
 * Semantic diagnostics of the Program without checking the compiler's own declarations again.
 * On their own they are clean under every module option, which `incremental-cache-invalidation.node-test.mjs`
 * proves. Only a missing or replaced compiler file, or another file that declares globals or
 * augments a module, can change that; then the whole Program is checked.
 */
export function semanticDiagnostics(program: ts.Program): readonly ts.Diagnostic[] {
  const record = programRecords.get(program)!,
    files = program.getSourceFiles();
  const settled =
    record.missing.length === 0 &&
    files.every((file) => {
      const prelude = isPreludeDeclaration(file.fileName);
      return (
        (prelude || isSelfContainedModule(file)) &&
        (!(prelude || isTrustedRuntimeImplementationSource(file.fileName)) ||
          record.files.get(path.resolve(file.fileName))?.sourceKind === 'disk')
      );
    });
  return settled
    ? ts.sortAndDeduplicateDiagnostics(
        files
          .filter((file) => !isPreludeDeclaration(file.fileName))
          .flatMap((file) => program.getSemanticDiagnostics(file))
      )
    : program.getSemanticDiagnostics();
}

export function getProtoSourceClosure(program: ts.Program): ProtoSourceClosure {
  const record = programRecords.get(program);
  if (!record)
    throw new TypeError(
      'Use createProtoProgram before analyzeProtoProgram; ambient editor Programs are not trusted.'
    );
  const loaded = new Set(program.getSourceFiles().map((file) => path.resolve(file.fileName)));
  const stripText = ({ text: _, ...meta }: FileSnapshot) => meta;
  const files: ProtoClosureFile[] = [],
    missing = [...record.missing];
  const preludeResolved = path.resolve(PRELUDE_PATH);
  for (const filePath of [...loaded].sort()) {
    const snap = record.files.get(filePath);
    if (!snap) missing.push({ path: filePath, reason: 'No snapshot.' });
    else
      files.push({ ...stripText(snap), role: filePath === preludeResolved ? 'prelude' : 'source' });
  }
  for (const res of record.resolutions)
    if (res.resolvedPath && !loaded.has(res.resolvedPath))
      missing.push({
        path: res.resolvedPath,
        from: res.from,
        specifier: res.specifier,
        reason: 'Dependency not loaded.',
      });
  const dedup = <T>(items: T[]) => {
    const byKey = new Map<string, T>(items.map((item): [string, T] => [canonicalJson(item), item]));
    return [...byKey.entries()]
      .sort(([left], [right]) => compareCanonicalText(left, right))
      .map(([, item]) => item);
  };
  const resolutionFiles = [...record.files.values()]
    .filter((file) => !loaded.has(file.path))
    .map(stripText)
    .sort((a, b) => compareCanonicalText(a.path, b.path));
  const resolutions = dedup(record.resolutions),
    uniqueMissing = dedup(missing);
  const resolutionProbes = dedup([...record.probes.values()].map((probe) => ({ ...probe })));
  const compilerOptions = JSON.parse(canonicalJson(record.options)) as Record<string, unknown>;
  const configuration = {
    currentDirectory: record.cwd,
    compilerOptions,
    languageVersion: LANGUAGE_VERSION,
    ruleSetVersion: RULE_SET_VERSION,
    compilerVersion: COMPILER_VERSION,
    typescriptVersion: ts.version,
    requiredTargets: [...PROTO_TARGETS],
    selectedTarget: null,
  };
  const configurationHash = sha256(canonicalJson(configuration)),
    rootNames = [...record.roots].sort();
  const digest = sha256(
    canonicalJson({
      configurationHash,
      projectFile: record.projectFile,
      rootNames,
      files: files.map(({ sourceKind: _, ...m }) => m),
      resolutionFiles: resolutionFiles.map(({ sourceKind: _, ...m }) => m),
      resolutions,
      resolutionProbes,
      missing: uniqueMissing,
    })
  );
  return {
    algorithm: 'sha256',
    digest,
    configurationHash,
    complete: uniqueMissing.length === 0,
    rootNames,
    projectFile: record.projectFile,
    files,
    resolutionFiles,
    resolutions,
    resolutionProbes,
    missing: uniqueMissing,
    compilerOptions,
    configuration,
  };
}
