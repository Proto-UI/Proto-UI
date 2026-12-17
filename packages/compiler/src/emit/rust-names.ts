import {
  lookupDataType,
  type Binding,
  type ComponentIR,
  type SourceSpan,
  type ValueType,
} from '../ir.ts';
import { reject } from '../targets/validate.ts';

const RAW_KW = new Set(
  'as break const continue else enum extern false fn for if impl in let loop match mod move mut pub ref return static struct trait true type unsafe use where while async await dyn abstract become box do final macro override priv try typeof unsized virtual yield gen'.split(
    ' '
  )
);
const NON_RAW_KW = new Set(['crate', 'self', 'Self', 'super', '_']);
const IDENT_RE = /^[\p{XID_Start}_][\p{XID_Continue}]*$/u;

function rustIdent(name: string): string | undefined {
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

export interface BoundaryAlias {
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

export function isValidRustPath(path: string): boolean {
  if (!path || /[\0<>]/.test(path)) return false;
  const segs = (path.startsWith('::') ? path.slice(2) : path).split('::');
  return (
    segs.length > 0 &&
    segs.every((s) => s === 'crate' || s === 'super' || s === 'self' || rustIdent(s) !== undefined)
  );
}

/** Rust patterns share the value namespace with imported constructors and constants.
 * Keep public fields/methods verbatim but bind their positional inputs independently. */
export const argument = (index: number) => `arg_${index}`;

/** Positional declarations after the receiver and any host parameters. */
export function parameterSuffix(params: readonly Binding[], type: (value: ValueType) => string) {
  let suffix = '';
  for (const [index, param] of params.entries())
    suffix += `, ${argument(index)}: ${type(param.type)}`;
  return suffix;
}

export function memberName(used: Set<string>, preferred: string, fallback: string): string {
  let name = rustIdent(preferred);
  if (!name || used.has(name)) {
    name = fallback;
    while (used.has(name)) name += '_';
  }
  used.add(name);
  return name;
}
