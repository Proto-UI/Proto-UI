/** Diagnostic types and rejection helpers for Component IR validation and target lowering. */
import { HOST_UNEXPRESSED, type ProtoDiagnosticCategory } from '../../diagnostic-catalog.ts';
import type { Expr, ExternIR, SourceSpan, ValueType } from '../../ir.ts';

export type DiagnosticCategory = ProtoDiagnosticCategory | 'invalid-ir';
export type DiagnosticCode = string;

export interface ValidateOptions {
  /** Lexical scope/exit nodes are introduced by action-helper expansion. */
  expanded?: boolean;
  /** Commit nodes are produced only by segment realization. */
  realized?: boolean;
  /** Checked expression types for the immediately following lowering pass. */
  expressionTypes?: Map<Expr, ValueType>;
}

export interface ReachedExtern {
  extern: ExternIR;
  source: SourceSpan;
  callPath: readonly string[];
}

export type BodyFail = (
  code: DiagnosticCode,
  src: SourceSpan | undefined,
  detail: string,
  path?: string[]
) => never;

/** Diagnostic meaning is declared explicitly; spelling never determines a category. */
const DIAGNOSTIC_CATEGORIES: Readonly<Record<string, DiagnosticCategory>> = {
  'extern-unbound': 'extern-unbound',
  'host-name': 'backend-missing',
  'host-lowering': 'backend-missing',
  'style-token': 'backend-missing',
  'child-parent-topology': 'backend-missing',
  [HOST_UNEXPRESSED.code]: HOST_UNEXPRESSED.category,
};

export interface ComponentIRDiagnosticIdentity {
  readonly criterion?: readonly string[];
  readonly capabilityKey?: string;
  readonly trackingRef?: string | null;
}

export class ComponentIRDiagnostic extends Error {
  readonly code: DiagnosticCode;
  readonly category: DiagnosticCategory;
  readonly source?: SourceSpan;
  readonly bindings: readonly string[];
  readonly criterion?: readonly string[];
  readonly capabilityKey?: string;
  readonly trackingRef?: string | null;

  constructor(
    code: DiagnosticCode,
    source: SourceSpan | undefined,
    detail: string,
    bindings: readonly string[] = [],
    category: DiagnosticCategory = DIAGNOSTIC_CATEGORIES[code] ?? 'invalid-ir',
    identity: ComponentIRDiagnosticIdentity = {}
  ) {
    super(source ? `${source.file}:${source.start}-${source.end}: ${detail}` : detail);
    this.name = 'ComponentIRDiagnostic';
    this.code = code;
    this.category = category;
    this.source = source;
    this.bindings = bindings;
    if (identity.criterion !== undefined) this.criterion = [...identity.criterion];
    if (identity.capabilityKey !== undefined) this.capabilityKey = identity.capabilityKey;
    if (identity.trackingRef !== undefined) this.trackingRef = identity.trackingRef;
  }
}

export interface EmitWarningOptions {
  /**
   * Receives a warning about each fact that the target accepts but cannot express. Without a
   * handler the first warning is thrown, so a caller that cannot show it gets no output.
   */
  readonly onWarning?: ((warning: ComponentIRDiagnostic) => void) | undefined;
}

export function reject(...args: ConstructorParameters<typeof ComponentIRDiagnostic>): never {
  throw new ComponentIRDiagnostic(...args);
}

export function unsupportedHostName(
  target: string,
  name: string,
  source: SourceSpan,
  reason: string,
  bindings = [name]
): never {
  reject(
    'host-name',
    source,
    `${target} cannot expose ${JSON.stringify(name)}. ${reason}`,
    bindings
  );
}
