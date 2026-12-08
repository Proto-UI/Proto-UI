/** Compact structural IR checks and extern reachability validator for HIR v6. */
import { CAPABILITY_REGISTRY } from '../capabilities.ts';
import {
  componentBodies, lookupDataType, walkReachable,
  type ComponentIR, type DataType, type ExternIR, type SourceSpan, type ValueType,
} from '../ir.ts';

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
  const unwrapPres = (t: ValueType): ValueType => {
    const dt = lookupDataType(ir.types, t);
    return dt?.kind === 'presence' ? dt.value : t;
  };
  for (const body of componentBodies(ir)) {
    const fns = new Map(body.behaviors.map((b) => [b.binding.id, b]));
    const props = new Map(body.props.map((p) => [p.id, p]));
    const sigs = new Map(body.signals.map((s) => [s.id, s]));
    const states = new Map(body.fields.filter((f) => f.kind === 'state').map((f) => [f.binding.id, f]));
    if (body.connections && !body.connections.length) {
      reject('ir-shape', body.source, 'Omit connections when empty.', [body.id]);
    }
    for (const obs of body.observers ?? []) {
      if (!obs.watched.length) reject('ir-shape', obs.source, 'Observer requires at least one watched binding.', [body.id]);
      for (const w of obs.watched) {
        const b = fns.get(w) ?? reject('unknown-binding', obs.source, `Unknown watched binding ${w}.`, [body.id]);
        if (b.phase !== 'pure') reject('invalid-phase', obs.source, `Observer watched ${w} must be pure.`, [body.id]);
      }
      const fn = fns.get(obs.fn) ?? reject('unknown-binding', obs.source, `Unknown observer action ${obs.fn}.`, [body.id]);
      if (fn.phase !== 'action') reject('invalid-phase', obs.source, `Observer callback ${obs.fn} must be action.`, [body.id]);
      if (fn.params.length) reject('wrong-arity', obs.source, `Observer callback ${obs.fn} takes no params.`, [body.id]);
    }
    for (const u of body.unmounted ?? []) {
      const fn = fns.get(u) ?? reject('unknown-binding', body.source, `Unknown unmounted action ${u}.`, [body.id]);
      if (fn.phase !== 'action') reject('invalid-phase', body.source, `Unmounted ${u} must be action.`, [body.id]);
      if (fn.params.length) reject('wrong-arity', body.source, `Unmounted ${u} takes no params.`, [body.id]);
    }
    const controlledProps = new Set<string>();
    for (const pair of body.controlled ?? []) {
      const prop = props.get(pair.prop) ?? reject('unknown-binding', pair.source, `Unknown controlled prop ${pair.prop}.`, [body.id]);
      if (!sigs.has(pair.signal)) reject('unknown-binding', pair.source, `Unknown controlled signal ${pair.signal}.`, [body.id]);
      controlledProps.add(pair.prop);
      if (pair.local !== undefined) {
        const st = states.get(pair.local) ?? reject('unknown-binding', pair.source, `Unknown controlled state ${pair.local}.`, [body.id]);
        if (st.binding.type !== unwrapPres(prop.type)) reject('type-mismatch', pair.source, `Controlled state ${pair.local} type mismatch.`, [body.id]);
        if (prop.controlMode === 'fixed-instance') reject('ir-shape', pair.source, 'Fixed-instance controlled prop cannot declare local state.', [body.id]);
      } else if (prop.controlMode === 'dynamic') {
        reject('ir-shape', pair.source, 'Dynamic controlled prop requires local state.', [body.id]);
      }
    }
    for (const cap of body.capabilities) {
      if (CAPABILITY_REGISTRY[cap.kind]?.category !== 'native') continue;
      for (const inp of cap.inputs) {
        const fn = fns.get(inp.fn);
        if (fn && fn.dependencies.length === 1) controlledProps.add(fn.dependencies[0]!);
      }
    }
    for (const prop of body.props) {
      if (prop.controlMode === 'dynamic' && !controlledProps.has(prop.id)) {
        reject('ir-shape', prop.source, `Dynamic prop ${prop.name} must be bound by expose.controlled.`, [body.id]);
      }
    }
    const seenCaps = new Set<string>();
    for (const cap of body.capabilities) {
      const spec = Object.hasOwn(CAPABILITY_REGISTRY, cap.kind) ? CAPABILITY_REGISTRY[cap.kind] : reject('ir-shape', cap.source, `Unknown capability ${cap.kind}.`, [body.id]);
      if (spec.singleton && seenCaps.has(cap.kind)) reject('ir-shape', cap.source, `Duplicate ${cap.kind} capability.`, [body.id]);
      seenCaps.add(cap.kind);
      if (cap.mode && (!spec.modes || !spec.modes.includes(cap.mode))) reject('ir-shape', cap.source, `Invalid ${cap.kind} mode ${cap.mode}.`, [body.id]);
      if (cap.policies) for (const [k, v] of Object.entries(cap.policies)) {
        if (!spec.policies?.[k]?.includes(v)) reject('ir-shape', cap.source, `Invalid ${cap.kind} policy ${k}=${v}.`, [body.id]);
      }
      if (cap.callback && !fns.has(cap.callback)) reject('unknown-binding', cap.source, `Unknown capability callback ${cap.callback}.`, [body.id]);
      for (const inp of cap.inputs) if (!fns.has(inp.fn)) reject('unknown-binding', inp.source, `Unknown capability input ${inp.fn}.`, [body.id]);
    }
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
