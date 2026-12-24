/**
 * Proto 0.4 frontend: closed-world TypeScript program construction, source closure
 * digest, 7 Proto lint rules, and shared AST/symbol helpers for IR production.
 */
import { analyzeProtoProgram } from './frontend/analyze.ts';
import { createProtoProgram } from './frontend/program.ts';
import type { ProtoFileAnalysisOptions } from './frontend/types.ts';

export { analyzeProtoProgram };
export {
  getAuthoringExports,
  getAuthoringName,
  isAuthHandle,
  locationOf,
  nodeLoc,
  staticPropertyName,
  unalias,
  unwrap,
  unwrapParent,
} from './frontend/ast-utils.ts';
export { writtenTargets } from './frontend/captures.ts';
export { createProtoProgram };
export {
  A11Y_RUNTIME_SOURCE_ROOT,
  ANATOMY_RUNTIME_SOURCE_ROOT,
  AUTHORING_DECLARATIONS,
  BASE_RUNTIME_SOURCE_ROOT,
  COLLECTION_RUNTIME_SOURCE_ROOT,
  CORE_RUNTIME_SOURCE_ROOT,
  EXPOSE_RUNTIME_SOURCE_ROOT,
  HOOKS_RUNTIME_SOURCE_ROOT,
  isCanonicalTsPath,
  isTrustedRuntimeImplementationSource,
  normalizeTsPath,
  PRELUDE_PATH,
  PROTO_TARGETS,
  ProtoProjectError,
  STATE_RUNTIME_SOURCE_ROOT,
  TABLE_STRUCTURE_RUNTIME_SOURCE_ROOT,
  TYPES_RUNTIME_SOURCE_ROOT,
  type ProtoDiagnostic,
  type ProtoDiagnosticCategory,
  type ProtoSourceClosure,
  type ProtoTarget,
} from './frontend/types.ts';

export const analyzeProtoFiles = (input: ProtoFileAnalysisOptions) =>
  analyzeProtoProgram(createProtoProgram(input), { target: input.target });
