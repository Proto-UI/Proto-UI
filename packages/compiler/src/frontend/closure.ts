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

// Store only successful validations, never a Program, checker, symbol or mutable diagnostic.
const checkedRuntimes = new Set<string>();
const MAX_CHECKED_RUNTIMES = 16;

/**
 * Reuse the runtime pass only for a closed set of disk modules. The prelude is its only
 * global input. Any augmentation, override of a runtime file, or edge back into authored
 * code makes the pass depend on this Program and prevents reuse.
 */
function runtimeKey(
  closure: ProtoSourceClosure,
  runtime: ReadonlyMap<string, ts.SourceFile>
): string | undefined {
  if (!closure.complete) return;
  const imports = [];
  for (const edge of closure.resolutions) {
    if (!runtime.has(edge.from)) continue;
    if (!edge.resolvedPath || !runtime.has(edge.resolvedPath)) return;
    imports.push(edge);
  }
  const inputs = closure.files
    .filter((file) => runtime.has(file.path))
    .map((file) => [file.path, file.sha256, runtime.get(file.path)!.impliedNodeFormat]);
  return sha256(
    JSON.stringify([closure.configurationHash, inputs, imports, closure.resolutionFiles])
  );
}

export interface SourceChecks {
  sources: readonly ts.SourceFile[];
  wholeProgram: boolean;
  runtimeKey?: string;
}

/** Keep checking the entire Program when global bindings or compiler declarations can change. */
export function planSourceChecks(program: ts.Program, closure: ProtoSourceClosure): SourceChecks {
  const record = programRecords.get(program)!,
    files = program.getSourceFiles();
  const full = { sources: files, wholeProgram: true };
  if (record.missing.length) return full;
  const modules: ts.SourceFile[] = [],
    authored: ts.SourceFile[] = [];
  const runtime = new Map<string, ts.SourceFile>();
  for (const file of files) {
    const prelude = isPreludeDeclaration(file.fileName);
    if (!prelude) {
      if (!isSelfContainedModule(file)) return full;
      modules.push(file);
      if (!isTrustedRuntimeImplementationSource(file.fileName)) {
        authored.push(file);
        continue;
      }
    }
    const name = path.resolve(file.fileName);
    if (record.files.get(name)?.sourceKind !== 'disk') return full;
    runtime.set(name, file);
  }
  const key = modules.length > authored.length ? runtimeKey(closure, runtime) : undefined;
  if (key && checkedRuntimes.has(key)) return { sources: authored, wholeProgram: false };
  return { sources: modules, wholeProgram: false, runtimeKey: key };
}

export function semanticDiagnostics(
  program: ts.Program,
  checks: SourceChecks
): readonly ts.Diagnostic[] {
  if (checks.wholeProgram) return program.getSemanticDiagnostics();
  let key = checks.runtimeKey;
  const diagnostics = checks.sources.flatMap((file) => {
    const result = program.getSemanticDiagnostics(file);
    // Only local runtime diagnostics are suppressed by the reporter. Never memoize a
    // check that contributed a diagnostic to a different source or to the whole Program.
    if (
      key &&
      isTrustedRuntimeImplementationSource(file.fileName) &&
      result.some((diag) => diag.file !== file)
    )
      key = undefined;
    return result;
  });
  if (key) {
    checkedRuntimes.add(key);
    if (checkedRuntimes.size > MAX_CHECKED_RUNTIMES)
      checkedRuntimes.delete(checkedRuntimes.values().next().value!);
  }
  return ts.sortAndDeduplicateDiagnostics(diagnostics);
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
