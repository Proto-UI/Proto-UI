/** Where a layer is: on an edge of the window, and along the path of its presence. */
import {
  type CapabilityUse,
  type PresenceEndpoint,
  type PresenceLength,
  type PresencePath,
  type PresenceTranslation,
} from '../../ir.ts';
import { PRESENCE_CASES } from '../../capabilities.ts';
import { path, type Expr, type Stmt } from '../../emit/rust-ast.ts';
import { rBorrow, rCall, rIdent, rMethod, rPath, rStr } from '../../emit/rust-data.ts';
import type { RustBody } from '../../emit/rust-local.ts';
import { capInput, gpuiCx, type GpuiCapabilities } from '../gpui-bindings.ts';

export const float = (value: number): Expr =>
  value < 0
    ? { kind: 'unary', op: '-', expr: { kind: 'float', value: -value } }
    : { kind: 'float', value };
const floats = (values: readonly number[]): Expr => ({ kind: 'array', items: values.map(float) });

/** One of the names of a support enum, from an input or a constant policy. */
export function gpuiChoice(
  b: RustBody,
  use: CapabilityUse,
  name: string,
  type: string,
  fallback: string
): Expr {
  const input = capInput(use, name);
  if (!input) {
    const chosen = use.policies?.[name] ?? fallback;
    return rPath(`${type}::${chosen[0]!.toUpperCase()}${chosen.slice(1)}`);
  }
  return gpuiNamed(b, input, type, 'self');
}

/** The name that an input reads, as a borrowed string. */
function gpuiText(b: RustBody, input: string, at: 'self' | 'new'): Expr {
  const value = b.value(input, at);
  const literal = b.types.data(value.t)?.kind === 'text-literal';
  return literal ? rMethod(value.e, 'as_str') : value.owned ? rBorrow(value.e) : value.e;
}

export const gpuiNamed = (b: RustBody, input: string, type: string, at: 'self' | 'new'): Expr =>
  rCall(`${type}::named`, [gpuiText(b, input, at)]);

/** Whether the overlay lies on an edge of the window. */
export const gpuiEdgePanel = (use: CapabilityUse): boolean =>
  Boolean(capInput(use, 'layoutEdge') ?? use.policies?.layoutEdge);

/** Where the panel on an edge is in this frame. */
export function gpuiEdgeStmt(b: RustBody, { overlay }: GpuiCapabilities): Stmt[] {
  const use = overlay?.edge;
  if (!use) return [];
  const number = (name: string, otherwise: number): Expr => {
    const fn = capInput(use, name);
    return fn ? b.value(fn, 'self').e : float(otherwise);
  };
  const length = (name: 'Minimum' | 'Maximum', unit: string, value: number): Expr => ({
    kind: 'tuple',
    items: [
      gpuiChoice(b, use, `layout${name}Unit`, 'p::edge_panel::Unit', unit),
      number(`layout${name}Value`, value),
    ],
  });
  const settles = capInput(use, 'layoutSettleWhen');
  return [
    {
      kind: 'let',
      pat: rIdent('__pui_edge'),
      init: rCall('p::edge_panel::edge_layout', [
        rMethod(gpuiCx, 'entity_id'),
        {
          kind: 'struct',
          path: path('p::edge_panel::EdgeLayout'),
          fields: [
            {
              name: 'edge',
              value: gpuiChoice(b, use, 'layoutEdge', 'p::edge_panel::Edge', 'bottom'),
            },
            {
              name: 'extent',
              value: gpuiChoice(b, use, 'layoutExtent', 'p::edge_panel::Extent', 'intrinsic'),
            },
            { name: 'fraction', value: number('layoutFraction', 1) },
            { name: 'minimum', value: length('Minimum', 'logical', 0) },
            { name: 'maximum', value: length('Maximum', 'available', 1) },
            { name: 'displacement', value: number('layoutDisplacement', 0) },
            { name: 'inset', value: number('layoutInsetSize', 0) },
            { name: 'inset_until', value: number('layoutInsetUntil', 0) },
            {
              name: 'settle',
              value: settles
                ? rMethod(b.value(settles, 'self').e, 'then_some', [
                    {
                      kind: 'array',
                      items: [number('layoutSettleResponse', 1), number('layoutSettleDamping', 1)],
                    },
                  ])
                : rPath('None'),
            },
          ],
        },
        rPath('window'),
        gpuiCx,
      ]),
    },
  ];
}

/** The constants of a presence path, and the case of its translation that holds. */
export function gpuiPresencePath(
  b: RustBody,
  use: CapabilityUse,
  { closed, entered, easing, channelEasing }: PresencePath
): Expr {
  const length = (value: PresenceLength): Expr =>
    floats([value.px, value.rootText, value.ownBox ?? value.containingBlock ?? 0]);
  const some = (value: Expr | undefined): Expr => (value ? rCall('Some', [value]) : rPath('None'));
  const pair = (value: PresenceTranslation): Expr => ({ kind: 'array', items: value.map(length) });
  const way = (translate: PresenceEndpoint['translate'], input: string): Expr => {
    if (!translate || !('cases' in translate)) return some(translate && pair(translate));
    const cases = Object.entries(translate.cases);
    return rCall('p::presence_path::case', [
      gpuiText(b, capInput(use, input)!, 'self'),
      rBorrow({
        kind: 'array',
        items: cases.map(([name, value]) => ({ kind: 'tuple', items: [rStr(name), pair(value)] })),
      }),
    ]);
  };
  const end = ({ opacity, top, translate }: PresenceEndpoint, input: string): Expr => ({
    kind: 'struct',
    path: path('p::presence_path::End'),
    fields: [
      {
        name: 'opacity',
        value: some(opacity === undefined ? undefined : float(opacity)),
      },
      { name: 'top', value: some(top && length(top)) },
      {
        name: 'translate',
        value: way(translate, input),
      },
    ],
  });
  const curve = (channel: keyof PresenceEndpoint): Expr =>
    floats(channelEasing?.[channel] ?? easing ?? [0.2, 0, 0, 1]);
  return {
    kind: 'struct',
    path: path('p::presence_path::Path'),
    fields: [
      { name: 'closed', value: end(closed, PRESENCE_CASES.closed) },
      { name: 'entered', value: end(entered, PRESENCE_CASES.entered) },
      {
        name: 'curves',
        value: { kind: 'array', items: [curve('opacity'), curve('top'), curve('translate')] },
      },
    ],
  };
}
