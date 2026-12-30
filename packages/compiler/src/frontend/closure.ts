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
 * 保留运行时源码供解析和类型推断，但不在受限 prelude 下检查其实现体。
 * 否则生成器等实现细节会产生不带文件位置的全局诊断，事后无法按来源过滤。
 */
export function sourcesToCheck(program: ts.Program): readonly ts.SourceFile[] {
  const files = program.getSourceFiles();
  const checkPrelude =
    programRecords.get(program)!.missing.length > 0 ||
    files.some((file) => !isPreludeDeclaration(file.fileName) && !isSelfContainedModule(file));
  return files.filter(
    (file) =>
      !isTrustedRuntimeImplementationSource(file) &&
      (checkPrelude || !isPreludeDeclaration(file.fileName))
  );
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
    rootNames = [...record.roots];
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
