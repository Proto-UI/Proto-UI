/**
 * GPUI input event payload extraction, entry dispatch, event listener statements,
 * and capability callback methods (geometry, anatomy, focus, control-label).
 */
import type { EventConnection, ValueType } from '../../ir.ts';
import { factsRead } from '../../middle.ts';
import { path, type Expr, type Item, type Stmt } from '../../emit/rust-ast.ts';
import {
  rBool,
  rBorrow,
  rCall,
  rField,
  rIdent,
  rMethod,
  rPath,
  rStr,
  rType,
} from '../../emit/rust-data.ts';
import type { Val } from '../../emit/rust-expr.ts';
import {
  gpuiAxisOptionsExpr,
  gpuiClosure as closure,
  gpuiReportFailure as report,
  gpuiRootPresses,
} from '../gpui-bindings.ts';
import { controlLabelMethods } from '../gpui-control-label.ts';
import type { GpuiComponentContext } from './component-context.ts';
import { cx, cxType, fn, param, selfPath, selfRef, stmt } from './rust-ast-helpers.ts';

export function pointerButtons(event: string, global = false): Expr {
  return global
    ? rField(rPath('ev'), 'buttons')
    : event === 'pointer.move'
      ? {
          kind: 'if',
          cond: rMethod(rField(rPath('ev'), 'pressed_button'), 'is_some'),
          then: { stmts: [], tail: rStr('active') },
          else: { stmts: [], tail: rStr('none') },
        }
      : event === 'pointer.down'
        ? rStr('active')
        : event === 'pointer.up' || event === 'pointer.cancel'
          ? rStr('unknown')
          : rField(rPath('ev'), 'buttons');
}

export function pointerRecord(
  ctx: GpuiComponentContext,
  event: string,
  payloadType: ValueType,
  global = false
): Expr {
  const { b } = ctx;
  const index = b.types.index(payloadType);
  const record = b.types.record(payloadType);
  const members = b.types.members[index]!;
  const pointerType = event === 'pointer.enter' || event === 'pointer.leave' ? 'unknown' : 'mouse';
  return {
    kind: 'struct',
    path: path(b.types.names[index]!),
    fields: record.fields.map((field, j) => ({
      name: members[j]!,
      value: rCall('String::from', [
        field.name === 'pointerButtons' ? pointerButtons(event, global) : rStr(pointerType),
      ]),
    })),
  };
}

/** The key facts of `ev`. Admission rejects a listener that reads a fact GPUI does not have. */
export function keyRecord(
  ctx: GpuiComponentContext,
  connection: EventConnection,
  payloadType: ValueType
): Expr {
  const { b, body } = ctx;
  const index = b.types.index(payloadType);
  const members = b.types.members[index]!;
  const read = factsRead(body, connection);
  const stroke = rField(rPath('ev'), 'keystroke');
  const facts: Record<string, Expr> = {
    key: read.has('key') ? rCall('p::portable_key', [rBorrow(stroke)]) : rCall('String::new'),
    code: rCall('String::new'),
    repeat:
      connection.event === 'key.down' && !connection.scope
        ? rField(rPath('ev'), 'is_held')
        : rBool(false),
    altKey: rField(rField(stroke, 'modifiers'), 'alt'),
    ctrlKey: rField(rField(stroke, 'modifiers'), 'control'),
    metaKey: rField(rField(stroke, 'modifiers'), 'platform'),
    shiftKey: rField(rField(stroke, 'modifiers'), 'shift'),
  };
  return {
    kind: 'struct',
    path: path(b.types.names[index]!),
    fields: b.types
      .record(payloadType)
      .fields.map((field, j) => ({ name: members[j]!, value: facts[field.name]! })),
  };
}

/** One delivered commit: the entry runs now, or after the delivery in progress. */
export function dispatchEntry(
  ctx: GpuiComponentContext,
  fnId: string,
  args: readonly Expr[] = [],
  owner: Expr = rPath('view')
): Stmt {
  const { b, scoped, queued, enqueue, variant, active, mark } = ctx;
  const e = b.entry(fnId);
  const v = rPath('__pui_v'),
    c = rPath('__pui_c');
  const run: Expr =
    e.type === 'unit'
      ? queued
        ? enqueue(v, variant(`Action${e.index}`, [...args]), c)
        : rMethod(v, `__pui_action_${e.index}`, [c, ...args])
      : {
          kind: 'if',
          cond: {
            kind: 'let',
            pat: {
              kind: 'tupleStruct',
              path: path('p::ValueCompletion::Failed'),
              items: [rIdent('f')],
            },
            expr: rMethod(v, `__pui_value_${e.index}`, [c, ...args]),
          },
          then: { stmts: [], tail: rCall('ActionOutcome::Failed', [rPath('f')]) },
          else: { stmts: [], tail: rPath('ActionOutcome::Committed') },
        };
  const call = rCall('p::dispatch_action', [
    scoped ? active(owner) : rBool(true),
    owner,
    cx,
    closure(['__pui_v', '__pui_c'], run, true),
    report(e.mayFail),
  ]);
  return e.mayFail
    ? stmt({
        kind: 'if',
        cond: {
          kind: 'let',
          pat: { kind: 'tupleStruct', path: path('ActionOutcome::Failed'), items: [rIdent('f')] },
          expr: call,
        },
        then: {
          stmts: [stmt(rMethod(cx, 'emit', [rPath('f')])), ...(queued ? [mark(owner, false)] : [])],
        },
      })
    : stmt(call);
}

export function eventStatements(
  ctx: GpuiComponentContext,
  event: string,
  connections: readonly EventConnection[],
  guard?: Expr,
  global = false
): Stmt[] {
  const { b, body } = ctx;
  const stmts: Stmt[] = [];
  if (guard)
    stmts.push(
      stmt({
        kind: 'if',
        cond: guard,
        then: { stmts: [stmt({ kind: 'return' })] },
      })
    );
  const inputs: (Val | undefined)[] = [];
  connections.forEach((connection, i) => {
    if (!connection.payload) {
      inputs.push(undefined);
      return;
    }
    const name = `input_${i}`;
    stmts.push({
      kind: 'let',
      pat: rIdent(name),
      init: event.startsWith('key.')
        ? keyRecord(ctx, connection, connection.payload)
        : pointerRecord(ctx, event, connection.payload, global),
    });
    inputs.push({ e: rPath(name), t: connection.payload, owned: true });
  });
  connections.forEach((connection, i) => {
    if (!connection.response) return;
    const when = b.body.behaviors.find((beh) => beh.binding.id === connection.response!.when);
    const arg = inputs[i];
    const args = when && when.params.length > 0 && arg ? [arg] : [];
    const read = factsRead(body, { ...connection, fn: connection.response.when });
    const readsModifier = ['altKey', 'ctrlKey', 'metaKey', 'shiftKey'].some((k) => read.has(k));
    stmts.push(
      stmt({
        kind: 'if',
        cond: b.value(connection.response.when, 'view', args).e,
        then: {
          stmts: [
            stmt(
              event === 'key.down' && global
                ? rMethod(
                    rPath('ev'),
                    gpuiRootPresses(body) && !readsModifier
                      ? 'prevent_used_default'
                      : 'prevent_default'
                  )
                : rMethod(rPath('window'), 'prevent_default')
            ),
          ],
        },
      })
    );
  });
  connections.forEach((connection, i) => {
    const entry = b.entry(connection.fn);
    const input = inputs[i];
    stmts.push(
      dispatchEntry(ctx, connection.fn, input && entry.params.length > 0 ? [input.e] : [])
    );
  });
  return stmts;
}

/** Capability callback methods: geometry publish/sample, anatomy, focus publish, control-label. */
export function buildCapabilityCallbackMethods(ctx: GpuiComponentContext): Item[] {
  const { b, body, scoped, rooted, caps, anatomy, retiredGuard } = ctx;
  const methods: Item[] = [];
  if (caps.geometry) {
    const rev = b.value(caps.geometry.revision, 'self').e;
    const req = caps.geometry.request ? b.value(caps.geometry.request, 'self').e : undefined;
    const pubStmts: Stmt[] = req
      ? [stmt(rMethod(rField(selfPath, 'view_geometry'), 'publish', [rev, req]))]
      : rev.kind === 'path' || rev.kind === 'field'
        ? [stmt(rMethod(rField(selfPath, 'view_geometry'), 'publish', [rev, rev]))]
        : [
            { kind: 'let', pat: rIdent('revision'), init: rev },
            stmt(
              rMethod(rField(selfPath, 'view_geometry'), 'publish', [
                rPath('revision'),
                rPath('revision'),
              ])
            ),
          ];
    methods.push(fn('__pui_publish_geometry', [selfRef()], undefined, { stmts: pubStmts }));
    if (caps.geometry.callback) {
      const cbFn = body.behaviors.find((f) => f.binding.id === caps.geometry!.callback)!;
      const sampleStmts: Stmt[] = [...(scoped ? [retiredGuard()] : [])];
      let args: Expr[] = [];
      if (cbFn.params.length === 1) {
        const paramType = cbFn.params[0]!.type;
        const index = b.types.index(paramType);
        const record = b.types.record(paramType);
        const members = b.types.members[index]!;
        sampleStmts.push({
          kind: 'let',
          pat: rIdent('sample'),
          init: {
            kind: 'struct',
            path: path(b.types.names[index]!),
            fields: record.fields.map((field, j) => ({
              name: members[j]!,
              value:
                field.name === 'status'
                  ? rCall('String::from', [rField(rPath('sample'), 'status')])
                  : rField(rPath('sample'), field.name),
            })),
          },
        });
        args = [rPath('sample')];
      }
      sampleStmts.push(dispatchEntry(ctx, caps.geometry.callback, args, selfPath));
      methods.push(
        fn(
          '__pui_geometry_sample',
          [
            selfRef(true),
            param('cx', cxType),
            param('sample', rType('p::view_geometry::GeometrySample')),
          ],
          undefined,
          { stmts: sampleStmts }
        )
      );
    }
  }
  if (caps.axis) {
    methods.push(
      fn('__pui_publish_axis', [selfRef()], undefined, {
        stmts: [
          stmt(
            rMethod(rField(selfPath, 'view_axis'), 'publish', [
              gpuiAxisOptionsExpr(b, caps, 'self'),
            ])
          ),
        ],
      })
    );
    const cbFn = body.behaviors.find((f) => f.binding.id === caps.axis!.callback)!;
    const sampleStmts: Stmt[] = [...(scoped ? [retiredGuard()] : [])];
    let args: Expr[] = [];
    if (cbFn.params.length === 1) {
      const paramType = cbFn.params[0]!.type;
      const index = b.types.index(paramType);
      const record = b.types.record(paramType);
      const members = b.types.members[index]!;
      const rustField: Readonly<Record<string, string>> = {
        generation: 'generation',
        revision: 'revision',
        phase: 'phase',
        reason: 'reason',
        ratioX: 'ratio_x',
        ratioY: 'ratio_y',
        deltaX: 'delta_x',
        deltaY: 'delta_y',
        totalX: 'total_x',
        totalY: 'total_y',
      };
      sampleStmts.push({
        kind: 'let',
        pat: rIdent('sample'),
        init: {
          kind: 'struct',
          path: path(b.types.names[index]!),
          fields: record.fields.map((field, j) => {
            const raw = rField(rPath('sample'), rustField[field.name]!);
            return {
              name: members[j]!,
              value:
                field.name === 'phase' || field.name === 'reason'
                  ? rCall('String::from', [raw])
                  : raw,
            };
          }),
        },
      });
      args = [rPath('sample')];
    }
    sampleStmts.push(dispatchEntry(ctx, caps.axis.callback, args, selfPath));
    methods.push(
      fn(
        '__pui_axis_sample',
        [selfRef(true), param('cx', cxType), param('sample', rType('p::view_axis::AxisSample'))],
        undefined,
        { stmts: sampleStmts }
      )
    );
  }
  methods.push(...anatomy.methods);
  if (caps.focusPublish)
    methods.push(
      fn(
        '__pui_focus_changed',
        [
          selfRef(true),
          param('focused', rType('bool')),
          param('visible', rType('bool')),
          param('cx', cxType),
        ],
        undefined,
        {
          stmts: [
            ...(scoped ? [retiredGuard()] : []),
            dispatchEntry(ctx, caps.focusPublish, [rPath('focused'), rPath('visible')], selfPath),
          ],
        }
      )
    );
  if (caps.controlLabel) methods.push(...controlLabelMethods(!scoped && !rooted));
  return methods;
}
