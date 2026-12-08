/**
 * Direct TypeScript -> GPUI Rust emitter over Structured HIR v6 + CodeWriter.
 * Uses BehaviorFacts.lastUse for Rust move/clone selection and emits native
 * GPUI structs, Render impls, nominal ContextScope, owned async tasks, and
 * Waves 1-3 UI capability lowering.
 */
import {
  componentBodies,
  lookupDataType,
  viewNodes,
  walkStmts,
  type Binding,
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
const SUPPORTED_CAPS = new Set([
  'focus',
  'accessible',
  'trigger',
  'overlay',
  'positioning',
  'boundary',
  'focusScope',
  'style-rule',
]);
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

function rStr(value: string): string {
  return JSON.stringify(value)
    .replace(/\\b/g, '\\u{8}')
    .replace(/\\f/g, '\\u{c}')
    .replace(/\\u([0-9a-f]{4})/g, '\\u{$1}')
    .replace(/\x7f/g, '\\u{7f}');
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
const rustTy = (ir: ComponentIR, root: string, t: ValueType) =>
  SCALARS[t] ?? `${root}Data${dataIdx(t)!}`;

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

function litExpr(lit: LiteralValue): ExprVal {
  if (lit.kind === 'bool') return [String(lit.value), 'bool', true];
  if (lit.kind === 'number') return [`f64::from_bits(0x${lit.bits}_u64)`, 'number', true];
  if (lit.kind === 'text') return [rStr(lit.value), 'text', false];
  const items = lit.values.map((v) => `Str::new_static(${rStr(v)})`).join(', ');
  return [`{ static T: &[Str] = &[${items}]; g::ArcCow::Borrowed(T) }`, 'tokens', true];
}

function schemaDefault(lit: LiteralValue): string {
  const [code, type] = litExpr(lit);
  return type === 'text' ? `String::from(${code})` : code;
}

function diffExpr(ir: ComponentIR, type: ValueType, a: string, b: string): string {
  if (type === 'number') return `p::diff_f64(${a}, ${b})`;
  const di = dataIdx(type);
  return di !== undefined ? `__pui_changed_${di}(&(${a}), &(${b}))` : `(${a} != ${b})`;
}

function endsAlways(stmts: readonly Stmt[]): boolean {
  return stmts.some(
    (s) =>
      s.kind === 'return' ||
      s.kind === 'fail' ||
      (s.kind === 'if' && endsAlways(s.then) && endsAlways(s.else)) ||
      (s.kind === 'match' && s.cases.length > 0 && s.cases.every((c) => endsAlways(c.body)))
  );
}

function hasAwait(stmts: readonly Stmt[]): boolean {
  let found = false;
  walkStmts(stmts, (s) => {
    if (s.kind === 'await') found = true;
  });
  return found;
}

function freeRefs(stmts: readonly Stmt[], bound: Set<string>): Set<string> {
  const out = new Set<string>();
  const scanExpr = (e: Expr): void => {
    if (e.kind === 'ref') {
      if (!bound.has(e.id)) out.add(e.id);
    } else if (e.kind === 'bin') {
      scanExpr(e.left);
      scanExpr(e.right);
    } else if (e.kind === 'record') {
      e.fields.forEach((f) => scanExpr(f.value));
    } else if (e.kind === 'tagged') {
      scanExpr(e.payload);
    } else if (e.kind === 'list') {
      e.items.forEach(scanExpr);
    } else if (e.kind === 'cond') {
      scanExpr(e.test);
      scanExpr(e.then);
      scanExpr(e.else);
    } else if (e.kind === 'call' || e.kind === 'capOp') {
      e.args.forEach(scanExpr);
    } else if ('value' in e && e.kind !== 'lit') {
      scanExpr(e.value);
    }
  };
  walkStmts(stmts, (s) => {
    if (s.kind === 'let') bound.add(s.binding.id);
    else if (s.kind === 'await' && s.binding) bound.add(s.binding.id);
    else if (s.kind === 'match')
      s.cases.forEach((c) => {
        if (c.binding) bound.add(c.binding.id);
      });
  });
  walkStmts(stmts, (s) => {
    if (s.kind === 'let' || s.kind === 'set' || s.kind === 'emit' || s.kind === 'match')
      scanExpr(s.value);
    else if (s.kind === 'if') scanExpr(s.test);
    else if (s.kind === 'return' && s.value) scanExpr(s.value);
    else if (s.kind === 'call' || s.kind === 'await') s.args.forEach(scanExpr);
  });
  return out;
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
    for (const cap of body.capabilities) {
      if (!SUPPORTED_CAPS.has(cap.kind)) {
        throw new ComponentIRDiagnostic(
          'host-lowering',
          cap.source,
          `GPUI does not yet support native lowering for capability ${cap.kind}.`,
          [body.id]
        );
      }
    }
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
      bodies.some((b) => b.tasks.length > 0 || b.created.length > 0),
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
      w.line(`pub type ${nm} = Option<${rustTy(ir, root, dt.value)}>;`);
      const inner = diffExpr(ir, dt.value, '*a', '*b');
      changed = `match (l, r) { (Some(a), Some(b)) => ${inner}, (None, None) => false, _ => true }`;
    } else if (dt.kind === 'text-literal') {
      w.line(`#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)] pub struct ${nm} { _p: () }`);
      w.line(`impl ${nm} { pub const fn as_str(&self) -> &'static str { ${rStr(dt.value)} } }`);
    } else if (dt.kind === 'record') {
      const ms = recMembers[i]!;
      const fields = dt.fields
        .map((f, j) => `pub ${ms[j]}: ${rustTy(ir, root, f.type)}`)
        .join(', ');
      w.line(`#[derive(Clone, Debug, PartialEq)] pub struct ${nm} { ${fields} }`);
      changed =
        dt.fields.map((f, j) => diffExpr(ir, f.type, `l.${ms[j]}`, `r.${ms[j]}`)).join(' || ') ||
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
          const params = pl.fields.map((f, k) => `a${k}: ${rustTy(ir, root, f.type)}`).join(', ');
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
  for (const [alias, type] of aliases) w.line(`pub type ${alias} = ${rustTy(ir, root, type)};`);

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
      const ty = rustTy(ir, root, key.binding.type);
      const di = dataIdx(key.binding.type);
      const diff =
        di !== undefined ? `__pui_changed_${di}(a, b)` : diffExpr(ir, key.binding.type, '*a', '*b');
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
    const args = ext.params.map((p) => `${rustTy(ir, root, p.type)}, `).join('');
    const ret = rustTy(ir, root, ext.binding.type);
    w.line(
      `const __pui_ext_${idx}: fn(${args}&mut g::AsyncApp) -> ot::TaskOperation<${ret}> = ${link.extPaths.get(ext.name)!};`
    );
  }
}

// ---------------------------------------------------------------------------
// Per-component Rust code emission
// ---------------------------------------------------------------------------

type Place = [kind: 'p' | 'f' | 'c', index: number, id: string, type: ValueType];
type Local = [name: string, type: ValueType, owned: boolean];
interface EmitEnv {
  facts: BehaviorFacts;
  locals: Map<string, Local>;
  narrowed: Map<string, [tag: string, payloadVar?: string]>;
  read: (id: string) => ExprVal;
}
interface StmtCtx extends EmitEnv {
  mode: 'pure' | 'direct' | 'staged' | 'task';
  staged: ReadonlySet<string>;
  onRet?: (w: CodeWriter, val?: ExprVal) => void;
  onCommit?: (w: CodeWriter) => void;
  taskFn?: number;
  seq: { n: number };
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

  const hasFixed = body.props.some((p) => p.controlMode !== undefined);
  const hasFocus = body.capabilities.some((c) => c.kind === 'focus' || c.kind === 'focusScope');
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

  const entries = new Set([
    ...body.actions.map((a) => a.fn),
    ...body.created,
    ...(body.observers?.map((o) => o.fn) ?? []),
    ...(body.connections?.map((c) => c.fn) ?? []),
    ...body.capabilities.flatMap((c) => (c.callback ? [c.callback] : [])),
    ...viewActs[idx]!,
  ]);
  const anyFails = [...entries].some((id) => facts(id).mayFail);
  const needsQueue =
    an.emittedSignals.size > 0 ||
    (scoped &&
      entries.size > 0 &&
      (body.provides.length > 0 || sites.length > 0 || body.tasks.length > 0));
  const hasEffEnum = body.tasks.length > 0;
  const calledActs = new Set<string>();
  for (const fn of body.behaviors) {
    if (!an.reachedBehaviors.has(fn.binding.id) || (fn.phase !== 'action' && fn.phase !== 'task'))
      continue;
    walkStmts(fn.body, (s) => {
      if (
        s.kind === 'call' &&
        (!s.effect || s.effect === 'invoke') &&
        beh(s.fn).phase === 'action'
      ) {
        calledActs.add(s.fn);
      }
    });
  }

  const ty = (t: ValueType) => rustTy(ir, root, t);
  const cp = (t: ValueType) => isCopy(ir, t);
  const inT = (t: ValueType) => (t === 'text' ? '&str' : cp(t) ? ty(t) : `&${ty(t)}`);
  const hasEff = (f: BehaviorFacts) => f.emits.size + f.starts.size + f.cancels.size > 0;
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
  const bor = ([c, t, o]: ExprVal) =>
    cp(t) || !o ? c : t === 'text' ? `(${c}).as_str()` : `&(${c})`;
  const str = ([c, , o]: ExprVal) => (o ? `(${c}).as_str()` : c);
  const pureOn = (id: string, recv: string) =>
    `Self::__pui_fn_${behIdx.get(id)!}(${reads(id)
      .map((p) => asIn(p, placeRef(p, recv)))
      .join(', ')})`;
  const fieldVal = (sel: string, t: ValueType, ownedBase = false): ExprVal =>
    cp(t) || ownedBase ? [sel, t, true] : [t === 'text' ? `${sel}.as_str()` : `&${sel}`, t, false];
  const makeRead =
    (staged: ReadonlySet<string>) =>
    (id: string): ExprVal => {
      const p = places.get(id)!;
      const ref = staged.has(id) ? `pending_${p[1]}.read()` : placeRef(p, 'self');
      return [asIn(p, ref), p[3], cp(p[3])];
    };
  const needsStage = (id: string) => {
    const f = facts(id);
    return (
      (f.mayFail && (f.writes.size > 0 || f.hasEffects)) ||
      an.orderingDiagnostics.some((d) => d.behaviorId === id) ||
      [...f.calls].some((c) => calledActs.has(c))
    );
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
        return litExpr(e.value);
      case 'ref': {
        const [n, t, o] = env.locals.get(e.id)!;
        if (cp(t) || (wantOwned && o && env.facts.lastUse.has(e))) return [n, t, true];
        return [o ? (t === 'text' ? `${n}.as_str()` : `&${n}`) : n, t, false];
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
      case 'literalText':
        return [`<${ty(e.type)} as Default>::default()`, e.type, true];
      case 'widenText':
        return [`(${emitExpr(e.value, env)[0]}).as_str()`, 'text', false];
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
          return [`(${str(a[0]!)}).to_lowercase()`, 'text', true];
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

  const emitCommit = (bw: CodeWriter, wr: readonly Place[], eff: boolean, staged: boolean) => {
    const obs = wr.filter((p) => observed.has(p[2]));
    const bag = hasEffEnum ? 'effects' : 'signals';
    if (staged) {
      if (obs.length) bw.line('let mut changed = false;');
      wr.forEach((p) => {
        const chk = observed.has(p[2])
          ? `changed |= ${diffExpr(ir, p[3], `self.field_${p[1]}`, 'nx')}; `
          : '';
        bw.line(`if let Some(nx) = pending_${p[1]}.finish() { ${chk}self.field_${p[1]} = nx; }`);
      });
    } else if (obs.length) {
      const diffs = obs
        .map((p) => diffExpr(ir, p[3], `__prev_${p[1]}`, `self.field_${p[1]}`))
        .join(' || ');
      bw.line(`let changed = ${diffs};`);
    }
    const cond = [obs.length && 'changed', eff && `!${bag}.is_empty()`]
      .filter(Boolean)
      .join(' || ');
    if (!cond) return;
    bw.block(`if ${cond} {`, () => {
      if (needsQueue) bw.line('p::begin_delivery(cx);');
      if (obs.length)
        bw.line(`if changed { ${scoped ? 'self.__pui_refresh(false, cx); ' : ''}cx.notify(); }`);
      if (eff)
        bw.line(
          hasEffEnum
            ? 'for eff in effects { self.__pui_effect(eff, cx); }'
            : 'for signal in signals { cx.emit(signal); }'
        );
      if (needsQueue) bw.line('self.publication.mark(cx, true, Self::__pui_resume);');
    });
  };

  const emitStmts = (ss: readonly Stmt[], sw: CodeWriter, ctx: StmtCtx): void => {
    const locals = new Map(ctx.locals);
    const narrowed = new Map(ctx.narrowed);
    const bag = hasEffEnum ? 'effects' : 'signals';
    const env = (): EmitEnv => ({ facts: ctx.facts, locals, narrowed, read: ctx.read });

    for (let i = 0; i < ss.length; i++) {
      const s = ss[i]!;
      if (s.kind === 'let') {
        const n = `local_${++ctx.seq.n}`;
        sw.line(`let ${n}: ${ty(s.binding.type)} = ${own(emitExpr(s.value, env(), true))};`);
        locals.set(s.binding.id, [n, s.binding.type, true]);
      } else if (s.kind === 'set') {
        const p = places.get(s.target)!;
        const v = own(emitExpr(s.value, env(), true));
        sw.line(
          ctx.staged.has(s.target) ? `pending_${p[1]}.write(${v});` : `self.field_${p[1]} = ${v};`
        );
      } else if (s.kind === 'emit') {
        const si = body.signals.findIndex((x) => x.id === s.target);
        const sig = `${N}Signal::${sigIds[si]}(${own(emitExpr(s.value, env(), true))})`;
        sw.line(hasEffEnum ? `effects.push(${N}Effect::Signal(${sig}));` : `signals.push(${sig});`);
      } else if (s.kind === 'call') {
        if (s.effect === 'start') {
          const ti = body.tasks.findIndex((t) => t.fn === s.fn);
          const args = s.args.map((a) => own(emitExpr(a, env(), true))).join(', ');
          sw.line(`effects.push(${N}Effect::Start${ti}(${args}));`);
        } else if (s.effect === 'cancel') {
          sw.line(`effects.push(${N}Effect::Cancel${body.tasks.findIndex((t) => t.fn === s.fn)});`);
        } else if (s.effect === 'cap') {
          if (s.cap === 'focus' && s.op === 'focus') sw.line('/* focus requested */');
          else {
            throw new ComponentIRDiagnostic(
              'host-lowering',
              s.source,
              `GPUI does not support capability statement ${s.cap}.${s.op}.`,
              [body.id]
            );
          }
        } else {
          const ci = behIdx.get(s.fn)!;
          const cf = facts(s.fn);
          const args = [
            ...s.args.map((a) => bor(emitExpr(a, env()))),
            ...reads(s.fn, cf.writes).map((p) => bor(ctx.read(p[2]))),
            ...writes(s.fn).map((p) => `&mut pending_${p[1]}`),
            ...(hasEff(cf) ? [bag] : []),
          ].join(', ');
          sw.line(
            ctx.mode === 'staged' || ctx.mode === 'task'
              ? `Self::__pui_act_${ci}(${args})?;`
              : `if let Err(f) = Self::__pui_act_${ci}(${args}) { return ActionOutcome::Failed(f); }`
          );
        }
      } else if (s.kind === 'fail') {
        const fail = `p::SegmentFailure { reason: ${rStr(s.reason)}, file: ${rStr(s.source.file)}, start: ${s.source.start}, end: ${s.source.end} }`;
        sw.line(
          ctx.mode === 'staged' || ctx.mode === 'task'
            ? `return Err(${fail});`
            : `return ActionOutcome::Failed(${fail});`
        );
      } else if (s.kind === 'return') {
        const v = s.value ? emitExpr(s.value, env(), true) : undefined;
        if (ctx.onRet) ctx.onRet(sw, v);
        else if (ctx.mode === 'pure') sw.line(`return ${v ? own(v) : '()'};`);
        else if (ctx.mode === 'staged') sw.line('return Ok(());');
        else if (ctx.mode === 'task')
          sw.line(`return Ok(ot::TaskStep::complete(${v ? own(v) : '()'}));`);
        else sw.line('return Committed;');
      } else if (s.kind === 'if' || s.kind === 'match') {
        const tail = ss.slice(i + 1);
        const split =
          ctx.mode === 'task' &&
          (s.kind === 'if'
            ? hasAwait(s.then) || hasAwait(s.else)
            : s.cases.some((c) => hasAwait(c.body)));
        const sub = (branch: readonly Stmt[], al = locals, an = narrowed) =>
          emitStmts(split ? [...branch, ...tail] : branch, sw, {
            ...ctx,
            locals: al,
            narrowed: an,
          });

        if (s.kind === 'if') {
          const hasElse = (split ? [...s.else, ...tail] : s.else).length > 0;
          sw.block(
            `if ${emitExpr(s.test, env())[0]} {`,
            () => sub(s.then, locals, narrow(s.test, true, env()).narrowed),
            hasElse ? '} else {' : '}'
          );
          if (hasElse) {
            sw.indent(() => sub(s.else, locals, narrow(s.test, false, env()).narrowed));
            sw.line('}');
          }
        } else {
          const subj = emitExpr(s.value, env());
          const rid = s.value.kind === 'ref' ? s.value.id : undefined;
          if (s.mode === 'presence') {
            const dt = lookupDataType(ir.types, subj[1]) as Extract<DataType, { kind: 'presence' }>;
            const pr = s.cases.find((c) => c.tag === 'present');
            const om = s.cases.find((c) => c.tag === 'omitted');
            const bn = pr?.binding ? `local_${++ctx.seq.n}` : '_';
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
                sub(pr?.body ?? [], al, an);
              });
              sw.block('None => {', () => sub(om?.body ?? []));
            });
          } else {
            const di = dataIdx(subj[1])!;
            const dt = ir.types[di] as Extract<DataType, { kind: 'tagged' }>;
            const surviving: string[] = [];
            sw.block(`match ${bor(subj)} {`, () => {
              for (const arm of s.cases) {
                const ci = dt.cases.findIndex((c) => c.tag === arm.tag);
                const pv = `arm_${++ctx.seq.n}`;
                if (!endsAlways(arm.body)) surviving.push(arm.tag);
                sw.block(`${dataNames[di]}::Case${ci}(${pv}) => {`, () => {
                  const al = new Map(locals);
                  const an = new Map(narrowed);
                  if (arm.binding) al.set(arm.binding.id, [pv, dt.cases[ci]!.payload, false]);
                  if (rid) an.set(rid, [arm.tag, pv]);
                  sub(arm.body, al, an);
                });
              }
              if (s.cases.length < dt.cases.length) sw.line('_ => {}');
            });
            if (rid && surviving.length === 1) narrowed.set(rid, [surviving[0]!]);
          }
        }
        if (split) return;
      } else if (s.kind === 'await') {
        const ei = extIdx.get(s.extern)!;
        const ext = ir.externs[ei]!;
        const args = s.args.map((a, k) => {
          const n = `ext_arg_${++ctx.seq.n}_${k}`;
          sw.line(`let ${n} = ${own(emitExpr(a, env(), true))};`);
          return n;
        });
        const rest = ss.slice(i + 1);
        const caps: [id: string, varName: string, type: ValueType][] = [];
        for (const id of freeRefs(rest, new Set(s.binding ? [s.binding.id] : []))) {
          const loc = locals.get(id);
          if (!loc) continue;
          const cv = `cap_${++ctx.seq.n}`;
          sw.line(`let ${cv}: ${ty(loc[1])} = ${own(loc)};`);
          caps.push([id, cv, loc[1]]);
        }
        ctx.onCommit?.(sw);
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
        emitTaskSeg(ctx.taskFn!, sm, rest, caps, aw);
        return;
      }
    }
  };

  const emitTaskSeg = (
    fnIdx: number,
    name: string,
    ss: readonly Stmt[],
    caps: readonly [string, string, ValueType][],
    aw?: [string, string, ValueType]
  ) => {
    const fn = body.behaviors[fnIdx]!;
    const f = facts(fn.binding.id);
    const wr = writes(fn.binding.id);
    const staged = new Set(wr.map((p) => p[2]));
    const eff = hasEff(f);
    const mw = new CodeWriter();
    const ps = [
      ...caps.map((c, i) => `cap_${i}: ${ty(c[2])}`),
      ...(aw ? [`${aw[1]}: ${ty(aw[2])}`] : []),
    ];
    const retTy = `Result<ot::TaskStep<Self, ${ty(fn.binding.type)}, p::SegmentFailure>, p::SegmentFailure>`;
    mw.block(
      `fn ${name}(&mut self, cx: &mut Cx<Self>${ps.length ? `, ${ps.join(', ')}` : ''}) -> ${retTy} {`,
      () => {
        wr.forEach((p) =>
          mw.line(`let mut pending_${p[1]} = p::PendingWrite::new(&self.field_${p[1]});`)
        );
        if (eff) mw.line(`let mut ${hasEffEnum ? 'effects' : 'signals'} = Vec::new();`);
        const locals = new Map<string, Local>(caps.map((c, i) => [c[0], [`cap_${i}`, c[2], true]]));
        if (aw) locals.set(aw[0], [aw[1], aw[2], true]);
        const commit = (bw: CodeWriter) => emitCommit(bw, wr, eff, true);
        emitStmts(ss, mw, {
          mode: 'task',
          facts: f,
          locals,
          narrowed: new Map(),
          read: makeRead(staged),
          staged,
          onRet: (bw, v) => {
            commit(bw);
            bw.line(`return Ok(ot::TaskStep::complete(${v ? own(v) : '()'}));`);
          },
          onCommit: commit,
          taskFn: fnIdx,
          seq: { n: 0 },
        });
        if (!endsAlways(ss) && !hasAwait(ss)) {
          commit(mw);
          mw.line('Ok(ot::TaskStep::complete(()))');
        }
      }
    );
    taskSegs.push(mw.toString().trimEnd());
  };

  const emitActionBody = (fnId: string, aw: CodeWriter) => {
    const fn = beh(fnId);
    const f = facts(fnId);
    const wr = writes(fnId);
    const eff = hasEff(f);
    const locals = new Map<string, Local>(
      fn.params.map((p, i) => [p.id, [`arg_${i}`, p.type, true]])
    );
    if (needsStage(fnId)) {
      const staged = new Set(wr.map((p) => p[2]));
      wr.forEach((p) =>
        aw.line(`let mut pending_${p[1]} = p::PendingWrite::new(&self.field_${p[1]});`)
      );
      if (eff) aw.line(`let mut ${hasEffEnum ? 'effects' : 'signals'} = Vec::new();`);
      aw.block(
        'let __res: Result<(), p::SegmentFailure> = (|| {',
        () => {
          emitStmts(fn.body, aw, {
            mode: 'staged',
            facts: f,
            locals,
            narrowed: new Map(),
            read: makeRead(staged),
            staged,
            seq: { n: 0 },
          });
          if (!endsAlways(fn.body)) aw.line('Ok(())');
        },
        '})();'
      );
      aw.line('if let Err(failure) = __res { return ActionOutcome::Failed(failure); }');
      emitCommit(aw, wr, eff, true);
      aw.line('Committed');
    } else {
      wr.filter((p) => observed.has(p[2])).forEach((p) =>
        aw.line(`let __prev_${p[1]} = self.field_${p[1]}.clone();`)
      );
      if (eff) aw.line(`let mut ${hasEffEnum ? 'effects' : 'signals'} = Vec::new();`);
      const done = (bw: CodeWriter) => {
        emitCommit(bw, wr, eff, false);
        bw.line('return Committed;');
      };
      emitStmts(fn.body, aw, {
        mode: 'direct',
        facts: f,
        locals,
        narrowed: new Map(),
        read: makeRead(new Set()),
        staged: new Set(),
        onRet: done,
        seq: { n: 0 },
      });
      if (!endsAlways(fn.body)) done(aw);
    }
  };

  const dispatch = (fnId: string, owner: string, cx: string, args: readonly string[]) => {
    const i = behIdx.get(fnId)!;
    const guard =
      [
        ...(scoped ? [`!${owner}.retired`] : []),
        ...(needsQueue ? [`!${owner}.publication.publishing`] : []),
      ].join(' && ') || 'true';
    const run = needsQueue
      ? `__pui_v.__pui_submit(${N}Command::Action${i}(${args.join(', ')}), __pui_c)`
      : `__pui_v.__pui_action_${i}(__pui_c${args.length ? `, ${args.join(', ')}` : ''})`;
    const report = facts(fnId).mayFail ? '|f, c| c.emit(f)' : '|_, _| {}';
    return `p::dispatch_action(${guard}, ${owner}, ${cx}, move |__pui_v, __pui_c| ${run}, ${report})`;
  };
  const hostAct = (fnId: string, owner: string) => {
    const call = dispatch(fnId, owner, 'cx', []);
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
    if (p.default) pInits.push(`${n}: ${schemaDefault(p.default)}`);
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
  if (needsQueue) {
    sFields.push(`publication: p::PublicationQueue<${N}Command>`);
    initF.push('publication: p::PublicationQueue::new()');
    retires.push('self.publication.retire(app);');
  }
  if (hasFocus) {
    sFields.push('focus_handle: g::FocusHandle');
    initF.push('focus_handle: cx.focus_handle()');
  }
  if (bodyStyled[idx] && !scoped) {
    sFields.push('resolve_token: Box<dyn Fn(&str, &mut Sty)>');
    initF.push('resolve_token: Box::new(resolve_token)');
  }

  if (body.tasks.length > 0) {
    const tGet: string[] = [];
    const eVar: string[] = [];
    const eArm: string[] = [];
    const usedT = new Set<string>();
    if (an.emittedSignals.size > 0) {
      eVar.push(`Signal(${N}Signal)`);
      eArm.push(`${N}Effect::Signal(s) => cx.emit(s)`);
    }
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
      const args = fn.params.map((_, ai) => `a${ai}`);
      const argPass = args.length ? `, ${args.join(', ')}` : '';
      eVar.push(`Start${ti}(${fn.params.map((p) => ty(p.type)).join(', ')})`, `Cancel${ti}`);
      eArm.push(
        `${N}Effect::Start${ti}(${args.join(', ')}) => self.owned_task_${ti}.defer(cx, move |o, c| o.__pui_task_${fi}_entry(c${argPass}))`,
        `${N}Effect::Cancel${ti} => self.owned_task_${ti}.defer_cancel(cx)`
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
    w.line(`enum ${N}Effect { ${eVar.join(', ')} }`);
    m.line(`pub fn tasks(&self) -> ${N}Tasks<'_> { ${N}Tasks { owner: self } }`);
    m.line(
      `fn __pui_effect(&mut self, eff: ${N}Effect, cx: &mut Cx<Self>) { match eff { ${eArm.join(', ')} } }`
    );
  }

  const chg =
    body.props
      .flatMap((p, i) =>
        observed.has(p.id)
          ? [diffExpr(ir, p.type, `self.props.${propIds[i]}`, `props.${propIds[i]}`)]
          : []
      )
      .join(' || ') || 'false';
  const chkIn = body.props
    .flatMap((p, i) =>
      p.controlMode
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

    const obsRel = sites.length > 0 || unitStyled || body.tasks.length > 0;
    const reactCh = sites.some((s) =>
      [s.key, ...s.props.map((p) => p.fn)].some((id) => facts(id).reads.size > 0)
    );
    m.line(
      'fn __pui_observe_release(cx: &Cx<Self>) { cx.on_release(|o: &mut Self, a| o.__pui_retire(a)).detach(); }'
    );
    m.block('fn __pui_retire(&mut self, app: &mut g::App) {', () => {
      m.line('if ::core::mem::replace(&mut self.retired, true) { return; }');
      retires.forEach((s) => m.line(s));
      m.line('self.scope.withdraw(app);');
      m.line('p::replace_opt(app, &mut self.appearance, None);');
    });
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
        m.line('if self.retired { p::release_after_update(cx, style); return; }');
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
        m.line(`if !self.retired { ${step} }`);
        m.line('Ok(())');
      }
    );
    m.block(
      `fn __pui_sync(&mut self, sc: Option<&ContextScope>, pr: Option<${N}Props>, cx: &mut Cx<Self>) {`,
      () => {
        m.line('if self.retired { return; }');
        m.line(
          `let moved = if let Some(scope) = sc { if self.scope.same(scope) { false } else { ${rebinds.join(' ')} self.scope.withdraw(cx); self.scope = scope.clone(); true } } else { false };`
        );
        m.line(
          `let changed = if let Some(props) = pr { let c = ${chg}; self.props = props; moved || c } else { sc.is_none() || moved };`
        );
        m.line(
          `if changed { self.__pui_refresh(moved, cx); cx.notify(); ${needsQueue ? 'self.publication.mark(cx, false, Self::__pui_resume);' : ''} }`
        );
      }
    );
    m.block('fn __pui_refresh(&mut self, moved: bool, cx: &mut Cx<Self>) {', () => {
      m.line('if self.retired { return; }');
      provPub.forEach((s) => m.line(s));
      if (sites.length > 0)
        m.line(reactCh ? 'self.__pui_children(cx);' : 'if moved { self.__pui_children(cx); }');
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
              if (!sup) return `${id}: ${cp.default ? schemaDefault(cp.default) : 'None'}`;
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
      if (scoped) m.line(`if self.retired { return ${wrap('Disposed')}; }`);
      if (chkIn) m.line(chkIn);
      m.line(
        scoped
          ? 'self.__pui_sync(None, Some(props), cx);'
          : `let c = ${chg}; self.props = props; if c { cx.notify(); }`
      );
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
  if (body.actions.length > 0) {
    w.line(`pub struct ${N}Actions<'a, 'app> { owner: &'a mut ${N}, cx: &'a mut Cx<'app, ${N}> }`);
    w.block(`impl ${N}Actions<'_, '_> {`, () => {
      body.actions.forEach((a, i) => {
        const fn = beh(a.fn);
        const fm = formalNames(fn.params);
        const ps = fn.params.map((p, j) => `${fm[j]}: ${ty(p.type)}`).join(', ');
        w.line(
          `pub fn ${actIds[i]}(&mut self${ps ? `, ${ps}` : ''}) -> ActionOutcome { ${dispatch(a.fn, 'self.owner', 'self.cx', fm)} }`
        );
      });
    });
    m.line(
      `pub fn actions<'a, 'app>(&'a mut self, cx: &'a mut Cx<'app, Self>) -> ${N}Actions<'a, 'app> { ${N}Actions { owner: self, cx } }`
    );
  }

  if (!needsQueue) {
    for (const id of ents) {
      const i = behIdx.get(id)!;
      const ps = beh(id)
        .params.map((p, j) => `arg_${j}: ${ty(p.type)}`)
        .join(', ');
      m.block(
        `fn __pui_action_${i}(&mut self, cx: &mut Cx<Self>${ps ? `, ${ps}` : ''}) -> ActionOutcome {`,
        () => {
          if (scoped) m.line('if self.retired { return Disposed; }');
          emitActionBody(id, m);
        }
      );
    }
  } else {
    const vars = [
      scoped ? `Sync(Option<ContextScope>, Option<${N}Props>)` : `Props(${N}Props)`,
      ...(scoped ? ctxKeys.map((k) => `Provider${k}(Prov<__PuiContextKey${k}>)`) : []),
      ...ents.map(
        (id) =>
          `Action${behIdx.get(id)!}(${beh(id)
            .params.map((p) => ty(p.type))
            .join(', ')})`
      ),
    ];
    w.line(`enum ${N}Command { ${vars.join(', ')} }`);
    m.block(
      `fn __pui_submit(&mut self, cmd: ${N}Command, cx: &mut Cx<Self>) -> ActionOutcome {`,
      () => {
        if (scoped) m.line('if self.retired { return Disposed; }');
        m.line(
          'if self.publication.publishing { self.publication.q.push_back(cmd); return Queued; }'
        );
        m.line('self.__pui_run(cmd, cx)');
      }
    );
    m.block('fn __pui_resume(&mut self, cx: &mut Cx<Self>) {', () => {
      m.line('self.publication.publishing = false;');
      m.block('while !self.publication.publishing {', () => {
        m.line('let Some(cmd) = self.publication.q.pop_front() else { break; };');
        m.line(
          anyFails
            ? 'if let ActionOutcome::Failed(f) = self.__pui_run(cmd, cx) { cx.emit(f); self.publication.mark(cx, false, Self::__pui_resume); }'
            : 'self.__pui_run(cmd, cx);'
        );
      });
    });
    m.block(
      `fn __pui_run(&mut self, cmd: ${N}Command, cx: &mut Cx<Self>) -> ActionOutcome {`,
      () => {
        m.block('match cmd {', () => {
          m.line(
            scoped
              ? `${N}Command::Sync(s, p) => { self.__pui_sync(s.as_ref(), p, cx); Committed }`
              : `${N}Command::Props(props) => { let c = ${chg}; self.props = props; if c { cx.notify(); self.publication.mark(cx, false, Self::__pui_resume); } Committed }`
          );
          if (scoped) {
            for (const k of ctxKeys) {
              m.line(
                `${N}Command::Provider${k}(pv) => { if self.context_${k}.provider() == Some(&pv) { self.__pui_sync(None, None, cx); } Committed }`
              );
            }
          }
          for (const id of ents) {
            const i = behIdx.get(id)!;
            const args = beh(id)
              .params.map((_, j) => `arg_${j}`)
              .join(', ');
            m.block(`${N}Command::Action${i}(${args}) => {`, () => emitActionBody(id, m));
          }
        });
      }
    );
  }

  // --- Pure helpers, non-inlined action helpers, and task CPS segments ---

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

  for (const id of calledActs) {
    const i = behIdx.get(id)!;
    const fn = body.behaviors[i]!;
    const f = facts(id);
    const wr = writes(id);
    const ws = new Set(wr.map((p) => p[2]));
    const sig = [
      ...fn.params.map((p, j) => `arg_${j}: ${inT(p.type)}`),
      ...reads(id, ws).map((p) => `${p[0]}${p[1]}: ${inT(p[3])}`),
      ...wr.map((p) => `pending_${p[1]}: &mut p::PendingWrite<'_, ${ty(p[3])}>`),
      ...(hasEff(f)
        ? [hasEffEnum ? `effects: &mut Vec<${N}Effect>` : `signals: &mut Vec<${N}Signal>`]
        : []),
    ];
    m.block(`fn __pui_act_${i}(${sig.join(', ')}) -> Result<(), p::SegmentFailure> {`, () => {
      const locals = new Map<string, Local>(
        fn.params.map((p, j) => [p.id, [`arg_${j}`, p.type, cp(p.type)]])
      );
      const read = (pid: string): ExprVal => {
        const p = places.get(pid)!;
        return [ws.has(pid) ? asIn(p, `pending_${p[1]}.read()`) : `${p[0]}${p[1]}`, p[3], cp(p[3])];
      };
      emitStmts(fn.body, m, {
        mode: 'staged',
        facts: f,
        locals,
        narrowed: new Map(),
        read,
        staged: ws,
        seq: { n: 0 },
      });
      if (!endsAlways(fn.body)) m.line('Ok(())');
    });
  }

  taskSegs.forEach((s) => m.raw(s));
  w.block(`impl ${N} {`, () => w.raw(m.toString().trimEnd()));

  // --- GPUI Render impl (Waves 1-3 native capabilities) ---

  const texts: string[] = [];
  let nSeq = 0;
  let cSeq = 0;
  const cap = (k: CapabilityUse['kind']) => body.capabilities.find((c) => c.kind === k);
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
    const press = isRoot ? (body.connections ?? []).filter((c) => c.event === 'press.commit') : [];
    const keys = isRoot ? (body.connections ?? []).filter((c) => c.event === 'key.down') : [];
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
    if (isBtn || el.tag === 'section' || (isRoot && (keys.length > 0 || bnd || hasFocus))) {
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
    for (const fnId of [...(el.activate ? [el.activate] : []), ...press.map((c) => c.fn)]) {
      const guard = disFn ? `if ${pureOn(disFn, 'view')} { return; } ` : '';
      inp.push(
        `node = node.on_click(cx.listener(|view, _: &g::ClickEvent, _, cx| { ${guard}${hostAct(fnId, 'view')} }));`
      );
    }
    if (keys.length > 0 || bnd?.callback) {
      const parts = keys.map((k) => hostAct(k.fn, 'view'));
      if (bnd?.callback) {
        const esc = cin(bnd, 'closeOnEscape');
        parts.push(
          `if ${esc ? `${pureOn(esc, 'view')} && ` : ''}ev.keystroke.key == "escape" { ${hostAct(bnd.callback, 'view')} }`
        );
      }
      inp.push(
        `node = node.on_key_down(cx.listener(|view, ev: &g::KeyDownEvent, _, cx| { ${parts.join(' ')} }));`
      );
    }
    if (disFn) {
      lines.push(`let disabled = ${pureOn(disFn, 'self')};`);
      if (inp.length > 0) lines.push(`if !disabled { ${inp.join(' ')} }`);
    } else {
      lines.push(...inp);
    }
    lines.push(...chL);
    if (cin(ov, 'open'))
      lines.push(`if !(${pureOn(cin(ov, 'open')!, 'self')}) { node = node.invisible(); }`);
    const fin = disFn ? 'p::button_availability(node, disabled)' : 'node';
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
        w.raw(`    ${rootEx}`);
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
