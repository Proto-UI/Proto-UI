/** Literal lowering for portable values into Rust expressions. */
import type { LiteralValue } from '../../ir.ts';
import { path, type Expr as R } from '../rust-ast.ts';
import { rBorrow, rCall, rPath, rType, type RustTypes } from '../rust-data.ts';
import type { Val } from '../rust-expr.ts';

export function createLiteralLowering(
  types: RustTypes,
  text: (value: string) => R,
  rNumber: (bits: string) => R
): (lit: LiteralValue) => Val {
  const literal = (lit: LiteralValue): Val => {
    if (lit.kind === 'unit') return { e: { kind: 'tuple', items: [] }, t: 'unit', owned: true };
    if (lit.kind === 'bool')
      return { e: { kind: 'bool', value: lit.value }, t: 'bool', owned: true };
    if (lit.kind === 'number') return { e: rNumber(lit.bits), t: 'number', owned: true };
    if (lit.kind === 'text') return { e: text(lit.value), t: 'text', owned: false };
    if (lit.kind === 'numbers') {
      const listIdx = types.ir.types.findIndex((dt) => dt.kind === 'number-list');
      return {
        e: {
          kind: 'macro',
          path: path('vec'),
          brackets: true,
          args: lit.values.map((bits) => rNumber(bits)),
        },
        t: listIdx >= 0 ? `data:${listIdx}` : 'number',
        owned: true,
      };
    }
    if (lit.kind === 'texts') {
      const listIdx = types.ir.types.findIndex((dt) => dt.kind === 'text-list');
      if (listIdx < 0) throw new Error('A text list literal needs a text-list type');
      return {
        e: {
          kind: 'macro',
          path: path('vec'),
          brackets: true,
          args: lit.values.map((v) => rCall('String::from', [text(v)])),
        },
        t: `data:${listIdx}`,
        owned: true,
      };
    }
    const tokens = rType('Str');
    return {
      e: {
        kind: 'block',
        block: {
          stmts: [
            {
              kind: 'item',
              item: {
                kind: 'static',
                name: 'T',
                type: { kind: 'ref', to: { kind: 'slice', of: tokens } },
                value: rBorrow({
                  kind: 'array',
                  items: lit.values.map((v) => rCall('Str::new_static', [text(v)])),
                }),
              },
            },
          ],
          tail: rCall('g::ArcCow::Borrowed', [rPath('T')]),
        },
      },
      t: 'tokens',
      owned: true,
    };
  };
  return literal;
}
