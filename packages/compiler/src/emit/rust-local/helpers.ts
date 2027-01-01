/** Pure behavior helper method lowering for Rust component bodies. */
import { withRustOrigin, type Item } from '../rust-ast.ts';
import { rIdent, rPath, rType } from '../rust-data.ts';
import type { RustEnv } from '../rust-expr.ts';
import { argument } from '../rust-names.ts';
import { finishBlock } from '../rust-flow.ts';
import type { RustBody } from '../rust-local.ts';
import type { BodyLoweringContext } from './flow-host.ts';

export function createBodyPureHelpers(ctx: BodyLoweringContext): Pick<RustBody, 'helpers'> {
  const { body, reads, places, copy, facts, lowerFlow, input, ty, requested, looksUp } = ctx;
  const helper = (i: number): Item => {
    const fn = body.behaviors[i]!;
    const id = fn.binding.id;
    const finds = looksUp(id);
    const readParams = reads(id).map((r) => {
      const p = places.get(r)!;
      return { name: `${p.kind}${p.index}`, type: p.type };
    });
    const base: RustEnv = {
      locals: new Map(
        fn.params.map((p, j) => [p.id, { e: rPath(argument(j)), t: p.type, owned: copy(p.type) }])
      ),
      read: (r) => {
        const p = places.get(r)!;
        return { e: rPath(`${p.kind}${p.index}`), t: p.type, owned: copy(p.type) };
      },
      lastUse: facts(id).lastUse,
    };
    const { stmts } = lowerFlow(id, finds ? 'lookup' : 'pure', new Set(), base);
    return withRustOrigin(
      {
        kind: 'fn',
        name: `__pui_${finds ? 'find' : 'fn'}_${i}`,
        params: [
          ...(finds ? [{ kind: 'self' as const, ref: true }] : []),
          ...fn.params.map((p, j) => ({
            kind: 'param' as const,
            pat: rIdent(argument(j)),
            type: input(p.type),
          })),
          ...readParams.map((p) => ({
            kind: 'param' as const,
            pat: rIdent(p.name),
            type: input(p.type),
          })),
          ...(finds
            ? [
                {
                  kind: 'param' as const,
                  pat: rIdent('cx'),
                  type: { kind: 'ref' as const, to: rType('gpui::Context', [rType('Self')]) },
                },
              ]
            : []),
        ],
        ret: finds
          ? rType('Result', [ty(fn.binding.type), rType('p::SegmentFailure')])
          : ty(fn.binding.type),
        body: finishBlock(stmts),
      },
      fn.binding.source,
      fn.binding.name
    );
  };
  return {
    helpers: () => {
      const out = new Map<number, Item>();
      for (
        let pending = [...requested];
        pending.length;
        pending = [...requested].filter((i) => !out.has(i))
      )
        for (const i of pending) out.set(i, helper(i));
      return [...out.keys()].sort((a, b) => a - b).map((i) => out.get(i)!);
    },
  };
}
