import {
  capabilityOf,
  componentBodies,
  lookupDataType,
  type ComponentIR,
  type SourceSpan,
  type ValueType,
  type ComponentBody,
} from '../ir.ts';
import type { LoweredUnit } from '../middle.ts';
import { reject } from '../targets/validate.ts';

const RAW_KW = new Set(
  'as break const continue else enum extern false fn for if impl in let loop match mod move mut pub ref return static struct trait true type unsafe use where while async await dyn abstract become box do final macro override priv try typeof unsized virtual yield gen'.split(
    ' '
  )
);
const NON_RAW_KW = new Set(['crate', 'self', 'Self', 'super', '_']);
const IDENT_RE = /^[\p{XID_Start}_][\p{XID_Continue}]*$/u;

/** Type-namespace identifiers already bound inside a generated GPUI module or required
 * unqualified from Rust's primitive types and 2021 prelude by generated declarations. */
const RESERVED_RUST_TYPE_NAMES: ReadonlySet<string> = new Set([
  // Generated module imports and type aliases (hosts/gpui.ts).
  'g',
  'p',
  'an',
  'pc',
  'ot',
  'Cx',
  'Str',
  'Sty',
  'Res',
  'Prov',
  'ActionOutcome',
  'Committed',
  'Queued',
  'Disposed',
  'Failed',
  'ContextScope',
  'ContextSlots',
  'MissingContext',
  'ChildKeyConflict',
  'ScopeKey',
  // Rust 2021 std prelude items referenced unqualified in generated declarations/bodies.
  'Box',
  'Clone',
  'Copy',
  'Debug',
  'Default',
  'Eq',
  'Err',
  'Fn',
  'FnMut',
  'FnOnce',
  'None',
  'Ok',
  'Option',
  'PartialEq',
  'Result',
  'Some',
  'String',
  'Vec',
  // Rust primitive types (shadowed by a same-named module item in type position).
  'bool',
  'char',
  'str',
  'f32',
  'f64',
  'i8',
  'i16',
  'i32',
  'i64',
  'i128',
  'isize',
  'u8',
  'u16',
  'u32',
  'u64',
  'u128',
  'usize',
]);

/** Methods derived onto `<Component>Projection` (`#[derive(Clone, Debug)]`) that an inherent
 * getter of the same name would shadow. */
const RESERVED_PROJECTION_METHODS: ReadonlySet<string> = new Set(['clone', 'clone_from', 'fmt']);

/** Inherent/derived names on generated tagged enums (`#[derive(Clone, Debug, PartialEq)]`). */
export const RESERVED_TAGGED_METHODS: ReadonlySet<string> = new Set([
  'kind',
  'clone',
  'clone_from',
  'eq',
  'ne',
  'fmt',
]);

function rustIdent(name: string): string | undefined {
  if (!name || name.startsWith('r#') || name.normalize('NFC') !== name) return undefined;
  if (NON_RAW_KW.has(name) || !IDENT_RE.test(name)) return undefined;
  return RAW_KW.has(name) ? `r#${name}` : name;
}

/** Strip a leading raw-identifier prefix before appending a derived suffix (`Props`, `Data0`). */
export const rawStem = (ident: string): string => (ident.startsWith('r#') ? ident.slice(2) : ident);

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

/** The spelling of an authored name that GPUI admission has already accepted. */
export function rustName(name: string): string {
  const valid = rustIdent(name);
  if (!valid) throw new Error(`GPUI admission let ${JSON.stringify(name)} reach a printer`);
  return valid;
}

export function pascalCase(name: string): string {
  return name
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean)
    .map((p) => p[0]!.toUpperCase() + (/[a-z]/.test(p) ? p.slice(1) : p.slice(1).toLowerCase()))
    .join('');
}

interface BoundaryAlias {
  alias: string;
  type: ValueType;
  id: string;
  source: SourceSpan;
}
/** Public type aliases for exported context keys and reached externs, in declaration order. */
export function boundaryAliases(
  ir: ComponentIR,
  reachedExterns: Iterable<number>
): BoundaryAlias[] {
  const out: BoundaryAlias[] = [];
  for (const key of ir.keys)
    if (key.exportName)
      out.push({
        alias: `${pascalCase(key.exportName)}Value`,
        type: key.binding.type,
        id: key.binding.id,
        source: key.binding.source,
      });
  for (const idx of reachedExterns) {
    const ext = ir.externs[idx]!;
    if (ext.intrinsic) continue;
    const { id, source } = ext.binding;
    const base = `${pascalCase(ext.binding.name)}Result`;
    out.push({ alias: base, type: ext.binding.type, id, source });
    const dt = lookupDataType(ir.types, ext.binding.type);
    if (dt?.kind !== 'tagged') continue;
    dt.cases.forEach((c, j) => {
      const pa = `${base}${pascalCase(c.tag) || `Case${j}`}`;
      out.push({ alias: pa, type: c.payload, id, source: c.source });
      const rec = lookupDataType(ir.types, c.payload);
      if (rec?.kind === 'record')
        for (const f of rec.fields)
          if (f.type.startsWith('data:'))
            out.push({ alias: `${pa}${pascalCase(f.name)}`, type: f.type, id, source: f.source });
    });
  }
  return out;
}

function isRustPathIdent(segment: string): boolean {
  if (!segment || segment.normalize('NFC') !== segment) return false;
  if (segment.startsWith('r#')) {
    const body = segment.slice(2);
    return body.length > 0 && !NON_RAW_KW.has(body) && IDENT_RE.test(body);
  }
  return !NON_RAW_KW.has(segment) && !RAW_KW.has(segment) && IDENT_RE.test(segment);
}

/** Rust Edition 2021 item path check: requires an item segment, allows valid `r#` identifiers,
 * rejects unescaped keywords, and restricts `crate`/`self`/`super` to valid leading prefixes. */
export function isValidRustPath(path: string): boolean {
  if (!path || /[\0<>]/.test(path)) return false;
  const global = path.startsWith('::');
  const segs = (global ? path.slice(2) : path).split('::');
  if (segs.length === 0) return false;
  if (global) return segs.every(isRustPathIdent);
  let start = 0;
  if (segs[0] === 'crate' || segs[0] === 'self') {
    start = 1;
  } else {
    while (start < segs.length && segs[start] === 'super') start++;
  }
  return start < segs.length && segs.slice(start).every(isRustPathIdent);
}

/** Whether a component has an actions facade: public actions, a public focus command, or native control reset. */
export const hasGpuiActions = (body: ComponentBody): boolean => {
  const focus = capabilityOf(body.capabilities, 'focus');
  const textControl = capabilityOf(body.capabilities, 'text-control');
  return (
    body.actions.length > 0 ||
    focus?.meta?.command !== undefined ||
    focus?.meta?.blurCommand !== undefined ||
    textControl?.meta?.reset !== undefined ||
    textControl?.meta?.select !== undefined ||
    capabilityOf(body.capabilities, 'file-picker')?.meta?.reset !== undefined
  );
};

/** Validate every public Rust declaration and module-scope type name before any GPUI printer
 * runs, so invalid spellings, reserved module/prelude types and item collisions fail closed
 * with `host-name` diagnostics instead of emitting uncompilable Rust. */
export function validateGpuiNames(unit: LoweredUnit): void {
  const { ir } = unit;
  const bodies = componentBodies(ir);
  const claimedTypes = new Map<string, { id: string; label: string }>();
  const claimType = (rustName: string, label: string, id: string, src: SourceSpan) => {
    const key = rawStem(rustName);
    if (RESERVED_RUST_TYPE_NAMES.has(key)) {
      reject(
        'host-name',
        src,
        `GPUI cannot expose ${JSON.stringify(label)} because ${JSON.stringify(rustName)} is reserved in the generated Rust module.`,
        [id]
      );
    }
    const existing = claimedTypes.get(key);
    if (existing) {
      reject(
        'host-name',
        src,
        `GPUI generated Rust type ${JSON.stringify(rustName)} for ${JSON.stringify(label)} collides with ${JSON.stringify(existing.label)}.`,
        existing.id === id ? [id] : [existing.id, id]
      );
    }
    claimedTypes.set(key, { id, label });
  };

  const bodyNames = bodies.map((body) => publicIdent(body.name, body.id, body.source));
  const rootStem = rawStem(bodyNames[0]!);
  ir.types.forEach((dt, i) => {
    if (dt.kind === 'part' || dt.kind === 'parts') return;
    claimType(`${rootStem}Data${i}`, `data:${i}`, ir.id, dt.source);
    if (dt.kind === 'record') {
      for (const f of dt.fields) publicIdent(f.name, `data:${i}.${f.name}`, f.source);
    }
  });

  ir.keys.forEach(({ binding }, k) =>
    claimType(`__PuiContextKey${k}`, binding.name, binding.id, binding.source)
  );
  (ir.families ?? []).forEach((family, f) =>
    family.roles.forEach((role, r) =>
      claimType(`__PuiPart${f}_${r}`, role.name, family.id, family.source)
    )
  );
  bodies.forEach((body, index) => {
    const name = bodyNames[index]!;
    const stem = rawStem(name);
    claimType(name, body.name, body.id, body.source);
    claimType(`${stem}Props`, `${body.name}Props`, body.id, body.source);
    claimType(`${stem}Projection`, `${body.name}Projection`, body.id, body.source);
    if (body.signals.length > 0)
      claimType(`${stem}Signal`, `${body.name}Signal`, body.id, body.source);
    if (hasGpuiActions(body))
      claimType(`${stem}Actions`, `${body.name}Actions`, body.id, body.source);
    if (body.props.some((p) => p.controlMode === 'fixed-instance'))
      claimType(`${stem}InputError`, `${body.name}InputError`, body.id, body.source);
    if (body.props.some((p) => p.empty === 'fallback'))
      claimType(`${stem}ResolvedProps`, `${body.name}ResolvedProps`, body.id, body.source);
    if (body.tasks.length > 0) claimType(`${stem}Tasks`, `${body.name}Tasks`, body.id, body.source);
    const bodyInfo = unit.bodies.get(body.id);
    if (bodyInfo && [...bodyInfo.behaviors.values()].some((f) => f.execution.reenter))
      claimType(`${stem}Command`, `${body.name}Command`, body.id, body.source);

    const behById = new Map(body.behaviors.map((fn) => [fn.binding.id, fn]));
    for (const p of body.props) publicIdent(p.name, p.id, p.source);
    for (const p of body.projections) {
      const src = behById.get(p.fn)!.binding.source;
      const ident = publicIdent(p.name, p.fn, src);
      if (RESERVED_PROJECTION_METHODS.has(ident)) {
        reject(
          'host-name',
          src,
          `GPUI cannot expose projection ${JSON.stringify(p.name)} because it shadows derived method ${JSON.stringify(ident)} on ${stem}Projection.`,
          [p.fn]
        );
      }
    }
    for (const a of body.actions) {
      publicIdent(a.name, a.fn, behById.get(a.fn)!.binding.source);
    }
    for (const s of body.signals) publicIdent(s.name, s.id, s.source);
  });

  const exportedKeys = new Map<string, { id: string; name: string }>();
  for (const k of ir.keys) {
    if (!k.exportName) continue;
    const exp = publicIdent(k.exportName, k.binding.id, k.binding.source);
    const key = rawStem(exp);
    const prev = exportedKeys.get(key);
    if (prev) {
      reject(
        'host-name',
        k.binding.source,
        `GPUI exported context key ${JSON.stringify(k.exportName)} collides with ${JSON.stringify(prev.name)}.`,
        [prev.id, k.binding.id]
      );
    }
    exportedKeys.set(key, { id: k.binding.id, name: k.exportName });
  }
}

/** Rust patterns share the value namespace with imported constructors and constants.
 * Keep public fields/methods verbatim but bind their positional inputs independently. */
export const argument = (index: number) => `arg_${index}`;

export function memberName(used: Set<string>, preferred: string, fallback: string): string {
  let name = rustIdent(preferred);
  if (!name || used.has(name)) {
    name = fallback;
    while (used.has(name)) name += '_';
  }
  used.add(name);
  return name;
}
