/**
 * Persistent, content-addressed incremental compilation cache for the Proto compiler
 * entry points.
 *
 * The cache is split into two records:
 *
 * - A manifest per compilation request records every filesystem observation that the
 *   frontend made: loaded source/declaration files with their SHA-256 digests, resolved
 *   configuration files, module-resolution probes (including misses) and symlink
 *   targets. A warm lookup re-validates these observations directly, so a hit never
 *   constructs a TypeScript Program or runs the producer/emitter.
 * - An artifact keyed by the complete request identity plus the source-closure digest
 *   stores the compiled bytes and diagnostics.
 *
 * Any cache I/O or validation error is treated as a miss: caching never changes the
 * compiler's result, only how quickly it is reached.
 */
import { createHash, randomBytes } from 'node:crypto';
import {
  type Dirent,
  mkdirSync,
  readFileSync,
  readdirSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const COMPILE_CACHE_SCHEMA = 1;

const COMPILER_ROOT = path.resolve(fileURLToPath(new URL('../../', import.meta.url)));
const fingerprintCache = new Map<string, string>();
// Packages whose runtime code executes inside the compiler and can therefore change
// compiled output without an edit under this package. TypeScript is identified separately
// so the fast path never loads it.
const EXECUTABLE_DEPENDENCIES = ['@proto.ui/core'] as const;

export interface CompileCacheRequestInput {
  cwd?: string;
  file: string;
  project?: string | null;
  target: string;
  exportName?: string;
  publicName?: string | null;
  trustedHostTypes?: boolean;
  minimumReact?: string | null;
  bindingsPath?: string | null;
  bindingsDigest?: string | null;
  sourcemap?: boolean;
  /** Basename of the emitted output file, when source maps embed it. */
  outBase?: string | null;
  json?: boolean;
  sourceOverrides?: Readonly<Record<string, string>>;
  compilerOptions?: Readonly<Record<string, unknown>> | null;
}

export interface NormalizedCompileRequest {
  cwd: string;
  file: string;
  project: string | null;
  target: string;
  exportName: string;
  publicName: string | null;
  trustedHostTypes: boolean;
  minimumReact: string | null;
  bindingsPath: string | null;
  bindingsDigest: string | null;
  sourcemap: boolean;
  outBase: string | null;
  json: boolean;
  /** Override text keyed by the frontend's file identity (the physical target when it exists). */
  sourceOverrides: Map<string, string>;
  /** Lexical ancestor directories of override keys, matching the frontend's virtual directories. */
  sourceOverrideDirectories: Set<string>;
  sourceOverridesDigest: string | null;
  compilerOptionsDigest: string | null;
}

export interface ObservedFile {
  path: string;
  sha256: string;
  sourceKind?: string;
}

export interface ObservedProbe {
  path: string;
  kind: 'file' | 'directory';
  exists: boolean;
  resolvedPath?: string;
}

export interface CompilationObservation {
  digest: string;
  configurationHash: string;
  complete: boolean;
  files: readonly ObservedFile[];
  resolutionFiles: readonly ObservedFile[];
  probes: readonly ObservedProbe[];
  /** Files that an output must never overwrite. */
  inputs: readonly string[];
}

interface StoredFile extends ObservedFile {
  sourceKind: 'disk' | 'override';
  realPath?: string | null;
}

interface StoredManifest {
  schema: number;
  compilerFingerprint: string;
  requestKey: string;
  artifactKey: string;
  closureDigest: string;
  configurationHash: string;
  complete: true;
  files: StoredFile[];
  resolutionFiles: StoredFile[];
  probes: ObservedProbe[];
  inputs: string[];
}

interface ArtifactEnvelope {
  schema: number;
  artifactKey: string;
  artifact: unknown;
}

export interface CompileCacheStats {
  hits: number;
  misses: number;
  invalidated: number;
  writes: number;
  errors: number;
}

export type CacheLookupResult =
  | { hit: true; artifact: unknown; manifest: StoredManifest; artifactKey: string }
  | { hit: false; reason: 'manifest-missing' | 'invalidated' | 'artifact-missing' | 'error' };

const sha256 = (data: string | Uint8Array) =>
  createHash('sha256').update(data).digest('hex');

function canonicalJson(value: unknown): string {
  if (typeof value === 'number' && Object.is(value, -0)) return '-0';
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    const keys = Object.keys(record)
      .filter((key) => record[key] !== undefined)
      .sort();
    return `{${keys.map((key) => `${JSON.stringify(key)}:${canonicalJson(record[key])}`).join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function typescriptIdentity(): string {
  try {
    const require = createRequire(import.meta.url);
    const packageFile = require.resolve('typescript/package.json');
    const stat = statSync(packageFile, { bigint: true });
    const version = JSON.parse(readFileSync(packageFile, 'utf8')).version;
    return `${typeof version === 'string' ? version : 'unknown'}:${stat.size}:${stat.mtimeNs}:${stat.ctimeNs}`;
  } catch {
    return 'unknown';
  }
}

function collectFingerprintFiles(directory: string, relative: string, files: string[]): void {
  let entries: Dirent[];
  try {
    entries = readdirSync(directory, { withFileTypes: true });
  } catch {
    return;
  }
  entries.sort((left, right) => (left.name < right.name ? -1 : left.name > right.name ? 1 : 0));
  for (const entry of entries) {
    if (entry.name === 'node_modules' || entry.name === '.git') continue;
    const absolute = path.join(directory, entry.name);
    const next = relative ? `${relative}/${entry.name}` : entry.name;
    if (entry.isDirectory()) collectFingerprintFiles(absolute, next, files);
    else if (entry.isFile()) files.push(next);
  }
}

function packageRootOf(entry: string, name: string): string | null {
  let directory = path.dirname(entry);
  while (true) {
    const packageFile = path.join(directory, 'package.json');
    try {
      const manifest = JSON.parse(readFileSync(packageFile, 'utf8'));
      if (manifest && manifest.name === name) return directory;
    } catch {
      // Missing or malformed manifests are not the owning package.
    }
    const parent = path.dirname(directory);
    if (parent === directory) return null;
    directory = parent;
  }
}

function resolveExecutableDependency(
  specifier: string,
  compilerRoot: string
): { root: string; runtimeDir: string } | null {
  try {
    const require = createRequire(path.join(compilerRoot, 'package.json'));
    const entry = require.resolve(specifier);
    const root = packageRootOf(entry, specifier);
    if (!root) return null;
    const dist = path.join(root, 'dist');
    let runtimeDir = path.dirname(entry);
    try {
      if (statSync(dist).isDirectory()) runtimeDir = dist;
    } catch {
      // Fall back to the resolved entry directory when the package has no dist.
    }
    return { root, runtimeDir };
  } catch {
    return null;
  }
}

/**
 * Identify the compiler build that produced an artifact. Source edits, declaration
 * edits, executable dependency rebuilds, a TypeScript upgrade or a different Node
 * runtime all invalidate the cache, without loading TypeScript on the fast path.
 * `PROTO_COMPILER_CACHE_FINGERPRINT` overrides the computed value (useful for tests
 * and cache-busting).
 */
export function computeCompilerFingerprint(compilerRoot = COMPILER_ROOT): string {
  const override = process.env.PROTO_COMPILER_CACHE_FINGERPRINT;
  if (override) return override;
  const key = path.resolve(compilerRoot);
  const cached = fingerprintCache.get(key);
  if (cached !== undefined) return cached;
  const relativeFiles: string[] = [];
  for (const directory of ['src', 'prelude']) {
    collectFingerprintFiles(path.join(key, directory), directory, relativeFiles);
  }
  relativeFiles.sort();
  const hash = createHash('sha256');
  hash.update(`schema:${COMPILE_CACHE_SCHEMA}\0`);
  hash.update(`node:${process.versions.node}\0`);
  hash.update(`typescript:${typescriptIdentity()}\0`);
  for (const relative of relativeFiles) {
    const absolute = path.join(key, relative);
    try {
      const stat = statSync(absolute, { bigint: true });
      hash.update(
        `${relative}\0${stat.size}\0${stat.mtimeNs}\0${stat.ctimeNs}\0`
      );
    } catch {
      hash.update(`${relative}\0missing\0`);
    }
  }
  try {
    const packageFile = path.join(key, 'package.json');
    const stat = statSync(packageFile, { bigint: true });
    hash.update(`package.json\0${stat.size}\0${stat.mtimeNs}\0${stat.ctimeNs}\0`);
  } catch {
    hash.update('package.json\0missing\0');
  }
  for (const specifier of EXECUTABLE_DEPENDENCIES) {
    const dependency = resolveExecutableDependency(specifier, key);
    if (!dependency) {
      hash.update(`dependency:${specifier}:unresolved\0`);
      continue;
    }
    hash.update(`dependency:${specifier}\0`);
    const dependencyFiles: string[] = [];
    collectFingerprintFiles(dependency.runtimeDir, '', dependencyFiles);
    dependencyFiles.sort();
    for (const relative of dependencyFiles) {
      const absolute = path.join(dependency.runtimeDir, relative);
      try {
        const stat = statSync(absolute, { bigint: true });
        hash.update(`${relative}\0${stat.size}\0${stat.mtimeNs}\0${stat.ctimeNs}\0`);
      } catch {
        hash.update(`${relative}\0missing\0`);
      }
    }
    try {
      const stat = statSync(path.join(dependency.root, 'package.json'), { bigint: true });
      hash.update(`package.json\0${stat.size}\0${stat.mtimeNs}\0${stat.ctimeNs}\0`);
    } catch {
      hash.update('package.json\0missing\0');
    }
  }
  const fingerprint = hash.digest('hex');
  fingerprintCache.set(key, fingerprint);
  return fingerprint;
}

export function normalizeCompileRequest(
  input: CompileCacheRequestInput
): NormalizedCompileRequest {
  const cwd = path.resolve(input.cwd ?? process.cwd());
  const overrides = new Map<string, string>();
  const sourceOverrideDirectories = new Set<string>();
  for (const [file, text] of Object.entries(input.sourceOverrides ?? {})) {
    const resolved = path.resolve(cwd, file);
    const identity = overrideFileIdentity(resolved);
    const previous = overrides.get(identity);
    if (previous !== undefined && previous !== text) {
      throw new TypeError(`Conflicting sourceOverrides for ${identity}.`);
    }
    overrides.set(identity, text);
    for (
      let directory = path.dirname(resolved);
      !sourceOverrideDirectories.has(directory);
      directory = path.dirname(directory)
    ) {
      sourceOverrideDirectories.add(directory);
    }
  }
  const overrideDigest = overrides.size
    ? sha256(
        canonicalJson(
          [...overrides.entries()]
            .map(([file, text]) => [file, sha256(Buffer.from(text, 'utf8'))])
            .sort((left, right) =>
              left[0]! < right[0]! ? -1 : left[0]! > right[0]! ? 1 : 0
            )
        )
      )
    : null;
  return {
    cwd,
    file: path.resolve(cwd, input.file),
    project: input.project ? path.resolve(cwd, input.project) : null,
    target: input.target,
    exportName: input.exportName ?? 'default',
    publicName: input.publicName ?? null,
    trustedHostTypes: Boolean(input.trustedHostTypes),
    minimumReact: input.minimumReact ?? null,
    bindingsPath: input.bindingsPath ? path.resolve(cwd, input.bindingsPath) : null,
    bindingsDigest: input.bindingsDigest ?? null,
    sourcemap: Boolean(input.sourcemap),
    outBase: input.outBase ?? null,
    json: Boolean(input.json),
    sourceOverrides: overrides,
    sourceOverrideDirectories,
    sourceOverridesDigest: overrideDigest,
    compilerOptionsDigest: input.compilerOptions
      ? sha256(canonicalJson(input.compilerOptions))
      : null,
  };
}

function requestKeyOf(request: NormalizedCompileRequest, compilerFingerprint: string): string {
  return sha256(
    canonicalJson({
      schema: COMPILE_CACHE_SCHEMA,
      compilerFingerprint,
      cwd: request.cwd,
      file: request.file,
      project: request.project,
      target: request.target,
      exportName: request.exportName,
      publicName: request.publicName,
      trustedHostTypes: request.trustedHostTypes,
      minimumReact: request.minimumReact,
      bindingsPath: request.bindingsPath,
      bindingsDigest: request.bindingsDigest,
      sourcemap: request.sourcemap,
      outBase: request.outBase,
      json: request.json,
      sourceOverridesDigest: request.sourceOverridesDigest,
      compilerOptionsDigest: request.compilerOptionsDigest,
    })
  );
}

function artifactKeyOf(
  requestKey: string,
  compilerFingerprint: string,
  closureDigest: string
): string {
  return sha256(
    canonicalJson({
      schema: COMPILE_CACHE_SCHEMA,
      compilerFingerprint,
      requestKey,
      closureDigest,
    })
  );
}

function tryRealpath(file: string): string | null {
  try {
    return realpathSync(file);
  } catch {
    return null;
  }
}

function observeStoredFile(file: ObservedFile): StoredFile {
  const sourceKind = file.sourceKind === 'override' ? 'override' : 'disk';
  return sourceKind === 'override'
    ? { path: file.path, sha256: file.sha256, sourceKind }
    : {
        path: file.path,
        sha256: file.sha256,
        sourceKind,
        realPath: tryRealpath(file.path),
      };
}

function statExists(file: string, kind: 'file' | 'directory'): boolean {
  try {
    const stat = statSync(file, { throwIfNoEntry: false });
    if (!stat) return false;
    return kind === 'file' ? stat.isFile() : stat.isDirectory();
  } catch {
    return false;
  }
}

function hashFile(file: string): string | undefined {
  try {
    return sha256(readFileSync(file));
  } catch {
    return undefined;
  }
}

function overrideTextFor(
  file: string,
  overrides: ReadonlyMap<string, string>
): string | undefined {
  const direct = overrides.get(file);
  if (direct !== undefined || overrides.size === 0) return direct;
  return overrides.get(overrideFileIdentity(file));
}

function validateStoredFile(
  file: StoredFile,
  overrides: ReadonlyMap<string, string>
): boolean {
  if (file.sourceKind === 'override') {
    const text = overrideTextFor(file.path, overrides);
    if (text === undefined) return false;
    return sha256(Buffer.from(text, 'utf8')) === file.sha256;
  }
  // A request that supplies an override for a path cached from disk is a different compile.
  if (overrideTextFor(file.path, overrides) !== undefined) return false;
  if (hashFile(file.path) !== file.sha256) return false;
  if (file.realPath !== undefined && file.realPath !== null) {
    if (tryRealpath(file.path) !== file.realPath) return false;
  }
  return true;
}

function probeExists(
  probe: ObservedProbe,
  overrides: ReadonlyMap<string, string>,
  virtualDirectories: ReadonlySet<string>
): boolean {
  if (probe.kind === 'file') {
    return overrides.has(probe.path) || statExists(probe.path, 'file');
  }
  return virtualDirectories.has(probe.path) || statExists(probe.path, 'directory');
}

/** Match the frontend host: `ts.sys.realpath` falls back to the lexical path when missing. */
function probeRealPath(file: string): string {
  try {
    return realpathSync(file);
  } catch {
    return file;
  }
}

/** Match frontend `fileIdentity`: existing files are keyed by their physical real path. */
function overrideFileIdentity(file: string): string {
  return statExists(file, 'file') ? path.resolve(probeRealPath(file)) : file;
}

function validateProbe(
  probe: ObservedProbe,
  overrides: ReadonlyMap<string, string>,
  virtualDirectories: ReadonlySet<string>
): boolean {
  if (probe.kind !== 'file' && probe.kind !== 'directory') return false;
  if (typeof probe.exists !== 'boolean') return false;
  if (probeExists(probe, overrides, virtualDirectories) !== probe.exists) return false;
  if (probe.resolvedPath !== undefined) {
    if (!probe.exists) return false;
    if (probeRealPath(probe.path) !== probe.resolvedPath) return false;
  }
  return true;
}

function validateManifest(
  manifest: StoredManifest,
  request: NormalizedCompileRequest
): boolean {
  if (manifest.schema !== COMPILE_CACHE_SCHEMA) return false;
  if (!manifest.complete) return false;
  if (!Array.isArray(manifest.files) || !Array.isArray(manifest.resolutionFiles)) return false;
  if (!Array.isArray(manifest.probes) || !Array.isArray(manifest.inputs)) return false;
  if (!manifest.files.some((file) => file.path === request.file)) return false;
  for (const file of manifest.files)
    if (!validateStoredFile(file, request.sourceOverrides)) return false;
  for (const file of manifest.resolutionFiles)
    if (!validateStoredFile(file, request.sourceOverrides)) return false;
  const virtualDirectories = request.sourceOverrideDirectories;
  for (const probe of manifest.probes)
    if (!validateProbe(probe, request.sourceOverrides, virtualDirectories)) return false;
  return true;
}

function isStoredFile(value: unknown): value is StoredFile {
  return (
    isRecord(value) &&
    typeof value.path === 'string' &&
    typeof value.sha256 === 'string' &&
    (value.sourceKind === 'disk' || value.sourceKind === 'override') &&
    (value.realPath === undefined || value.realPath === null || typeof value.realPath === 'string')
  );
}

function isObservedProbe(value: unknown): value is ObservedProbe {
  return (
    isRecord(value) &&
    typeof value.path === 'string' &&
    (value.kind === 'file' || value.kind === 'directory') &&
    typeof value.exists === 'boolean' &&
    (value.resolvedPath === undefined || typeof value.resolvedPath === 'string')
  );
}

function isManifest(value: unknown): value is StoredManifest {
  return (
    isRecord(value) &&
    typeof value.schema === 'number' &&
    typeof value.compilerFingerprint === 'string' &&
    typeof value.requestKey === 'string' &&
    typeof value.artifactKey === 'string' &&
    typeof value.closureDigest === 'string' &&
    typeof value.configurationHash === 'string' &&
    value.complete === true &&
    Array.isArray(value.files) &&
    value.files.every(isStoredFile) &&
    Array.isArray(value.resolutionFiles) &&
    value.resolutionFiles.every(isStoredFile) &&
    Array.isArray(value.probes) &&
    value.probes.every(isObservedProbe) &&
    Array.isArray(value.inputs) &&
    value.inputs.every((item) => typeof item === 'string')
  );
}

function isArtifactEnvelope(value: unknown): value is ArtifactEnvelope {
  return (
    isRecord(value) &&
    value.schema === COMPILE_CACHE_SCHEMA &&
    typeof value.artifactKey === 'string' &&
    'artifact' in value
  );
}

function readJson(file: string): unknown {
  return JSON.parse(readFileSync(file, 'utf8'));
}

function writeJsonAtomic(file: string, value: unknown): void {
  const directory = path.dirname(file);
  mkdirSync(directory, { recursive: true });
  const temporary = path.join(
    directory,
    `.${path.basename(file)}.${process.pid}.${randomBytes(6).toString('hex')}.tmp`
  );
  try {
    const text = JSON.stringify(value);
    if (text === undefined) throw new TypeError('Cache records must be JSON-serializable.');
    writeFileSync(temporary, text);
    renameSync(temporary, file);
  } catch (error) {
    try {
      rmSync(temporary, { force: true });
    } catch {
      // The original error is more useful.
    }
    throw error;
  }
}

export interface CompileCacheOptions {
  cacheDir: string;
  compilerFingerprint?: string;
}

/** Persistent compilation cache rooted at one directory. */
export class CompileCache {
  readonly cacheDir: string;
  readonly compilerFingerprint: string;
  readonly stats: CompileCacheStats = {
    hits: 0,
    misses: 0,
    invalidated: 0,
    writes: 0,
    errors: 0,
  };
  readonly #manifests: string;
  readonly #artifacts: string;

  constructor(options: CompileCacheOptions) {
    this.cacheDir = path.resolve(options.cacheDir);
    this.compilerFingerprint =
      options.compilerFingerprint ?? computeCompilerFingerprint();
    const versionRoot = path.join(this.cacheDir, `v${COMPILE_CACHE_SCHEMA}`);
    this.#manifests = path.join(versionRoot, 'manifests');
    this.#artifacts = path.join(versionRoot, 'artifacts');
  }

  lookup(request: NormalizedCompileRequest): CacheLookupResult {
    try {
      const requestKey = requestKeyOf(request, this.compilerFingerprint);
      const manifestFile = path.join(this.#manifests, `${requestKey}.json`);
      let rawManifest: unknown;
      try {
        rawManifest = readJson(manifestFile);
      } catch {
        this.stats.misses++;
        return { hit: false, reason: 'manifest-missing' };
      }
      if (
        !isManifest(rawManifest) ||
        rawManifest.compilerFingerprint !== this.compilerFingerprint ||
        rawManifest.requestKey !== requestKey ||
        rawManifest.artifactKey !==
          artifactKeyOf(requestKey, this.compilerFingerprint, rawManifest.closureDigest)
      ) {
        this.stats.misses++;
        this.stats.invalidated++;
        return { hit: false, reason: 'invalidated' };
      }
      if (!validateManifest(rawManifest, request)) {
        this.stats.misses++;
        this.stats.invalidated++;
        return { hit: false, reason: 'invalidated' };
      }
      const artifactFile = path.join(this.#artifacts, `${rawManifest.artifactKey}.json`);
      let envelope: unknown;
      try {
        envelope = readJson(artifactFile);
      } catch {
        this.stats.misses++;
        return { hit: false, reason: 'artifact-missing' };
      }
      if (!isArtifactEnvelope(envelope) || envelope.artifactKey !== rawManifest.artifactKey) {
        this.stats.misses++;
        return { hit: false, reason: 'artifact-missing' };
      }
      this.stats.hits++;
      return {
        hit: true,
        artifact: envelope.artifact,
        manifest: rawManifest,
        artifactKey: rawManifest.artifactKey,
      };
    } catch {
      this.stats.misses++;
      this.stats.errors++;
      return { hit: false, reason: 'error' };
    }
  }

  store(
    request: NormalizedCompileRequest,
    observation: CompilationObservation,
    artifact: unknown
  ): boolean {
    if (!observation.complete) return false;
    try {
      const requestKey = requestKeyOf(request, this.compilerFingerprint);
      const artifactKey = artifactKeyOf(
        requestKey,
        this.compilerFingerprint,
        observation.digest
      );
      const manifest: StoredManifest = {
        schema: COMPILE_CACHE_SCHEMA,
        compilerFingerprint: this.compilerFingerprint,
        requestKey,
        artifactKey,
        closureDigest: observation.digest,
        configurationHash: observation.configurationHash,
        complete: true,
        files: observation.files.map(observeStoredFile),
        resolutionFiles: observation.resolutionFiles.map(observeStoredFile),
        probes: observation.probes.map((probe) => ({
          path: probe.path,
          kind: probe.kind,
          exists: probe.exists,
          ...(probe.resolvedPath === undefined ? {} : { resolvedPath: probe.resolvedPath }),
        })),
        inputs: [...new Set(observation.inputs)].sort(),
      };
      writeJsonAtomic(path.join(this.#artifacts, `${artifactKey}.json`), {
        schema: COMPILE_CACHE_SCHEMA,
        artifactKey,
        artifact,
      } satisfies ArtifactEnvelope);
      writeJsonAtomic(path.join(this.#manifests, `${requestKey}.json`), manifest);
      this.stats.writes++;
      return true;
    } catch {
      this.stats.errors++;
      return false;
    }
  }
}

export function openCompileCache(
  cacheDir: string,
  options: { compilerFingerprint?: string } = {}
): CompileCache {
  return new CompileCache({ cacheDir, ...options });
}
