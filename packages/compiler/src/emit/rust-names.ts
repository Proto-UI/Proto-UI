import type { Binding, SourceSpan, ValueType } from '../ir.ts';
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
