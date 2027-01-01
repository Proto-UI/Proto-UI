/** The request for a context menu: what the root hears, and the action that takes it. */
import type { Expr, Item, Stmt } from '../../emit/rust-ast.ts';
import { path } from '../../emit/rust-ast.ts';
import { rBool, rCall, rIdent, rMethod, rPath, rType } from '../../emit/rust-data.ts';
import { capInput } from '../gpui-bindings.ts';
import type { GpuiComponentContext } from './component-context.ts';
import {
  cx,
  cxType,
  fn,
  node,
  param,
  selfPath,
  selfRef,
  setNode,
  stmt,
  tuplePat,
} from './rust-ast-helpers.ts';

const input = rPath('__pui_context_menu');

/** The input of the view that is about to be drawn. */
export function contextMenuStmts({ b, caps }: GpuiComponentContext): Stmt[] {
  const use = caps.contextMenu;
  if (!use) return [];
  const disabled = capInput(use, 'disabled');
  return [
    {
      kind: 'let',
      pat: rIdent('__pui_context_menu'),
      init: rCall('p::context_menu::ContextMenuInput::new', [
        disabled ? b.value(disabled, 'self').e : rBool(false),
        rMethod(cx, 'weak_entity'),
        rPath('Self::__pui_context_menu_intent'),
      ]),
    },
  ];
}

export const contextMenuKeys = (): Stmt =>
  setNode(rMethod(node, 'on_key_down', [rMethod(input, 'keys')]));

export const contextMenuPlace = (view: Expr): Expr => rMethod(input, 'place', [view]);

/**
 * Runs the action at once: whether it takes the request decides who else hears of it. An action
 * that must wait for a publication still runs, but has not taken the request.
 */
export function contextMenuIntentMethod(
  { b, scoped, queued, retiredGuard }: GpuiComponentContext,
  callback: string,
  record: (callback: string) => Stmt[]
): Item {
  const entry = b.entry(callback);
  const args = [cx, ...(entry.params.length ? [rPath('sample')] : [])];
  const failed: Stmt = {
    kind: 'expr',
    expr: rMethod(cx, 'emit', [rPath('f')]),
  };
  return fn(
    '__pui_context_menu_intent',
    [
      selfRef(true),
      param('cx', cxType),
      param('sample', rType('p::context_menu::ContextMenuIntent')),
    ],
    rType('bool'),
    {
      stmts: [
        ...(scoped ? [retiredGuard(rBool(false))] : []),
        ...record(callback),
        ...(queued
          ? [
              {
                kind: 'let' as const,
                pat: tuplePat(rIdent('reply'), rIdent('receipt')),
                init: rCall('p::value_reply'),
              },
              stmt(
                rMethod(selfPath, `__pui_submit_value_${entry.index}`, [...args, rPath('reply')])
              ),
            ]
          : []),
      ],
      tail: {
        kind: 'match',
        on: queued
          ? rMethod(rMethod(rPath('receipt'), 'outcome'), 'unwrap_or', [
              rPath('p::ValueCompletion::Disposed'),
            ])
          : rMethod(selfPath, `__pui_value_${entry.index}`, args),
        arms: [
          {
            pat: {
              kind: 'tupleStruct',
              path: path('p::ValueCompletion::Committed'),
              items: [rIdent('taken')],
            },
            body: rPath('taken'),
          },
          ...(entry.mayFail
            ? [
                {
                  pat: {
                    kind: 'tupleStruct' as const,
                    path: path('p::ValueCompletion::Failed'),
                    items: [rIdent('f')],
                  },
                  body: {
                    kind: 'block' as const,
                    block: { stmts: [failed], tail: rBool(false) },
                  },
                },
              ]
            : []),
          { pat: { kind: 'wild' }, body: rBool(false) },
        ],
      },
    }
  );
}
