/**
 * Shared types, runtime source roots, constants, and canonical hashing helpers
 * for the Proto 0.4 compiler frontend.
 */
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import type { ProtoDiagnosticCategory } from '../diagnostic-catalog.ts';
import { PROTO_TARGETS, type ProtoTarget } from '../ir.ts';

export { PROTO_TARGETS, type ProtoTarget };
export type { ProtoDiagnosticCategory } from '../diagnostic-catalog.ts';

export const LANGUAGE_VERSION = '0.4' as const;
export const RULE_SET_VERSION = '0.4.0';
export const COMPILER_VERSION = '0.4.0';
export const AUTH_MODULE = '@proto.ui/core/authoring';
export const fnd = (suffix: string) => `C-COMPILER-FOUNDATION-0001-${suffix}`;

export const normalizeTsPath = (file: string): string => file.replaceAll('\\', '/');
export const isCanonicalTsPath = (file: string, expected: string): boolean =>
  normalizeTsPath(file) === normalizeTsPath(expected);
export const PRELUDE_PATH = normalizeTsPath(
  fileURLToPath(new URL('../../prelude/proto.d.ts', import.meta.url))
);
export const AUTHORING_DECLARATIONS = normalizeTsPath(
  fileURLToPath(new URL('../../prelude/authoring.d.ts', import.meta.url))
);
export const CORE_RUNTIME_SOURCE_ROOT = path.resolve(path.dirname(PRELUDE_PATH), '../../core/src');
const TYPES_RUNTIME_SOURCE_ROOT = path.resolve(path.dirname(PRELUDE_PATH), '../../types/src');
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
const MODULES_RUNTIME_SOURCE_ROOT = path.resolve(path.dirname(PRELUDE_PATH), '../../modules');

const isModuleRuntimeSource = (resolved: string): boolean => {
  const relative = path.relative(MODULES_RUNTIME_SOURCE_ROOT, resolved);
  if (!relative || relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) return false;
  const parts = relative.split(path.sep);
  return parts.length >= 3 && parts[1] === 'src';
};

const isRuntimeSourceDescendant = (root: string, resolved: string): boolean => {
  const relative = path.relative(root, resolved);
  return (
    relative !== '' &&
    relative !== '..' &&
    !relative.startsWith(`..${path.sep}`) &&
    !path.isAbsolute(relative)
  );
};

// A loaded tree retains its authority even if the same path later points elsewhere.
// A standalone path query always observes the current filesystem.
export const trustedRuntimeSources = new WeakSet<ts.SourceFile>();
export function isTrustedRuntimeImplementationSource(source: string | ts.SourceFile): boolean {
  return typeof source === 'string'
    ? isRuntimeImplementationPath(path.resolve(ts.sys.realpath?.(source) ?? source))
    : trustedRuntimeSources.has(source);
}

export function isRuntimeImplementationPath(resolved: string): boolean {
  return (
    isRuntimeSourceDescendant(CORE_RUNTIME_SOURCE_ROOT, resolved) ||
    isRuntimeSourceDescendant(TYPES_RUNTIME_SOURCE_ROOT, resolved) ||
    isRuntimeSourceDescendant(HOOKS_RUNTIME_SOURCE_ROOT, resolved) ||
    isRuntimeSourceDescendant(A11Y_RUNTIME_SOURCE_ROOT, resolved) ||
    isRuntimeSourceDescendant(ANATOMY_RUNTIME_SOURCE_ROOT, resolved) ||
    isRuntimeSourceDescendant(BASE_RUNTIME_SOURCE_ROOT, resolved) ||
    isRuntimeSourceDescendant(COLLECTION_RUNTIME_SOURCE_ROOT, resolved) ||
    isRuntimeSourceDescendant(EXPOSE_RUNTIME_SOURCE_ROOT, resolved) ||
    isRuntimeSourceDescendant(STATE_RUNTIME_SOURCE_ROOT, resolved) ||
    isRuntimeSourceDescendant(TABLE_STRUCTURE_RUNTIME_SOURCE_ROOT, resolved) ||
    isModuleRuntimeSource(resolved)
  );
}

export interface ProtoSourceLocation {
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
export interface ProtoProgramOptions {
  rootNames: readonly string[];
  currentDirectory?: string;
  project?: string;
  compilerOptions?: ts.CompilerOptions;
  sourceOverrides?: Readonly<Record<string, string>>;
}
export interface ProtoAnalysisOptions {
  target?: ProtoTarget;
}
export interface ProtoFileAnalysisOptions extends ProtoProgramOptions, ProtoAnalysisOptions {}
export interface ProtoClosureFile {
  path: string;
  sha256: string;
  byteLength: number;
  encoding: 'utf-8' | 'utf-16le' | 'utf-16be';
  sourceKind: 'disk' | 'override';
  /** Present only when following a link changes the runtime trust implied by path. */
  trustedRuntime?: boolean;
  role: 'source' | 'prelude';
}
export interface ProtoMissingSource {
  reason: string;
  path?: string;
  from?: string;
  specifier?: string;
}
export interface ProtoResolutionProbe {
  path: string;
  kind: 'file' | 'directory';
  exists: boolean;
  /** Physical path observed when TypeScript resolved this successful file lookup. */
  resolvedPath?: string;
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
export interface ProtoTargetAnalysis {
  compilable: boolean;
  reason?: 'source-invalid' | 'analysis-incomplete' | 'backend-missing';
}
export interface ProtoAnalysis {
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

export interface FileSnapshot extends Omit<ProtoClosureFile, 'role'> {
  text: string;
}
export interface ProgramRecord {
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

export const sha256 = (data: string | Uint8Array) =>
  createHash('sha256').update(data).digest('hex');
export const compareCanonicalText = (left: string, right: string) =>
  left < right ? -1 : left > right ? 1 : 0;

export function canonicalJson(value: unknown): string {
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
