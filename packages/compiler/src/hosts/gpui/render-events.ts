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
  gpuiScrollConfigExpr,
  gpuiMediaConfigExpr,
  gpuiTextControlConfigExpr,
} from '../gpui-bindings.ts';
import { controlLabelMethods } from '../gpui-control-label.ts';
import type { GpuiComponentContext } from './component-context.ts';
import {
  cx,
  cxType,
  fn,
  nonePat,
  notify,
  param,
  pubFn,
  selfPath,
  selfRef,
  somePat,
  stmt,
} from './rust-ast-helpers.ts';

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
        velocityX: 'velocity_x',
        velocityY: 'velocity_y',
        x: 'x',
        y: 'y',
        distanceX: 'distance_x',
        distanceY: 'distance_y',
        pointerType: 'pointer_type',
        pressCount: 'press_count',
        altKey: 'alt_key',
        ctrlKey: 'ctrl_key',
        metaKey: 'meta_key',
        shiftKey: 'shift_key',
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
              value: field.type === 'text' ? rCall('String::from', [raw]) : raw,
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
    methods.push(
      // The host knows what lies under a press, and can leave it to a scroll.
      pubFn('axis_handle', [selfRef()], rType('p::view_axis::ViewAxisHandle'), {
        stmts: [],
        tail: rMethod(rField(selfPath, 'view_axis'), 'handle'),
      })
    );
  }
  if (caps.scroll) {
    methods.push(
      fn('__pui_publish_scroll', [selfRef()], undefined, {
        stmts: [
          stmt(
            rMethod(rField(selfPath, 'scroll'), 'publish', [gpuiScrollConfigExpr(b, caps, 'self')])
          ),
        ],
      })
    );
    methods.push(
      // The host puts its scrollbars on it, and brings its own content into view.
      pubFn('scroll_handle', [selfRef()], rType('g::ScrollHandle'), {
        stmts: [],
        tail: rMethod(rField(selfPath, 'scroll'), 'gpui_handle'),
      })
    );
    if (caps.scroll.publish) {
      const facts = rPath('facts');
      const axis = (name: string) =>
        ['position', 'visible_ratio', 'can_scroll_before', 'can_scroll_after'].map((field) =>
          rField(rField(facts, name), field)
        );
      methods.push(
        fn(
          '__pui_scroll_sample',
          [selfRef(true), param('cx', cxType), param('facts', rType('p::scroll::SurfaceFacts'))],
          undefined,
          {
            stmts: [
              ...(scoped ? [retiredGuard()] : []),
              // In the order of SCROLL_FACTS.
              dispatchEntry(
                ctx,
                caps.scroll.publish,
                [
                  rCall('String::from', [rStr('both')]),
                  rCall('String::from', [rStr('system')]),
                  rField(facts, 'scrolling'),
                  ...axis('horizontal'),
                  ...axis('vertical'),
                ],
                selfPath
              ),
            ],
          }
        )
      );
    }
    if (caps.scroll.callback) {
      const cbFn = body.behaviors.find((f) => f.binding.id === caps.scroll!.callback)!;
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
          position: 'position',
          viewportRatio: 'viewport_ratio',
          atStart: 'at_start',
          atEnd: 'at_end',
        };
        sampleStmts.push({
          kind: 'let',
          pat: rIdent('sample'),
          init: {
            kind: 'struct',
            path: path(b.types.names[index]!),
            fields: record.fields.map((field, j) => ({
              name: members[j]!,
              value: rField(rPath('sample'), rustField[field.name]!),
            })),
          },
        });
        args = [rPath('sample')];
      }
      sampleStmts.push(dispatchEntry(ctx, caps.scroll.callback, args, selfPath));
      methods.push(
        fn(
          '__pui_scroll_sample',
          [selfRef(true), param('cx', cxType), param('sample', rType('p::scroll::ScrollSample'))],
          undefined,
          { stmts: sampleStmts }
        )
      );
    }
  }
  if (caps.media) {
    const media = caps.media;
    methods.push(
      fn('__pui_sync_media', [selfRef(true), param('cx', cxType)], undefined, {
        stmts: [
          { kind: 'let', pat: rIdent('config'), init: gpuiMediaConfigExpr(b, media) },
          stmt(rMethod(rField(selfPath, 'media'), 'sync', [rPath('config'), cx])),
        ],
      })
    );
    if (media.callback) {
      const facts = rPath('facts');
      let payload: Expr = facts;
      if (media.kind === 'file-picker') {
        const type = body.behaviors.find((f) => f.binding.id === media.callback)!.params[0]!.type;
        const index = b.types.index(type);
        payload = {
          kind: 'struct',
          path: path(b.types.names[index]!),
          fields: b.types.record(type).fields.map((field, j) => ({
            name: b.types.members[index]![j]!,
            value: rField(facts, field.name === 'totalBytes' ? 'total_bytes' : field.name),
          })),
        };
      }
      methods.push(
        fn(
          '__pui_media_event',
          [
            selfRef(true),
            param('cx', cxType),
            param(
              'facts',
              rType(media.kind === 'image-view' ? 'String' : 'p::media::FileSelection')
            ),
          ],
          undefined,
          {
            stmts: [
              ...(scoped ? [retiredGuard()] : []),
              dispatchEntry(ctx, media.callback, [payload], selfPath),
            ],
          }
        )
      );
    }
  }
  if (caps.textControl) {
    const tc = caps.textControl;
    methods.push(
      fn('__pui_sync_text_control', [selfRef(), param('cx', cxType)], undefined, {
        stmts: [
          stmt(
            rMethod(rField(selfPath, 'text_control'), 'sync', [
              gpuiTextControlConfigExpr(b, caps, 'self'),
              cx,
            ])
          ),
        ],
      })
    );
    const events = rPath('events');
    const editor = rField(selfPath, 'text_control');
    const deliver: Stmt[] = tc.callback
      ? [
          { kind: 'let', pat: rIdent('snapshot'), init: rMethod(editor, 'begin_edit_callback') },
          stmt({
            kind: 'for',
            pat: rIdent('facts'),
            iter: events,
            body: { stmts: [stmt(rMethod(selfPath, '__pui_text_edit', [cx, rPath('facts')]))] },
          }),
          stmt(rMethod(editor, 'end_edit_callback', [rPath('snapshot')])),
        ]
      : [];
    methods.push(
      fn(
        '__pui_text_events',
        [
          selfRef(true),
          param('events', rType('Vec', [rType('p::text_control::ProtoTextEditFacts')])),
          param('cx', cxType),
        ],
        undefined,
        {
          stmts: [
            stmt({
              kind: 'if',
              cond: { kind: 'unary', op: '!', expr: rMethod(events, 'is_empty') },
              then: {
                stmts: [
                  ...deliver,
                  stmt(rMethod(editor, 'schedule_controlled_restore', [cx])),
                  notify,
                ],
              },
            }),
          ],
        }
      ),
      fn('__pui_text_blur', [selfRef(true), param('cx', cxType)], undefined, {
        stmts: [
          ...(scoped ? [retiredGuard()] : []),
          { kind: 'let', pat: rIdent('events'), init: rMethod(editor, 'handle_blur', [cx]) },
          stmt(rMethod(selfPath, '__pui_text_events', [events, cx])),
        ],
      })
    );

    if (tc.callback) {
      const cbFn = body.behaviors.find((f) => f.binding.id === tc.callback)!;
      const editStmts: Stmt[] = [...(scoped ? [retiredGuard()] : [])];
      let args: Expr[] = [];
      if (cbFn.params.length === 1) {
        const paramType = cbFn.params[0]!.type;
        const index = b.types.index(paramType);
        const record = b.types.record(paramType);
        const members = b.types.members[index]!;
        const buildOption = (
          optType: ValueType,
          source: Expr,
          buildInner: (v: Expr, innerType: ValueType) => Expr
        ): Expr => {
          const optIdx = b.types.index(optType);
          const optName = b.types.names[optIdx]!;
          const tagged = b.types.data(optType);
          if (!tagged || tagged.kind !== 'tagged') {
            throw new Error('GPUI text-edit option field is not a tagged enum');
          }
          const noneCaseIdx = tagged.cases.findIndex((c) => c.tag === 'none');
          const someCaseIdx = tagged.cases.findIndex((c) => c.tag === 'some');
          const nonePayloadIdx = b.types.index(tagged.cases[noneCaseIdx]!.payload);
          const somePayloadType = tagged.cases[someCaseIdx]!.payload;
          const somePayloadIdx = b.types.index(somePayloadType);
          const someRecord = b.types.record(somePayloadType);
          const someMember = b.types.members[somePayloadIdx]![0]!;
          const someFieldType = someRecord.fields[0]!.type;
          return {
            kind: 'match',
            on: source,
            arms: [
              {
                pat: somePat(rIdent('v')),
                body: rCall(`${optName}::Case${someCaseIdx}`, [
                  {
                    kind: 'struct',
                    path: path(b.types.names[somePayloadIdx]!),
                    fields: [{ name: someMember, value: buildInner(rPath('v'), someFieldType) }],
                  },
                ]),
              },
              {
                pat: nonePat,
                body: rCall(`${optName}::Case${noneCaseIdx}`, [
                  { kind: 'struct', path: path(b.types.names[nonePayloadIdx]!), fields: [] },
                ]),
              },
            ],
          };
        };
        const buildSelection = (selExpr: Expr, selType: ValueType): Expr => {
          const selIdx = b.types.index(selType);
          const selRec = b.types.record(selType);
          const selMembers = b.types.members[selIdx]!;
          return {
            kind: 'struct',
            path: path(b.types.names[selIdx]!),
            fields: selRec.fields.map((field, j) => ({
              name: selMembers[j]!,
              value:
                field.name === 'direction'
                  ? rCall('String::from', [rField(selExpr, 'direction')])
                  : rField(selExpr, field.name),
            })),
          };
        };
        editStmts.push({
          kind: 'let',
          pat: rIdent('facts'),
          init: {
            kind: 'struct',
            path: path(b.types.names[index]!),
            fields: record.fields.map((field, j) => {
              const member = members[j]!;
              if (field.name === 'type')
                return {
                  name: member,
                  value: rCall('String::from', [rField(rPath('facts'), 'kind')]),
                };
              if (field.name === 'value')
                return { name: member, value: rField(rPath('facts'), 'value') };
              if (field.name === 'composing')
                return { name: member, value: rField(rPath('facts'), 'composing') };
              if (field.name === 'data')
                return {
                  name: member,
                  value: buildOption(field.type, rField(rPath('facts'), 'data'), (v) => v),
                };
              if (field.name === 'inputType')
                return {
                  name: member,
                  value: buildOption(field.type, rField(rPath('facts'), 'input_type'), (v) => v),
                };
              if (field.name === 'selection')
                return {
                  name: member,
                  value: buildOption(
                    field.type,
                    rField(rPath('facts'), 'selection'),
                    buildSelection
                  ),
                };
              throw new Error(`GPUI text-edit facts has unknown field "${field.name}"`);
            }),
          },
        });
        args = [rPath('facts')];
      }
      editStmts.push(dispatchEntry(ctx, tc.callback, args, selfPath));
      methods.push(
        fn(
          '__pui_text_edit',
          [
            selfRef(true),
            param('cx', cxType),
            param('facts', rType('p::text_control::ProtoTextEditFacts')),
          ],
          undefined,
          { stmts: editStmts }
        )
      );
    }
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
  if (caps.controlLabel && !caps.controlLabel.pair)
    methods.push(...controlLabelMethods(!scoped && !rooted));
  return methods;
}
