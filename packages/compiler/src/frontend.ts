/**
 * Proto 0.4 frontend: closed-world TypeScript program construction, source closure
 * digest, 7 Proto lint rules, and shared AST/symbol helpers for IR production.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import {
  DIAGNOSTIC_CODES,
  DIAGNOSTIC_RULES,
  type ProtoDiagnosticCategory,
  typescriptDiagnosticCode,
} from './diagnostic-catalog.ts';
import { PROTO_TARGETS, type ProtoTarget } from './ir.ts';

export { PROTO_TARGETS, type ProtoTarget };
export type { ProtoDiagnosticCategory } from './diagnostic-catalog.ts';

const LANGUAGE_VERSION = '0.4' as const;
const RULE_SET_VERSION = '0.4.0';
const COMPILER_VERSION = '0.4.0';
export const normalizeTsPath = (file: string): string => file.replaceAll('\\', '/');
export const isCanonicalTsPath = (file: string, expected: string): boolean =>
  normalizeTsPath(file) === normalizeTsPath(expected);
export const PRELUDE_PATH = normalizeTsPath(
  fileURLToPath(new URL('../prelude/proto.d.ts', import.meta.url))
);
export const AUTHORING_DECLARATIONS = normalizeTsPath(
  fileURLToPath(new URL('../prelude/authoring.d.ts', import.meta.url))
);
export const CORE_RUNTIME_SOURCE_ROOT = path.resolve(path.dirname(PRELUDE_PATH), '../../core/src');
export const TYPES_RUNTIME_SOURCE_ROOT = path.resolve(
  path.dirname(PRELUDE_PATH),
  '../../types/src'
);
export const HOOKS_RUNTIME_SOURCE_ROOT = path.resolve(
  path.dirname(PRELUDE_PATH),
  '../../hooks/src'
);
export const A11Y_RUNTIME_SOURCE_ROOT = path.resolve(
  path.dirname(PRELUDE_PATH),
  '../../modules/a11y/src'
);
export const ANATOMY_RUNTIME_SOURCE_ROOT = path.resolve(
  path.dirname(PRELUDE_PATH),
  '../../modules/anatomy/src'
);
export const BASE_RUNTIME_SOURCE_ROOT = path.resolve(
  path.dirname(PRELUDE_PATH),
  '../../modules/base/src'
);
export const COLLECTION_RUNTIME_SOURCE_ROOT = path.resolve(
  path.dirname(PRELUDE_PATH),
  '../../modules/collection/src'
);
export const EXPOSE_RUNTIME_SOURCE_ROOT = path.resolve(
  path.dirname(PRELUDE_PATH),
  '../../modules/expose/src'
);
export const STATE_RUNTIME_SOURCE_ROOT = path.resolve(
  path.dirname(PRELUDE_PATH),
  '../../modules/state/src'
);
export const TABLE_STRUCTURE_RUNTIME_SOURCE_ROOT = path.resolve(
  path.dirname(PRELUDE_PATH),
  '../../modules/table-structure/src'
);

const isRuntimeSourceDescendant = (root: string, resolved: string): boolean => {
  const relative = path.relative(root, resolved);
  return (
    relative !== '' &&
    relative !== '..' &&
    !relative.startsWith(`..${path.sep}`) &&
    !path.isAbsolute(relative)
  );
};

const MAX_TRUSTED_SOURCE_ENTRIES = 1024;
const trustedSourceCache = new Map<string, boolean>();

export function isTrustedRuntimeImplementationSource(fileName: string): boolean {
  const cached = trustedSourceCache.get(fileName);
  if (cached !== undefined) {
    trustedSourceCache.delete(fileName);
    trustedSourceCache.set(fileName, cached);
    return cached;
  }
  const resolved = path.resolve(ts.sys.realpath?.(fileName) ?? fileName);
  const trusted =
    isRuntimeSourceDescendant(CORE_RUNTIME_SOURCE_ROOT, resolved) ||
    isRuntimeSourceDescendant(TYPES_RUNTIME_SOURCE_ROOT, resolved) ||
    isRuntimeSourceDescendant(HOOKS_RUNTIME_SOURCE_ROOT, resolved) ||
    isRuntimeSourceDescendant(A11Y_RUNTIME_SOURCE_ROOT, resolved) ||
    isRuntimeSourceDescendant(ANATOMY_RUNTIME_SOURCE_ROOT, resolved) ||
    isRuntimeSourceDescendant(BASE_RUNTIME_SOURCE_ROOT, resolved) ||
    isRuntimeSourceDescendant(COLLECTION_RUNTIME_SOURCE_ROOT, resolved) ||
    isRuntimeSourceDescendant(EXPOSE_RUNTIME_SOURCE_ROOT, resolved) ||
    isRuntimeSourceDescendant(STATE_RUNTIME_SOURCE_ROOT, resolved) ||
    isRuntimeSourceDescendant(TABLE_STRUCTURE_RUNTIME_SOURCE_ROOT, resolved);
  trustedSourceCache.set(fileName, trusted);
  if (trustedSourceCache.size > MAX_TRUSTED_SOURCE_ENTRIES)
    trustedSourceCache.delete(trustedSourceCache.keys().next().value!);
  return trusted;
}

const AUTH_MODULE = '@proto.ui/core/authoring';
const SK = ts.SyntaxKind;
const TF = ts.TypeFlags;
const fnd = (suffix: string) => `C-COMPILER-FOUNDATION-0001-${suffix}`;

interface ProtoSourceLocation {
  file: string;
  line: number;
  column: number;
  length: number;
}
export interface ProtoDiagnostic {
  /** Static PUI_* codes are owned by diagnostic-catalog.ts; bridge and checked-IR codes stay open. */
  code: string;
  ruleId: string;
  criterion: string[];
  category: ProtoDiagnosticCategory;
  severity: 'error' | 'info';
  message: string;
  location?: ProtoSourceLocation;
  relatedLocations?: ProtoSourceLocation[];
  callChain?: string[];
  capabilityKey?: string;
  trackingRef?: string | null;
}
interface ProtoProgramOptions {
  rootNames: readonly string[];
  currentDirectory?: string;
  project?: string;
  compilerOptions?: ts.CompilerOptions;
  sourceOverrides?: Readonly<Record<string, string>>;
}
interface ProtoAnalysisOptions {
  target?: ProtoTarget;
}
interface ProtoFileAnalysisOptions extends ProtoProgramOptions, ProtoAnalysisOptions {}
interface ProtoClosureFile {
  path: string;
  sha256: string;
  byteLength: number;
  encoding: 'utf-8' | 'utf-16le' | 'utf-16be';
  sourceKind: 'disk' | 'override';
  role: 'source' | 'prelude';
}
interface ProtoMissingSource {
  reason: string;
  path?: string;
  from?: string;
  specifier?: string;
}
interface ProtoResolutionProbe {
  path: string;
  kind: 'file' | 'directory';
  exists: boolean;
}
export interface ProtoSourceClosure {
  algorithm: 'sha256';
  digest: string;
  configurationHash: string;
  complete: boolean;
  rootNames: string[];
  projectFile: string | null;
  files: ProtoClosureFile[];
  resolutionFiles: Omit<ProtoClosureFile, 'role'>[];
  resolutionProbes: ProtoResolutionProbe[];
  resolutions: {
    from: string;
    specifier: string;
    resolutionMode: 'import' | 'require' | null;
    resolvedPath: string | null;
  }[];
  missing: ProtoMissingSource[];
  compilerOptions: Record<string, unknown>;
  configuration: Record<string, unknown>;
}
interface ProtoTargetAnalysis {
  compilable: boolean;
  reason?: 'source-invalid' | 'analysis-incomplete' | 'backend-missing';
}
interface ProtoAnalysis {
  schemaVersion: 1;
  analysisConfigurationHash: string;
  languageVersion: '0.4';
  ruleSetVersion: string;
  compilerVersion: string;
  analysisComplete: boolean;
  sourceValid: boolean | null;
  selectedTarget?: ProtoTarget;
  diagnostics: ProtoDiagnostic[];
  sourceClosure: ProtoSourceClosure;
  targets: Record<ProtoTarget, ProtoTargetAnalysis>;
}
export class ProtoProjectError extends Error {
  resolutionFiles: Omit<ProtoClosureFile, 'role'>[] = [];
  resolutionProbes: ProtoResolutionProbe[] = [];
}

const sha256 = (data: string | Uint8Array) => createHash('sha256').update(data).digest('hex');
const compareCanonicalText = (left: string, right: string) =>
  left < right ? -1 : left > right ? 1 : 0;

function canonicalJson(value: unknown): string {
  if (typeof value === 'number' && Object.is(value, -0)) return '-0';
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (value && typeof value === 'object') {
    const body = Object.entries(value)
      .filter(([, item]) => item !== undefined && typeof item !== 'function')
      .sort(([a], [b]) => compareCanonicalText(a, b))
      .map(([key, item]) => `${JSON.stringify(key)}:${canonicalJson(item)}`);
    return `{${body.join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

// --- Closed-world Program construction & source closure ---

interface FileSnapshot extends Omit<ProtoClosureFile, 'role'> {
  text: string;
}
interface ProgramRecord {
  cwd: string;
  roots: string[];
  projectFile: string | null;
  files: Map<string, FileSnapshot>;
  missing: ProtoMissingSource[];
  missingLocations: Map<string, ProtoSourceLocation>;
  resolutions: ProtoSourceClosure['resolutions'];
  probes: Map<string, ProtoResolutionProbe>;
  options: ts.CompilerOptions;
}
const programRecords = new WeakMap<ts.Program, ProgramRecord>();

const ALLOWED_USER_OPTS = new Set(
  'target module moduleResolution baseUrl paths pathsBasePath rootDir rootDirs moduleDetection resolveJsonModule resolvePackageJsonExports resolvePackageJsonImports customConditions allowSyntheticDefaultImports esModuleInterop'.split(
    ' '
  )
);
const TRUE_OPTS =
  'noLib noEmit strict strictNullChecks noImplicitAny noImplicitThis strictFunctionTypes strictBindCallApply strictPropertyInitialization strictBuiltinIteratorReturn alwaysStrict useUnknownInCatchVariables allowNonTsExtensions allowImportingTsExtensions'.split(
    ' '
  );
const FALSE_OPTS =
  'noResolve noCheck skipLibCheck skipDefaultLibCheck allowJs checkJs incremental composite importHelpers'.split(
    ' '
  );

function mapsAuthoringModule(pattern: string): boolean {
  if (pattern === AUTH_MODULE) return true;
  const star = pattern.indexOf('*');
  return (
    pattern !== '*' &&
    star >= 0 &&
    star === pattern.lastIndexOf('*') &&
    AUTH_MODULE.length >= pattern.length - 1 &&
    AUTH_MODULE.startsWith(pattern.slice(0, star)) &&
    AUTH_MODULE.endsWith(pattern.slice(star + 1))
  );
}

// --- Compiler-owned declarations shared by every Program ---

const isPreludeDeclaration = (file: string): boolean =>
  isCanonicalTsPath(file, PRELUDE_PATH) || isCanonicalTsPath(file, AUTHORING_DECLARATIONS);

/** TypeScript's own list of the options that decide how a file is parsed and bound. */
const sourceFileOptionsKey = ts.createDocumentRegistry().getKeyForCompilationSettings;
const MAX_SHARED_DECLARATIONS = 16;
const sharedDeclarations = new Map<string, ts.SourceFile>();
// Non-prelude modules share one parse/bind per compilation-settings key, as TypeScript's own
// DocumentRegistry does. Each checker keeps its symbol and node links outside the tree, and every
// host callback below still records its probes, resolutions and missing entries per Program.
const MAX_SHARED_SOURCE_FILES = 256;
const sharedSourceFiles = new Map<string, ts.SourceFile>();

/**
 * One parsed and bound file for every Program that reads the same declaration text under the
 * same parse and bind options, as TypeScript's document registry shares them. A checker keeps
 * its results outside the tree. The key holds the digest of the text this Program read, so an
 * edited declaration never meets an earlier parse. The least recently used entry leaves at the
 * cap.
 */
function sharedSourceFile(
  cache: Map<string, ts.SourceFile>,
  cap: number,
  fileName: string,
  { sha256, text }: FileSnapshot,
  options: ts.CompilerOptions,
  parse: ts.ScriptTarget | ts.CreateSourceFileOptions
): ts.SourceFile {
  const key = [
    fileName,
    sha256,
    typeof parse === 'object' ? parse.impliedNodeFormat : undefined,
    // The base of `paths` follows the project and only decides module resolution.
    sourceFileOptionsKey({ ...options, pathsBasePath: undefined }),
  ].join('\0');
  const file = cache.get(key) ?? ts.createSourceFile(fileName, text, parse, true);
  cache.delete(key);
  cache.set(key, file);
  if (cache.size > cap) cache.delete(cache.keys().next().value!);
  return file;
}

function sharedDeclaration(
  fileName: string,
  snapshot: FileSnapshot,
  options: ts.CompilerOptions,
  parse: ts.ScriptTarget | ts.CreateSourceFileOptions
): ts.SourceFile {
  return sharedSourceFile(
    sharedDeclarations,
    MAX_SHARED_DECLARATIONS,
    fileName,
    snapshot,
    options,
    parse
  );
}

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
function semanticDiagnostics(program: ts.Program): readonly ts.Diagnostic[] {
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

export function createProtoProgram(input: ProtoProgramOptions): ts.Program {
  const cwd = path.resolve(input.currentDirectory ?? process.cwd());
  // createProtoProgram is synchronous, so kernel existence answers hold for this whole call.
  // recordProbe still runs on every callback in identical order; only duplicate syscalls are
  // skipped, and these Maps are cleared before returning so the host retains none of them.
  const absCache = new Map<string, string>();
  const abs = (file: string): string => {
    const cached = absCache.get(file);
    if (cached !== undefined) return cached;
    const resolved = path.resolve(cwd, file);
    absCache.set(file, resolved);
    return resolved;
  };
  const fileExistsCache = new Map<string, boolean>();
  const fileExistsOnDisk = (absPath: string): boolean => {
    const cached = fileExistsCache.get(absPath);
    if (cached !== undefined) return cached;
    const exists = ts.sys.fileExists(absPath);
    fileExistsCache.set(absPath, exists);
    return exists;
  };
  const directoryExistsCache = new Map<string, boolean>();
  const directoryExistsOnDisk = (absDir: string): boolean => {
    const cached = directoryExistsCache.get(absDir);
    if (cached !== undefined) return cached;
    const exists = ts.sys.directoryExists(absDir);
    directoryExistsCache.set(absDir, exists);
    return exists;
  };
  const roots = [...new Set(input.rootNames.map(abs))];
  const overrides = new Map<string, string>();
  for (const [key, text] of Object.entries(input.sourceOverrides ?? {})) {
    if (!path.isAbsolute(key)) throw new TypeError('sourceOverrides keys must be absolute paths.');
    overrides.set(abs(key), text);
  }
  if (overrides.has(abs(PRELUDE_PATH))) throw new TypeError('Prelude cannot be overridden.');

  const files = new Map<string, FileSnapshot>(),
    missing: ProtoMissingSource[] = [],
    missingLocations = new Map<string, ProtoSourceLocation>();
  const recordMissingLoc = (
    from: string | undefined,
    specifier: string | undefined,
    loc: ProtoSourceLocation
  ) => {
    const key = `${from ?? ''}\0${specifier ?? ''}`;
    if (!missingLocations.has(key)) missingLocations.set(key, loc);
  };
  const probes = new Map<string, ProtoResolutionProbe>(),
    failed = new Set<string>();
  const recordProbe = (kind: 'file' | 'directory', name: string, exists: boolean): boolean => {
    const absPath = abs(name),
      key = `${kind}\0${absPath}`,
      prev = probes.get(key);
    if (prev && prev.exists !== exists)
      missing.push({ path: absPath, reason: `${kind} lookup changed.` });
    else probes.set(key, { path: absPath, kind, exists });
    return exists;
  };
  const readSnapshot = (name: string): string | undefined => {
    const absPath = abs(name),
      cached = files.get(absPath);
    if (cached) return cached.text;
    if (failed.has(absPath)) return undefined;
    try {
      const override = overrides.get(absPath);
      if (override !== undefined && !override.isWellFormed())
        throw new Error('Unpaired surrogate.');
      const bytes = override === undefined ? readFileSync(absPath) : Buffer.from(override, 'utf8');
      const encoding: FileSnapshot['encoding'] =
        bytes[0] === 0xff && bytes[1] === 0xfe
          ? 'utf-16le'
          : bytes[0] === 0xfe && bytes[1] === 0xff
            ? 'utf-16be'
            : 'utf-8';
      const text = new TextDecoder(encoding, { fatal: true }).decode(bytes);
      files.set(absPath, {
        path: absPath,
        sha256: sha256(bytes),
        byteLength: bytes.length,
        encoding,
        sourceKind: override === undefined ? 'disk' : 'override',
        text,
      });
      return text;
    } catch (error) {
      failed.add(absPath);
      if (recordProbe('file', absPath, overrides.has(absPath) || fileExistsOnDisk(absPath)))
        missing.push({ path: absPath, reason: `Read failed: ${error}` });
      return undefined;
    }
  };
  const parseHost: ts.ParseConfigHost & {
    fileExists(n: string): boolean;
    directoryExists(d: string): boolean;
    getCurrentDirectory(): string;
  } = {
    ...ts.sys,
    useCaseSensitiveFileNames: ts.sys.useCaseSensitiveFileNames,
    getCurrentDirectory: () => cwd,
    readFile: readSnapshot,
    readDirectory: () => [],
    fileExists: (name) => {
      const absPath = abs(name);
      return recordProbe('file', name, overrides.has(absPath) || fileExistsOnDisk(absPath));
    },
    directoryExists: (dir) => {
      const absDir = abs(dir),
        prefix = absDir.endsWith(path.sep) ? absDir : `${absDir}${path.sep}`;
      for (const key of overrides.keys())
        if (key.startsWith(prefix)) return recordProbe('directory', absDir, true);
      return recordProbe('directory', absDir, directoryExistsOnDisk(absDir));
    },
  };

  let projectFile: string | null = null,
    projectOptions: ts.CompilerOptions = {};
  try {
    let configPath = input.project !== undefined ? abs(input.project) : undefined;
    if (input.project === undefined) {
      const found = new Set(
        [...new Set(roots.map((file) => path.dirname(file)))].map((dir) =>
          ts.findConfigFile(dir, parseHost.fileExists)
        )
      );
      if (found.size > 1) throw new ProtoProjectError('Multiple nearest projects; pass --project.');
      configPath = found.values().next().value;
    }
    if (configPath) {
      const readRes = ts.readConfigFile(configPath, parseHost.readFile);
      if (readRes.error)
        throw new ProtoProjectError(
          ts.flattenDiagnosticMessageText(readRes.error.messageText, '\n')
        );
      const parsed = ts.parseJsonConfigFileContent(
        readRes.config,
        parseHost,
        path.dirname(configPath),
        {},
        configPath
      );
      const errors = parsed.errors.filter((diag) => ![18003, 5023, 5025].includes(diag.code));
      if (errors.length > 0)
        throw new ProtoProjectError(
          errors.map((diag) => ts.flattenDiagnosticMessageText(diag.messageText, '\n')).join('\n')
        );
      projectOptions = parsed.options;
      projectFile = configPath;
    }
  } catch (error) {
    if (error instanceof ProtoProjectError) {
      error.resolutionFiles = [...files.values()].map(({ text: _, ...meta }) => meta);
      error.resolutionProbes = [...probes.values()];
    }
    throw error;
  }

  const userOpts: Record<string, unknown> = {};
  for (const [key, val] of Object.entries({ ...projectOptions, ...input.compilerOptions }))
    if (ALLOWED_USER_OPTS.has(key)) userOpts[key] = val;
  if (input.compilerOptions?.paths && input.compilerOptions.pathsBasePath === undefined)
    userOpts.pathsBasePath = cwd;
  const pathsOpt = (userOpts.paths as ts.MapLike<string[]> | undefined) ?? {};
  const authoringMappings = Object.entries(pathsOpt).filter(([pattern]) =>
    mapsAuthoringModule(pattern)
  );
  const hasDeclarationOverride =
    authoringMappings.length > 0 &&
    authoringMappings.every(([, targets]) => targets.every((target) => /\.d\.m?ts$/i.test(target)));
  if (!hasDeclarationOverride) {
    userOpts.paths = { ...pathsOpt, [AUTH_MODULE]: [AUTHORING_DECLARATIONS] };
  }
  let options: ts.CompilerOptions = {
    target: ts.ScriptTarget.ESNext,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    ...(userOpts as ts.CompilerOptions),
    types: [],
    typeRoots: [],
    ...Object.fromEntries(TRUE_OPTS.map((key) => [key, true])),
    ...Object.fromEntries(FALSE_OPTS.map((key) => [key, false])),
  };
  if (options.baseUrl) options.baseUrl = abs(options.baseUrl);
  options = JSON.parse(canonicalJson(options)) as ts.CompilerOptions;

  const stdlibDir = path.resolve(path.dirname(ts.getDefaultLibFilePath(options)));
  const realpathCache = new Map<string, string>(),
    ambientCache = new Map<string, boolean>();
  const isAmbient = (file: string): boolean => {
    const absPath = abs(file);
    const cached = ambientCache.get(absPath);
    if (cached !== undefined) return cached;
    let realPath = realpathCache.get(absPath);
    if (realPath === undefined) {
      realPath = fileExistsOnDisk(absPath) ? (ts.sys.realpath?.(absPath) ?? absPath) : absPath;
      realpathCache.set(absPath, realPath);
    }
    const real = path.resolve(realPath);
    const ambient =
      (path.dirname(real) === stdlibDir && /^lib(?:\..*)?\.d\.ts$/.test(path.basename(real))) ||
      (real.includes(`${path.sep}node_modules${path.sep}`) &&
        real.includes(`${path.sep}@types${path.sep}`));
    ambientCache.set(absPath, ambient);
    return ambient;
  };
  const record: ProgramRecord = {
    cwd,
    roots,
    options,
    projectFile,
    files,
    missing,
    missingLocations,
    resolutions: [],
    probes,
  };
  const host = ts.createCompilerHost(options, true);
  Object.assign(host, {
    getCurrentDirectory: parseHost.getCurrentDirectory,
    getDefaultLibFileName: () => PRELUDE_PATH,
    fileExists: parseHost.fileExists,
    directoryExists: parseHost.directoryExists,
    readFile: parseHost.readFile,
    writeFile: () => {
      throw new Error('Read-only compiler host.');
    },
  });
  host.getSourceFile = (name, languageVersion, onError) => {
    if (isAmbient(name)) {
      missing.push({ path: abs(name), reason: 'Ambient declaration disallowed.' });
      return undefined;
    }
    const text = readSnapshot(name);
    if (text === undefined) {
      onError?.(`Cannot read ${name}`);
      return undefined;
    }
    const absPath = abs(name),
      fileName = normalizeTsPath(absPath),
      sourceFile = isPreludeDeclaration(fileName)
        ? sharedDeclaration(fileName, files.get(absPath)!, options, languageVersion)
        : sharedSourceFile(
            sharedSourceFiles,
            MAX_SHARED_SOURCE_FILES,
            fileName,
            files.get(absPath)!,
            options,
            languageVersion
          );
    for (const ref of sourceFile.referencedFiles) {
      const target = normalizeTsPath(path.resolve(path.dirname(absPath), ref.fileName)),
        exists = host.fileExists(target);
      record.resolutions.push({
        from: absPath,
        specifier: ref.fileName,
        resolutionMode: null,
        resolvedPath: exists ? target : null,
      });
      if (!exists) {
        recordMissingLoc(absPath, ref.fileName, locationOf(sourceFile, ref.pos, ref.end - ref.pos));
        missing.push({
          from: absPath,
          specifier: ref.fileName,
          path: target,
          reason: 'Referenced file missing.',
        });
      }
    }
    for (const ref of sourceFile.libReferenceDirectives) {
      recordMissingLoc(absPath, ref.fileName, locationOf(sourceFile, ref.pos, ref.end - ref.pos));
      missing.push({ from: absPath, specifier: ref.fileName, reason: 'Lib reference disallowed.' });
    }
    for (const ref of sourceFile.typeReferenceDirectives) {
      recordMissingLoc(absPath, ref.fileName, locationOf(sourceFile, ref.pos, ref.end - ref.pos));
    }
    return sourceFile;
  };
  host.resolveModuleNameLiterals = (literals, fromFile, redirected, opts, sourceFile) =>
    literals.map((literal) => {
      const mode = ts.getModeForUsageLocation(sourceFile, literal, opts);
      const result = ts.resolveModuleName(
        literal.text,
        fromFile,
        opts,
        host,
        undefined,
        redirected,
        mode
      );
      const resolved = result.resolvedModule;
      record.resolutions.push({
        from: abs(fromFile),
        specifier: literal.text,
        resolutionMode:
          mode === ts.ModuleKind.ESNext
            ? 'import'
            : mode === ts.ModuleKind.CommonJS
              ? 'require'
              : null,
        resolvedPath: resolved ? abs(resolved.resolvedFileName) : null,
      });
      if (!resolved) {
        recordMissingLoc(
          abs(fromFile),
          literal.text,
          locationOf(sourceFile, literal.getStart(sourceFile), literal.getWidth(sourceFile))
        );
        missing.push({
          from: abs(fromFile),
          specifier: literal.text,
          reason: 'Unresolved module.',
        });
      }
      return result;
    });
  host.resolveTypeReferenceDirectives = (names, fromFile) =>
    names.map((entry) => {
      missing.push({
        from: fromFile ? abs(fromFile) : undefined,
        specifier: typeof entry === 'string' ? entry : entry.fileName,
        reason: 'Ambient types disallowed.',
      });
      return undefined;
    });

  // Authoring declarations resolve through module resolution (respecting project .d.ts overrides)
  // rather than an unconditional root, so compiler-owned authoring.d.ts never leaks into a project
  // source closure that maps @proto.ui/core/authoring elsewhere.
  const program = ts.createProgram({ rootNames: [PRELUDE_PATH, ...roots], options, host });
  for (const root of roots)
    if (!program.getSourceFile(root)) missing.push({ path: root, reason: 'Root missing.' });
  programRecords.set(program, record);
  absCache.clear();
  fileExistsCache.clear();
  directoryExistsCache.clear();
  realpathCache.clear();
  ambientCache.clear();
  return program;
}

function getProtoSourceClosure(program: ts.Program): ProtoSourceClosure {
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

// --- Shared AST & symbol helpers ---

const isWrapperNode = (node: ts.Node): boolean =>
  ts.isParenthesizedExpression(node) ||
  ts.isAsExpression(node) ||
  ts.isTypeAssertionExpression(node) ||
  ts.isSatisfiesExpression(node) ||
  ts.isNonNullExpression(node);
export const unwrapParent = (node: ts.Node): ts.Node => {
  while (node.parent && isWrapperNode(node.parent)) node = node.parent;
  return node;
};
export const unwrap = (expr: ts.Expression): ts.Expression => {
  while (isWrapperNode(expr)) expr = (expr as ts.ParenthesizedExpression).expression;
  return expr;
};
export const unalias = (checker: ts.TypeChecker, sym?: ts.Symbol) =>
  !sym ? undefined : sym.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(sym) : sym;
const hasMod = (node: ts.Node, kind: ts.SyntaxKind) =>
  ts.canHaveModifiers(node) && (ts.getModifiers(node)?.some((mod) => mod.kind === kind) ?? false);
const isRuntimeHandleType = (type: ts.Type, checker: ts.TypeChecker): boolean => {
  const symbol = type.aliasSymbol ?? type.getSymbol();
  return (
    /(?:Handle|Handles)(?:<|$)/.test(checker.typeToString(type)) &&
    symbol?.declarations?.some((decl) =>
      isTrustedRuntimeImplementationSource(decl.getSourceFile().fileName)
    ) === true
  );
};
export const isAuthHandle = (type: ts.Type, checker: ts.TypeChecker) => {
  const parts = type.isUnion()
    ? type.types.filter(
        (part) => !(part.flags & (ts.TypeFlags.Null | ts.TypeFlags.Undefined | ts.TypeFlags.Void))
      )
    : [type];
  if (parts.length > 0 && parts.every((part) => isRuntimeHandleType(part, checker))) return true;
  return parts.some((part) =>
    checker
      .getPropertiesOfType(part)
      .some(
        (prop) =>
          String(prop.escapedName).startsWith('__@kind@') &&
          prop.declarations?.some(
            (decl) =>
              isCanonicalTsPath(decl.getSourceFile().fileName, AUTHORING_DECLARATIONS) ||
              isTrustedRuntimeImplementationSource(decl.getSourceFile().fileName)
          ) === true
      )
  );
};

export const locationOf = (
  file: ts.SourceFile,
  start: number,
  length: number
): ProtoSourceLocation => {
  const pos = file.getLineAndCharacterOfPosition(Math.min(start, file.text.length));
  return { file: file.fileName, line: pos.line + 1, column: pos.character + 1, length };
};
export const nodeLoc = (node: ts.Node) =>
  locationOf(node.getSourceFile(), node.getStart(), node.getWidth());

export function staticPropertyName(name: ts.PropertyName): string | undefined {
  if (ts.isIdentifier(name) || ts.isStringLiteralLike(name) || ts.isNumericLiteral(name))
    return name.text;
  if (ts.isComputedPropertyName(name)) {
    const inner = unwrap(name.expression);
    if (ts.isStringLiteralLike(inner) || ts.isNumericLiteral(inner)) return inner.text;
  }
  return undefined;
}
export function getAuthoringExports(program: ts.Program): Map<ts.Symbol, string> {
  const map = new Map<ts.Symbol, string>(),
    checker = program.getTypeChecker();
  const authFile = program.getSourceFile(AUTHORING_DECLARATIONS),
    authMod = authFile && checker.getSymbolAtLocation(authFile);
  if (authMod)
    for (const sym of checker.getExportsOfModule(authMod)) {
      const target = unalias(checker, sym);
      if (target) map.set(target, sym.name);
    }
  return map;
}

// The source gate runs before setup. Follow immutable bindings, including the value of a
// shorthand property and the implementation behind an overload. Never execute a factory.
function sourceBinding(
  checker: ts.TypeChecker,
  expression: ts.Expression,
  key?: string
): ts.Node | undefined {
  const active = new Set<ts.Node>();
  function declaration(sym?: ts.Symbol): ts.Node | undefined {
    if (!sym) return undefined;
    const d =
      sym.declarations?.find((n) => ts.isFunctionDeclaration(n) && n.body) ?? sym.valueDeclaration;
    if (!d || active.has(d)) return undefined;
    active.add(d);
    try {
      if (ts.isExportAssignment(d)) return d.isExportEquals ? undefined : read(d.expression);
      if (ts.isVariableDeclaration(d) && d.initializer)
        return d.parent.flags & ts.NodeFlags.Const ? read(d.initializer) : undefined;
      if (
        ts.isBindingElement(d) &&
        ts.isObjectBindingPattern(d.parent) &&
        !d.initializer &&
        !d.dotDotDotToken
      ) {
        const owner = d.parent.parent,
          name = d.propertyName ?? (ts.isIdentifier(d.name) ? d.name : undefined);
        const field = name && staticPropertyName(name);
        if (
          ts.isVariableDeclaration(owner) &&
          owner.initializer &&
          owner.parent.flags & ts.NodeFlags.Const &&
          field !== undefined
        )
          return member(owner.initializer, field) ?? undefined;
      }
      return d;
    } finally {
      active.delete(d);
    }
  }
  // null proves a spread lacks the key. An unknown spread can override every previous entry.
  function member(receiver: ts.Expression, name: string): ts.Node | null | undefined {
    const base = read(receiver);
    if (base && ts.isObjectLiteralExpression(base)) {
      if (active.has(base)) return undefined;
      active.add(base);
      try {
        for (let i = base.properties.length - 1; i >= 0; i--) {
          const prop = base.properties[i]!;
          if (ts.isSpreadAssignment(prop)) {
            const value = member(prop.expression, name);
            if (value !== null) return value;
            continue;
          }
          const label = staticPropertyName(prop.name);
          if (label === undefined) return undefined;
          if (label !== name) continue;
          if (ts.isMethodDeclaration(prop)) return prop;
          if (ts.isPropertyAssignment(prop)) return read(prop.initializer);
          return ts.isShorthandPropertyAssignment(prop) ? read(prop.name) : undefined;
        }
        return null;
      } finally {
        active.delete(base);
      }
    }
    if (base && ts.isSourceFile(base)) {
      const mod = checker.getSymbolAtLocation(base);
      return (
        mod &&
        declaration(
          unalias(
            checker,
            checker.getExportsOfModule(mod).find((s) => s.name === name)
          )
        )
      );
    }
    // The authoring prelude declares operations without executable bodies. Only those
    // declarations may classify an operation through a receiver's checked interface.
    const decl = checker.getPropertyOfType(
      checker.getTypeAtLocation(receiver),
      name
    )?.valueDeclaration;
    return isCanonicalTsPath(decl?.getSourceFile().fileName ?? '', AUTHORING_DECLARATIONS)
      ? decl
      : undefined;
  }
  function read(expr: ts.Expression): ts.Node | undefined {
    const inner = unwrap(expr);
    if (ts.isIdentifier(inner)) return declaration(targetSymbol(checker, inner));
    if (ts.isPropertyAccessExpression(inner))
      return member(inner.expression, inner.name.text) ?? undefined;
    if (ts.isElementAccessExpression(inner)) {
      const index = unwrap(inner.argumentExpression);
      return ts.isStringLiteralLike(index)
        ? (member(inner.expression, index.text) ?? undefined)
        : undefined;
    }
    return inner;
  }
  return key === undefined ? read(expression) : (member(expression, key) ?? undefined);
}

export function getAuthoringName(
  checker: ts.TypeChecker,
  authExports: ReadonlyMap<ts.Symbol, string>,
  expr: ts.Expression
): string | undefined {
  const d = sourceBinding(checker, expr);
  if (!d || !(ts.isFunctionDeclaration(d) || ts.isVariableDeclaration(d)) || !d.name)
    return undefined;
  const symbol = checker.getSymbolAtLocation(d.name);
  if (isCanonicalTsPath(d.getSourceFile().fileName, AUTHORING_DECLARATIONS))
    return symbol && authExports.get(symbol);
  const name = ts.isIdentifier(d.name) ? d.name.text : undefined;
  if (
    !isTrustedRuntimeImplementationSource(d.getSourceFile().fileName) ||
    name === undefined ||
    ![...authExports.values()].includes(name)
  )
    return undefined;
  return name;
}

// --- Write targets & persistent capture analysis ---

function isDestructuringLhs(expr: ts.Expression): boolean {
  for (let cur: ts.Node = expr; cur.parent; ) {
    const parent = cur.parent;
    if (isWrapperNode(parent) || ts.isArrayLiteralExpression(parent)) cur = parent;
    else if (
      (ts.isPropertyAssignment(parent) && parent.initializer === cur) ||
      ((ts.isSpreadAssignment(parent) || ts.isSpreadElement(parent)) && parent.expression === cur)
    )
      cur = parent.parent;
    else
      return (
        (ts.isBinaryExpression(parent) &&
          parent.operatorToken.kind === SK.EqualsToken &&
          parent.left === cur) ||
        ((ts.isForInStatement(parent) || ts.isForOfStatement(parent)) && parent.initializer === cur)
      );
  }
  return false;
}

function collectWriteTargets(expr: ts.Expression, into: ts.Expression[]): void {
  const inner = unwrap(expr);
  if (ts.isObjectLiteralExpression(inner)) {
    for (const prop of inner.properties) {
      if (ts.isPropertyAssignment(prop))
        collectWriteTargets(
          ts.isBinaryExpression(prop.initializer) &&
            prop.initializer.operatorToken.kind === SK.EqualsToken
            ? prop.initializer.left
            : prop.initializer,
          into
        );
      else if (ts.isShorthandPropertyAssignment(prop)) into.push(prop.name);
      else if (ts.isSpreadAssignment(prop)) collectWriteTargets(prop.expression, into);
    }
  } else if (ts.isArrayLiteralExpression(inner)) {
    for (const elem of inner.elements)
      if (!ts.isOmittedExpression(elem))
        collectWriteTargets(
          ts.isSpreadElement(elem)
            ? elem.expression
            : ts.isBinaryExpression(elem) && elem.operatorToken.kind === SK.EqualsToken
              ? elem.left
              : elem,
          into
        );
  } else into.push(inner);
}

export function writtenTargets(node: ts.Node): ts.Expression[] {
  let root: ts.Expression | undefined;
  if (
    ts.isBinaryExpression(node) &&
    node.operatorToken.kind >= SK.FirstAssignment &&
    node.operatorToken.kind <= SK.LastAssignment
  ) {
    const parent = node.parent;
    if (
      node.operatorToken.kind === SK.EqualsToken &&
      ((ts.isPropertyAssignment(parent) &&
        parent.initializer === node &&
        ts.isObjectLiteralExpression(parent.parent) &&
        isDestructuringLhs(parent.parent)) ||
        (ts.isArrayLiteralExpression(parent) && isDestructuringLhs(parent)))
    )
      return [];
    root = node.left;
  } else if (
    (ts.isPrefixUnaryExpression(node) || ts.isPostfixUnaryExpression(node)) &&
    (node.operator === SK.PlusPlusToken || node.operator === SK.MinusMinusToken)
  )
    root = node.operand;
  else if (
    (ts.isForInStatement(node) || ts.isForOfStatement(node)) &&
    !ts.isVariableDeclarationList(node.initializer)
  )
    root = node.initializer;
  if (!root) return [];
  const targets: ts.Expression[] = [];
  collectWriteTargets(root, targets);
  return targets;
}

function mutatedMember(node: ts.Node): ts.Expression | undefined {
  if (ts.isDeleteExpression(node)) {
    const inner = unwrap(node.expression);
    return ts.isPropertyAccessExpression(inner) || ts.isElementAccessExpression(inner)
      ? inner
      : undefined;
  }
  return writtenTargets(node).find(
    (target) => ts.isPropertyAccessExpression(target) || ts.isElementAccessExpression(target)
  );
}

const enclosingFunction = (node: ts.Node): ts.Node | undefined => {
  for (let cur = node.parent; cur; cur = cur.parent) if (ts.isFunctionLike(cur)) return cur;
  return undefined;
};
const targetSymbol = (checker: ts.TypeChecker, id: ts.Identifier) =>
  unalias(
    checker,
    ts.isShorthandPropertyAssignment(id.parent)
      ? checker.getShorthandAssignmentValueSymbol(id.parent)
      : checker.getSymbolAtLocation(id)
  );

const NON_VALUE_PARENTS = new Set([
  SK.FunctionDeclaration,
  SK.FunctionExpression,
  SK.ClassDeclaration,
  SK.VariableDeclaration,
  SK.Parameter,
  SK.BindingElement,
  SK.MethodDeclaration,
  SK.PropertyAssignment,
  SK.PropertyAccessExpression,
  SK.ImportSpecifier,
  SK.ImportClause,
  SK.NamespaceImport,
]);
const isNonValueId = (id: ts.Identifier) => {
  const parent = id.parent;
  return Boolean(
    parent &&
    (('name' in parent && parent.name === id && NON_VALUE_PARENTS.has(parent.kind)) ||
      ts.isExportSpecifier(parent) ||
      ((ts.isBindingElement(parent) || ts.isImportSpecifier(parent)) &&
        parent.propertyName === id) ||
      ((ts.isLabeledStatement(parent) ||
        ts.isBreakStatement(parent) ||
        ts.isContinueStatement(parent)) &&
        parent.label === id))
  );
};
const collectBindSyms = (checker: ts.TypeChecker, name: ts.BindingName, out: Set<ts.Symbol>) => {
  if (ts.isIdentifier(name)) {
    const sym = checker.getSymbolAtLocation(name);
    if (sym) out.add(sym);
  } else
    for (const elem of name.elements)
      if (!ts.isOmittedExpression(elem)) collectBindSyms(checker, elem.name, out);
};

function sameSegmentFunctions(
  checker: ts.TypeChecker,
  scope: ts.Node
): ReadonlySet<ts.Node | undefined> {
  interface Candidate {
    fn: ts.FunctionLikeDeclaration;
    site?: ts.CallExpression;
    callers: Set<ts.Node | undefined>;
    escaped: boolean;
  }
  const candidates = new Map<ts.Node, Candidate>(),
    bySymbol = new Map<ts.Symbol, Candidate>(),
    aliases: ts.VariableDeclaration[] = [];
  const skipType = (node: ts.Node) =>
    ts.isTypeNode(node) || ts.isTypeAliasDeclaration(node) || ts.isInterfaceDeclaration(node);
  const register = (
    fn: ts.FunctionLikeDeclaration,
    syms: (ts.Symbol | undefined)[],
    site?: ts.CallExpression
  ) => {
    const cand: Candidate = {
      fn,
      site,
      callers: new Set(site ? [enclosingFunction(site)] : []),
      escaped: false,
    };
    candidates.set(fn, cand);
    for (const sym of syms) if (sym) bySymbol.set(sym, cand);
  };
  const scan = (node: ts.Node) => {
    if (skipType(node)) return;
    if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.initializer &&
      ts.isVariableDeclarationList(node.parent) &&
      node.parent.flags & ts.NodeFlags.Const &&
      !(ts.isVariableStatement(node.parent.parent) && hasMod(node.parent.parent, SK.ExportKeyword))
    )
      aliases.push(node);
    if (
      node !== scope &&
      (ts.isFunctionDeclaration(node) ||
        ts.isFunctionExpression(node) ||
        ts.isArrowFunction(node)) &&
      !node.asteriskToken &&
      !hasMod(node, SK.AsyncKeyword)
    ) {
      const ownSym =
        (ts.isFunctionDeclaration(node) || ts.isFunctionExpression(node)) && node.name
          ? checker.getSymbolAtLocation(node.name)
          : undefined;
      if (ts.isFunctionDeclaration(node)) {
        if (!hasMod(node, SK.ExportKeyword) && ownSym) register(node, [ownSym]);
      } else {
        const wrapped = unwrapParent(node),
          parent = wrapped.parent;
        if (parent && ts.isCallExpression(parent) && parent.expression === wrapped)
          register(node, [ownSym], parent);
        else if (
          parent &&
          ts.isVariableDeclaration(parent) &&
          parent.initializer === wrapped &&
          ts.isIdentifier(parent.name) &&
          ts.isVariableDeclarationList(parent.parent) &&
          ts.isVariableStatement(parent.parent.parent) &&
          !hasMod(parent.parent.parent, SK.ExportKeyword)
        ) {
          const holderSym = checker.getSymbolAtLocation(parent.name);
          if (holderSym) register(node, [holderSym, ownSym]);
        }
      }
    }
    ts.forEachChild(node, scan);
  };
  scan(scope);
  if (bySymbol.size > 0) {
    const aliasInits = new Set<ts.Identifier>();
    for (let added = true; added; ) {
      added = false;
      for (const decl of aliases) {
        const aliasSym = checker.getSymbolAtLocation(decl.name),
          init = unwrap(decl.initializer!);
        if (!aliasSym || bySymbol.has(aliasSym) || !ts.isIdentifier(init)) continue;
        const cand = bySymbol.get(targetSymbol(checker, init)!);
        if (cand) {
          bySymbol.set(aliasSym, cand);
          aliasInits.add(init);
          cand.callers.add(enclosingFunction(decl));
          added = true;
        }
      }
    }
    const inspect = (node: ts.Node) => {
      if (skipType(node)) return;
      if (ts.isExportSpecifier(node) && !node.isTypeOnly && !node.parent.parent.isTypeOnly) {
        const exported = node.propertyName ?? node.name,
          cand = ts.isIdentifier(exported)
            ? bySymbol.get(targetSymbol(checker, exported)!)
            : undefined;
        if (cand) cand.escaped = true;
      } else if (ts.isIdentifier(node) && !isNonValueId(node) && !aliasInits.has(node)) {
        const cand = bySymbol.get(targetSymbol(checker, node)!);
        if (cand) {
          const wrapped = unwrapParent(node);
          if (
            wrapped.parent &&
            ts.isCallExpression(wrapped.parent) &&
            wrapped.parent.expression === wrapped
          )
            cand.callers.add(enclosingFunction(wrapped.parent));
          else cand.escaped = true;
        }
      }
      ts.forEachChild(node, inspect);
    };
    inspect(scope);
  }
  const same = new Set<ts.Node | undefined>([ts.isSourceFile(scope) ? undefined : scope]);
  for (const cand of candidates.values()) if (!cand.escaped) same.add(cand.fn);
  for (let changed = true; changed; ) {
    changed = false;
    for (const cand of candidates.values()) {
      if (
        same.has(cand.fn) &&
        (!same.has(enclosingFunction(cand.fn)) ||
          (cand.site && !same.has(enclosingFunction(cand.site))) ||
          [...cand.callers].some((c) => !same.has(c)))
      ) {
        same.delete(cand.fn);
        changed = true;
      }
    }
  }
  return same;
}

function findPersistentCapture(
  checker: ts.TypeChecker,
  list: ts.VariableDeclarationList,
  scope: ts.Node
) {
  const symbols = new Set<ts.Symbol>();
  list.declarations.forEach((decl) => collectBindSyms(checker, decl.name, symbols));
  if (symbols.size === 0) return undefined;
  const same = sameSegmentFunctions(checker, scope);
  let found: { write: ts.Node; target: ts.Identifier } | undefined;
  const walk = (node: ts.Node) => {
    if (found) return;
    for (const target of writtenTargets(node)) {
      if (
        ts.isIdentifier(target) &&
        symbols.has(targetSymbol(checker, target)!) &&
        !same.has(enclosingFunction(node))
      ) {
        found = { write: node, target };
        return;
      }
    }
    ts.forEachChild(node, walk);
  };
  walk(scope);
  return found;
}

function describeClosure(fn?: ts.Node): string {
  if (!fn) return 'module initialization';
  const parent = fn.parent,
    kinds: Record<string, string> = {
      action: 'action',
      task: 'task',
      derive: 'derivation',
      provide: 'Context provider',
    };
  if (
    ts.isCallExpression(parent) &&
    parent.arguments.includes(fn as ts.Expression) &&
    ts.isPropertyAccessExpression(parent.expression) &&
    kinds[parent.expression.name.text]
  ) {
    const label = kinds[parent.expression.name.text]!;
    return parent.arguments[0] && ts.isStringLiteralLike(parent.arguments[0])
      ? `${label} "${parent.arguments[0].text}"`
      : label;
  }
  const fnName = (node: ts.Node) => {
    const own = (node as ts.FunctionLikeDeclaration).name;
    if (own && (ts.isIdentifier(own) || ts.isStringLiteralLike(own))) return own.text;
    const holder = node.parent;
    return (ts.isVariableDeclaration(holder) || ts.isPropertyAssignment(holder)) &&
      holder.initializer === node &&
      (ts.isIdentifier(holder.name) || ts.isStringLiteralLike(holder.name))
      ? holder.name.text
      : undefined;
  };
  if (
    ts.isReturnStatement(parent) &&
    enclosingFunction(parent) &&
    fnName(enclosingFunction(parent)!) === 'setup'
  )
    return 'the view';
  const name = fnName(fn);
  return name === 'setup'
    ? 'setup'
    : name
      ? `function "${name}"`
      : `the closure on line ${fn.getSourceFile().getLineAndCharacterOfPosition(fn.getStart()).line + 1}`;
}

function persistentCaptureMessage(
  checker: ts.TypeChecker,
  capture: { write: ts.Node; target: ts.Identifier }
): string {
  const migration = 'Declare it with def.state.define and write it through run.set or task.set.';
  const sym = targetSymbol(checker, capture.target),
    decl = sym?.valueDeclaration;
  if (!sym || !decl) return `This binding outlives the writing invocation. ${migration}`;
  const owner = enclosingFunction(decl),
    writer = enclosingFunction(capture.write),
    declName = (decl as ts.VariableDeclaration).name,
    readers: (ts.Node | undefined)[] = [];
  const isAssignLhs = (ref: ts.Identifier) => {
    let cur: ts.Node = ts.isShorthandPropertyAssignment(ref.parent) ? ref.parent : ref;
    for (;;) {
      const parent = cur.parent;
      if (
        isWrapperNode(parent) ||
        ts.isObjectLiteralExpression(parent) ||
        ts.isArrayLiteralExpression(parent) ||
        (ts.isPropertyAssignment(parent) && parent.initializer === cur)
      )
        cur = parent;
      else
        return (
          ts.isBinaryExpression(parent) &&
          parent.operatorToken.kind === SK.EqualsToken &&
          parent.left === cur
        );
    }
  };
  const scan = (node: ts.Node) => {
    if (
      ts.isIdentifier(node) &&
      node !== declName &&
      !isAssignLhs(node) &&
      targetSymbol(checker, node) === sym
    )
      readers.push(enclosingFunction(node));
    ts.forEachChild(node, scan);
  };
  scan(decl.getSourceFile());
  const otherReader = readers.find((reader) => reader !== writer && reader !== owner);
  const readPart =
    otherReader !== undefined
      ? ` and read by ${describeClosure(otherReader)}`
      : readers.includes(writer)
        ? ' and read by its next invocation'
        : '';
  return `${owner ? 'Setup binding' : 'Module binding'} "${capture.target.text}" is written by ${describeClosure(writer)}${readPart}, so it outlives one synchronous segment. ${migration}`;
}

function collectSetupFunctions(
  program: ts.Program,
  authExports: ReadonlyMap<ts.Symbol, string>
): ReadonlySet<ts.Node> {
  const checker = program.getTypeChecker(),
    setups = new Set<ts.Node>();
  const visit = (node: ts.Node) => {
    if (
      ts.isCallExpression(node) &&
      node.arguments.length >= 1 &&
      /^(definePrototype|defineAsHook)$/.test(
        getAuthoringName(checker, authExports, node.expression) ?? ''
      )
    ) {
      const fn = sourceBinding(checker, node.arguments[0]!, 'setup');
      if (fn && ts.isFunctionLike(fn)) setups.add(fn);
    }
    ts.forEachChild(node, visit);
  };
  for (const file of program.getSourceFiles())
    if (!file.isDeclarationFile && !isTrustedRuntimeImplementationSource(file.fileName))
      visit(file);
  return setups;
}

// --- Type-domain classification & 7 Proto lint rules ---

type Domain =
  | 'boolean'
  | 'number'
  | 'string'
  | 'bigint'
  | 'symbol'
  | 'null'
  | 'undefined'
  | 'object'
  | 'unknown'
  | 'never';
const PRIMITIVE_FLAGS =
  TF.BooleanLike |
  TF.NumberLike |
  TF.StringLike |
  TF.BigIntLike |
  TF.ESSymbolLike |
  TF.Null |
  TF.Undefined |
  TF.Void |
  TF.Never;

function typeDomains(
  type: ts.Type,
  checker: ts.TypeChecker,
  seen = new Set<ts.Type>()
): Set<Domain> {
  if (seen.has(type)) return new Set(['unknown']);
  seen.add(type);
  if (type.isUnion())
    return new Set(type.types.flatMap((part) => [...typeDomains(part, checker, new Set(seen))]));
  if (type.isIntersection()) {
    const parts = type.types.map((part) => typeDomains(part, checker, new Set(seen)));
    return (
      parts.find((part) => [...part].some((dom) => dom !== 'object' && dom !== 'unknown')) ??
      new Set(['object'])
    );
  }
  const flags = type.flags;
  if (flags & TF.TypeParameter) {
    const constraint = checker.getBaseConstraintOfType(type);
    return constraint ? typeDomains(constraint, checker, seen) : new Set(['unknown']);
  }
  return new Set([
    flags & TF.BooleanLike
      ? 'boolean'
      : flags & TF.NumberLike
        ? 'number'
        : flags & TF.StringLike
          ? 'string'
          : flags & TF.BigIntLike
            ? 'bigint'
            : flags & TF.ESSymbolLike
              ? 'symbol'
              : flags & TF.Null
                ? 'null'
                : flags & (TF.Undefined | TF.Void)
                  ? 'undefined'
                  : flags & TF.Never
                    ? 'never'
                    : flags & TF.Object
                      ? 'object'
                      : 'unknown',
  ]);
}

const isOnly = (doms: Set<Domain>, wanted: Domain) => doms.size === 1 && doms.has(wanted);
const isUnknown = (doms: Set<Domain>) => doms.has('unknown') || doms.has('never');
const hasPrimitive = (type: ts.Type, seen = new Set<ts.Type>()): boolean =>
  seen.has(type)
    ? false
    : (seen.add(type),
      Boolean(type.flags & PRIMITIVE_FLAGS) ||
        (type.isIntersection()
          ? type.types.some((p) => hasPrimitive(p, new Set(seen)))
          : type.isUnion()
            ? type.types.every((p) => hasPrimitive(p, new Set(seen)))
            : false));
const isCompositeOperand = (
  type: ts.Type,
  checker: ts.TypeChecker,
  seen = new Set<ts.Type>()
): boolean =>
  seen.has(type)
    ? false
    : (seen.add(type),
      type.isUnion()
        ? type.types.some((p) => isCompositeOperand(p, checker, new Set(seen)))
        : type.isIntersection()
          ? !isAuthHandle(type, checker) &&
            !hasPrimitive(type) &&
            type.types.some((p) => isCompositeOperand(p, checker, new Set(seen)))
          : type.flags & TF.TypeParameter
            ? type.getConstraint()
              ? isCompositeOperand(type.getConstraint()!, checker, seen)
              : false
            : Boolean(type.flags & TF.Object) && !isAuthHandle(type, checker));

const NUMERIC_OPS = new Set([
  SK.MinusToken,
  SK.AsteriskToken,
  SK.SlashToken,
  SK.PercentToken,
  SK.AsteriskAsteriskToken,
  SK.MinusEqualsToken,
  SK.AsteriskEqualsToken,
  SK.SlashEqualsToken,
  SK.PercentEqualsToken,
  SK.AsteriskAsteriskEqualsToken,
  SK.AmpersandToken,
  SK.BarToken,
  SK.CaretToken,
  SK.LessThanLessThanToken,
  SK.GreaterThanGreaterThanToken,
  SK.GreaterThanGreaterThanGreaterThanToken,
  SK.AmpersandEqualsToken,
  SK.BarEqualsToken,
  SK.CaretEqualsToken,
  SK.LessThanLessThanEqualsToken,
  SK.GreaterThanGreaterThanEqualsToken,
  SK.GreaterThanGreaterThanGreaterThanEqualsToken,
]);
const COMPARE_OPS = new Set([
  SK.LessThanToken,
  SK.GreaterThanToken,
  SK.LessThanEqualsToken,
  SK.GreaterThanEqualsToken,
]);
const EQUALITY_OPS = new Set([
  SK.EqualsEqualsToken,
  SK.ExclamationEqualsToken,
  SK.EqualsEqualsEqualsToken,
  SK.ExclamationEqualsEqualsToken,
]);
const DEFINITE_TS_ERRORS = new Set([
  2300, 2305, 2322, 2345, 2349, 2351, 2353, 2393, 2416, 2430, 2451, 2554, 2555,
]);

function checkPureCallable(
  checker: ts.TypeChecker,
  decl: ts.Node | undefined,
  site: ts.Node,
  isResp: boolean,
  report: (node: ts.Node, msg: string, chain: readonly string[], sites: readonly ts.Node[]) => void
): void {
  const visited = new Set<ts.Node>();
  const labelOf = (fn: ts.Node | undefined, fallback: ts.Node): string => {
    if (fn && ts.isFunctionLike(fn)) {
      const own = fn.name;
      if (own && (ts.isIdentifier(own) || ts.isStringLiteralLike(own))) return own.text;
      const parent = fn.parent;
      if (
        parent &&
        (ts.isVariableDeclaration(parent) || ts.isPropertyAssignment(parent)) &&
        parent.initializer === fn &&
        (ts.isIdentifier(parent.name) || ts.isStringLiteralLike(parent.name))
      ) {
        return parent.name.text;
      }
    }
    if (ts.isCallExpression(fallback)) return fallback.expression.getText();
    return fallback.getText().slice(0, 40);
  };
  const check = (
    fn: ts.Node | undefined,
    at: ts.Node,
    chain: readonly string[],
    sites: readonly ts.Node[]
  ) => {
    if (
      !fn ||
      !ts.isFunctionLike(fn) ||
      !('body' in fn) ||
      !fn.body ||
      fn.getSourceFile().isDeclarationFile
    ) {
      if (isResp) report(at, 'Input response may only call checked pure code.', chain, sites);
      return;
    }
    if (visited.has(fn)) return;
    visited.add(fn);
    const nextChain = [...chain, labelOf(fn, at)];
    const nextSites = [...sites, at];
    if (hasMod(fn, SK.AsyncKeyword))
      report(
        fn,
        isResp ? 'Input response must be synchronous.' : 'Derivation must be synchronous.',
        nextChain,
        nextSites
      );
    const walk = (node: ts.Node) => {
      if (ts.isFunctionLike(node)) return;
      if (ts.isAwaitExpression(node))
        report(
          node,
          isResp ? 'Input response cannot await.' : 'Pure derivation cannot await.',
          nextChain,
          nextSites
        );
      if (ts.isCallExpression(node)) {
        const callee = sourceBinding(checker, node.expression);
        if (callee && isCanonicalTsPath(callee.getSourceFile().fileName, AUTHORING_DECLARATIONS)) {
          const iface =
            ts.isMethodSignature(callee) && ts.isInterfaceDeclaration(callee.parent)
              ? callee.parent.name.text
              : '';
          const method = ts.isMethodSignature(callee) ? callee.name.getText() : '';
          const ok =
            ((iface === 'InputReadContext' || iface === 'ReadContext') && method === 'get') ||
            iface === 'TextOperations' ||
            (ts.isFunctionDeclaration(callee) && /^(equals|tw)$/.test(callee.name?.text ?? ''));
          if (!ok)
            report(
              node,
              'Pure function cannot perform side effects.',
              [...nextChain, method || node.expression.getText()],
              nextSites
            );
        } else if (
          !callee &&
          ts.isPropertyAccessExpression(node.expression) &&
          /^(set|emit|start|cancel)$/.test(node.expression.name.text)
        )
          report(
            node,
            'Pure function cannot perform side effects.',
            [...nextChain, node.expression.name.text],
            nextSites
          );
        else check(callee, node, nextChain, nextSites);
      }
      ts.forEachChild(node, walk);
    };
    walk(fn.body);
  };
  check(decl, site, [], []);
}

const analysisCache = new WeakMap<
  ts.Program,
  Omit<ProtoAnalysis, 'analysisConfigurationHash' | 'selectedTarget'>
>();

export function analyzeProtoProgram(
  program: ts.Program,
  input: ProtoAnalysisOptions = {}
): ProtoAnalysis {
  if (input.target !== undefined && !PROTO_TARGETS.includes(input.target))
    throw new TypeError(`Unknown target: ${input.target}`);
  const cached = analysisCache.get(program);
  if (cached) {
    return {
      ...cached,
      analysisConfigurationHash:
        input.target === undefined
          ? cached.sourceClosure.configurationHash
          : sha256(
              canonicalJson({ ...cached.sourceClosure.configuration, selectedTarget: input.target })
            ),
      ...(input.target ? { selectedTarget: input.target } : {}),
    };
  }
  const closure = getProtoSourceClosure(program),
    checker = program.getTypeChecker();
  const diagnostics: ProtoDiagnostic[] = [],
    handledAccess = new Set<ts.Node>();

  const contextOf = (node?: ts.Node): Pick<ProtoDiagnostic, 'relatedLocations' | 'callChain'> => {
    if (!node) return {};
    const subj = ts.isCallExpression(node) ? node.expression : node;
    const sym = unalias(
      checker,
      checker.getSymbolAtLocation(subj) ??
        (ts.isPropertyAccessExpression(subj) ? checker.getSymbolAtLocation(subj.name) : undefined)
    );
    return sym
      ? {
          relatedLocations: (sym.declarations ?? [])
            .filter((d) => !isCanonicalTsPath(d.getSourceFile().fileName, PRELUDE_PATH))
            .map(nodeLoc),
          callChain: [sym.getName()],
        }
      : {};
  };
  const reportInvalid = (
    ruleKey: keyof typeof DIAGNOSTIC_RULES,
    message: string,
    node: ts.Node,
    extra?: { callChain?: readonly string[]; relatedNodes?: readonly ts.Node[] }
  ) => {
    if (isTrustedRuntimeImplementationSource(node.getSourceFile().fileName)) return;
    const [code, ruleId, criteria] = DIAGNOSTIC_RULES[ruleKey];
    const ctx = contextOf(node);
    const rawRelated = extra?.relatedNodes?.length
      ? [
          ...extra.relatedNodes
            .filter((n) => !isCanonicalTsPath(n.getSourceFile().fileName, PRELUDE_PATH))
            .map(nodeLoc),
          ...(ctx.relatedLocations ?? []),
        ]
      : ctx.relatedLocations;
    const related =
      rawRelated === undefined
        ? undefined
        : [...new Map(rawRelated.map((loc) => [JSON.stringify(loc), loc])).values()];
    const callChain = extra?.callChain?.length ? [...extra.callChain] : ctx.callChain;
    diagnostics.push({
      code,
      ruleId,
      criterion: criteria.map(fnd),
      category: 'source-invalid',
      severity: 'error',
      message,
      location: nodeLoc(node),
      ...(related !== undefined ? { relatedLocations: related } : {}),
      ...(callChain !== undefined ? { callChain } : {}),
    });
  };
  const reportMissing = (
    capabilityKey: string,
    message: string,
    node?: ts.Node,
    ruleId = 'proto/complete-analysis',
    criterion = [fnd('COMPLETE')]
  ) => {
    if (node && isTrustedRuntimeImplementationSource(node.getSourceFile().fileName)) return;
    diagnostics.push({
      code: DIAGNOSTIC_CODES.compilerMissing,
      ruleId,
      criterion,
      category: 'compiler-missing',
      severity: 'info',
      message,
      ...(node ? { location: nodeLoc(node), ...contextOf(node) } : {}),
      capabilityKey,
      trackingRef: null,
    });
  };
  const typeAt = (node: ts.Node) => checker.getTypeAtLocation(node);
  const typeText = (node: ts.Node) => checker.typeToString(typeAt(node));
  const domsOf = (node: ts.Node) => typeDomains(typeAt(node), checker);
  const requireScalar = (expr: ts.Expression, expected: 'boolean' | 'number', op?: string) => {
    const doms = domsOf(expr);
    if (isUnknown(doms) || (expected === 'number' && doms.size > 1)) {
      if (!isOnly(doms, 'never'))
        reportMissing(
          expected === 'boolean' ? 'frontend/condition-domain' : 'frontend/numeric-operand-domain',
          `${op ?? 'Condition'} domain unresolved.`,
          expr,
          expected === 'boolean' ? 'proto/explicit-bool-condition' : 'proto/no-implicit-coercion',
          [fnd('VALUES')]
        );
    } else if (!isOnly(doms, expected)) {
      reportInvalid(
        expected === 'boolean' ? 'bool' : 'coer',
        expected === 'boolean'
          ? `Condition needs boolean (got ${typeText(expr)}); write an explicit predicate.`
          : `Numeric ${op} needs number, got ${typeText(expr)}.`,
        expr
      );
    }
  };
  const isStringType = (type: ts.Type) =>
    isOnly(typeDomains(type, checker), 'string') ||
    (type.symbol?.getName() === 'String' &&
      type.symbol.declarations?.some((d) =>
        isCanonicalTsPath(d.getSourceFile().fileName, PRELUDE_PATH)
      ) === true);
  const setups = collectSetupFunctions(program, getAuthoringExports(program));

  const visit = (node: ts.Node) => {
    if (ts.isCallExpression(node)) {
      const decl = sourceBinding(checker, node.expression);
      if (
        decl &&
        isCanonicalTsPath(decl.getSourceFile().fileName, AUTHORING_DECLARATIONS) &&
        ts.isMethodSignature(decl) &&
        ts.isInterfaceDeclaration(decl.parent)
      ) {
        const iface = decl.parent.name.text,
          method = decl.name.getText();
        if (iface === 'EventDefinition' && node.arguments.length === 3) {
          const response = node.arguments[2]!;
          if (typeAt(response).getProperty('preventDefault'))
            checkPureCallable(
              checker,
              sourceBinding(checker, response, 'preventDefault'),
              response,
              true,
              (site, msg, chain, sites) =>
                reportInvalid('resp', msg, site, { callChain: chain, relatedNodes: sites })
            );
        } else if (
          ((iface === 'Definition' && method === 'derive') ||
            (iface === 'ContextDefinition' && method === 'provide')) &&
          node.arguments[1]
        ) {
          const callback = node.arguments[1];
          checkPureCallable(
            checker,
            sourceBinding(checker, callback),
            callback,
            false,
            (site, msg, chain, sites) =>
              reportInvalid('pure', msg, site, { callChain: chain, relatedNodes: sites })
          );
        }
      }
    }
    if (
      (ts.isAsExpression(node) || ts.isTypeAssertionExpression(node)) &&
      isAuthHandle(typeAt(node), checker) &&
      !checker.isTypeAssignableTo(typeAt(node.expression), typeAt(node))
    ) {
      reportInvalid('cap', `Cannot assert to capability ${typeText(node)}.`, node);
    }
    if (mutatedMember(node)) reportInvalid('mut', 'Composite values are immutable.', node);
    if (ts.isVariableDeclarationList(node) && node.flags & ts.NodeFlags.Let) {
      const owner = enclosingFunction(node),
        scope = owner === undefined ? node.getSourceFile() : setups.has(owner) ? owner : undefined;
      const capture = scope && findPersistentCapture(checker, node, scope);
      if (capture) reportInvalid('pc', persistentCaptureMessage(checker, capture), capture.write);
    }
    if (ts.isIfStatement(node) || ts.isWhileStatement(node) || ts.isDoStatement(node))
      requireScalar(node.expression, 'boolean');
    else if (ts.isForStatement(node) && node.condition) requireScalar(node.condition, 'boolean');
    else if (ts.isConditionalExpression(node)) requireScalar(node.condition, 'boolean');
    else if (ts.isPrefixUnaryExpression(node)) {
      if (node.operator === SK.ExclamationToken) requireScalar(node.operand, 'boolean');
      else if (
        [SK.PlusToken, SK.MinusToken, SK.TildeToken, SK.PlusPlusToken, SK.MinusMinusToken].includes(
          node.operator
        )
      )
        requireScalar(node.operand, 'number', ts.tokenToString(node.operator) ?? 'op');
    } else if (ts.isPostfixUnaryExpression(node))
      requireScalar(node.operand, 'number', ts.tokenToString(node.operator) ?? 'op');

    if (ts.isBinaryExpression(node)) {
      const op = node.operatorToken.kind,
        leftDom = domsOf(node.left),
        rightDom = domsOf(node.right),
        vague = isUnknown(leftDom) || isUnknown(rightDom) || leftDom.size > 1 || rightDom.size > 1;
      if (op === SK.AmpersandAmpersandToken || op === SK.BarBarToken) {
        requireScalar(node.left, 'boolean');
        if (!isOnly(rightDom, 'boolean'))
          reportMissing(
            'frontend/short-circuit-value-semantics',
            'Short-circuit value unresolved.',
            node
          );
      } else if (op === SK.PlusToken || op === SK.PlusEqualsToken) {
        if (vague)
          reportMissing(
            'frontend/addition-domains',
            'Addition domains unresolved.',
            node,
            'proto/no-implicit-coercion',
            [fnd('VALUES')]
          );
        else if (
          !(
            (isOnly(leftDom, 'number') && isOnly(rightDom, 'number')) ||
            (isOnly(leftDom, 'string') && isOnly(rightDom, 'string'))
          )
        )
          reportInvalid(
            'coer',
            `Cannot convert ${typeText(node.left)} and ${typeText(node.right)}.`,
            node
          );
      } else if (NUMERIC_OPS.has(op)) {
        const label = ts.tokenToString(op) ?? 'op';
        requireScalar(node.left, 'number', label);
        requireScalar(node.right, 'number', label);
      } else if (COMPARE_OPS.has(op)) {
        if (vague)
          reportMissing(
            'frontend/comparison-domains',
            'Comparison domains unresolved.',
            node,
            'proto/no-implicit-coercion',
            [fnd('VALUES')]
          );
        else if (isOnly(leftDom, 'string') && isOnly(rightDom, 'string'))
          reportMissing(
            'frontend/text-ordering',
            'Text ordering unadmitted.',
            node,
            'proto/text-api',
            [fnd('TEXT')]
          );
        else if (!(isOnly(leftDom, 'number') && isOnly(rightDom, 'number')))
          reportInvalid(
            'coer',
            `Cannot compare ${typeText(node.left)} and ${typeText(node.right)}.`,
            node
          );
      } else if (EQUALITY_OPS.has(op)) {
        if (
          isCompositeOperand(typeAt(node.left), checker) &&
          isCompositeOperand(typeAt(node.right), checker)
        )
          reportInvalid('eq', 'Use equals(left, right) for composite values.', node);
        else if (
          !(
            leftDom.size === 1 &&
            rightDom.size === 1 &&
            [...leftDom][0] === [...rightDom][0] &&
            !isUnknown(leftDom) &&
            !leftDom.has('object')
          )
        ) {
          if (
            (op === SK.EqualsEqualsToken || op === SK.ExclamationEqualsToken) &&
            !isUnknown(leftDom) &&
            !isUnknown(rightDom) &&
            !leftDom.has('object') &&
            !rightDom.has('object')
          )
            reportInvalid('coer', `${ts.tokenToString(op)} requires one common scalar type.`, node);
          else
            reportMissing(
              'frontend/equality-domain-compatibility',
              'Equality domains unresolved.',
              node,
              'proto/no-implicit-coercion',
              [fnd('VALUES'), fnd('EQUALITY')]
            );
        }
      }
    }
    if (
      (ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node)) &&
      isStringType(typeAt(node.expression))
    ) {
      const member = ts.isPropertyAccessExpression(node)
        ? node.name.text
        : ts.isStringLiteralLike(node.argumentExpression)
          ? node.argumentExpression.text
          : undefined;
      const arg = ts.isElementAccessExpression(node) ? node.argumentExpression : undefined;
      if (
        member === 'length' ||
        member === 'charAt' ||
        (arg &&
          (isOnly(domsOf(arg), 'number') ||
            (ts.isStringLiteralLike(arg) && /^\d+$/.test(arg.text))))
      ) {
        handledAccess.add(node);
        reportInvalid('text', `String ${member ?? 'index'} uses UTF-16 code units.`, node);
      }
    }
    if (
      (ts.isStringLiteralLike(node) ||
        ts.isTemplateHead(node) ||
        ts.isTemplateMiddle(node) ||
        ts.isTemplateTail(node)) &&
      !node.text.isWellFormed()
    )
      reportInvalid('uni', 'Unpaired surrogate.', node);
    node.forEachChild(visit);
  };
  for (const file of program.getSourceFiles())
    if (!isCanonicalTsPath(file.fileName, PRELUDE_PATH) && !file.isDeclarationFile) visit(file);

  const syntactic = new Set<ts.Diagnostic>(program.getSyntacticDiagnostics());
  const nodeAt = (file: ts.SourceFile, start: number) => {
    let best: ts.Node = file;
    const find = (n: ts.Node) => {
      if (n.pos <= start && n.end > start) {
        best = n;
        n.forEachChild(find);
      }
    };
    find(file);
    return best;
  };
  const accessAt = (node: ts.Node) => {
    for (let cur: ts.Node | undefined = node; cur && !ts.isSourceFile(cur); cur = cur.parent) {
      if (ts.isPropertyAccessExpression(cur) || ts.isElementAccessExpression(cur)) return cur;
      if (ts.isStatement(cur)) return undefined;
    }
    return undefined;
  };
  for (const diag of [
    ...syntactic,
    ...program.getOptionsDiagnostics(),
    ...program.getGlobalDiagnostics(),
    ...semanticDiagnostics(program),
  ]) {
    const file = diag.file,
      targetNode = file && diag.start !== undefined ? nodeAt(file, diag.start) : undefined,
      access = targetNode ? accessAt(targetNode) : undefined;
    if (file && isTrustedRuntimeImplementationSource(file.fileName)) continue;
    if (access && handledAccess.has(access)) continue;
    let isErr = syntactic.has(diag) || DEFINITE_TS_ERRORS.has(diag.code);
    if ((diag.code === 2339 || diag.code === 2551) && access) {
      const exprType = checker.getTypeAtLocation(access.expression),
        parts = exprType.isUnion() ? exprType.types : [exprType];
      isErr =
        isOnly(typeDomains(exprType, checker), 'object') &&
        !parts.every(
          (part) =>
            checker.isTupleType(part) ||
            part.symbol?.declarations?.some((d) =>
              isCanonicalTsPath(d.getSourceFile().fileName, PRELUDE_PATH)
            )
        );
    }
    if (
      !file ||
      isCanonicalTsPath(file.fileName, PRELUDE_PATH) ||
      (file.isDeclarationFile && !syntactic.has(diag))
    )
      isErr = false;
    diagnostics.push({
      code: typescriptDiagnosticCode(diag.code),
      ruleId: syntactic.has(diag)
        ? 'proto/typescript-syntax'
        : isErr
          ? 'proto/typescript-type'
          : 'proto/typescript-capability',
      criterion: [fnd('LANGUAGE'), fnd('DIAGNOSTICS')],
      category: isErr ? 'source-invalid' : 'compiler-missing',
      severity: isErr ? 'error' : 'info',
      message: `${isErr ? '' : 'Unresolved capability: '}${ts.flattenDiagnosticMessageText(diag.messageText, '\n')}`,
      ...(file && diag.start !== undefined
        ? { location: locationOf(file, diag.start, diag.length ?? 0) }
        : {}),
      ...(targetNode ? contextOf(targetNode) : {}),
      ...(!isErr ? { capabilityKey: `frontend/typescript-${diag.code}`, trackingRef: null } : {}),
    });
  }
  const programRecord = programRecords.get(program);
  for (const miss of closure.missing) {
    const loc = programRecord?.missingLocations.get(
      `${miss.from ?? ''}\0${miss.specifier ?? miss.path ?? ''}`
    );
    diagnostics.push({
      code: DIAGNOSTIC_CODES.compilerMissing,
      ruleId: 'proto/source-closure',
      criterion: [fnd('LANGUAGE'), fnd('COMPLETE')],
      category: 'compiler-missing',
      severity: 'info',
      message: `${miss.reason} ${miss.path ?? miss.specifier ?? ''}`.trim(),
      ...(loc ? { location: loc } : {}),
      capabilityKey: 'frontend/source-closure',
      trackingRef: null,
    });
  }

  const unique = [...new Map(diagnostics.map((d) => [JSON.stringify(d), d])).values()].sort(
    (a, b) =>
      (a.location?.file ?? '\uffff').localeCompare(b.location?.file ?? '\uffff') ||
      (a.location?.line ?? 0) - (b.location?.line ?? 0) ||
      (a.location?.column ?? 0) - (b.location?.column ?? 0) ||
      a.ruleId.localeCompare(b.ruleId) ||
      a.message.localeCompare(b.message)
  );
  const hasInvalid = unique.some((d) => d.category === 'source-invalid'),
    hasMissing = !closure.complete || unique.some((d) => d.category === 'compiler-missing');
  const targets = Object.fromEntries(
    PROTO_TARGETS.map((target) => [
      target,
      hasInvalid
        ? { compilable: false, reason: 'source-invalid' }
        : hasMissing
          ? { compilable: false, reason: 'analysis-incomplete' }
          : { compilable: true },
    ])
  ) as Record<ProtoTarget, ProtoTargetAnalysis>;
  const base: Omit<ProtoAnalysis, 'analysisConfigurationHash' | 'selectedTarget'> = {
    schemaVersion: 1,
    languageVersion: LANGUAGE_VERSION,
    ruleSetVersion: RULE_SET_VERSION,
    compilerVersion: COMPILER_VERSION,
    analysisComplete: !hasMissing,
    sourceValid: hasInvalid ? false : hasMissing ? null : true,
    diagnostics: unique,
    sourceClosure: closure,
    targets,
  };
  analysisCache.set(program, base);
  return {
    ...base,
    analysisConfigurationHash:
      input.target === undefined
        ? closure.configurationHash
        : sha256(canonicalJson({ ...closure.configuration, selectedTarget: input.target })),
    ...(input.target ? { selectedTarget: input.target } : {}),
  };
}

export const analyzeProtoFiles = (input: ProtoFileAnalysisOptions) =>
  analyzeProtoProgram(createProtoProgram(input), { target: input.target });
