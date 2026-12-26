/**
 * Closed-world TypeScript Program construction and shared parsed-file caches
 * for the Proto 0.4 compiler frontend.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { locationOf } from './ast-utils.ts';
import {
  AUTH_MODULE,
  AUTHORING_DECLARATIONS,
  canonicalJson,
  isCanonicalTsPath,
  isRuntimeImplementationPath,
  normalizeTsPath,
  PRELUDE_PATH,
  ProtoProjectError,
  sha256,
  trustedRuntimeSources,
  type FileSnapshot,
  type ProgramRecord,
  type ProtoMissingSource,
  type ProtoProgramOptions,
  type ProtoResolutionProbe,
  type ProtoSourceLocation,
} from './types.ts';

export const programRecords = new WeakMap<ts.Program, ProgramRecord>();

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

export const isPreludeDeclaration = (file: string): boolean =>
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

// TypeScript 5.9 forwards this field to the host and writes it onto the returned tree.
type SourceFileOptions = ts.CreateSourceFileOptions & {
  readonly packageJsonScope?: { readonly packageDirectory: string };
};

/**
 * One parsed and bound file for every Program that reads the same declaration text under the
 * same parse and bind options, as TypeScript's document registry shares them. A checker keeps
 * its results outside the tree. The key holds the digest of the text this Program read, so an
 * edited declaration never meets an earlier parse. The least recently used entry leaves at the
 * cap.
 */
function sharedSourceFile(
  fileName: string,
  { sha256: digest, text }: FileSnapshot,
  trustedRuntime: boolean,
  settingsKey: string,
  parse: ts.ScriptTarget | SourceFileOptions,
  { cwd, files }: ProgramRecord
): ts.SourceFile {
  // An omitted type and an explicit commonjs share the implied format but differ for emit
  // and diagnostics. Use only the package snapshot already read by this Program.
  const scope = typeof parse === 'object' ? parse.packageJsonScope : undefined;
  const packageJson = scope && path.resolve(cwd, scope.packageDirectory, 'package.json');
  const prelude = isPreludeDeclaration(fileName),
    cache = prelude ? sharedDeclarations : sharedSourceFiles,
    cap = prelude ? MAX_SHARED_DECLARATIONS : MAX_SHARED_SOURCE_FILES;
  const key = [
    fileName,
    digest,
    // A link may move between runtime and authored sources with byte-identical text.
    trustedRuntime,
    typeof parse === 'object' ? parse.impliedNodeFormat : undefined,
    packageJson,
    packageJson && files.get(packageJson)?.sha256,
    settingsKey,
  ].join('\0');
  const file = cache.get(key) ?? ts.createSourceFile(fileName, text, parse, true);
  cache.delete(key);
  cache.set(key, file);
  if (cache.size > cap) cache.delete(cache.keys().next().value!);
  return file;
}

export function createProtoProgram(input: ProtoProgramOptions): ts.Program {
  const cwd = path.resolve(input.currentDirectory ?? process.cwd());
  // Path and filesystem answers are scoped to this synchronous Program construction.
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
  // Editor overrides, TypeScript package resolution and source trust must follow a link
  // to the same target during construction. A later Program resolves it afresh.
  const realpaths = new Map<string, string>();
  const realpath = (file: string): string => {
    const cached = realpaths.get(file);
    if (cached !== undefined) return cached;
    const resolved = ts.sys.realpath?.(file) ?? file;
    realpaths.set(file, resolved);
    return resolved;
  };
  const fileIdentity = (file: string) =>
    fileExistsOnDisk(file) ? path.resolve(realpath(file)) : file;
  const directoryExistsCache = new Map<string, boolean>();
  const directoryExistsOnDisk = (absDir: string): boolean => {
    const cached = directoryExistsCache.get(absDir);
    if (cached !== undefined) return cached;
    const exists = ts.sys.directoryExists(absDir);
    directoryExistsCache.set(absDir, exists);
    return exists;
  };
  // The closure identifies a set of roots. Give TypeScript that same canonical order
  // before it merges declarations and orders overloads from different files.
  const roots = [...new Set(input.rootNames.map(abs))].sort();
  const overrides = new Map<string, string>();
  const virtualDirectories = new Set<string>();
  for (const [key, text] of Object.entries(input.sourceOverrides ?? {})) {
    if (!path.isAbsolute(key)) throw new TypeError('sourceOverrides keys must be absolute paths.');
    // TypeScript probes a linked package by its lexical name, then loads its real path.
    // Keep one editor snapshot for both names. Unsaved files retain their lexical identity.
    const file = abs(key),
      identity = fileIdentity(file),
      previous = overrides.get(identity);
    if (previous !== undefined && previous !== text)
      throw new TypeError(`Conflicting sourceOverrides for ${identity}.`);
    overrides.set(identity, text);
    // Each lexical ancestor is added once. Only actual lookups become closure probes.
    for (let dir = path.dirname(file); !virtualDirectories.has(dir); dir = path.dirname(dir))
      virtualDirectories.add(dir);
  }
  if (overrides.size && overrides.has(fileIdentity(abs(PRELUDE_PATH))))
    throw new TypeError('Prelude cannot be overridden.');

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
    if (!prev) probes.set(key, { path: absPath, kind, exists });
    else if (prev.exists !== exists)
      missing.push({ path: absPath, reason: `${kind} lookup changed.` });
    return exists;
  };
  // TypeScript can load only the physical target of a successful package lookup. Keep
  // the association on the lexical probe, even when the two paths currently agree.
  const probeRealpath = (file: string): string => {
    const target = realpath(file);
    const probe = probes.get(`file\0${abs(file)}`);
    if (probe?.exists) probe.resolvedPath = abs(target);
    return target;
  };
  const readSnapshot = (absPath: string, identity?: string): string | undefined => {
    const cached = files.get(absPath);
    if (cached) return cached.text;
    if (failed.has(absPath)) return undefined;
    try {
      // Use the same target for trust, editor overrides and the bytes of this snapshot.
      const target = identity ?? fileIdentity(absPath);
      const override = overrides.get(target);
      if (override !== undefined && !override.isWellFormed())
        throw new Error('Unpaired surrogate.');
      const bytes = override === undefined ? readFileSync(target) : Buffer.from(override, 'utf8');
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
    realpath: probeRealpath,
    useCaseSensitiveFileNames: ts.sys.useCaseSensitiveFileNames,
    getCurrentDirectory: () => cwd,
    readFile: (name) => readSnapshot(abs(name)),
    readDirectory: () => [],
    fileExists: (name) => {
      const absPath = abs(name);
      return recordProbe('file', name, overrides.has(absPath) || fileExistsOnDisk(absPath));
    },
    directoryExists: (dir) => {
      const absDir = abs(dir);
      return recordProbe(
        'directory',
        absDir,
        virtualDirectories.has(absDir) || directoryExistsOnDisk(absDir)
      );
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

  // Parse settings are common to all files. pathsBasePath affects resolution alone.
  const settingsKey = sourceFileOptionsKey({ ...options, pathsBasePath: undefined });
  const stdlibDir = path.resolve(path.dirname(ts.getDefaultLibFilePath(options)));
  const runtimePaths: string[] = [];
  const isAmbient = (real: string): boolean =>
    (path.dirname(real) === stdlibDir && /^lib(?:\..*)?\.d\.ts$/.test(path.basename(real))) ||
    (real.includes(`${path.sep}node_modules${path.sep}`) &&
      real.includes(`${path.sep}@types${path.sep}`));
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
    realpath: probeRealpath,
    fileExists: parseHost.fileExists,
    directoryExists: parseHost.directoryExists,
    readFile: parseHost.readFile,
    writeFile: () => {
      throw new Error('Read-only compiler host.');
    },
  });
  host.getSourceFile = (name, languageVersion, onError) => {
    const absPath = abs(name),
      real = fileIdentity(absPath);
    if (isAmbient(real)) {
      missing.push({ path: absPath, reason: 'Ambient declaration disallowed.' });
      return undefined;
    }
    if (readSnapshot(absPath, real) === undefined) {
      onError?.(`Cannot read ${name}`);
      return undefined;
    }
    const snapshot = files.get(absPath)!,
      trustedRuntime = isRuntimeImplementationPath(real);
    if (trustedRuntime) runtimePaths.push(absPath);
    if (real !== absPath && trustedRuntime !== isRuntimeImplementationPath(absPath))
      snapshot.trustedRuntime = trustedRuntime;
    const sourceFile = sharedSourceFile(
      normalizeTsPath(absPath),
      snapshot,
      trustedRuntime,
      settingsKey,
      languageVersion,
      record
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
  // TypeScript resolves siblings from their lexical directory. Keep misses too, but never
  // reuse an ancestor's search across directories or erase the per-importer edge and span.
  const resolutionsByDirectory = new Map<
    string,
    Map<string, ts.ResolvedModuleWithFailedLookupLocations>
  >();
  host.resolveModuleNameLiterals = (literals, fromFile, redirected, opts, sourceFile) => {
    const from = abs(fromFile),
      directory = path.dirname(fromFile);
    let cache = resolutionsByDirectory.get(directory);
    if (!cache || redirected) {
      cache = new Map();
      if (!redirected) resolutionsByDirectory.set(directory, cache);
    }
    return literals.map((literal) => {
      const mode = ts.getModeForUsageLocation(sourceFile, literal, opts);
      const key = `${mode ?? ''}:${literal.text}`;
      let result = cache.get(key);
      if (!result) {
        result = ts.resolveModuleName(
          literal.text,
          fromFile,
          opts,
          host,
          undefined,
          redirected,
          mode
        );
        cache.set(key, result);
      }
      const resolved = result.resolvedModule;
      record.resolutions.push({
        from,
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
          from,
          literal.text,
          locationOf(sourceFile, literal.getStart(sourceFile), literal.getWidth(sourceFile))
        );
        missing.push({
          from,
          specifier: literal.text,
          reason: 'Unresolved module.',
        });
      }
      return result;
    });
  };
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
  // TypeScript can replace a host tree with a package redirect. Bind the final identity.
  for (const fileName of runtimePaths) {
    const file = program.getSourceFile(fileName);
    if (file) trustedRuntimeSources.add(file);
  }
  runtimePaths.length = 0;
  programRecords.set(program, record);
  absCache.clear();
  fileExistsCache.clear();
  realpaths.clear();
  directoryExistsCache.clear();
  resolutionsByDirectory.clear();
  return program;
}
