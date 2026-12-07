/** Thin shim for ComponentIR diagnostics and extern reachability. */
import { componentBodies, walkReachable, type ComponentIR, type ExternIR, type SourceSpan } from '../ir.ts';

export type DiagnosticCategory = 'extern-unbound' | 'invalid-ir' | 'source-invalid' | 'backend-missing' | 'compiler-missing';
export type DiagnosticCode = string;
export interface ValidateOptions { verifyGenerated?: boolean }
export interface ReachedExtern { extern: ExternIR; source: SourceSpan; callPath: readonly string[] }

const categoryOf = (code: string): DiagnosticCategory =>
  code === 'extern-unbound' ? 'extern-unbound'
  : /host-|recursive|parent/.test(code) ? 'backend-missing'
  : /component-cycle|numeric/.test(code) ? 'compiler-missing'
  : /emit|effect|slot|text|anatomy|input|derived|trigger|init/.test(code) ? 'source-invalid'
  : 'invalid-ir';

export class ComponentIRDiagnostic extends Error {
  readonly code: DiagnosticCode;
  readonly category: DiagnosticCategory;
  readonly source?: SourceSpan;
  readonly bindings: readonly string[];

  constructor(code: DiagnosticCode, source: SourceSpan | undefined, detail: string, bindings: readonly string[] = []) {
    super(source ? `${source.file}:${source.start}-${source.end}: ${detail}` : detail);
    this.name = 'ComponentIRDiagnostic';
    this.code = code;
    this.category = categoryOf(code);
    this.source = source;
    this.bindings = bindings;
  }
}

export function reject(...args: ConstructorParameters<typeof ComponentIRDiagnostic>): never {
  throw new ComponentIRDiagnostic(...args);
}

export function unsupportedHostName(target: string, name: string, source: SourceSpan, reason: string, bindings = [name]): never {
  reject('host-name', source, `${target} cannot expose ${JSON.stringify(name)}. ${reason}`, bindings);
}

export function validateComponent(ir: ComponentIR, _options?: ValidateOptions): ReachedExtern[] {
  const externs = new Map(ir.externs.map((ext) => [ext.binding.id, ext]));
  const reached = new Map<string, ReachedExtern>();
  for (const body of componentBodies(ir)) {
    walkReachable(body, (stmt, callPath) => {
      if (stmt.kind !== 'await') return;
      const ext = externs.get(stmt.extern) ?? reject('unknown-binding', stmt.source, `Unknown extern ${stmt.extern}.`);
      if (!ext.intrinsic && !reached.has(stmt.extern)) {
        reached.set(stmt.extern, { extern: ext, source: stmt.source, callPath: [...callPath, stmt.extern] });
      }
    });
  }
  return [...reached.values()];
}
