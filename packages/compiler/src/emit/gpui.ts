/**
 * Direct TypeScript -> GPUI Rust emitter over Structured HIR v6 + CodeWriter.
 * Uses BehaviorFacts.lastUse for Rust move/clone selection and emits native
 * GPUI structs, Render impls, nominal ContextScope, owned async tasks, and
 * Waves 1-3 UI capability lowering.
 */
import {
  capabilityOf,
  componentBodies,
  lookupDataType,
  viewNodes,
  type Binding,
  type CapabilityKind,
  type CapabilityUse,
  type ChildView,
  type ComponentIR,
  type DataType,
  type Expr,
  type HtmlView,
  type LiteralValue,
  type SourceSpan,
  type Stmt,
  type ValueType,
  type ViewNode,
} from '../ir.ts';
import type { BehaviorFacts, LoweredUnit } from '../middle.ts';
import { ComponentIRDiagnostic, reject } from '../targets/validate.ts';
import { CodeWriter } from './code-writer.ts';
import { emitFlow } from './flow.ts';
import { gpuiObservers } from './gpui-observers.ts';
import { gpuiInputHandlers, validateGpuiConnections } from './gpui-events.ts';

// ---------------------------------------------------------------------------
// Rust identifier, string, type, and HIR helpers
// ---------------------------------------------------------------------------

const RAW_KW = new Set(
  'as break const continue else enum extern false fn for if impl in let loop match mod move mut pub ref return static struct trait true type unsafe use where while async await dyn abstract become box do final macro override priv try typeof unsized virtual yield gen'.split(
    ' '
  )
);
const NON_RAW_KW = new Set(['crate', 'self', 'Self', 'super', '_']);
const PAT_CTORS = new Set(['Some', 'None', 'Ok', 'Err']);
const IDENT_RE = /^[\p{XID_Start}_][\p{XID_Continue}]*$/u;
const BIN_OPS: Record<string, string> = {
  add: '+',
  sub: '-',
  mul: '*',
  div: '/',
  mod: '%',
  lt: '<',
  lte: '<=',
  gt: '>',
  gte: '>=',
  and: '&&',
  or: '||',
};
const SCALARS: Record<string, string> = {
  bool: 'bool',
  number: 'f64',
  text: 'String',
  unit: '()',
  tokens: "g::ArcCow<'static, [Str]>",
};

export function rustIdent(name: string): string | undefined {
  if (!name || name.startsWith('r#') || name.normalize('NFC') !== name) return undefined;
  if (NON_RAW_KW.has(name) || !IDENT_RE.test(name)) return undefined;
  return RAW_KW.has(name) ? `r#${name}` : name;
}

export function publicIdent(name: string, id: string, src: SourceSpan): string {
  const valid = rustIdent(name);
  if (!valid) {
    reject(
      'host-name',
      src,
      `GPUI cannot expose ${JSON.stringify(name)} with its exact spelling as a Rust identifier.`,
      [id]
    );
  }
  return valid;
}

export function isValidRustPath(path: string): boolean {
  if (!path || /[\0<>]/.test(path)) return false;
  const segs = (path.startsWith('::') ? path.slice(2) : path).split('::');
  return (
    segs.length > 0 &&
    segs.every((s) => s === 'crate' || s === 'super' || s === 'self' || rustIdent(s) !== undefined)
  );
}

/** Construct a Rust literal from source scalars before introducing any escape sequences. */
function rStr(value: string, source?: SourceSpan): string {
  let literal = '"';
  for (const character of value) {
    const code = character.codePointAt(0)!;
    if (code >= 0xd800 && code <= 0xdfff)
      reject(
        'host-lowering',
        source,
        'GPUI Rust strings cannot represent unpaired UTF-16 surrogates.'
      );
    if (character === '\\') literal += '\\\\';
    else if (character === '"') literal += '\\"';
    else if (character === '\n') literal += '\\n';
    else if (character === '\r') literal += '\\r';
    else if (character === '\t') literal += '\\t';
    else if (code < 0x20 || (code >= 0x7f && code <= 0x9f) || code === 0x2028 || code === 0x2029)
      literal += `\\u{${code.toString(16)}}`;
    else literal += character;
  }
  return `${literal}"`;
}

function pascalCase(name: string): string {
  return name
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean)
    .map((p) => p[0]!.toUpperCase() + (/[a-z]/.test(p) ? p.slice(1) : p.slice(1).toLowerCase()))
    .join('');
}

const dataIdx = (t: ValueType) => (t.startsWith('data:') ? Number(t.slice(5)) : undefined);
const isCopy = (ir: ComponentIR, t: ValueType) =>
  t === 'bool' ||
  t === 'number' ||
  t === 'unit' ||
  lookupDataType(ir.types, t)?.kind === 'text-literal';
const rustTy = (root: string, t: ValueType) => SCALARS[t] ?? `${root}Data${dataIdx(t)!}`;

function formalNames(params: readonly Binding[]): string[] {
  const reserved = new Set(params.map((p) => p.name));
  const used = new Set<string>();
  let serial = 0;
  return params.map((p) => {
    const id = !used.has(p.name) && !PAT_CTORS.has(p.name) ? rustIdent(p.name) : undefined;
    if (id) {
      used.add(p.name);
      return id;
    }
    while (reserved.has(`__pui_arg_${serial}`)) serial++;
    return `__pui_arg_${serial++}`;
  });
}

type ExprVal = [code: string, type: ValueType, owned: boolean];

function litExpr(lit: LiteralValue, source?: SourceSpan): ExprVal {
  if (lit.kind === 'bool') return [String(lit.value), 'bool', true];
  if (lit.kind === 'number') return [`f64::from_bits(0x${lit.bits}_u64)`, 'number', true];
  if (lit.kind === 'text') return [rStr(lit.value, source), 'text', false];
  const items = lit.values.map((v) => `Str::new_static(${rStr(v, source)})`).join(', ');
  return [`{ static T: &[Str] = &[${items}]; g::ArcCow::Borrowed(T) }`, 'tokens', true];
}

function schemaDefault(lit: LiteralValue, source?: SourceSpan): string {
  const [code, type] = litExpr(lit, source);
  return type === 'text' ? `String::from(${code})` : code;
}

function diffExpr(type: ValueType, a: string, b: string): string {
  if (type === 'number') return `p::diff_f64(${a}, ${b})`;
  const di = dataIdx(type);
  return di !== undefined ? `__pui_changed_${di}(&(${a}), &(${b}))` : `(${a} != ${b})`;
}

// ---------------------------------------------------------------------------
// Unit linking & capability / requirement propagation
// ---------------------------------------------------------------------------

function buildLink(unit: LoweredUnit, extPaths: ReadonlyMap<string, string>) {
  const { ir } = unit;
  const bodies = componentBodies(ir);
  const childSites: ChildView[][] = [];
  const styleSpans: (SourceSpan | undefined)[] = [];
  const viewObs: string[][] = [];
  const viewActs: string[][] = [];

  for (const body of bodies) {
    validateGpuiConnections(body);
    const sites: ChildView[] = [];
    const obs: string[] = [];
    const acts: string[] = [];
    const fns = new Map(body.behaviors.map((fn) => [fn.binding.id, fn]));
    let styleSpan = body.capabilities.find((c) => c.kind === 'style-rule')?.source;
    for (const node of viewNodes(body.view)) {
      if (
        node.kind === 'slot' ||
        node.kind === 'svg' ||
        node.kind === 'geometry-choice' ||
        (node.kind === 'element' && node.tag === 'native-control')
      ) {
        const label = node.kind === 'element' ? node.tag : node.kind;
        throw new ComponentIRDiagnostic(
          'host-lowering',
          node.source,
          `GPUI does not yet support native lowering for ${label} view nodes.`,
          [body.id]
        );
      }
      if (node.kind === 'text') {
        obs.push(node.value);
      } else if (node.kind === 'child') {
        sites.push(node);
        obs.push(node.key, ...node.props.map((p) => p.fn));
      } else if (node.kind === 'element') {
        if (node.style) {
          obs.push(node.style);
          if (!styleSpan) styleSpan = fns.get(node.style)?.binding.source ?? node.source;
        }
        if (node.disabled) obs.push(node.disabled);
        if (node.tabIndex) obs.push(node.tabIndex);
        if (node.activate) acts.push(node.activate);
      }
    }
    childSites.push(sites);
    styleSpans.push(styleSpan);
    viewObs.push(obs);
    viewActs.push(acts);
  }

  const bodyNames = bodies.map((b) => publicIdent(b.name, b.id, b.source));
  const root = bodyNames[0]!;
  const bodyIdx = new Map(bodies.map((b, i) => [b.id, i]));
  const keyIdx = new Map(ir.keys.map((k, i) => [k.binding.id, i]));
  const extIdx = new Map(ir.externs.map((e, i) => [e.binding.id, i]));
  const dataNames = ir.types.map((_, i) => `${root}Data${i}`);
  const recMembers = ir.types.map((dt, i) =>
    dt.kind === 'record'
      ? dt.fields.map((f) => publicIdent(f.name, `data:${i}.${f.name}`, f.source))
      : []
  );
  const tagGetters = ir.types.map((dt) => {
    if (dt.kind !== 'tagged') return [];
    const used = new Set(['kind']);
    return dt.cases.map((c, j) => {
      let getter = rustIdent(`as_${c.tag}`);
      if (!getter || used.has(getter)) {
        getter = `__pui_payload_${j}`;
        while (used.has(getter)) getter += '_';
      }
      used.add(getter);
      return getter;
    });
  });

  // Propagate required context keys and style resolver bottom-up across child links.
  const reqKeys = bodies.map((b) => {
    const map = new Map<number, SourceSpan>();
    for (const c of b.consumes) {
      const k = keyIdx.get(c.key);
      if (k !== undefined && !map.has(k)) map.set(k, c.binding.source);
    }
    return map;
  });
  const reqStyle = [...styleSpans];
  for (let pass = 0; pass < bodies.length; pass++) {
    bodies.forEach((b, i) => {
      const provided = new Set(b.provides.map((p) => keyIdx.get(p.key)!));
      for (const site of childSites[i]!) {
        const ci = bodyIdx.get(site.component);
        if (ci === undefined) continue;
        for (const [k, src] of reqKeys[ci]!) {
          if (!provided.has(k) && !reqKeys[i]!.has(k)) reqKeys[i]!.set(k, src);
        }
        if (!reqStyle[i] && reqStyle[ci]) reqStyle[i] = reqStyle[ci];
      }
    });
  }

  const bodyStyled = styleSpans.map(Boolean);
  const reachedExt = new Set(
    unit.reachedExterns.map((r) => extIdx.get(r.extern.binding.id)!).filter((i) => i !== undefined)
  );
  return {
    ir,
    unit,
    bodies,
    root,
    bodyNames,
    bodyIdx,
    keyIdx,
    extIdx,
    extPaths,
    dataNames,
    recMembers,
    tagGetters,
    childSites,
    viewObs,
    viewActs,
    bodyStyled,
    reqKeys,
    reqStyle,
    scoped:
      ir.keys.length > 0 ||
      bodies.length > 1 ||
      bodies.some(
        (b) => b.tasks.length > 0 || b.created.length > 0 || (b.unmounted?.length ?? 0) > 0
      ),
    unitStyled: bodyStyled.some(Boolean),
    hasMultiChild: childSites.some((s) => s.length > 1),
    reachedExt,
  };
}
type UnitLink = ReturnType<typeof buildLink>;

// ---------------------------------------------------------------------------
// Data declarations, ContextScope, and extern function pointers
// ---------------------------------------------------------------------------

function emitDataAndScope(link: UnitLink, w: CodeWriter): void {
  const { ir, root, dataNames, recMembers, tagGetters, unitStyled } = link;

  ir.types.forEach((dt, i) => {
    const nm = dataNames[i]!;
    if (dt.kind === 'part' || dt.kind === 'parts') return;
    let changed = 'false';
    if (dt.kind === 'text-list') {
      w.line(`pub type ${nm} = Vec<String>;`);
      changed = 'l != r';
    } else if (dt.kind === 'presence') {
      w.line(`pub type ${nm} = Option<${rustTy(root, dt.value)}>;`);
      const inner = diffExpr(dt.value, '*a', '*b');
      changed = `match (l, r) { (Some(a), Some(b)) => ${inner}, (None, None) => false, _ => true }`;
    } else if (dt.kind === 'text-literal') {
      w.line(`#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)] pub struct ${nm} { _p: () }`);
      w.line(`impl ${nm} { pub const fn as_str(&self) -> &'static str { ${rStr(dt.value)} } }`);
    } else if (dt.kind === 'record') {
      const ms = recMembers[i]!;
      const fields = dt.fields.map((f, j) => `pub ${ms[j]}: ${rustTy(root, f.type)}`).join(', ');
      w.line(`#[derive(Clone, Debug, PartialEq)] pub struct ${nm} { ${fields} }`);
      changed =
        dt.fields.map((f, j) => diffExpr(f.type, `l.${ms[j]}`, `r.${ms[j]}`)).join(' || ') ||
        'false';
    } else if (dt.kind === 'tagged') {
      const variants = dt.cases
        .map((c, j) => `Case${j}(${dataNames[dataIdx(c.payload)!]})`)
        .join(', ');
      w.line(`#[derive(Clone, Debug, PartialEq)] pub enum ${nm} { ${variants} }`);
      w.block(`impl ${nm} {`, () => {
        const tagArms = dt.cases.map((c, j) => `Self::Case${j}(_) => ${rStr(c.tag)}`).join(', ');
        w.line(`pub fn kind(&self) -> &'static str { match self { ${tagArms} } }`);
        const used = new Set(['kind', ...tagGetters[i]!]);
        dt.cases.forEach((c, j) => {
          const pi = dataIdx(c.payload)!;
          const pl = ir.types[pi] as Extract<DataType, { kind: 'record' }>;
          const pn = dataNames[pi]!;
          const ms = recMembers[pi]!;
          let ctor = rustIdent(c.tag);
          if (!ctor || used.has(ctor)) {
            ctor = `__pui_case_${j}`;
            while (used.has(ctor)) ctor += '_';
          }
          used.add(ctor);
          const params = pl.fields.map((f, k) => `a${k}: ${rustTy(root, f.type)}`).join(', ');
          const inits = ms.map((m, k) => `${m}: a${k}`).join(', ');
          w.line(`pub fn ${ctor}(${params}) -> Self { Self::Case${j}(${pn} { ${inits} }) }`);
          w.line(
            `pub fn ${tagGetters[i]![j]}(&self) -> Option<&${pn}> { match self { Self::Case${j}(p) => Some(p), _ => None } }`
          );
        });
      });
      const arms = dt.cases
        .map(
          (c, j) =>
            `(${nm}::Case${j}(a), ${nm}::Case${j}(b)) => __pui_changed_${dataIdx(c.payload)!}(a, b)`
        )
        .join(', ');
      changed = `match (l, r) { ${arms}, _ => true }`;
    }
    w.line(`fn __pui_changed_${i}(l: &${nm}, r: &${nm}) -> bool { ${changed} }`);
  });

  // Public boundary type aliases for exported context keys and reached externs.
  const aliases = new Map<string, ValueType>();
  const addAlias = (alias: string, type: ValueType, id: string, src: SourceSpan) => {
    const valid = publicIdent(alias, id, src);
    if (aliases.has(valid) && aliases.get(valid) !== type) {
      reject(
        'host-name',
        src,
        `Native data alias ${JSON.stringify(alias)} collides with a different type.`,
        [id]
      );
    }
    aliases.set(valid, type);
  };
  for (const key of ir.keys) {
    if (key.exportName)
      addAlias(
        `${pascalCase(key.exportName)}Value`,
        key.binding.type,
        key.binding.id,
        key.binding.source
      );
  }
  for (const idx of link.reachedExt) {
    const ext = ir.externs[idx]!;
    if (ext.intrinsic) continue;
    const base = `${pascalCase(ext.binding.name)}Result`;
    addAlias(base, ext.binding.type, ext.binding.id, ext.binding.source);
    const dt = lookupDataType(ir.types, ext.binding.type);
    if (dt?.kind === 'tagged') {
      dt.cases.forEach((c, j) => {
        const pa = `${base}${pascalCase(c.tag) || `Case${j}`}`;
        addAlias(pa, c.payload, ext.binding.id, c.source);
        const rec = lookupDataType(ir.types, c.payload);
        if (rec?.kind === 'record') {
          for (const f of rec.fields) {
            if (f.type.startsWith('data:'))
              addAlias(`${pa}${pascalCase(f.name)}`, f.type, ext.binding.id, f.source);
          }
        }
      });
    }
  }
  for (const [alias, type] of aliases) w.line(`pub type ${alias} = ${rustTy(root, type)};`);

  if (link.scoped) {
    w.line(
      "#[derive(Clone, Copy, Debug, PartialEq, Eq)] pub struct MissingContext { pub key: &'static str, pub file: &'static str, pub start: u64, pub end: u64 }"
    );
    if (unitStyled) {
      let sk = 'gpui:host/style-resolver';
      while (link.keyIdx.has(sk)) sk += '#';
      w.line(`impl MissingContext { pub const GPUI_STYLE_RESOLVER: &'static str = ${rStr(sk)}; }`);
    }
    if (link.hasMultiChild) {
      w.line(
        "#[derive(Clone, Debug, PartialEq, Eq)] pub struct ChildKeyConflict { pub key: Str, pub file: &'static str, pub start: u64, pub end: u64 }"
      );
    }
    const fields: string[] = [];
    const empties: string[] = [];
    const same: string[] = [];
    const withdraw: string[] = [];
    ir.keys.forEach((key, k) => {
      const ty = rustTy(root, key.binding.type);
      const di = dataIdx(key.binding.type);
      const diff =
        di !== undefined ? `__pui_changed_${di}(a, b)` : diffExpr(key.binding.type, '*a', '*b');
      fields.push(`provider_${k}: Option<Prov<__PuiContextKey${k}>>`);
      empties.push(`provider_${k}: None`);
      same.push(`self.provider_${k} == o.provider_${k}`);
      withdraw.push(`self.provider_${k}.take();`);
      w.line(`#[derive(Clone, Copy)] pub struct __PuiContextKey${k}(());`);
      w.line(
        `impl pc::NominalKey for __PuiContextKey${k} { type Value = ${ty}; fn changed(a: &${ty}, b: &${ty}) -> bool { ${diff} } }`
      );
      w.block(`impl __PuiContextKey${k} {`, () => {
        w.line('pub(super) const KEY: Self = Self(());');
        w.line(`pub const fn binding_id(self) -> &'static str { ${rStr(key.binding.id)} }`);
        w.line(`pub fn provider(self, v: ${ty}) -> pc::Provider<Self> { pc::Provider::new(v) }`);
      });
      w.line(
        `impl ScopeKey for __PuiContextKey${k} { fn bind(self, s: &mut ContextScope, v: Prov<Self>) { s.provider_${k} = Some(v); } }`
      );
    });
    if (unitStyled) {
      fields.push('resolve_token: Option<Res>');
      same.push(
        'self.resolve_token.as_ref().zip(o.resolve_token.as_ref()).map_or(self.resolve_token.is_none() && o.resolve_token.is_none(), |(a, b)| ::std::rc::Rc::ptr_eq(a, b))'
      );
      withdraw.push(
        'if let Some(r) = self.resolve_token.take() { if ::std::rc::Rc::strong_count(&r) == 1 { p::release_after_update(cx, r); } }'
      );
    }
    w.line(`#[derive(Clone)] pub struct ContextScope { ${fields.join(', ')} }`);
    if (unitStyled) {
      const pre = empties.length ? `${empties.join(', ')}, ` : '';
      w.line(
        `impl ContextScope { pub fn new(r: impl Fn(&str, &mut Sty) + 'static) -> Self { Self { ${pre}resolve_token: Some(::std::rc::Rc::new(r)) } } }`
      );
    } else {
      w.line(
        `impl Default for ContextScope { fn default() -> Self { Self { ${empties.join(', ')} } } }`
      );
    }
    if (ir.keys.length > 0) {
      w.line(
        'pub trait ScopeKey: pc::NominalKey { fn bind(self, s: &mut ContextScope, v: Prov<Self>); }'
      );
      w.line(
        'impl ContextScope { pub fn with<K: ScopeKey>(&self, k: K, e: Prov<K>) -> Self { let mut s = self.clone(); k.bind(&mut s, e); s } }'
      );
    }
    w.block('impl ContextScope {', () => {
      w.line(`fn same(&self, o: &Self) -> bool { ${same.join(' && ') || 'true'} }`);
      w.line(`fn withdraw(&mut self, cx: &mut g::App) { ${withdraw.join(' ')} }`);
    });
  }

  for (const idx of link.reachedExt) {
    const ext = ir.externs[idx]!;
    if (ext.intrinsic) continue;
    const args = ext.params.map((p) => `${rustTy(root, p.type)}, `).join('');
    const ret = rustTy(root, ext.binding.type);
    w.line(
      `const __pui_ext_${idx}: fn(${args}&mut g::AsyncApp) -> ot::TaskOperation<${ret}> = ${link.extPaths.get(ext.name)!};`
    );
  }
}

// ---------------------------------------------------------------------------
// Per-component Rust code emission
// ---------------------------------------------------------------------------

type Place = [kind: 'p' | 'f' | 'c', index: number, id: string, type: ValueType];
type LocalType = ValueType | Extract<Stmt, { kind: 'effect-slot' }>;
type Local = [name: string, type: LocalType, owned: boolean];
interface TaskJoin {
  name: string;
  /** Parameter order belongs to the declaration, not a later segment's local map. */
  locals: readonly string[];
}
interface EmitEnv {
  facts: BehaviorFacts;
  locals: Map<string, Local>;
  narrowed: Map<string, [tag: string, payloadVar?: string]>;
  read: (id: string) => ExprVal;
  prepared?: ReadonlyMap<string, string>;
}
interface StmtCtx extends EmitEnv {
  mode: 'pure' | 'direct' | 'value' | 'task';
  staged: ReadonlySet<string>;
  taskFn?: number;
  join?: TaskJoin;
  seq: { n: number };
  labels?: ReadonlyMap<string, string>;
}

function emitBody(link: UnitLink, idx: number, w: CodeWriter): void {
  const {
    ir,
    root,
    bodies,
    bodyNames,
    bodyIdx,
    keyIdx,
    extIdx,
    dataNames,
    recMembers,
    tagGetters,
    childSites,
    viewObs,
    viewActs,
    bodyStyled,
    scoped,
    unitStyled,
  } = link;
  const body = bodies[idx]!;
  const an = link.unit.bodies.get(body.id)!;
  const N = bodyNames[idx]!;
  const sites = childSites[idx]!;
  const behIdx = new Map(body.behaviors.map((fn, i) => [fn.binding.id, i]));
  const beh = (id: string) => body.behaviors[behIdx.get(id)!]!;
  const facts = (id: string) => an.behaviors.get(id)!;

  const propIds = body.props.map((p) => publicIdent(p.name, p.id, p.source));
  const projIds = body.projections.map((p) => publicIdent(p.name, p.fn, beh(p.fn).binding.source));
  const actIds = body.actions.map((a) => publicIdent(a.name, a.fn, beh(a.fn).binding.source));
  const sigIds = body.signals.map((s) => publicIdent(s.name, s.id, s.source));

  const places = new Map<string, Place>();
  const ctxKeys: number[] = [];
  body.props.forEach((p, i) => places.set(p.id, ['p', i, p.id, p.type]));
  body.fields.forEach((f, i) => places.set(f.binding.id, ['f', i, f.binding.id, f.binding.type]));
  body.consumes.forEach((c) => {
    const k = keyIdx.get(c.key)!;
    if (!ctxKeys.includes(k)) ctxKeys.push(k);
    places.set(c.binding.id, ['c', k, c.binding.id, c.binding.type]);
  });

  const hasFixed = body.props.some((p) => p.controlMode === 'fixed-instance');
  const hasUnmounted = (body.unmounted?.length ?? 0) > 0;
  const inactive = hasUnmounted ? 'self.retired || self.ending' : 'self.retired';
  const focus = an.realizations.get('focus');
  const hasFocus = focus !== undefined;
  const observed = new Set<string>();
  const obsFns = [
    ...body.projections.map((p) => p.fn),
    ...body.provides.map((p) => p.fn),
    ...(body.observers?.flatMap((o) => o.watched) ?? []),
    ...(body.connections?.flatMap((c) => (c.response ? [c.response.when] : [])) ?? []),
    ...body.capabilities.flatMap((c) => c.inputs.map((i) => i.fn)),
    ...viewObs[idx]!,
  ];
  for (const id of obsFns) {
    for (const r of an.behaviors.get(id)?.reads ?? []) observed.add(r);
  }
  const { controlled: dynamicInputs, bindings: inputPublications } = an.inputPublication;
  for (const pair of dynamicInputs) observed.add(pair.prop);

  const entries = new Set([
    ...body.actions.map((a) => a.fn),
    ...body.created,
    ...(body.unmounted ?? []),
    ...(body.observers?.map((o) => o.fn) ?? []),
    ...(body.connections?.map((c) => c.fn) ?? []),
    ...body.capabilities.flatMap((c) => (c.callback ? [c.callback] : [])),
    ...viewActs[idx]!,
  ]);
  const anyFails = [...entries].some((id) => facts(id).mayFail);
  const needsQueue = [...entries].some((id) => facts(id).execution.reenter);

  const ty = (t: ValueType) => rustTy(root, t);
  const cp = (t: ValueType) => isCopy(ir, t);
  const inT = (t: ValueType) => (t === 'text' ? '&str' : cp(t) ? ty(t) : `&${ty(t)}`);
  const reads = (id: string, skip?: ReadonlySet<string>) =>
    [...facts(id).reads].flatMap((r) => (!skip?.has(r) && places.has(r) ? [places.get(r)!] : []));
  const writes = (id: string) =>
    [...facts(id).writes].flatMap((x) => (places.has(x) ? [places.get(x)!] : []));
  const placeRef = ([k, i]: Place, recv: string) => {
    if (k === 'p') return recv ? `&${recv}.props.${propIds[i]}` : `&props.${propIds[i]}`;
    if (k === 'f') return recv ? `&${recv}.field_${i}` : `&field_${i}`;
    return recv ? `&*${recv}.context_${i}.read()` : `&*context_${i}.read()`;
  };
  const asIn = ([, , , t]: Place, ref: string) =>
    t === 'text' ? `(${ref}).as_str()` : cp(t) ? `*(${ref})` : ref;
  const own = ([c, t, o]: ExprVal) =>
    o || cp(t) ? c : t === 'text' ? `String::from(${c})` : `(${c}).clone()`;
  const tuple = (items: readonly string[]) => `(${items.join(', ')}${items.length ? ',' : ''})`;
  const localTy = (type: LocalType): string =>
    typeof type === 'string' ? ty(type) : `Option<${tuple(type.operands.map(ty))}>`;
  const ownLocal = ([name, type, owned]: Local): string =>
    typeof type === 'string' ? own([name, type, owned]) : name;
  const bor = ([c, t, o]: ExprVal) =>
    cp(t) || !o ? c : t === 'text' ? `(${c}).as_str()` : `&(${c})`;
  const str = ([c, , o]: ExprVal) => (o ? `(${c}).as_str()` : c);
  const pureOn = (id: string, recv: string, args: readonly string[] = []) =>
    `Self::__pui_fn_${behIdx.get(id)!}(${[
      ...args,
      ...reads(id).map((p) => asIn(p, placeRef(p, recv))),
    ].join(', ')})`;
  const observers = gpuiObservers({
    component: N,
    plan: an.observers,
    typeOf: (id) => beh(id).binding.type,
    rustType: ty,
    read: pureOn,
    differs: diffExpr,
    behaviorIndex: (id) => behIdx.get(id)!,
  });
  const acceptControlledInputs = (writer: CodeWriter) => {
    for (const pair of dynamicInputs) {
      const prop = places.get(pair.prop)!;
      const field = places.get(pair.local)!;
      writer.line(
        `if let Some(value) = &self.props.${propIds[prop[1]]} { self.field_${field[1]} = ${cp(field[3]) ? '*value' : 'value.clone()'}; }`
      );
    }
  };
  const fieldVal = (sel: string, t: ValueType, ownedBase = false): ExprVal =>
    cp(t) || ownedBase ? [sel, t, true] : [t === 'text' ? `${sel}.as_str()` : `&${sel}`, t, false];
  const makeRead =
    (staged: ReadonlySet<string>) =>
    (id: string): ExprVal => {
      const p = places.get(id)!;
      const ref = staged.has(id) ? `pending_${p[1]}.read()` : placeRef(p, 'self');
      return [asIn(p, ref), p[3], cp(p[3])];
    };

  // --- Expression lowering with BehaviorFacts.lastUse move selection ---

  const narrow = (test: Expr, truthy: boolean, env: EmitEnv): EmitEnv => {
    if (
      test.kind === 'bin' &&
      (test.op === 'eq' || test.op === 'neq') &&
      (test.op === 'eq') === truthy &&
      test.left.kind === 'tag' &&
      test.left.value.kind === 'ref' &&
      test.right.kind === 'lit' &&
      test.right.value.kind === 'text'
    ) {
      return {
        ...env,
        narrowed: new Map(env.narrowed).set(test.left.value.id, [test.right.value.value]),
      };
    }
    return env;
  };

  const emitExpr = (e: Expr, env: EmitEnv, wantOwned = false): ExprVal => {
    switch (e.kind) {
      case 'lit':
        return litExpr(e.value, body.source);
      case 'ref': {
        const [n, t, o] = env.locals.get(e.id)!;
        if (typeof t !== 'string')
          reject(
            'host-lowering',
            body.source,
            'An effect slot cannot be read as an ordinary local.'
          );
        if (cp(t) || (wantOwned && o && env.facts.lastUse.has(e))) return [n, t, true];
        return [o ? (t === 'text' ? `${n}.as_str()` : `&${n}`) : n, t, false];
      }
      case 'prepared': {
        const slot = env.locals.get(e.slot);
        const name = env.prepared?.get(e.slot);
        if (!slot || typeof slot[1] === 'string' || !name)
          reject('host-lowering', body.source, `Unknown guarded effect operand ${e.slot}.`);
        return fieldVal(`(${name}).${e.index}`, slot[1].operands[e.index]!);
      }
      case 'prop':
      case 'state':
      case 'capture':
      case 'context':
        return env.read(e.id);
      case 'derived':
      case 'call': {
        const id = e.kind === 'call' ? e.fn : e.id;
        const args = (e.kind === 'call' ? e.args : []).map((a) => bor(emitExpr(a, env)));
        const rds = reads(id).map((p) => bor(env.read(p[2])));
        return [
          `Self::__pui_fn_${behIdx.get(id)!}(${[...args, ...rds].join(', ')})`,
          beh(id).binding.type,
          true,
        ];
      }
      case 'unary': {
        const [c] = emitExpr(e.value, env);
        return [`${e.op === 'not' ? '!' : '-'}(${c})`, e.op === 'not' ? 'bool' : 'number', true];
      }
      case 'hasValue':
        return [`(${emitExpr(e.value, env)[0]}).is_some()`, 'bool', true];
      case 'tag': {
        const [c, t] = emitExpr(e.value, env);
        const isPres = lookupDataType(ir.types, t)?.kind === 'presence';
        return [
          isPres ? `(if (${c}).is_some() { "present" } else { "omitted" })` : `(${c}).kind()`,
          'text',
          false,
        ];
      }
      case 'field': {
        const [bc, bt, bo] = emitExpr(e.value, env);
        const dt = lookupDataType(ir.types, bt)!;
        if (dt.kind === 'presence') {
          return fieldVal(
            cp(dt.value) ? `*(${bc}).as_ref().unwrap()` : `(${bc}).as_ref().unwrap()`,
            dt.value
          );
        }
        if (dt.kind === 'record') {
          const di = dataIdx(bt)!;
          const fi = dt.fields.findIndex((f) => f.name === e.field);
          return fieldVal(`(${bc}).${recMembers[di]![fi]!}`, dt.fields[fi]!.type, bo);
        }
        if (dt.kind === 'tagged') {
          if (e.field === dt.discriminant) return [`(${bc}).kind()`, 'text', false];
          const di = dataIdx(bt)!;
          const nw = e.value.kind === 'ref' ? env.narrowed.get(e.value.id) : undefined;
          let ci = nw ? dt.cases.findIndex((c) => c.tag === nw[0]) : -1;
          if (ci < 0) {
            ci = dt.cases.findIndex((c) => {
              const r = lookupDataType(ir.types, c.payload);
              return r?.kind === 'record' && r.fields.some((f) => f.name === e.field);
            });
          }
          const pi = dataIdx(dt.cases[ci]!.payload)!;
          const rec = ir.types[pi] as Extract<DataType, { kind: 'record' }>;
          const fi = rec.fields.findIndex((f) => f.name === e.field);
          const holder = nw?.[1] ?? `(${bc}).${tagGetters[di]![ci]!}().unwrap()`;
          return fieldVal(`(${holder}).${recMembers[pi]![fi]!}`, rec.fields[fi]!.type);
        }
        return [bc, bt, bo];
      }
      case 'record': {
        const di = dataIdx(e.type)!;
        const dt = ir.types[di] as Extract<DataType, { kind: 'record' }>;
        const ms = recMembers[di]!;
        const inits = e.fields
          .map((f) => {
            const fi = dt.fields.findIndex((d) => d.name === f.name);
            return `${ms[fi]}: ${own(emitExpr(f.value, env, true))}`;
          })
          .join(', ');
        return [`${dataNames[di]} { ${inits} }`, e.type, true];
      }
      case 'tagged': {
        const di = dataIdx(e.type)!;
        const dt = ir.types[di]!;
        if (dt.kind === 'presence') {
          return [
            e.tag === 'omitted'
              ? `None::<${ty(dt.value)}>`
              : `Some(${own(emitExpr(e.payload, env, true))})`,
            e.type,
            true,
          ];
        }
        const ci = (dt as Extract<DataType, { kind: 'tagged' }>).cases.findIndex(
          (c) => c.tag === e.tag
        );
        return [
          `${dataNames[di]}::Case${ci}(${own(emitExpr(e.payload, env, true))})`,
          e.type,
          true,
        ];
      }
      case 'list':
        return [
          `vec![${e.items.map((x) => own(emitExpr(x, env, true))).join(', ')}]`,
          e.type ?? 'text',
          true,
        ];
      case 'cond': {
        const t = emitExpr(e.test, env);
        const th = emitExpr(e.then, narrow(e.test, true, env), wantOwned);
        const el = emitExpr(e.else, narrow(e.test, false, env), wantOwned);
        const ow = wantOwned || th[2] || el[2];
        return [
          `(if ${t[0]} { ${ow ? own(th) : bor(th)} } else { ${ow ? own(el) : bor(el)} })`,
          th[1],
          ow,
        ];
      }
      case 'bin': {
        if (e.op === 'concat') {
          const l = emitExpr(e.left, env, true);
          const r = emitExpr(e.right, env);
          return [
            l[2] ? `((${l[0]}) + ${str(r)})` : `[${str(l)}, ${str(r)}].concat()`,
            'text',
            true,
          ];
        }
        const l = emitExpr(e.left, env);
        const r = emitExpr(e.right, env);
        if (e.op === 'eq' || e.op === 'neq') {
          const op = e.op === 'eq' ? '==' : '!=';
          const ot = e.operandType ?? l[1];
          const expr =
            ot === 'text'
              ? `${str(l)} ${op} ${str(r)}`
              : cp(ot)
                ? `${l[0]} ${op} ${r[0]}`
                : `${bor(l)} ${op} ${bor(r)}`;
          return [`(${expr})`, 'bool', true];
        }
        const retTy: ValueType = /^(lt|lte|gt|gte|and|or)$/.test(e.op) ? 'bool' : 'number';
        return [`((${l[0]}) ${BIN_OPS[e.op]} (${r[0]}))`, retTy, true];
      }
      case 'capOp': {
        const a = e.args.map((x) => emitExpr(x, env));
        if (e.cap === 'text' && e.op === 'fold')
          throw new ComponentIRDiagnostic(
            'host-lowering',
            e.source ?? body.source,
            'GPUI does not yet bind text.fold Unicode NFKD decomposition and Mark removal.',
            [body.id]
          );
        if (e.cap === 'text' && e.op === 'contains')
          return [`(${str(a[0]!)}).contains(${str(a[1]!)})`, 'bool', true];
        if (e.cap === 'clock' && e.op === 'now') {
          return [
            '(::std::time::SystemTime::now().duration_since(::std::time::UNIX_EPOCH).map_or(0.0, |d| d.as_secs_f64() * 1000.0))',
            'number',
            true,
          ];
        }
        throw new ComponentIRDiagnostic(
          'host-lowering',
          e.source ?? body.source,
          `GPUI does not support capability operation ${e.cap}.${e.op}.`,
          [body.id]
        );
      }
    }
  };

  // --- Statement lowering, commit publication, and task CPS segments ---

  const taskSegs: string[] = [];
  let segSeq = 0;

  const emitStmts = (
    ss: readonly Stmt[],
    sw: CodeWriter,
    initial: StmtCtx,
    tail = false
  ): boolean => {
    const fork = (ctx: StmtCtx): StmtCtx => ({
      ...ctx,
      locals: new Map(ctx.locals),
      narrowed: new Map(ctx.narrowed),
    });
    return emitFlow<StmtCtx, TaskJoin>(
      ss,
      fork(initial),
      {
        leaf: (s, ctx) => {
          const { locals } = ctx;
          const env = () => ctx;
          if (s.kind === 'let') {
            const n = `local_${++ctx.seq.n}`;
            sw.line(`let ${n}: ${ty(s.binding.type)} = ${own(emitExpr(s.value, env(), true))};`);
            locals.set(s.binding.id, [n, s.binding.type, true]);
          } else if (s.kind === 'effect-slot') {
            const name = `effect_${++ctx.seq.n}`;
            sw.line(`let mut ${name}: ${localTy(s)} = None;`);
            locals.set(s.id, [name, s, true]);
          } else if (s.kind === 'prepare') {
            const slot = locals.get(s.slot);
            if (!slot || typeof slot[1] === 'string')
              reject('host-lowering', s.source, `Unknown effect slot ${s.slot}.`);
            const values = s.values.map((value) => own(emitExpr(value, env(), true)));
            sw.line(`${slot[0]} = Some(${tuple(values)});`);
          } else if (s.kind === 'exit') {
            const label = ctx.labels?.get(s.label);
            if (!label) reject('host-lowering', s.source, `Unknown helper exit ${s.label}.`);
            sw.line(`break '${label};`);
          } else if (s.kind === 'set') {
            const p = places.get(s.target)!;
            const v = own(emitExpr(s.value, env(), true));
            sw.line(
              ctx.staged.has(s.target)
                ? `pending_${p[1]}.write(${v});`
                : `self.field_${p[1]} = ${v};`
            );
          } else if (s.kind === 'emit') {
            reject(
              'host-lowering',
              s.source,
              'A signal reached GPUI before middle-end commit resolution.',
              [body.id]
            );
          } else if (s.kind === 'call') {
            if (s.effect && s.effect !== 'invoke') {
              reject(
                'host-lowering',
                s.source,
                'A command reached GPUI before middle-end commit resolution.',
                [body.id]
              );
            } else {
              if (beh(s.fn).phase === 'pure' || beh(s.fn).phase === 'init') {
                sw.line(`${emitExpr({ kind: 'call', fn: s.fn, args: s.args }, env())[0]};`);
              } else {
                reject(
                  'host-lowering',
                  s.source,
                  'An action invocation reached GPUI before middle-end resolution.',
                  [body.id, s.fn]
                );
              }
            }
          } else if (s.kind === 'commit') {
            const committed = s.fields.map((id) => places.get(id)!);
            const observedWrites = committed.filter((place) => observed.has(place[2]));
            if (observedWrites.length) sw.line('let mut changed = false;');
            for (const place of committed) {
              const field = `self.field_${place[1]}`;
              if (ctx.staged.has(place[2])) {
                sw.block(`if let Some(next) = pending_${place[1]}.finish() {`, () => {
                  if (observed.has(place[2]))
                    sw.line(`changed |= ${diffExpr(place[3], field, 'next')};`);
                  sw.line(`${field} = next;`);
                });
              } else if (observed.has(place[2])) {
                sw.line(`changed |= ${diffExpr(place[3], `__prev_${place[1]}`, field)};`);
              }
            }
            const observerChanges = observers.prepare(s.fields, sw);
            const publish = () => {
              if (needsQueue) sw.line('p::begin_delivery(cx);');
              observerChanges.schedule();
              if (observedWrites.length)
                sw.line(
                  `if changed { ${scoped ? 'self.__pui_refresh(false, cx); ' : ''}cx.notify(); }`
                );
              for (const effect of s.effects) {
                const deliver = (effectEnv: EmitEnv) => {
                  if (effect.kind === 'emit') {
                    const signalIndex = body.signals.findIndex(
                      (signal) => signal.id === effect.target
                    );
                    sw.line(
                      `cx.emit(${N}Signal::${sigIds[signalIndex]}(${own(emitExpr(effect.value, effectEnv, true))}));`
                    );
                  } else if (effect.effect === 'start') {
                    const taskIndex = body.tasks.findIndex((task) => task.fn === effect.fn);
                    const args = effect.args.map((arg) => {
                      const name = `start_arg_${++ctx.seq.n}`;
                      sw.line(`let ${name} = ${own(emitExpr(arg, effectEnv, true))};`);
                      return name;
                    });
                    const fnIndex = behIdx.get(effect.fn)!;
                    const forwarded = args.length ? `, ${args.join(', ')}` : '';
                    sw.line(
                      `self.owned_task_${taskIndex}.defer(cx, move |owner, cx| owner.__pui_task_${fnIndex}_entry(cx${forwarded}));`
                    );
                  } else if (effect.effect === 'cancel') {
                    const taskIndex = body.tasks.findIndex((task) => task.fn === effect.fn);
                    sw.line(`self.owned_task_${taskIndex}.defer_cancel(cx);`);
                  } else {
                    reject(
                      'host-lowering',
                      effect.source,
                      `GPUI does not support capability statement ${effect.cap}.${effect.op}.`,
                      [body.id]
                    );
                  }
                };
                if (effect.guard) {
                  const slot = locals.get(effect.guard);
                  if (!slot || typeof slot[1] === 'string')
                    reject(
                      'host-lowering',
                      effect.source,
                      `Unknown committed effect slot ${effect.guard}.`
                    );
                  const held = `prepared_${++ctx.seq.n}`;
                  sw.block(`if let Some(${held}) = ${slot[0]}.take() {`, () =>
                    deliver({
                      ...env(),
                      prepared: new Map(ctx.prepared).set(effect.guard!, held),
                    })
                  );
                } else deliver(env());
              }
              if (needsQueue) sw.line('self.publication.mark(cx, true, Self::__pui_resume);');
            };
            if (s.effects.length) publish();
            else {
              const changes = [
                observedWrites.length ? 'changed' : '',
                observerChanges.changed,
              ].filter(Boolean);
              if (changes.length) sw.block(`if ${changes.join(' || ')} {`, publish);
            }
          } else if (s.kind === 'fail') {
            const fail = `p::SegmentFailure { reason: ${rStr(s.reason)}, file: ${rStr(s.source.file)}, start: ${s.source.start}, end: ${s.source.end} }`;
            sw.line(
              ctx.mode === 'task'
                ? `return Err(${fail});`
                : ctx.mode === 'value'
                  ? `return p::ValueCompletion::Failed(${fail});`
                  : `return ActionOutcome::Failed(${fail});`
            );
          } else if (s.kind === 'return') {
            const v = s.value ? emitExpr(s.value, env(), true) : undefined;
            if (ctx.mode === 'pure') sw.line(`return ${v ? own(v) : '()'};`);
            else if (ctx.mode === 'task')
              sw.line(`return Ok(ot::TaskStep::complete(${v ? own(v) : '()'}));`);
            else if (ctx.mode === 'value')
              sw.line(`return p::ValueCompletion::Committed(${v ? own(v) : '()'});`);
            else sw.line('return Committed;');
          } else {
            reject('host-lowering', s.source, 'Unresolved await reached Rust leaf emission.', [
              body.id,
            ]);
          }
        },
        scope: (s, ctx, emitBody) => {
          const label = `scope_${++ctx.seq.n}`;
          sw.block(`'${label}: {`, () => {
            emitBody(s.body, fork({ ...ctx, labels: new Map(ctx.labels).set(s.label, label) }));
          });
          return false;
        },
        branch: (s, ctx, split, _join, emitArm) => {
          const { locals, narrowed } = ctx;
          const env = () => ctx;
          const sub = (branch: readonly Stmt[], al = locals, an = narrowed) =>
            emitArm(branch, fork({ ...ctx, locals: al, narrowed: an }));
          if (s.kind === 'if') {
            const hasElse = split || s.else.length > 0;
            let left = false,
              right = false;
            sw.block(
              `if ${emitExpr(s.test, env())[0]} {`,
              () => {
                left = sub(s.then, locals, narrow(s.test, true, env()).narrowed);
              },
              hasElse ? '} else {' : '}'
            );
            if (hasElse) {
              sw.indent(() => {
                right = sub(s.else, locals, narrow(s.test, false, env()).narrowed);
              });
              sw.line('}');
            }
            return left && right;
          } else {
            const subj = emitExpr(s.value, env());
            const rid = s.value.kind === 'ref' ? s.value.id : undefined;
            if (s.mode === 'presence') {
              const dt = lookupDataType(ir.types, subj[1]) as Extract<
                DataType,
                { kind: 'presence' }
              >;
              const pr = s.cases.find((c) => c.tag === 'present');
              const om = s.cases.find((c) => c.tag === 'omitted');
              const bn = pr?.binding ? `local_${++ctx.seq.n}` : '_';
              let left = false,
                right = false;
              sw.block(`match ${bor(subj)} {`, () => {
                sw.block(`Some(${bn}) => {`, () => {
                  const al = new Map(locals);
                  const an = new Map(narrowed);
                  if (pr?.binding) {
                    const name = cp(dt.value)
                      ? `(*${bn})`
                      : dt.value === 'text'
                        ? `${bn}.as_str()`
                        : bn;
                    al.set(pr.binding.id, [name, dt.value, cp(dt.value)]);
                  }
                  if (rid) an.set(rid, ['present']);
                  left = sub(pr?.body ?? [], al, an);
                });
                sw.block('None => {', () => {
                  right = sub(om?.body ?? []);
                });
              });
              return left && right;
            } else {
              const di = dataIdx(subj[1])!;
              const dt = ir.types[di] as Extract<DataType, { kind: 'tagged' }>;
              const surviving: string[] = [];
              let allTerminate = true;
              sw.block(`match ${bor(subj)} {`, () => {
                for (const arm of s.cases) {
                  const ci = dt.cases.findIndex((c) => c.tag === arm.tag);
                  const pv = `arm_${++ctx.seq.n}`;
                  sw.block(`${dataNames[di]}::Case${ci}(${pv}) => {`, () => {
                    const al = new Map(locals);
                    const an = new Map(narrowed);
                    if (arm.binding) al.set(arm.binding.id, [pv, dt.cases[ci]!.payload, false]);
                    if (rid) an.set(rid, [arm.tag, pv]);
                    if (!sub(arm.body, al, an)) {
                      surviving.push(arm.tag);
                      allTerminate = false;
                    }
                  });
                }
                if (s.cases.length < dt.cases.length)
                  sw.block('_ => {', () => {
                    if (!sub([])) allTerminate = false;
                  });
              });
              if (rid && surviving.length === 1 && s.cases.length === dt.cases.length)
                narrowed.set(rid, [surviving[0]!]);
              return allTerminate;
            }
          }
        },
        ...(initial.mode === 'task'
          ? {
              task: {
                plan: initial.facts.task!,
                join: (next, ctx, outer) => {
                  const { locals, narrowed } = ctx;
                  const name = `__pui_task_${ctx.taskFn!}_join_${++segSeq}`;
                  const captures = next.locals.flatMap((id) => {
                    const local = locals.get(id);
                    return local ? [[id, local[0], local[1]] as [string, string, LocalType]] : [];
                  });
                  emitTaskSeg(
                    ctx.taskFn!,
                    name,
                    next.body,
                    captures,
                    undefined,
                    outer,
                    true,
                    narrowed
                  );
                  return { name, locals: captures.map(([id]) => id) };
                },
                suspend: (s, next, ctx, join) => {
                  const { locals, narrowed } = ctx;
                  const env = () => ctx;
                  const ei = extIdx.get(s.extern)!;
                  const ext = ir.externs[ei]!;
                  const args = s.args.map((a, k) => {
                    const n = `ext_arg_${++ctx.seq.n}_${k}`;
                    sw.line(`let ${n} = ${own(emitExpr(a, env(), true))};`);
                    return n;
                  });
                  const caps: [id: string, varName: string, type: LocalType][] = [];
                  for (const id of next.locals) {
                    const loc = locals.get(id);
                    if (!loc) continue;
                    // Continuation parameters use cap_N. A new carry must never shadow a
                    // parameter that a later carry in this same segment still reads.
                    const cv = `carry_${++ctx.seq.n}`;
                    sw.line(`let ${cv}: ${localTy(loc[1])} = ${ownLocal(loc)};`);
                    caps.push([id, cv, loc[1]]);
                  }
                  const sid = ++segSeq;
                  const sm = `__pui_task_${ctx.taskFn!}_seg_${sid}`;
                  const aw = s.binding
                    ? ([s.binding.id, `aw_${sid}`, s.binding.type] as [string, string, ValueType])
                    : undefined;
                  const start =
                    ext.intrinsic === 'delay'
                      ? `move |cx| { let ms = ${args[0]!}; ot::TaskOperation::cancellable(cx.background_executor().spawn(async move { cx.background_executor().timer(::std::time::Duration::from_secs_f64(ms.max(0.0) / 1000.0)).await; ${ty(ext.binding.type)}::ok(ms) })) }`
                      : `move |cx| __pui_ext_${ei}(${[...args, 'cx'].join(', ')})`;
                  const pass = [...caps.map((c) => c[1]), ...(aw ? [aw[1]] : [])];
                  const passPart = pass.length ? `, ${pass.join(', ')}` : '';
                  sw.line(
                    `return Ok(ot::TaskStep::awaiting(${start}, move |owner: &mut Self, cx, ${aw ? aw[1] : '_'}| owner.${sm}(cx${passPart})));`
                  );
                  emitTaskSeg(ctx.taskFn!, sm, next.body, caps, aw, join, false, narrowed);
                },
                finish: (ctx, join) => {
                  const { locals } = ctx;
                  if (!join) sw.line('return Ok(ot::TaskStep::complete(()));');
                  else {
                    const args = join.locals.map((id) => ownLocal(locals.get(id)!));
                    const wr = writes(body.behaviors[ctx.taskFn!]!.binding.id);
                    if (ctx.staged.size) {
                      // Detach only the pending values before mutably borrowing self for the join.
                      // This neither publishes them nor extends a field borrow across a task await.
                      for (const place of wr) {
                        const name = `join_write_${++ctx.seq.n}`;
                        sw.line(`let ${name} = pending_${place[1]}.finish();`);
                        args.push(name);
                      }
                    } else {
                      args.push(
                        ...wr
                          .filter((place) => observed.has(place[2]))
                          .map((place) => `__prev_${place[1]}`)
                      );
                    }
                    sw.line(
                      `return self.${join.name}(cx${args.length ? `, ${args.join(', ')}` : ''});`
                    );
                  }
                },
              },
            }
          : {}),
      },
      tail,
      initial.join
    );
  };

  const emitTaskSeg = (
    fnIdx: number,
    name: string,
    ss: readonly Stmt[],
    caps: readonly [string, string, LocalType][],
    aw?: [string, string, ValueType],
    join?: TaskJoin,
    carryState = false,
    known?: EmitEnv['narrowed']
  ) => {
    const fn = body.behaviors[fnIdx]!;
    const f = facts(fn.binding.id);
    const wr = writes(fn.binding.id);
    const staged = new Set(f.execution.stageWrites ? wr.map((place) => place[2]) : []);
    const mw = new CodeWriter();
    const ps = [
      ...caps.map((c, i) => `${typeof c[2] === 'string' ? '' : 'mut '}cap_${i}: ${localTy(c[2])}`),
      ...(aw ? [`${aw[1]}: ${ty(aw[2])}`] : []),
      ...(carryState
        ? staged.size
          ? wr.map((place) => `write_${place[1]}: Option<${ty(place[3])}>`)
          : wr
              .filter((place) => observed.has(place[2]))
              .map((place) => `previous_${place[1]}: ${ty(place[3])}`)
        : []),
    ];
    const retTy = `Result<ot::TaskStep<Self, ${ty(fn.binding.type)}, p::SegmentFailure>, p::SegmentFailure>`;
    mw.block(
      `fn ${name}(&mut self, cx: &mut Cx<Self>${ps.length ? `, ${ps.join(', ')}` : ''}) -> ${retTy} {`,
      () => {
        if (staged.size) {
          wr.forEach((place) => {
            mw.line(`let mut pending_${place[1]} = p::PendingWrite::new(&self.field_${place[1]});`);
            if (carryState)
              mw.line(
                `if let Some(value) = write_${place[1]} { pending_${place[1]}.write(value); }`
              );
          });
        } else {
          wr.filter((place) => observed.has(place[2])).forEach((place) =>
            mw.line(
              `let __prev_${place[1]} = ${carryState ? `previous_${place[1]}` : `self.field_${place[1]}.clone()`};`
            )
          );
        }
        const locals = new Map<string, Local>(caps.map((c, i) => [c[0], [`cap_${i}`, c[2], true]]));
        if (aw) locals.set(aw[0], [aw[1], aw[2], true]);
        emitStmts(
          ss,
          mw,
          {
            mode: 'task',
            facts: f,
            locals,
            // The tag remains true for a carried immutable value. Pattern holder
            // names belong to the caller's Rust block and cannot cross this method.
            narrowed: new Map<string, [string, string?]>(
              [...(known ?? [])].map(([id, [tag]]) => [id, [tag]])
            ),
            read: makeRead(staged),
            staged,
            taskFn: fnIdx,
            join,
            seq: { n: 0 },
          },
          true
        );
      }
    );
    taskSegs.push(mw.toString().trimEnd());
  };

  const emitActionBody = (fnId: string, aw: CodeWriter, mode: 'direct' | 'value' = 'direct') => {
    const fn = beh(fnId);
    const f = facts(fnId);
    const wr = writes(fnId);
    const locals = new Map<string, Local>(
      fn.params.map((p, i) => [p.id, [`arg_${i}`, p.type, true]])
    );
    const staged = new Set(f.execution!.stageWrites ? wr.map((p) => p[2]) : []);
    if (staged.size) {
      wr.forEach((place) =>
        aw.line(`let mut pending_${place[1]} = p::PendingWrite::new(&self.field_${place[1]});`)
      );
    } else {
      wr.filter((place) => observed.has(place[2])).forEach((place) =>
        aw.line(`let __prev_${place[1]} = self.field_${place[1]}.clone();`)
      );
    }
    const terminal = emitStmts(fn.body, aw, {
      mode,
      facts: f,
      locals,
      narrowed: new Map(),
      read: makeRead(staged),
      staged,
      seq: { n: 0 },
    });
    if (!terminal) aw.line('Committed');
  };

  const dispatch = (fnId: string, owner: string, cx: string, args: readonly string[]) => {
    const i = behIdx.get(fnId)!;
    const guard =
      [
        ...(scoped ? [`!${owner}.retired`, ...(hasUnmounted ? [`!${owner}.ending`] : [])] : []),
        ...(needsQueue ? [`!${owner}.publication.publishing`] : []),
      ].join(' && ') || 'true';
    const run = needsQueue
      ? `__pui_v.__pui_submit(${N}Command::Action${i}(${args.join(', ')}), __pui_c)`
      : `__pui_v.__pui_action_${i}(__pui_c${args.length ? `, ${args.join(', ')}` : ''})`;
    const report = facts(fnId).mayFail ? '|f, c| c.emit(f)' : '|_, _| {}';
    return `p::dispatch_action(${guard}, ${owner}, ${cx}, move |__pui_v, __pui_c| ${run}, ${report})`;
  };
  const hostAct = (fnId: string, owner: string, args: readonly string[] = []) => {
    const call = dispatch(fnId, owner, 'cx', args);
    if (!facts(fnId).mayFail) return `${call};`;
    const mark = needsQueue ? ` ${owner}.publication.mark(cx, false, Self::__pui_resume);` : '';
    return `if let ActionOutcome::Failed(f) = ${call} { cx.emit(f);${mark} }`;
  };
  const emitPreflight = (pw: CodeWriter) => {
    for (const [k, s] of link.reqKeys[idx]!) {
      pw.line(
        `if scope.provider_${k}.is_none() { return Err(MissingContext { key: ${rStr(ir.keys[k]!.binding.id)}, file: ${rStr(s.file)}, start: ${s.start}, end: ${s.end} }); }`
      );
    }
    const st = link.reqStyle[idx];
    if (st) {
      pw.line(
        `if scope.resolve_token.is_none() { return Err(MissingContext { key: MissingContext::GPUI_STYLE_RESOLVER, file: ${rStr(st.file)}, start: ${st.start}, end: ${st.end} }); }`
      );
    }
  };

  // --- Component public types: Props, Projection, Signal, InputError, Tasks ---

  const m = new CodeWriter();
  const pf = formalNames(body.props);
  const reqP: string[] = [];
  const pInits: string[] = [];
  const pFields = body.props.map((p, i) => {
    const n = propIds[i]!;
    const t = ty(p.type);
    if (p.default) pInits.push(`${n}: ${schemaDefault(p.default, p.source)}`);
    else if (lookupDataType(ir.types, p.type)?.kind === 'presence') pInits.push(`${n}: None`);
    else {
      reqP.push(`${pf[i]}: ${t}`);
      pInits.push(`${n}: ${pf[i]}`);
    }
    return `pub ${n}: ${t}`;
  });
  w.line(`#[derive(Clone, Debug)] pub struct ${N}Props { ${pFields.join(', ')} }`);
  w.line(
    `impl ${N}Props { pub fn new(${reqP.join(', ')}) -> Self { Self { ${pInits.join(', ')} } } }`
  );
  if (!reqP.length) w.line(`impl Default for ${N}Props { fn default() -> Self { Self::new() } }`);

  const projFields = body.projections.map((p, i) => `${projIds[i]}: ${ty(beh(p.fn).binding.type)}`);
  const projGetters = body.projections.map((p, i) => {
    const n = projIds[i]!;
    const t = beh(p.fn).binding.type;
    const rt = ty(t);
    const [ret, ex] =
      t === 'text'
        ? ['&str', `self.${n}.as_str()`]
        : t === 'tokens'
          ? ['&[Str]', `self.${n}.as_ref()`]
          : !cp(t)
            ? [`&${rt}`, `&self.${n}`]
            : [rt, `self.${n}`];
    return `pub fn ${n}(&self) -> ${ret} { ${ex} }`;
  });
  w.line(`#[derive(Clone, Debug)] pub struct ${N}Projection { ${projFields.join(', ')} }`);
  w.line(`impl ${N}Projection { ${projGetters.join(' ')} }`);

  if (body.signals.length > 0) {
    const variants = body.signals.map((s, i) => `${sigIds[i]}(${ty(s.type)})`).join(', ');
    w.line(`#[derive(Clone, Debug)] pub enum ${N}Signal { ${variants} }`);
    w.line(`impl g::EventEmitter<${N}Signal> for ${N} {}`);
  }
  if (anyFails) w.line(`impl g::EventEmitter<p::SegmentFailure> for ${N} {}`);
  if (hasFixed) {
    w.line(
      `#[derive(Clone, Copy, Debug, Eq, PartialEq)] pub struct ${N}InputError { pub field: &'static str, pub was_present: bool, pub requested_present: bool }`
    );
    if (scoped) w.line(`impl g::EventEmitter<${N}InputError> for ${N} {}`);
  }
  if (sites.length > 1) w.line(`impl g::EventEmitter<ChildKeyConflict> for ${N} {}`);

  // --- Component state struct, tasks, and scoped / unscoped lifecycle ---

  const sFields = [
    `props: ${N}Props`,
    `appearance: Option<Box<dyn Fn(&${N}Projection, &mut Sty)>>`,
  ];
  const inits: string[] = [];
  const initF: string[] = [];
  const retires: string[] = [];
  body.fields.forEach((f, i) => {
    sFields.push(`field_${i}: ${ty(f.binding.type)}`);
    inits.push(`let field_${i} = ${pureOn(f.init, '')};`);
    initF.push(`field_${i}`);
  });
  sFields.push(...observers.fields);
  inits.push(...observers.initializers);
  initF.push(...observers.members);
  if (needsQueue) {
    sFields.push(`publication: p::PublicationQueue<${N}Command>`);
    initF.push('publication: p::PublicationQueue::new()');
    retires.push('self.publication.retire(app);');
  }
  if (hasUnmounted) {
    sFields.push(
      'view_epoch: p::view_epoch::ViewEpoch',
      'ending: bool',
      'cleanup_pending: usize',
      'cleanup_owner: Option<g::Entity<Self>>'
    );
    initF.push(
      'view_epoch: p::view_epoch::ViewEpoch::default()',
      'ending: false',
      'cleanup_pending: 0',
      'cleanup_owner: None'
    );
  }
  if (hasFocus) {
    sFields.push(`focus_handle: g::${focus.mechanism}`);
    initF.push('focus_handle: cx.focus_handle()');
  }
  if (bodyStyled[idx] && !scoped) {
    sFields.push('resolve_token: Box<dyn Fn(&str, &mut Sty)>');
    initF.push('resolve_token: Box::new(resolve_token)');
  }

  if (body.tasks.length > 0) {
    const tGet: string[] = [];
    const usedT = new Set<string>();
    body.tasks.forEach((t, ti) => {
      const fi = behIdx.get(t.fn)!;
      const fn = body.behaviors[fi]!;
      const rt = ty(fn.binding.type);
      const pol = t.policy === 'latest' ? 'Latest' : t.policy === 'serial' ? 'Serial' : 'Parallel';
      sFields.push(`owned_task_${ti}: ot::OwnedTaskGroup<Self, ${rt}, p::SegmentFailure>`);
      initF.push(`owned_task_${ti}: ot::OwnedTaskGroup::new(cx, ot::TaskPolicy::${pol})`);
      retires.push(`self.owned_task_${ti}.retire(app);`);
      let tn = rustIdent(fn.binding.name);
      if (!tn || usedT.has(tn)) {
        tn = `__pui_task_${ti}`;
        while (usedT.has(tn)) tn += '_';
      }
      usedT.add(tn);
      tGet.push(
        `pub fn ${tn}(&self) -> Option<ot::TaskHandle<${N}, ${rt}, p::SegmentFailure>> { self.owner.owned_task_${ti}.latest() }`
      );
      emitTaskSeg(
        fi,
        `__pui_task_${fi}_entry`,
        fn.body,
        fn.params.map((p, ai) => [p.id, `a${ai}`, p.type])
      );
    });
    w.line(`pub struct ${N}Tasks<'a> { owner: &'a ${N} }`);
    w.line(`impl ${N}Tasks<'_> { ${tGet.join(' ')} }`);
    m.line(`pub fn tasks(&self) -> ${N}Tasks<'_> { ${N}Tasks { owner: self } }`);
  }

  const chg =
    body.props
      .flatMap((p, i) =>
        observed.has(p.id)
          ? [diffExpr(p.type, `self.props.${propIds[i]}`, `props.${propIds[i]}`)]
          : []
      )
      .join(' || ') || 'false';
  const chkIn = body.props
    .flatMap((p, i) =>
      p.controlMode === 'fixed-instance'
        ? [
            `if self.props.${propIds[i]}.is_some() != props.${propIds[i]}.is_some() { return Err(${N}InputError { field: ${rStr(p.name)}, was_present: self.props.${propIds[i]}.is_some(), requested_present: props.${propIds[i]}.is_some() }); }`,
          ]
        : []
    )
    .join(' ');

  if (scoped) {
    sFields.push('scope: ContextScope', 'retired: bool');
    initF.push('scope: scope.clone()', 'retired: false');
    const binds: string[] = [];
    const rebinds: string[] = [];
    const provNew: string[] = [];
    const provPub: string[] = [];
    const provKeys = new Set<number>();

    for (const k of ctxKeys) {
      const disp = needsQueue
        ? `o.__pui_submit(${N}Command::Provider${k}(pv), c);`
        : 'o.__pui_sync(None, None, c);';
      const bindEx = `pc::BoundContext::bind(scope.provider_${k}.as_ref().expect("Context"), cx, |o: &mut Self, pv, c| if o.context_${k}.provider() == Some(&pv) { ${disp} })`;
      sFields.push(`context_${k}: pc::BoundContext<__PuiContextKey${k}>`);
      initF.push(`context_${k}`);
      binds.push(`let context_${k} = ${bindEx};`);
      rebinds.push(
        `if self.context_${k}.provider() != scope.provider_${k}.as_ref() { self.context_${k} = ${bindEx}; }`
      );
      retires.push(`self.context_${k}.retire();`);
    }
    for (const pr of body.provides) {
      const k = keyIdx.get(pr.key)!;
      provKeys.add(k);
      sFields.push(`provider_${k}: Option<Prov<__PuiContextKey${k}>>`);
      initF.push(`provider_${k}: Some(provider_${k})`);
      retires.push(`self.provider_${k}.take();`);
      provNew.push(
        `let provider_${k} = { let v = ${pureOn(pr.fn, '')}; cx.new(|_| __PuiContextKey${k}::KEY.provider(v)) };`
      );
      if (facts(pr.fn).reads.size > 0) {
        provPub.push(
          `{ let v = ${pureOn(pr.fn, 'self')}; self.provider_${k}.as_ref().unwrap().update(cx, |p, cx| p.publish(v, cx)); }`
        );
      }
    }
    const scFields = [
      ...ir.keys.map(
        (_, k) =>
          `provider_${k}: ${provKeys.has(k) ? `self.provider_${k}.clone()` : `self.scope.provider_${k}.clone()`}`
      ),
      ...(unitStyled ? ['resolve_token: self.scope.resolve_token.clone()'] : []),
    ];
    sites.forEach((s, si) => {
      sFields.push(
        `child_${si}: Option<(Str, g::Entity<${bodyNames[bodyIdx.get(s.component)!]}>)>`
      );
      initF.push(`child_${si}: None`);
      retires.push(
        `if let Some((_, ch)) = self.child_${si}.take() { ch.update(app, |o, c| o.__pui_retire(c)); }`
      );
    });

    const obsRel = sites.length > 0 || unitStyled || body.tasks.length > 0 || hasUnmounted;
    const reactCh = sites.some((s) =>
      [s.key, ...s.props.map((p) => p.fn)].some((id) => facts(id).reads.size > 0)
    );
    m.line(
      'fn __pui_observe_release(cx: &Cx<Self>) { cx.on_release(|o: &mut Self, a| o.__pui_release(a)).detach(); }'
    );
    m.block('fn __pui_release(&mut self, app: &mut g::App) {', () => {
      m.line('if ::core::mem::replace(&mut self.retired, true) { return; }');
      retires.forEach((s) => m.line(s));
      m.line('self.scope.withdraw(app);');
      m.line('p::replace_opt(app, &mut self.appearance, None);');
    });
    if (hasUnmounted) {
      const report = anyFails ? '|failure, cx| cx.emit(failure)' : '|_, _| {}';
      m.block('fn __pui_queue_unmounted(&mut self, cx: &mut Cx<Self>) {', () => {
        m.line('self.cleanup_pending -= 1;');
        for (const id of body.unmounted!)
          m.line(`self.publication.q.push_back(${N}Command::Unmounted${behIdx.get(id)!});`);
        m.line('if !self.publication.publishing { self.__pui_resume(cx); }');
      });
      m.block('fn __pui_unmounted(&mut self, cx: &mut Cx<Self>) {', () => {
        m.line(`if ${inactive} { return; }`);
        m.line('self.cleanup_owner = Some(cx.entity());');
        m.line('self.cleanup_pending += 1;');
        m.line(
          `p::dispatch_action(true, self, cx, |owner, cx| { owner.__pui_queue_unmounted(cx); Committed }, ${report});`
        );
      });
      m.block('fn __pui_finish_cleanup(&mut self, cx: &mut Cx<Self>) {', () => {
        m.line('if self.cleanup_pending != 0 { return; }');
        m.line('if self.ending { self.__pui_release(cx); }');
        m.line('p::replace_opt(cx, &mut self.cleanup_owner, None);');
      });
      m.block('fn __pui_retire(&mut self, cx: &mut Cx<Self>) {', () => {
        m.line(`if ${inactive} { return; }`);
        m.line('self.ending = true;');
        body.tasks.forEach((_, i) => m.line(`self.owned_task_${i}.retire(cx);`));
        m.line(
          `let (cleanup, discarded): (::std::collections::VecDeque<_>, ::std::collections::VecDeque<_>) = self.publication.q.drain(..).partition(|command| matches!(command, ${[...new Set(body.unmounted!)].map((id) => `${N}Command::Unmounted${behIdx.get(id)!}`).join(' | ')}));`
        );
        m.line('self.publication.q = cleanup; p::release_after_update(cx, discarded);');
        m.line('let cleanup = self.view_epoch.end();');
        m.line('self.cleanup_pending += 1;');
        m.line('let owner = cx.entity(); self.cleanup_owner = Some(owner.clone());');
        m.block(
          'cx.defer(move |app| owner.update(app, |owner, cx| {',
          () => {
            m.line(
              `p::dispatch_action(true, owner, cx, move |owner, cx| { if cleanup { owner.__pui_queue_unmounted(cx); } else { owner.cleanup_pending -= 1; if !owner.publication.publishing && owner.publication.q.is_empty() { owner.__pui_finish_cleanup(cx); } } Committed }, ${report});`
            );
          },
          '}));'
        );
      });
    } else {
      m.line('fn __pui_retire(&mut self, cx: &mut Cx<Self>) { self.__pui_release(cx); }');
    }
    m.block(
      `pub fn mount(props: ${N}Props, scope: &ContextScope, app: &mut g::App) -> Result<g::Entity<Self>, MissingContext> {`,
      () => {
        emitPreflight(m);
        m.line('Ok(Self::__pui_mount(props, scope, app))');
      }
    );
    m.block(
      `fn __pui_mount(props: ${N}Props, scope: &ContextScope, app: &mut g::App) -> g::Entity<Self> {`,
      () => {
        m.line('use g::AppContext as _;');
        m.block(
          'app.new(|cx| {',
          () => {
            [...binds, ...inits, ...provNew].forEach((s) => m.line(s));
            if (obsRel) m.line('Self::__pui_observe_release(cx);');
            m.line(`let mut owner = Self { props, appearance: None, ${initF.join(', ')} };`);
            if (sites.length > 0) m.line('owner.__pui_children(cx);');
            if (body.created.length > 0) {
              m.line('let weak = cx.weak_entity();');
              m.line(
                `cx.defer(move |a| if let Some(o) = weak.upgrade() { o.update(a, |o, cx| { ${body.created.map((id) => hostAct(id, 'o')).join(' ')} }); });`
              );
            }
            m.line('owner');
          },
          '})'
        );
      }
    );
    m.block(
      `pub fn set_appearance(&mut self, style: impl Fn(&${N}Projection, &mut Sty) + 'static, cx: &mut Cx<Self>) {`,
      () => {
        m.line(`if ${inactive} { p::release_after_update(cx, style); return; }`);
        if (!obsRel) m.line('if self.appearance.is_none() { Self::__pui_observe_release(cx); }');
        m.line('p::replace_opt(cx, &mut self.appearance, Some(Box::new(style)));');
        m.line('cx.notify();');
      }
    );
    m.line(`pub fn child_scope(&self) -> ContextScope { ContextScope { ${scFields.join(', ')} } }`);
    m.block(
      'pub fn rebind(&mut self, scope: &ContextScope, cx: &mut Cx<Self>) -> Result<(), MissingContext> {',
      () => {
        emitPreflight(m);
        const step = needsQueue
          ? `self.__pui_submit(${N}Command::Sync(Some(scope.clone()), None), cx);`
          : 'self.__pui_sync(Some(scope), None, cx);';
        m.line(`if !(${inactive}) { ${step} }`);
        m.line('Ok(())');
      }
    );
    m.block(
      `fn __pui_sync(&mut self, sc: Option<&ContextScope>, pr: Option<${N}Props>, cx: &mut Cx<Self>) {`,
      () => {
        m.line(`if ${inactive} { return; }`);
        m.line(
          `let moved = if let Some(scope) = sc { if self.scope.same(scope) { false } else { ${rebinds.join(' ')} self.scope.withdraw(cx); self.scope = scope.clone(); true } } else { false };`
        );
        m.line(
          `let changed = if let Some(props) = pr { let c = ${chg}; self.props = props; moved || c } else { sc.is_none() || moved };`
        );
        m.block('if changed {', () => {
          if (needsQueue) m.line('p::begin_delivery(cx);');
          acceptControlledInputs(m);
          const observerChanges = observers.prepare(inputPublications, m);
          observerChanges.schedule();
          m.line('self.__pui_refresh(moved, cx); cx.notify();');
          if (needsQueue) m.line('self.publication.mark(cx, true, Self::__pui_resume);');
        });
      }
    );
    m.block('fn __pui_refresh(&mut self, moved: bool, cx: &mut Cx<Self>) {', () => {
      m.line('if self.retired { return; }');
      provPub.forEach((s) => m.line(s));
      if (sites.length > 0) {
        const condition = [hasUnmounted ? '!self.ending' : '', !reactCh ? 'moved' : '']
          .filter(Boolean)
          .join(' && ');
        m.line(
          condition ? `if ${condition} { self.__pui_children(cx); }` : 'self.__pui_children(cx);'
        );
      }
    });
    if (sites.length > 0) {
      m.block('fn __pui_children(&mut self, cx: &mut Cx<Self>) {', () => {
        m.line('if self.retired { return; }');
        const byT = new Map<number, number[]>();
        sites.forEach((s, si) => {
          m.line(`let key_${si} = Str::from(${pureOn(s.key, 'self')});`);
          const ci = bodyIdx.get(s.component)!;
          (byT.get(ci) ?? byT.set(ci, []).get(ci)!).push(si);
        });
        if (sites.length > 1) {
          const entries = sites
            .map(
              (s, si) => `(&key_${si}, ${rStr(s.source.file)}, ${s.source.start}, ${s.source.end})`
            )
            .join(', ');
          m.line(`let keys = [${entries}];`);
          m.line(
            'for (i, &(k, file, start, end)) in keys.iter().enumerate() { if keys[..i].iter().any(|e| e.0 == k) { cx.emit(ChildKeyConflict { key: k.clone(), file, start, end }); return; } }'
          );
        }
        m.line('let scope = self.child_scope();');
        for (const [ci, is] of byT)
          m.line(`let mut prev_${ci} = [${is.map((si) => `self.child_${si}.take()`).join(', ')}];`);
        sites.forEach((s, si) => {
          const ci = bodyIdx.get(s.component)!;
          const cb = bodies[ci]!;
          const cn = bodyNames[ci]!;
          const pIn = cb.props
            .map((cp) => {
              const id = publicIdent(cp.name, cp.id, cp.source);
              const sup = s.props.find((sp) => sp.name === cp.name);
              if (!sup)
                return `${id}: ${cp.default ? schemaDefault(cp.default, cp.source) : 'None'}`;
              const ex = pureOn(sup.fn, 'self');
              return `${id}: ${lookupDataType(ir.types, cp.type)?.kind === 'presence' ? `Some(${ex})` : ex}`;
            })
            .join(', ');
          m.block('{', () => {
            m.line(`let props = ${cn}Props { ${pIn} };`);
            m.line(
              `let ret = prev_${ci}.iter_mut().find(|e| e.as_ref().is_some_and(|(k, _)| *k == key_${si})).and_then(Option::take);`
            );
            m.line(
              `let ch = if let Some((_, c)) = ret { c.update(cx, |v, c| v.__pui_link(props, &scope, c)); c } else { ${cn}::__pui_mount(props, &scope, cx) };`
            );
            m.line(`self.child_${si} = Some((key_${si}, ch));`);
          });
        });
        for (const [ci] of byT)
          m.line(
            `for (_, ch) in prev_${ci}.into_iter().flatten() { ch.update(cx, |o, c| o.__pui_retire(c)); }`
          );
      });
    }
    m.block(
      `fn __pui_link(&mut self, props: ${N}Props, scope: &ContextScope, cx: &mut Cx<Self>) {`,
      () => {
        if (hasFixed)
          m.line(
            `if let Err(e) = (|| -> Result<(), ${N}InputError> { ${chkIn} Ok(()) })() { cx.emit(e); return; }`
          );
        m.line(
          needsQueue
            ? `self.__pui_submit(${N}Command::Sync(Some(scope.clone()), Some(props)), cx);`
            : 'self.__pui_sync(Some(scope), Some(props), cx);'
        );
      }
    );
  } else {
    const rp = bodyStyled[idx] ? ", resolve_token: impl Fn(&str, &mut Sty) + 'static" : '';
    const cpP = hasFocus ? ', cx: &mut Cx<Self>' : '';
    m.block(`pub fn new(props: ${N}Props${rp}${cpP}) -> Self {`, () => {
      inits.forEach((s) => m.line(s));
      m.line(`Self { props, appearance: None${initF.length ? `, ${initF.join(', ')}` : ''} }`);
    });
    m.line(
      `pub fn with_appearance(mut self, s: impl Fn(&${N}Projection, &mut Sty) + 'static) -> Self { self.appearance = Some(Box::new(s)); self }`
    );
  }

  w.line(`pub struct ${N} { ${sFields.join(', ')} }`);
  const projInits = body.projections
    .map((p, i) => `${projIds[i]}: ${pureOn(p.fn, 'self')}`)
    .join(', ');
  m.line(`pub fn projection(&self) -> ${N}Projection { ${N}Projection { ${projInits} } }`);

  // --- set_props, Actions facade, and optional PublicationQueue ---

  if (!needsQueue) {
    const hasA = entries.size > 0;
    const ret = hasFixed
      ? ` -> Result<ActionOutcome, ${N}InputError>`
      : hasA
        ? ' -> ActionOutcome'
        : '';
    const wrap = (v: string) => (hasFixed ? `Ok(${v})` : hasA ? v : '');
    m.block(`pub fn set_props(&mut self, props: ${N}Props, cx: &mut Cx<Self>)${ret} {`, () => {
      if (scoped) m.line(`if ${inactive} { return ${wrap('Disposed')}; }`);
      if (chkIn) m.line(chkIn);
      if (scoped) m.line('self.__pui_sync(None, Some(props), cx);');
      else {
        m.line(`let changed = ${chg}; self.props = props;`);
        m.block('if changed {', () => {
          acceptControlledInputs(m);
          m.line('cx.notify();');
        });
      }
      if (ret) m.line(wrap('Committed'));
    });
  } else {
    const cmd = scoped ? `${N}Command::Sync(None, Some(props))` : `${N}Command::Props(props)`;
    const ret = hasFixed ? `Result<ActionOutcome, ${N}InputError>` : 'ActionOutcome';
    const expr = hasFixed ? `Ok(self.__pui_submit(${cmd}, cx))` : `self.__pui_submit(${cmd}, cx)`;
    m.line(
      `pub fn set_props(&mut self, props: ${N}Props, cx: &mut Cx<Self>) -> ${ret} { ${chkIn} ${expr} }`
    );
  }

  const ents = [...entries];
  const unitEntries = ents.filter((id) => beh(id).binding.type === 'unit');
  const valueEntries = ents.filter((id) => beh(id).binding.type !== 'unit');
  if (body.actions.length > 0) {
    w.line(`pub struct ${N}Actions<'a, 'app> { owner: &'a mut ${N}, cx: &'a mut Cx<'app, ${N}> }`);
    w.block(`impl ${N}Actions<'_, '_> {`, () => {
      body.actions.forEach((a, i) => {
        const fn = beh(a.fn);
        const fm = formalNames(fn.params);
        const ps = fn.params.map((p, j) => `${fm[j]}: ${ty(p.type)}`).join(', ');
        if (fn.binding.type === 'unit') {
          w.line(
            `pub fn ${actIds[i]}(&mut self${ps ? `, ${ps}` : ''}) -> ActionOutcome { ${dispatch(a.fn, 'self.owner', 'self.cx', fm)} }`
          );
        } else {
          const index = behIdx.get(a.fn)!;
          const args = fm.length ? `, ${fm.join(', ')}` : '';
          w.block(
            `pub fn ${actIds[i]}(&mut self${ps ? `, ${ps}` : ''}) -> p::ValueOutcome<${ty(fn.binding.type)}> {`,
            () => {
              if (scoped)
                w.line(
                  `if ${inactive.replaceAll('self.', 'self.owner.')} { return p::ValueOutcome::Disposed; }`
                );
              const idle = needsQueue ? '!self.owner.publication.publishing && ' : '';
              w.line(
                `if ${idle}!p::is_delivering(self.cx) { return self.owner.__pui_value_${index}(self.cx${args}).into(); }`
              );
              w.line(
                `p::queue_value(${needsQueue ? '!self.owner.publication.publishing' : 'true'}, self.owner, self.cx, move |owner, cx, reply| owner.__pui_submit_value_${index}(cx${args}, reply))`
              );
            }
          );
        }
      });
    });
    m.line(
      `pub fn actions<'a, 'app>(&'a mut self, cx: &'a mut Cx<'app, Self>) -> ${N}Actions<'a, 'app> { ${N}Actions { owner: self, cx } }`
    );
  }

  if (!needsQueue) {
    for (const id of unitEntries) {
      const i = behIdx.get(id)!;
      const ps = beh(id)
        .params.map((p, j) => `arg_${j}: ${ty(p.type)}`)
        .join(', ');
      m.block(
        `fn __pui_action_${i}(&mut self, cx: &mut Cx<Self>${ps ? `, ${ps}` : ''}) -> ActionOutcome {`,
        () => {
          if (scoped) m.line(`if ${inactive} { return Disposed; }`);
          emitActionBody(id, m);
        }
      );
    }
  } else {
    const vars = [
      scoped ? `Sync(Option<ContextScope>, Option<${N}Props>)` : `Props(${N}Props)`,
      ...(scoped ? ctxKeys.map((k) => `Provider${k}(Prov<__PuiContextKey${k}>)`) : []),
      ...unitEntries.map(
        (id) =>
          `Action${behIdx.get(id)!}(${beh(id)
            .params.map((p) => ty(p.type))
            .join(', ')})`
      ),
      ...valueEntries.map(
        (id) =>
          `Value${behIdx.get(id)!}(${[...beh(id).params.map((p) => ty(p.type)), `p::ValueReply<${ty(beh(id).binding.type)}>`].join(', ')})`
      ),
      ...[...new Set(body.unmounted ?? [])].map((id) => `Unmounted${behIdx.get(id)!}`),
    ];
    w.line(`enum ${N}Command { ${vars.join(', ')} }`);
    m.block(
      `fn __pui_submit(&mut self, cmd: ${N}Command, cx: &mut Cx<Self>) -> ActionOutcome {`,
      () => {
        if (scoped) m.line(`if ${inactive} { return Disposed; }`);
        m.line(
          'if self.publication.publishing { self.publication.q.push_back(cmd); return Queued; }'
        );
        m.line('self.__pui_run(cmd, cx)');
      }
    );
    m.block('fn __pui_resume(&mut self, cx: &mut Cx<Self>) {', () => {
      if (scoped) m.line('if self.retired { return; }');
      m.line('self.publication.publishing = false;');
      m.block('while !self.publication.publishing {', () => {
        m.line('let Some(cmd) = self.publication.q.pop_front() else { break; };');
        m.line(
          anyFails
            ? 'if let ActionOutcome::Failed(f) = self.__pui_run(cmd, cx) { cx.emit(f); self.publication.mark(cx, false, Self::__pui_resume); }'
            : 'self.__pui_run(cmd, cx);'
        );
      });
      if (hasUnmounted)
        m.line(
          'if !self.publication.publishing && self.publication.q.is_empty() { self.__pui_finish_cleanup(cx); }'
        );
    });
    m.block(
      `fn __pui_run(&mut self, cmd: ${N}Command, cx: &mut Cx<Self>) -> ActionOutcome {`,
      () => {
        m.block('match cmd {', () => {
          if (scoped)
            m.line(`${N}Command::Sync(s, p) => { self.__pui_sync(s.as_ref(), p, cx); Committed }`);
          else
            m.block(`${N}Command::Props(props) => {`, () => {
              m.line(`let changed = ${chg}; self.props = props;`);
              m.block('if changed {', () => {
                m.line('p::begin_delivery(cx);');
                acceptControlledInputs(m);
                const observerChanges = observers.prepare(inputPublications, m);
                observerChanges.schedule();
                m.line('cx.notify();');
                m.line('self.publication.mark(cx, true, Self::__pui_resume);');
              });
              m.line('Committed');
            });
          if (scoped) {
            for (const k of ctxKeys) {
              m.line(
                `${N}Command::Provider${k}(pv) => { if self.context_${k}.provider() == Some(&pv) { self.__pui_sync(None, None, cx); } Committed }`
              );
            }
          }
          for (const id of unitEntries) {
            const i = behIdx.get(id)!;
            const args = beh(id)
              .params.map((_, j) => `arg_${j}`)
              .join(', ');
            const cleanup = body.unmounted?.includes(id) ? ` | ${N}Command::Unmounted${i}` : '';
            m.block(`${N}Command::Action${i}(${args})${cleanup} => {`, () => emitActionBody(id, m));
          }
          for (const id of valueEntries) {
            const i = behIdx.get(id)!;
            const args = beh(id).params.map((_, j) => `arg_${j}`);
            m.line(
              `${N}Command::Value${i}(${[...args, 'reply'].join(', ')}) => { let result = self.__pui_value_${i}(cx${args.length ? `, ${args.join(', ')}` : ''}); reply.complete(result); Committed }`
            );
          }
        });
      }
    );
  }

  for (const id of valueEntries) {
    const fn = beh(id),
      i = behIdx.get(id)!,
      result = `p::ValueCompletion<${ty(fn.binding.type)}>`;
    const params = fn.params.map((p, j) => `arg_${j}: ${ty(p.type)}`);
    const args = fn.params.map((_, j) => `arg_${j}`);
    m.block(
      `fn __pui_value_${i}(&mut self, cx: &mut Cx<Self>${params.length ? `, ${params.join(', ')}` : ''}) -> ${result} {`,
      () => {
        if (scoped) m.line(`if ${inactive} { return p::ValueCompletion::Disposed; }`);
        emitActionBody(id, m, 'value');
      }
    );
    m.block(
      `fn __pui_submit_value_${i}(&mut self, cx: &mut Cx<Self>${params.length ? `, ${params.join(', ')}` : ''}, reply: p::ValueReply<${ty(fn.binding.type)}>) {`,
      () => {
        if (scoped)
          m.line(`if ${inactive} { reply.complete(p::ValueCompletion::Disposed); return; }`);
        if (needsQueue)
          m.line(
            `if self.publication.publishing { self.publication.q.push_back(${N}Command::Value${i}(${[...args, 'reply'].join(', ')})); return; }`
          );
        m.line(
          `let result = self.__pui_value_${i}(cx${args.length ? `, ${args.join(', ')}` : ''}); reply.complete(result);`
        );
      }
    );
  }

  // --- Pure helpers and task CPS segments ---

  body.behaviors.forEach((fn, i) => {
    if (!an.reachedBehaviors.has(fn.binding.id) || (fn.phase !== 'pure' && fn.phase !== 'init'))
      return;
    const sig = [
      ...fn.params.map((p, j) => `arg_${j}: ${inT(p.type)}`),
      ...reads(fn.binding.id).map((p) => `${p[0]}${p[1]}: ${inT(p[3])}`),
    ];
    m.block(`fn __pui_fn_${i}(${sig.join(', ')}) -> ${ty(fn.binding.type)} {`, () => {
      const locals = new Map<string, Local>(
        fn.params.map((p, j) => [p.id, [`arg_${j}`, p.type, cp(p.type)]])
      );
      const read = (id: string): ExprVal => {
        const p = places.get(id)!;
        return [`${p[0]}${p[1]}`, p[3], cp(p[3])];
      };
      emitStmts(fn.body, m, {
        mode: 'pure',
        facts: facts(fn.binding.id),
        locals,
        narrowed: new Map(),
        read,
        staged: new Set(),
        seq: { n: 0 },
      });
    });
  });

  taskSegs.forEach((s) => m.raw(s));
  w.block(`impl ${N} {`, () => w.raw(m.toString().trimEnd()));

  // --- GPUI Render impl (Waves 1-3 native capabilities) ---

  const texts: string[] = [];
  let nSeq = 0;
  let cSeq = 0;
  const cap = <K extends CapabilityKind>(k: K) => capabilityOf(body.capabilities, k);
  const cin = (c: CapabilityUse | undefined, k: string) => c?.inputs.find((i) => i.name === k)?.fn;

  const emitNode = (node: ViewNode, inBtn: boolean, labels: string[]): string => {
    const i = nSeq++;
    const elId = i === 0 ? body.name : `${body.name}/${i}`;
    if (node.kind === 'child') return `self.child_${cSeq++}.as_ref().map(|(_, c)| c.clone())`;
    if (node.kind === 'text') {
      const tv = `text_${i}`;
      texts.push(`let ${tv} = Str::from(${pureOn(node.value, 'self')});`);
      if (inBtn) {
        labels.push(tv);
        return tv;
      }
      return `g::Text::new((${rStr(elId)}, cx.entity_id()).into(), ${tv})`;
    }
    const el = node as HtmlView;
    const isRoot = i === 0;
    const connections = isRoot ? (body.connections ?? []) : [];
    const press = connections.filter((c) => c.event === 'press.commit');
    const bnd = isRoot ? cap('boundary') : undefined;
    const acc = isRoot ? cap('accessible') : undefined;
    const pos = isRoot ? cap('positioning') : undefined;
    const ov = isRoot ? cap('overlay') : undefined;
    const disFn = el.disabled ?? cin(acc, 'disabled');
    const isBtn = el.tag === 'button' || !!el.activate || !!disFn || press.length > 0;
    const l0 = labels.length;

    const chL = el.children.map(
      (c) =>
        `node = node.${c.kind === 'child' ? 'children' : 'child'}(${emitNode(c, isBtn || inBtn, labels)});`
    );
    let base = el.tag === 'span' || el.tag === 'i' ? 'g::div().flex().flex_row()' : 'g::div()';
    if (isBtn || el.tag === 'section' || (isRoot && (connections.length > 0 || bnd || hasFocus))) {
      base += `.id((${rStr(elId)}, cx.entity_id()))`;
      if (isBtn) base += '.role(g::Role::Button)';
      else if (el.tag === 'section') base += '.role(g::Role::Section)';
    }

    const lines = [`let mut node = ${base};`];
    const accName = cin(acc, 'name');
    if (accName) {
      lines.push(`node = node.aria_label(Str::from(${pureOn(accName, 'self')}));`);
    } else if (isBtn) {
      const sl = labels.slice(l0);
      if (sl.length === 1) lines.push(`node = node.aria_label(${sl[0]}.clone());`);
      else if (sl.length > 1)
        lines.push(
          `node = node.aria_label([${sl.map((s) => `${s}.as_str()`).join(', ')}].concat());`
        );
    }
    if (!inBtn) labels.length = l0;

    const tok = (ex: string) =>
      scoped
        ? `if let Some(r) = &self.scope.resolve_token { for t in (${ex}).iter() { r(t.as_str(), node.style()); } }`
        : `for t in (${ex}).iter() { (self.resolve_token)(t.as_str(), node.style()); }`;
    if (el.style) lines.push(tok(pureOn(el.style, 'self')));
    if (isRoot) {
      for (const r of body.capabilities) {
        const wFn = cin(r, 'when');
        const sFn = cin(r, 'style');
        if (r.kind === 'style-rule' && wFn && sFn)
          lines.push(`if ${pureOn(wFn, 'self')} { ${tok(pureOn(sFn, 'self'))} }`);
      }
    }
    if (pos) {
      lines.push('node = node.absolute();');
      if (cin(pos, 'x'))
        lines.push(`node = node.left(g::px((${pureOn(cin(pos, 'x')!, 'self')}) as f32));`);
      if (cin(pos, 'y'))
        lines.push(`node = node.top(g::px((${pureOn(cin(pos, 'y')!, 'self')}) as f32));`);
    }
    if (isRoot && hasFocus) lines.push('node = node.track_focus(&self.focus_handle);');
    if (isRoot)
      lines.push('if let Some(a) = &self.appearance { a(&self.projection(), node.style()); }');
    if (el.tabIndex)
      lines.push(`node = node.tab_index((${pureOn(el.tabIndex, 'self')}) as isize);`);

    const inp: string[] = [];
    if (isBtn && !el.tabIndex) inp.push('node = node.tab_index(0);');
    const inputs = gpuiInputHandlers({
      connections,
      activate: el.activate,
      unavailable: [
        scoped ? 'view.retired' : '',
        hasUnmounted ? 'view.ending' : '',
        disFn ? pureOn(disFn, 'view') : '',
      ]
        .filter(Boolean)
        .join(' || '),
      pure: (id, args) => pureOn(id, 'view', beh(id).params.length ? args : []),
      action: (id, args) => hostAct(id, 'view', beh(id).params.length ? args : []),
      pointerPayload: (connection, buttons) => {
        const index = dataIdx(connection.payload!)!;
        const record = ir.types[index] as Extract<DataType, { kind: 'record' }>;
        return `${dataNames[index]} { ${record.fields.map((field, j) => `${recMembers[index]![j]}: String::from(${field.name === 'pointerButtons' ? buttons : connection.event === 'pointer.enter' || connection.event === 'pointer.leave' ? '"unknown"' : '"mouse"'})`).join(', ')} }`;
      },
      boundary: bnd?.callback
        ? { callback: bnd.callback, when: cin(bnd, 'closeOnEscape') }
        : undefined,
    });
    inp.push(...inputs.lines);
    if (disFn) {
      lines.push(`let disabled = ${pureOn(disFn, 'self')};`);
      if (inp.length > 0) lines.push(`if !disabled { ${inp.join(' ')} }`);
    } else {
      lines.push(...inp);
    }
    lines.push(...chL);
    if (cin(ov, 'open'))
      lines.push(`if !(${pureOn(cin(ov, 'open')!, 'self')}) { node = node.invisible(); }`);
    const available = disFn ? 'p::button_availability(node, disabled)' : 'node';
    let fin = inputs.boundary
      ? `p::input_boundary::pointer_boundary(${available}, ${inputs.boundary})`
      : available;
    if (inputs.global) fin = `p::input_boundary::global_pointer_input(${fin}, ${inputs.global})`;
    const port = cin(ov, 'portal');
    lines.push(
      port
        ? `if ${pureOn(port, 'self')} { g::deferred(${fin}).into_any_element() } else { ${fin}.into_any_element() }`
        : fin
    );
    return `{\n${lines.map((l) => `      ${l}`).join('\n')}\n    }`;
  };

  const rootEx = emitNode(body.view, false, []);
  w.block(`impl g::Render for ${N} {`, () => {
    w.block(
      'fn render(&mut self, _w: &mut g::Window, cx: &mut Cx<Self>) -> impl g::IntoElement {',
      () => {
        w.line(
          'use g::{ParentElement as _, Styled as _, InteractiveElement as _, StatefulInteractiveElement as _, IntoElement as _};'
        );
        texts.forEach((t) => w.line(t));
        if (hasUnmounted) {
          w.raw(`    let node = ${rootEx};`);
          w.line(
            `if ${inactive} { node.into_any_element() } else { p::view_epoch::view_epoch(node, self.view_epoch.clone(), cx.entity(), Self::__pui_unmounted).into_any_element() }`
          );
        } else w.raw(`    ${rootEx}`);
      }
    );
  });
}

// ---------------------------------------------------------------------------
// Module entry point
// ---------------------------------------------------------------------------

export function emitGpuiModule(unit: LoweredUnit, extPaths: ReadonlyMap<string, string>): string {
  const link = buildLink(unit, extPaths);
  const inner = new CodeWriter();
  inner.line('use ::gpui as g;');
  inner.line(
    'use ::proto_ui_gpui_support::{self as p, ActionOutcome::{self, *}, context as pc, owned_tasks as ot};'
  );
  inner.line(
    "type Sty = g::StyleRefinement; type Str = g::SharedString; type Cx<'a, T> = g::Context<'a, T>;"
  );
  inner.line(
    'type Res = ::std::rc::Rc<dyn Fn(&str, &mut Sty)>; type Prov<K> = g::Entity<pc::Provider<K>>;'
  );
  emitDataAndScope(link, inner);
  link.bodies.forEach((_, i) => emitBody(link, i, inner));

  let modName = '__pui_generated';
  while (link.bodyNames.includes(modName)) modName += '_';
  const out = new CodeWriter();
  out.line(
    '#[allow(non_snake_case, non_camel_case_types, non_upper_case_globals, unused_variables, unused_mut, unused_imports, unused_parens, dead_code, unreachable_code, unreachable_patterns)]'
  );
  out.block(`mod ${modName} {`, () => out.raw(inner.toString().trimEnd()));
  out.line(`pub use self::${modName}::*;`);
  link.ir.keys.forEach((k, i) => {
    if (!k.exportName) return;
    const exp = publicIdent(k.exportName, k.binding.id, k.binding.source);
    out.line(
      `#[allow(non_upper_case_globals)] pub const ${exp}: ${modName}::__PuiContextKey${i} = ${modName}::__PuiContextKey${i}::KEY;`
    );
  });
  return out.toString();
}
