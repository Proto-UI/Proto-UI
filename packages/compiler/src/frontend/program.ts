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
  normalizeTsPath,
  PRELUDE_PATH,
  ProtoProjectError,
  sha256,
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
  { sha256: digest, text }: FileSnapshot,
  options: ts.CompilerOptions,
  parse: ts.ScriptTarget | ts.CreateSourceFileOptions
): ts.SourceFile {
  const key = [
    fileName,
    digest,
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
