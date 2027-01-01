/**
 * Browser-safe checked-IR compiler. Applications may load this entry on demand;
 * the selected native target is the only printer imported by a compilation.
 * Source-to-IR construction remains a separate frontend boundary.
 */
import { PROTO_TARGETS, type ComponentIR, type ProtoTarget } from './ir.ts';
import { createTargetEmitBindings, type TargetEmitOptions } from './target-emit-bindings.ts';
import type { ComponentIRDiagnostic } from './targets/validate.ts';

export { COMPILER_STATUS, type CompilerTarget } from './index.ts';
export { PROTO_TARGETS };
export type { ComponentIR, ProtoTarget };

export interface BrowserCompileRequest {
  readonly component: ComponentIR;
  readonly target: ProtoTarget;
  readonly options?: Partial<Omit<TargetEmitOptions, 'onWarning'>>;
}

export interface BrowserCompileResult {
  readonly target: ProtoTarget;
  readonly code: string;
  /** Accepted host limitations remain visible alongside the generated code. */
  readonly warnings: readonly ComponentIRDiagnostic[];
}

const targets = createTargetEmitBindings();

/**
 * Validate and lower checked IR through the same middle end and native AST
 * printer used by the CLI. No author source executes in this entry.
 * Invalid IR and unsupported operations retain their source-bound diagnostics.
 */
export async function compileComponent({
  component,
  target,
  options = {},
}: BrowserCompileRequest): Promise<BrowserCompileResult> {
  if (!Object.hasOwn(targets, target)) {
    throw new TypeError(`Unknown compiler target ${JSON.stringify(target)}.`);
  }
  const warnings: ComponentIRDiagnostic[] = [];
  const code = await targets[target].emit(component, {
    ...options,
    bindings: options.bindings ?? {},
    trustedHostTypes: options.trustedHostTypes ?? false,
    onWarning: (warning) => warnings.push(warning),
  });
  return { target, code, warnings };
}
