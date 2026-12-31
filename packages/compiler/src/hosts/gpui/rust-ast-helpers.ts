/**
 * Pure Rust AST/type shorthand builders and shared constants for the GPUI host.
 * Leaf module: imports only Rust AST/data/expression primitives.
 */
import {
  path,
  type Block,
  type Expr,
  type Item,
  type Param,
  type Pat,
  type Stmt,
  type Type,
} from '../../emit/rust-ast.ts';
import { rField, rIdent, rMethod, rPath, rType } from '../../emit/rust-data.ts';
import type { RustEnv } from '../../emit/rust-expr.ts';

export const stmt = (expr: Expr): Stmt => ({ kind: 'expr', expr });
export const assign = (left: Expr, right: Expr): Stmt =>
  stmt({ kind: 'binary', op: '=', left, right });
export const returnStmt = (value?: Expr): Stmt => stmt({ kind: 'return', value });
export const mutBorrow = (expr: Expr): Expr => ({ kind: 'unary', op: '&mut', expr });
export const tuplePat = (...items: Pat[]): Pat => ({ kind: 'tuple', items });
export const somePat = (item: Pat): Pat => ({
  kind: 'tupleStruct',
  path: path('Some'),
  items: [item],
});
export const nonePat: Pat = { kind: 'path', path: path('None') };
export const param = (name: string, type: Type): Param => ({
  kind: 'param',
  pat: rIdent(name),
  type,
});
export const selfRef = (mut = false): Param => ({ kind: 'self', ref: true, mut });

export const fn = (
  name: string,
  params: Param[],
  ret: Type | undefined,
  body: Block,
  extra: Partial<Extract<Item, { kind: 'fn' }>> = {}
): Item => ({ kind: 'fn', name, params, ret, body, ...extra });

export const pubFn: typeof fn = (...args) => ({ ...fn(...args), vis: 'pub' });

/** A closure over the view and its context, for a caller that does not fix the view's type. */
export const typedClosure = (view: string, body: Expr): Expr => ({
  kind: 'closure',
  params: [
    { pat: rIdent(view), type: { kind: 'ref', mut: true, to: rType('Self') } },
    { pat: rIdent('cx') },
  ],
  body,
});

export const derive = (...names: string[]) => [
  { meta: { path: path('derive'), args: names.map((n) => ({ path: path(n) })) } },
];

export const lt = (name: string) => ({ kind: 'lifetime' as const, name });
export const selfPath = rPath('self');
export const cx = rPath('cx');
export const cxType: Type = { kind: 'ref', mut: true, to: rType('Cx', [rType('Self')]) };
export const cxRefType: Type = { kind: 'ref', to: rType('Cx', [rType('Self')]) };
export const appType: Type = { kind: 'ref', mut: true, to: rType('g::App') };
export const scopeRef: Type = { kind: 'ref', to: rType('ContextScope') };
export const missingCtx = rType('MissingContext');
export const staticStr: Type = { kind: 'ref', lifetime: 'static', to: rType('str') };
export const sty: Type = { kind: 'ref', mut: true, to: rType('Sty') };
export const fnBound = (params: Type[]) => ({
  kind: 'path' as const,
  path: { segments: [{ name: 'Fn', fn: { params } }] },
});
export const outcome = rType('ActionOutcome');
export const notify = stmt(rMethod(cx, 'notify'));
export const node = rPath('node');
export const setNode = (value: Expr) => assign(node, value);

export const keyType = (k: number) => rType(`__PuiContextKey${k}`);
export const provType = (k: number) => rType('Prov', [keyType(k)]);
export const SHARED_KEY = 'Key';

export const repaintStmts = (
  publishes: boolean,
  geometry = false,
  axis = false,
  textControl = false,
  scroll = false,
  media = false
): Stmt[] => [
  ...(publishes ? [stmt(rMethod(rPath('self'), '__pui_refresh', [cx]))] : []),
  ...(geometry ? [stmt(rMethod(rPath('self'), '__pui_publish_geometry'))] : []),
  ...(axis ? [stmt(rMethod(rPath('self'), '__pui_publish_axis'))] : []),
  ...(textControl ? [stmt(rMethod(rPath('self'), '__pui_sync_text_control', [cx]))] : []),
  ...(scroll ? [stmt(rMethod(rPath('self'), '__pui_publish_scroll'))] : []),
  ...(media ? [stmt(rMethod(selfPath, '__pui_sync_media', [cx]))] : []),
  notify,
];

export const emptyEnv: RustEnv = {
  locals: new Map(),
  read: () => {
    throw new Error('a default reads no storage');
  },
  lastUse: new Set(),
};

export const shorthand = ({ name, value }: { name: string; value: Expr }) =>
  value.kind === 'path' && value.path.segments.length === 1 && value.path.segments[0]!.name === name
    ? { name }
    : { name, value };

export const elementId = (id: Expr) =>
  rMethod({ kind: 'tuple', items: [id, rMethod(cx, 'entity_id')] }, 'into');

export const emitter = (event: Type, owner: string): Item => ({
  kind: 'impl',
  trait: { segments: [{ name: 'g' }, { name: 'EventEmitter', args: [event] }] },
  self: rType(owner),
  items: [],
});

export const ALLOW = [
  'non_snake_case',
  'non_camel_case_types',
  'non_upper_case_globals',
  'unused_variables',
  'unused_mut',
  'unused_imports',
  'unused_parens',
  'dead_code',
  'unreachable_code',
  'unreachable_patterns',
];

export const generatedModule = (name: string, items: Item[]): Item => ({
  kind: 'mod',
  attrs: [{ meta: { path: path('allow'), args: ALLOW.map((a) => ({ path: path(a) })) } }],
  name,
  items,
});

export function gpuiSupportUse(items: readonly Item[], hasKeys: boolean): Item[] {
  const hits = new Set<string>(hasKeys ? ['pc'] : []);
  const visit = (value: unknown): void => {
    if (!value || typeof value !== 'object') return;
    if (Array.isArray(value)) {
      for (const entry of value) visit(entry);
      return;
    }
    if (
      'segments' in value &&
      Array.isArray(value.segments) &&
      !('global' in value && value.global === true)
    ) {
      const first = value.segments[0];
      if (first && typeof first === 'object' && 'name' in first && typeof first.name === 'string') {
        if (value.segments.length > 1 && ['p', 'pc', 'ot', 'an', 'ap'].includes(first.name))
          hits.add(first.name);
        if (first.name === 'ActionOutcome') hits.add('ActionOutcome');
      }
    }
    for (const entry of Object.values(value)) visit(entry);
  };
  visit(items);
  // rustfmt order: `self`, then lower-case names, then types.
  const group: { path: string[]; alias?: string }[] = [
    ...(hits.has('p') ? [{ path: ['self'], alias: 'p' }] : []),
    ...(hits.has('ap') ? [{ path: ['accessible_parts'], alias: 'ap' }] : []),
    ...(hits.has('an') ? [{ path: ['anatomy'], alias: 'an' }] : []),
    ...(hits.has('pc') ? [{ path: ['context'], alias: 'pc' }] : []),
    ...(hits.has('ot') ? [{ path: ['owned_tasks'], alias: 'ot' }] : []),
    ...(hits.has('ActionOutcome') ? [{ path: ['ActionOutcome'] }] : []),
  ];
  if (!group.length) return [];
  const tree =
    group.length === 1
      ? group[0]!.path[0] === 'self'
        ? { path: ['proto_ui_gpui_support'], alias: 'p' }
        : {
            path: ['proto_ui_gpui_support', ...group[0]!.path],
            ...(group[0]!.alias ? { alias: group[0]!.alias } : {}),
          }
      : { path: ['proto_ui_gpui_support'], group };
  return [{ kind: 'use', global: true, tree }];
}

export const queueField = (owner: Expr) => rField(rField(owner, 'publication'), 'q');
