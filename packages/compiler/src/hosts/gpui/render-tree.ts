/**
 * GPUI render tree and `impl g::Render` lowering: SVG geometry builders, recursive view element
 * construction, pointer/key/boundary listeners, host statements, geometry & epoch wrapping.
 */
import { gpuiEdgeStmt, gpuiPresenceStmt } from './layer-place.ts';
import {
  hasSlot,
  type EventConnection,
  type GeometryChoice,
  type HtmlView,
  type SourceSpan,
  type SvgView,
  capabilityOf,
  type ViewNode,
} from '../../ir.ts';
import { svgAttributeName } from '../../capabilities.ts';
import {
  GPUI_GLOBAL_POINTER_EVENTS,
  GPUI_POINTER_EVENTS,
} from '../../targets/gpui-capabilities.ts';
import {
  path,
  type Block,
  type Expr,
  type Item,
  type Stmt,
  type Type,
} from '../../emit/rust-ast.ts';
import {
  rBool,
  rBorrow,
  rBin,
  rCall,
  rDeref,
  rField,
  rIdent,
  rMethod,
  rPath,
  rStr,
  rType,
} from '../../emit/rust-data.ts';
import {
  applyGpuiPostChildCapabilities,
  applyGpuiPreChildCapabilities,
  bindGpuiElementEvents,
  capInput,
  gpuiActivationSurface,
  gpuiAxisOptionsExpr,
  gpuiChangingRole,
  gpuiClicks,
  gpuiClosure as closure,
  gpuiDisabledFn,
  gpuiDoublePress,
  gpuiElementRole,
  gpuiManagesFocus,
  gpuiNamedByContent,
  gpuiNamesItself,
  gpuiNeedsStatefulId,
  gpuiDismissible,
  gpuiPortal,
  gpuiPortalled,
  gpuiPositioned,
  gpuiPreferenceStmts,
  gpuiRovingConfigExpr,
  gpuiSurfaceStmts,
  pressCommitBinding,
  wrapGpuiElement,
  gpuiHasTransition,
  gpuiMotionStmt,
} from '../gpui-bindings.ts';
import { focusTarget, presentControlLabel, presentsLabel } from '../gpui-control-label.ts';
import { contextMenuKeys, contextMenuPlace, contextMenuStmts } from './context-menu.ts';
import type { GpuiComponentContext } from './component-context.ts';
import { dispatchEntry, eventStatements } from './render-events.ts';
import {
  cx,
  cxType,
  elementId,
  fn,
  mutBorrow,
  node,
  param,
  returnStmt,
  selfPath,
  selfRef,
  setNode,
  stmt,
  tuplePat,
} from './rust-ast-helpers.ts';

const RENDER_TRAITS = [
  'InteractiveElement',
  'IntoElement',
  'ParentElement',
  'StatefulInteractiveElement',
  'Styled',
];

const svgHtmlView = (source: SourceSpan): HtmlView => ({
  kind: 'element',
  tag: 'div',
  children: [],
  source,
});

function svgGeometry(ctx: GpuiComponentContext, view: SvgView): Expr {
  let out: Expr = rCall('p::SvgBuilder::new', [rStr(view.tag)]);
  for (const attribute of view.attributes) {
    out = rMethod(out, 'attr', [
      rStr(svgAttributeName(attribute.name)),
      ctx.b.value(attribute.fn, 'self').e,
    ]);
  }
  for (const child of view.children) {
    out = rMethod(out, 'child', [
      child.kind === 'svg' ? svgGeometry(ctx, child) : svgChoice(ctx, child),
    ]);
  }
  return out;
}

function svgChoice(ctx: GpuiComponentContext, view: GeometryChoice): Expr {
  const selector = ctx.b.value(view.selector, 'self');
  const selected = selector.owned ? rMethod(selector.e, 'as_str') : selector.e;
  const cases = view.cases.map((arm) => {
    let out: Expr = rCall('p::SvgBuilder::new', [rStr('g')]);
    for (const child of arm.children)
      out = rMethod(out, 'child', [
        child.kind === 'svg' ? svgGeometry(ctx, child) : svgChoice(ctx, child),
      ]);
    return {
      pat: { kind: 'lit' as const, value: { kind: 'str' as const, value: arm.key } },
      body: out,
    };
  });
  return {
    kind: 'match',
    on: selected,
    arms: [
      ...cases,
      {
        pat: { kind: 'wild' as const },
        body: rCall('p::SvgBuilder::new', [rStr('g')]),
      },
    ],
  };
}

function svgElement(ctx: GpuiComponentContext, view: SvgView | GeometryChoice): Expr {
  const geometry = view.kind === 'svg' ? svgGeometry(ctx, view) : svgChoice(ctx, view);
  return rMethod(geometry, 'build');
}

/** Build `impl g::Render for <N>` and the component's view element tree. */
export function buildRenderImpl(ctx: GpuiComponentContext): Item {
  const {
    b,
    body,
    N,
    x,
    scoped,
    cleanup,
    leased,
    hasGeometry,
    hasAxis,
    hasScroll,
    caps,
    focus,
    slotNames,
    anatomy,
    inactive,
  } = ctx;

  // Render tree: text values are read first, then element builders in view order.
  // Text under a button is its bare label child and names it unless `accessible.name` overrides.
  const texts: Stmt[] = [];
  const labels: string[] = [];
  let seq = 0;
  let childSeq = 0;

  // A handle that stops being focusable also gives up the focus it has.
  const hostStmts: Stmt[] = [
    ...gpuiPreferenceStmts(caps, (fnId, args, owner) => dispatchEntry(ctx, fnId, args, owner)),
    ...(caps.media ? [stmt(rMethod(selfPath, '__pui_sync_media', [cx]))] : []),
    ...(caps.textControl
      ? [
          stmt(rMethod(selfPath, '__pui_sync_text_control', [cx])),
          stmt(
            rMethod(rField(selfPath, 'text_control'), 'watch_blur', [
              rBorrow(rField(selfPath, 'focus_handle')),
              rPath('window'),
              cx,
              rPath('Self::__pui_text_blur'),
            ])
          ),
        ]
      : []),
    ...(caps.focus ? caps.focusBlocks : []).map((block) =>
      stmt({
        kind: 'if',
        cond: {
          kind: 'binary',
          op: '&&',
          left: b.value(block, 'self').e,
          right: rMethod(rField(selfPath, 'focus_handle'), 'is_focused', [rPath('window')]),
        },
        then: { stmts: [stmt(rMethod(rPath('window'), 'blur', [cx]))] },
      })
    ),
    ...(caps.focusPublish
      ? [
          stmt(
            rMethod(rField(selfPath, 'focus_events'), 'watch', [
              rBorrow(rField(selfPath, 'focus_handle')),
              rPath('window'),
              cx,
              rPath('Self::__pui_focus_changed'),
            ])
          ),
        ]
      : []),
    ...(caps.focusEntry
      ? [
          stmt(
            rMethod(rField(selfPath, 'focus_entry'), 'watch', [
              rBorrow(rField(selfPath, 'focus_handle')),
              cx,
            ])
          ),
        ]
      : []),
    ...(caps.rovingMember
      ? [
          stmt({
            kind: 'if',
            cond: { kind: 'unary', op: '!', expr: inactive(selfPath) },
            then: {
              stmts: [
                stmt(
                  rCall('p::roving_register', [
                    rBorrow(rField(selfPath, 'roving_group')),
                    rMethod(cx, 'entity_id'),
                    rBorrow(rField(selfPath, 'focus_handle')),
                    caps.focusDisabled ? b.value(caps.focusDisabled, 'self').e : rBool(false),
                    caps.rovingMember.selected
                      ? b.value(caps.rovingMember.selected, 'self').e
                      : rBool(false),
                    caps.rovingMember.active
                      ? b.value(caps.rovingMember.active, 'self').e
                      : rBool(false),
                    cx,
                  ])
                ),
                stmt(
                  rCall('p::roving_tab_stop', [
                    rBorrow(rField(selfPath, 'roving_group')),
                    rMethod(cx, 'entity_id'),
                    rBorrow(rField(selfPath, 'focus_handle')),
                    rPath('window'),
                    cx,
                    rBool(true),
                  ])
                ),
              ],
            },
          }),
        ]
      : []),
  ];

  // The text of an accessible part, which names or describes its root.
  const partText = rPath('part_text');
  // A part and a label hand their text on, also a bare string that the caller puts in the slot.
  const holdsText =
    anatomy.accessibleParts.length > 0 ||
    (caps.controlLabel?.role === 'label' && Boolean(caps.controlLabel.opaqueText));
  const slotCall = rCall('content', [rPath('window'), cx]);
  const content = rMethod(rMethod(rField(selfPath, 'content'), 'as_ref'), 'map', [
    closure(
      ['content'],
      holdsText
        ? rCall('ap::slot_text', [slotCall, mutBorrow(partText)])
        : slotNames
          ? rCall('p::slot_text', [slotCall])
          : slotCall
    ),
  ]);
  type GpuiChildDraw =
    | { multi: boolean; expr: Expr; text?: string }
    | {
        choice: true;
        selector: string;
        whenTrue: readonly GpuiChildDraw[];
        whenFalse: readonly GpuiChildDraw[];
      };

  const scrollHandle = rMethod(rField(selfPath, 'scroll'), 'handle');
  let scrollFrame = scrollHandle;
  const element = (view: ViewNode, root: boolean, inButton: boolean): Block => {
    const svgView = view.kind === 'svg' ? view : undefined;
    const geometryChoice = view.kind === 'geometry-choice' ? view : undefined;
    const geometryView = svgView ?? geometryChoice;
    const i = seq++;
    const id = i === 0 ? body.name : `${body.name}/${i}`;
    const el = geometryView ? svgHtmlView(geometryView.source) : (view as HtmlView);
    const rootConnections = root ? (body.connections ?? []) : [];
    const presses = rootConnections.filter((c) => !c.scope && c.event === 'press.commit');
    const pointerConnections = rootConnections.filter(
      (c) => !c.scope && GPUI_POINTER_EVENTS.has(c.event)
    );
    const localKeyDowns = rootConnections.filter((c) => !c.scope && c.event === 'key.down');
    const localKeyUps = rootConnections.filter((c) => !c.scope && c.event === 'key.up');
    const globalPointers = rootConnections.filter(
      (c) => Boolean(c.scope) && GPUI_GLOBAL_POINTER_EVENTS.has(c.event)
    );
    // The support crate receives these in an element around the root and finds it by its id.
    const enters = pointerConnections.filter((c) => c.event === 'pointer.enter');
    const leaves = pointerConnections.filter((c) => c.event === 'pointer.leave');
    const cancels = rootConnections.filter((c) => !c.scope && c.event === 'press.cancel');
    const pointerCancels = pointerConnections.filter((c) => c.event === 'pointer.cancel');
    const globalKeys = rootConnections.filter((c) => c.scope && c.event === 'key.down');
    const wrapped =
      cancels.length > 0 ||
      globalKeys.length > 0 ||
      globalPointers.some((c) => c.event === 'pointer.cancel');
    const button = gpuiActivationSurface(el, root, presses, caps);
    const role = gpuiElementRole(el, root, presses, caps);
    const namedByContent = gpuiNamedByContent(el, root, role, caps);
    const clicks = gpuiClicks(el, root, presses, caps);
    const disabledFn = gpuiDisabledFn(el, root, caps);
    const controlLabel = root ? caps.controlLabel : undefined;
    const labelRoot = presentsLabel(controlLabel, button);
    const singleText = namedByContent || inButton || labelRoot;
    const named = labels.length;
    const buildChild = (child: ViewNode): GpuiChildDraw => {
      if (child.kind === 'view-choice')
        return {
          choice: true,
          selector: child.selector,
          whenTrue: child.whenTrue.map(buildChild),
          whenFalse: child.whenFalse.map(buildChild),
        };
      if (child.kind === 'child') {
        seq++;
        const ci = childSeq++;
        return {
          multi: true,
          expr: rMethod(rMethod(rField(selfPath, `child_${ci}`), 'as_ref'), 'map', [
            {
              kind: 'closure',
              params: [{ pat: tuplePat({ kind: 'wild' }, rIdent('c')) }],
              body: rMethod(rPath('c'), 'clone'),
            },
          ]),
        };
      }
      if (child.kind === 'slot') return { multi: true, expr: content };
      if (child.kind === 'text') {
        const t = seq++;
        const name = `text_${t}`;
        texts.push({
          kind: 'let',
          pat: rIdent(name),
          init: rCall('Str::from', [b.value(child.value, 'self').e]),
        });
        if (singleText) {
          labels.push(name);
          return { multi: false, expr: rPath(name), text: name };
        }
        return {
          multi: false,
          expr: rCall('g::Text::new', [elementId(x.text(`${body.name}/${t}`)), rPath(name)]),
          text: name,
        };
      }
      return {
        multi: false,
        expr: { kind: 'block', block: element(child, false, singleText) },
      };
    };
    const children: GpuiChildDraw[] = geometryView
      ? [{ multi: false, expr: svgElement(ctx, geometryView), text: undefined }]
      : root && el.tag === 'native-control' && caps.textControl
        ? [
            {
              multi: false,
              expr: rMethod(rField(selfPath, 'text_control'), 'element', [
                rBorrow(rField(selfPath, 'focus_handle')),
              ]),
            },
          ]
        : el.children.map(buildChild);
    const ownText = labels.slice(named);
    const label = namedByContent ? ownText : [];
    if (!inButton) labels.length = named;
    const before: Stmt[] = [];
    let base: Expr = rCall('g::div');
    if (el.tag === 'span' || el.tag === 'i') base = rMethod(rMethod(base, 'flex'), 'flex_row');
    if (gpuiNeedsStatefulId(el, root, presses, caps) || pointerConnections.length > 0 || wrapped) {
      base = rMethod(base, 'id', [
        { kind: 'tuple', items: [x.text(id), rMethod(cx, 'entity_id')] },
      ]);
      const changing = root ? caps.accessibleRole : undefined;
      if (role && changing) before.push(...gpuiChangingRole(b, role, changing, '__pui_role'));
      if (role) base = rMethod(base, 'role', [rPath(changing ? '__pui_role' : `g::Role::${role}`)]);
    }
    if (root && caps.scroll) {
      base = rMethod(
        base,
        {
          horizontal: 'overflow_x_scroll',
          vertical: 'overflow_y_scroll',
          both: 'overflow_scroll',
        }[caps.scroll.axis]
      );
      base = rMethod(base, 'track_scroll', [
        rBorrow(rMethod(rField(selfPath, 'scroll'), 'gpui_handle')),
      ]);
    }
    const lines: Stmt[] = [...before, { kind: 'let', pat: rIdent('node', true), init: base }];
    const pointerInputs = (): Stmt[] => {
      if (!root || (!pointerConnections.length && !localKeyDowns.length && !localKeyUps.length))
        return [];
      const unavailable: Expr[] = [
        ...(scoped ? [inactive(rPath('view'))] : []),
        ...(disabledFn ? [b.value(disabledFn, 'view').e] : []),
      ];
      const guard = unavailable.length
        ? unavailable.reduce((a, c) => ({ kind: 'binary', op: '||', left: a, right: c }))
        : undefined;
      const inputs: Stmt[] = [];
      const eventListener = (
        event: string,
        eventType: Type,
        connections: readonly EventConnection[]
      ): Expr =>
        rMethod(cx, 'listener', [
          {
            kind: 'closure',
            params: [
              { pat: rIdent('view') },
              { pat: rIdent('ev'), type: { kind: 'ref', to: eventType } },
              { pat: rIdent('window') },
              { pat: rIdent('cx') },
            ],
            body: {
              kind: 'block',
              block: { stmts: eventStatements(ctx, event, connections, guard) },
            },
          },
        ]);
      if (localKeyDowns.length)
        inputs.push(
          setNode(
            rMethod(node, 'on_key_down', [
              eventListener('key.down', rType('g::KeyDownEvent'), localKeyDowns),
            ])
          )
        );
      if (localKeyUps.length)
        inputs.push(
          setNode(
            rMethod(node, 'on_key_up', [
              eventListener('key.up', rType('g::KeyUpEvent'), localKeyUps),
            ])
          )
        );
      for (const [event, method, eventType] of [
        ['pointer.down', 'on_any_mouse_down', 'g::MouseDownEvent'],
        ['pointer.move', 'on_mouse_move', 'g::MouseMoveEvent'],
      ] as const) {
        const connections = pointerConnections.filter((c) => c.event === event);
        if (connections.length)
          inputs.push(
            setNode(rMethod(node, method, [eventListener(event, rType(eventType), connections)]))
          );
      }
      const up = pointerConnections.filter((c) => c.event === 'pointer.up');
      if (up.length)
        inputs.push(
          stmt(
            rMethod(rMethod(node, 'interactivity'), 'on_any_mouse_up', [
              eventListener('pointer.up', rType('g::MouseUpEvent'), up),
            ])
          )
        );
      return inputs;
    };
    lines.push(...applyGpuiPreChildCapabilities(b, el, root, label, caps, scoped, `${id}/style`));
    if (!scoped) {
      lines.push(...bindGpuiElementEvents(b, el, root, button, disabledFn, clicks, caps));
      lines.push(...pointerInputs());
    } else {
      // A button is focusable and commits on click unless its disabled value holds, which the
      // listener reads again from the view it is delivered to.
      const inputs: Stmt[] = [];
      if (button && !el.tabIndex && !gpuiManagesFocus(root, caps))
        inputs.push(setNode(rMethod(node, 'tab_index', [{ kind: 'int', value: 0 }])));
      if (clicks.length) {
        const unavailable: Expr[] = [
          ...(scoped ? [inactive(rPath('view'))] : []),
          ...(disabledFn ? [b.value(disabledFn, 'view').e] : []),
        ];
        const guard: Stmt[] = unavailable.length
          ? [
              stmt({
                kind: 'if',
                cond: unavailable.reduce((a, c) => ({
                  kind: 'binary',
                  op: '||',
                  left: a,
                  right: c,
                })),
                then: { stmts: [returnStmt()] },
              }),
            ]
          : [];
        const bindings = clicks.map((fnId, k) =>
          pressCommitBinding(b, fnId, rPath('ev'), `__pui_press_${k}`)
        );
        const doubled = gpuiDoublePress(body, root, (fn) => dispatchEntry(ctx, fn, []));
        const listener: Expr = {
          kind: 'closure',
          params: [
            { pat: rIdent('view') },
            {
              pat:
                doubled.length || bindings.some((binding) => binding.args.length)
                  ? rIdent('ev')
                  : { kind: 'wild' },
              type: { kind: 'ref', to: rType('g::ClickEvent') },
            },
            { pat: { kind: 'wild' } },
            { pat: rIdent('cx') },
          ],
          body: {
            kind: 'block',
            block: {
              stmts: [
                ...guard,
                ...clicks.flatMap((fnId, k) => [
                  ...bindings[k]!.stmts,
                  dispatchEntry(ctx, fnId, bindings[k]!.args),
                ]),
                ...doubled,
              ],
            },
          },
        };
        inputs.push(setNode(rCall('p::on_press', [node, rMethod(cx, 'listener', [listener])])));
      }
      inputs.push(...pointerInputs());
      if (disabledFn) {
        lines.push({ kind: 'let', pat: rIdent('disabled'), init: b.value(disabledFn, 'self').e });
        if (inputs.length)
          lines.push(
            stmt({
              kind: 'if',
              cond: { kind: 'unary', op: '!', expr: rPath('disabled') },
              then: { stmts: inputs },
            })
          );
      } else lines.push(...inputs);
    }
    if (root && el.tag === 'native-control' && caps.textControl) {
      const view = rPath('view');
      for (const mouse of [true, false]) {
        const args = [
          rPath('ev'),
          ...(mouse ? [rBorrow(rField(view, 'focus_handle'))] : []),
          rPath('window'),
          cx,
        ];
        const body: Stmt[] = [];
        if (scoped)
          body.push(stmt({ kind: 'if', cond: inactive(view), then: { stmts: [returnStmt()] } }));
        const method = mouse ? 'mouse_down' : 'key_down';
        body.push(
          {
            kind: 'let',
            pat: rIdent('events'),
            init: rMethod(rField(view, 'text_control'), `handle_${method}`, args),
          },
          stmt(rMethod(view, '__pui_text_events', [rPath('events'), cx]))
        );
        const listener: Expr = {
          kind: 'closure',
          params: [
            { pat: rIdent('view') },
            {
              pat: rIdent('ev'),
              type: { kind: 'ref', to: rType(mouse ? 'g::MouseDownEvent' : 'g::KeyDownEvent') },
            },
            { pat: rIdent('window') },
            { pat: rIdent('cx') },
          ],
          body: { kind: 'block', block: { stmts: body } },
        };
        lines.push(
          setNode(
            rMethod(node, `on_${method}`, [
              ...(mouse ? [rPath('g::MouseButton::Left')] : []),
              rMethod(cx, 'listener', [listener]),
            ])
          )
        );
      }
      lines.push(
        setNode(
          rCall('p::text_control::text_control_selection', [
            node,
            rBorrow(rField(rPath('self'), 'text_control')),
          ])
        )
      );
    }
    if (root && caps.roving) {
      const listener: Expr = {
        kind: 'closure',
        params: [
          { pat: rIdent('view') },
          { pat: rIdent('ev'), type: { kind: 'ref', to: rType('g::KeyDownEvent') } },
          { pat: rIdent('window') },
          { pat: rIdent('cx') },
        ],
        body: {
          kind: 'block',
          block: {
            stmts: [
              stmt({
                kind: 'if',
                cond: rCall('p::roving_key_down', [
                  rBorrow(rField(rPath('view'), 'roving_group')),
                  rPath('ev'),
                  rPath('window'),
                  rPath('cx'),
                ]),
                then: {
                  stmts: [
                    stmt(rMethod(rPath('window'), 'prevent_default')),
                    stmt(rMethod(rPath('cx'), 'stop_propagation')),
                  ],
                },
              }),
            ],
          },
        },
      };
      lines.push(setNode(rMethod(node, 'on_key_down', [rMethod(cx, 'listener', [listener])])));
    }
    if (root && caps.contextMenu) lines.push(contextMenuKeys());
    lines.push(...applyGpuiPostChildCapabilities(b, root, caps), ...gpuiSurfaceStmts(root, caps));
    if (root && caps.media) {
      lines.push(
        setNode(
          rMethod(rField(selfPath, 'media'), 'render', [
            node,
            rPath('window'),
            cx,
            caps.media.callback ? rCall('Some', [rPath('Self::__pui_media_event')]) : rPath('None'),
          ])
        )
      );
    }
    const associationGuard = [
      ...(scoped ? [inactive(rPath('view'))] : []),
      ...(disabledFn ? [b.value(disabledFn, 'view').e] : []),
    ];
    const association =
      controlLabel &&
      presentControlLabel(
        b,
        controlLabel,
        ownText,
        labelRoot ? role : undefined,
        controlLabel.activate
          ? [
              ...(associationGuard.length
                ? [
                    stmt({
                      kind: 'if',
                      cond: associationGuard.reduce((a, c) => ({
                        kind: 'binary',
                        op: '||',
                        left: a,
                        right: c,
                      })),
                      then: { stmts: [returnStmt()] },
                    }),
                  ]
                : []),
              ...(focus ? [focusTarget()] : []),
              dispatchEntry(ctx, controlLabel.activate),
            ]
          : []
      );
    if (association) lines.push(...association.stmts);
    // After the keys of the prototype, which can take one first.
    if (root && caps.scroll)
      lines.push(
        setNode(
          rMethod(node, 'on_key_down', [
            rMethod(rField(selfPath, 'scroll'), 'keys', [rMethod(cx, 'entity_id')]),
          ])
        )
      );
    const first = children[0];
    const trackHead =
      root &&
      caps.scroll?.preserveAnchor &&
      first &&
      ('choice' in first || (first.multi && children.length > 1));
    if (trackHead) {
      lines.push({ kind: 'let', pat: rIdent('__pui_scroll', true), init: scrollHandle });
      scrollFrame = rPath('__pui_scroll');
    }
    let site = 0;
    const drawChildren = (draws: readonly GpuiChildDraw[]): Stmt[] =>
      draws.flatMap((child) =>
        'choice' in child
          ? [
              stmt({
                kind: 'if',
                cond: b.value(child.selector, 'self').e,
                then: { stmts: drawChildren(child.whenTrue) },
                else: { stmts: drawChildren(child.whenFalse) },
              }),
            ]
          : [
              ...(holdsText && child.text
                ? [stmt(rMethod(partText, 'push_str', [rBorrow(rPath(child.text))]))]
                : []),
              setNode(
                rMethod(node, child.multi ? 'children' : 'child', [
                  trackHead
                    ? rMethod(scrollFrame, child.multi ? 'optional_child' : 'child', [
                        { kind: 'int', value: site++ },
                        child.expr,
                      ])
                    : child.expr,
                ])
              ),
            ]
      );
    const drawn = drawChildren(children);
    if (root && caps.presence)
      lines.push(stmt({ kind: 'if', cond: rPath('__pui_present'), then: { stmts: drawn } }));
    else lines.push(...drawn);
    const plain = wrapGpuiElement(
      b,
      root,
      disabledFn,
      clicks.length > 0,
      caps,
      gpuiNamesItself(el, root, role, caps),
      association?.wrap
    );
    let tail = plain;
    /** A window listener on the view, which stops listening while it is unavailable. */
    const windowListener = (event: string, eventType: Type, run: Stmt[] | Expr): Expr => {
      const unavailable: Expr[] = [
        ...(scoped ? [inactive(rPath('view'))] : []),
        ...(disabledFn ? [b.value(disabledFn, 'view').e] : []),
      ];
      const guard: Stmt[] = unavailable.length
        ? [
            stmt({
              kind: 'if',
              cond: unavailable.reduce((a, c) => ({ kind: 'binary', op: '||', left: a, right: c })),
              then: { stmts: [stmt({ kind: 'return' })] },
            }),
          ]
        : [];
      return rMethod(cx, 'listener', [
        {
          kind: 'closure',
          params: [
            { pat: rIdent('view') },
            {
              pat: event === '_' ? { kind: 'wild' } : rIdent(event),
              type: { kind: 'ref', to: eventType },
            },
            { pat: rIdent('window') },
            { pat: rIdent('cx') },
          ],
          body:
            Array.isArray(run) || guard.length
              ? {
                  kind: 'block',
                  block: { stmts: [...guard, ...(Array.isArray(run) ? run : [stmt(run)])] },
                }
              : run,
        },
      ]);
    };
    if (enters.length || leaves.length)
      tail = rCall('p::input_boundary::pointer_boundary', [
        tail,
        windowListener('ev', rType('p::input_boundary::PointerBoundaryEvent'), [
          stmt({
            kind: 'if',
            cond: rField(rPath('ev'), 'entered'),
            then: { stmts: eventStatements(ctx, 'pointer.enter', enters) },
            else: { stmts: eventStatements(ctx, 'pointer.leave', leaves) },
          }),
        ]),
      ]);
    if (globalPointers.length)
      tail = rCall('p::input_boundary::global_pointer_input', [
        tail,
        windowListener('ev', rType('p::input_boundary::GlobalPointerEvent'), {
          kind: 'match',
          on: rField(rPath('ev'), 'kind'),
          arms: [
            ...[...GPUI_GLOBAL_POINTER_EVENTS].map((event) => ({
              pat: { kind: 'lit' as const, value: { kind: 'str' as const, value: event } },
              body: {
                kind: 'block' as const,
                block: {
                  stmts: eventStatements(
                    ctx,
                    event,
                    globalPointers.filter((c) => c.event === event),
                    undefined,
                    true
                  ),
                },
              },
            })),
            { pat: { kind: 'wild' as const }, body: { kind: 'block', block: { stmts: [] } } },
          ],
        }),
      ]);
    // A drag cancels the pointer and its press. Every other interruption cancels the press alone.
    if (cancels.length || pointerCancels.length)
      tail = rCall('p::input_boundary::press_interruption', [
        tail,
        windowListener('ev', rType('p::input_boundary::Interruption'), [
          ...(pointerCancels.length
            ? [
                stmt({
                  kind: 'if',
                  cond: {
                    kind: 'binary',
                    op: '==',
                    left: rDeref(rPath('ev')),
                    right: rPath('p::input_boundary::Interruption::Dragged'),
                  },
                  then: { stmts: eventStatements(ctx, 'pointer.cancel', pointerCancels) },
                }),
              ]
            : []),
          ...eventStatements(ctx, 'press.cancel', cancels),
        ]),
      ]);
    if (globalKeys.length)
      tail = rCall('p::input_boundary::global_keys', [
        tail,
        focus ? rCall('Some', [rMethod(rField(selfPath, 'focus_handle'), 'clone')]) : rPath('None'),
        windowListener(
          'ev',
          rType('p::input_boundary::GlobalKeyEvent'),
          eventStatements(ctx, 'key.down', globalKeys, undefined, true)
        ),
      ]);
    if (root && caps.boundary?.callback) {
      const { callback } = caps.boundary;
      const takes = body.behaviors.find(({ binding }) => binding.id === callback)!.params.length;
      const reason = rPath('reason');
      const observing = capabilityOf(body.capabilities, 'boundary')?.meta?.observation;
      if (observing === 'focus.move')
        tail = rCall('p::dismissal::focus_outside', [
          tail,
          windowListener('_', { kind: 'tuple', items: [] }, [
            dispatchEntry(ctx, callback, [], rPath('view')),
          ]),
        ]);
      else
        tail = gpuiDismissible(
          b,
          caps,
          tail,
          caps.overlay?.regions ? anatomy.regions(caps.overlay.regions) : [],
          windowListener(takes ? 'reason' : '_', rType('String'), [
            ...(takes
              ? [{ kind: 'let' as const, pat: rIdent('reason'), init: rMethod(reason, 'clone') }]
              : []),
            dispatchEntry(ctx, callback, takes ? [reason] : [], rPath('view')),
          ])
        );
    }
    if (tail !== plain && gpuiPortalled(caps)) {
      lines.push({ kind: 'let', pat: rIdent('shown'), init: tail });
      tail = rPath('shown');
    }
    return { stmts: lines, tail: gpuiPortal(b, root, caps, tail) };
  };

  const root: Block =
    body.view.kind === 'slot'
      ? {
          stmts: [],
          tail: rMethod(content, 'unwrap_or_else', [
            closure([], rMethod(rPath('g::Empty'), 'into_any_element')),
          ]),
        }
      : element(body.view, true, false);

  const renderGeometryStmts: Stmt[] = caps.geometry
    ? [
        {
          kind: 'let',
          pat: rIdent('__pui_geometry_revision'),
          init: b.value(caps.geometry.revision, 'self').e,
        },
        stmt(
          rMethod(rField(selfPath, 'view_geometry'), 'publish', [
            rPath('__pui_geometry_revision'),
            caps.geometry.request
              ? b.value(caps.geometry.request, 'self').e
              : rPath('__pui_geometry_revision'),
          ])
        ),
      ]
    : [];

  const renderAxisStmts: Stmt[] = caps.axis
    ? [
        {
          kind: 'let',
          pat: rIdent('__pui_axis_options'),
          init: gpuiAxisOptionsExpr(b, caps, 'self'),
        },
        stmt(rMethod(rField(selfPath, 'view_axis'), 'publish', [rPath('__pui_axis_options')])),
      ]
    : [];

  const renderScrollStmts: Stmt[] = caps.scroll
    ? [stmt(rMethod(selfPath, '__pui_publish_scroll'))]
    : [];

  const joined = b.parts.joins.length > 0 || b.parts.owns.length > 0;
  const { family, geometryRole, originRole, deltaBasisRole } = caps.axis?.regions ?? {};
  const axisBasis = family && geometryRole && anatomy.geometry(family, geometryRole);
  const axisParts = axisBasis || (caps.axis?.regions && anatomy.travel(caps.axis.regions));
  // What a contact begins on and what its way is a share of, around what the axis measures.
  const axisSource = (): Expr => {
    const axis = (name: string, args: Expr[]) => rCall(`p::view_axis::${name}`, args);
    let source = axisBasis
      ? axis('of_part', [axisBasis])
      : (axisParts ?? rPath('p::view_axis::NoTravel'));
    if (originRole) source = axis('from_part', [source, anatomy.parts(family!, originRole)]);
    if (deltaBasisRole) source = axis('share_of', [source, anatomy.parts(family!, deltaBasisRole)]);
    return source;
  };
  const pointed = capInput(caps.positioning, 'x') && !capInput(caps.positioning, 'atPoint');
  const regions = pointed ? undefined : caps.overlay?.regions;
  const anchor = regions && anatomy.anchor(regions);
  const rovingWrapped = Boolean(caps.roving) || Boolean(caps.rovingMember);
  const hosted =
    leased ||
    Boolean(caps.motion) ||
    Boolean(caps.overlay?.edge) ||
    Boolean(caps.presence?.path?.closed.translate) ||
    hasGeometry ||
    hasAxis ||
    hasScroll ||
    Boolean(caps.contextMenu) ||
    joined ||
    rovingWrapped;
  // Both branches below take the one view that was built.
  const shared = scoped && hosted && root.tail!.kind !== 'path';
  const view = shared ? rPath('view') : root.tail!;
  const wrappedTail = (): Expr => {
    let wrapped = anatomy.wrap(view);
    if (caps.axis) {
      const described = originRole ?? deltaBasisRole;
      if (axisParts || described) {
        const name = described ? 'with' : axisBasis ? 'of_part' : 'with_travel';
        wrapped = rCall(`p::view_axis::view_axis_${name}`, [
          wrapped,
          rMethod(rField(selfPath, 'view_axis'), 'handle'),
          rPath('__pui_axis_options'),
          rMethod(cx, 'weak_entity'),
          rMethod(cx, 'entity_id'),
          rPath('Self::__pui_axis_sample'),
          described ? axisSource() : axisParts!,
        ]);
      } else {
        wrapped = rCall('p::view_axis::view_axis', [
          wrapped,
          rMethod(rField(selfPath, 'view_axis'), 'handle'),
          rPath('__pui_axis_options'),
          rMethod(cx, 'weak_entity'),
          rMethod(cx, 'entity_id'),
          rPath('Self::__pui_axis_sample'),
        ]);
      }
    }
    if (caps.contextMenu) wrapped = contextMenuPlace(wrapped);
    if (caps.motion) wrapped = rMethod(rPath('__pui_motion'), 'place', [wrapped]);
    if (caps.overlay?.edge) wrapped = rMethod(rPath('__pui_edge'), 'place', [wrapped]);
    if (caps.presence?.path?.closed.translate)
      wrapped = rMethod(
        caps.overlay?.edge
          ? rMethod(rPath('__pui_path'), 'past', [rMethod(rPath('__pui_edge'), 'outward')])
          : rPath('__pui_path'),
        'place',
        [wrapped]
      );
    if (caps.geometry) {
      const { callback } = caps.geometry;
      const wrap =
        callback && b.info.partActions.has(callback) ? 'view_geometry_with_parts' : 'view_geometry';
      wrapped = rCall(`p::view_geometry::${wrap}`, [
        wrapped,
        rMethod(rField(selfPath, 'view_geometry'), 'handle'),
        rPath('__pui_geometry_revision'),
        rMethod(cx, 'weak_entity'),
        rMethod(cx, 'entity_id'),
        caps.geometry.callback
          ? rCall('Some', [rPath('Self::__pui_geometry_sample')])
          : rPath('None'),
      ]);
    }
    if (leased) {
      const hook = (actions: readonly string[] = []) =>
        actions.length
          ? rCall('Some', [
              closure(['view', 'cx'], {
                kind: 'block',
                block: { stmts: actions.map((id) => dispatchEntry(ctx, id)) },
              }),
            ])
          : rPath('None');
      const hooks = body.mounted?.length || body.updated?.length;
      wrapped = rCall(
        hooks ? 'p::view_epoch::view_epoch_with_hooks' : 'p::view_epoch::view_epoch',
        [
          wrapped,
          rMethod(rField(selfPath, 'view_epoch'), 'clone'),
          rMethod(cx, 'entity'),
          cleanup
            ? rPath('Self::__pui_unmounted')
            : closure(['_', '_'], { kind: 'block', block: { stmts: [] } }),
          ...(hooks ? [hook(body.mounted), hook(body.updated)] : []),
        ]
      );
    }
    if (caps.rovingMember) {
      wrapped = rCall('p::roving_member', [
        wrapped,
        rMethod(rField(selfPath, 'roving_group'), 'clone'),
        rMethod(cx, 'entity_id'),
      ]);
    }
    if (caps.roving) {
      wrapped = rCall('p::roving_root', [
        wrapped,
        rMethod(rField(selfPath, 'roving_group'), 'clone'),
        rPath('__pui_roving_config'),
      ]);
    }
    if (caps.scroll) {
      const { axis, callback, publish, chrome, composed } = caps.scroll;
      const wrap =
        axis === 'both'
          ? 'view_scroll_surface'
          : callback && b.info.partActions.has(callback)
            ? 'view_scroll_with_parts'
            : 'view_scroll';
      wrapped = rCall(`p::scroll::${wrap}`, [
        wrapped,
        scrollFrame,
        rMethod(cx, 'weak_entity'),
        rMethod(cx, 'entity_id'),
        callback || publish ? rCall('Some', [rPath('Self::__pui_scroll_sample')]) : rPath('None'),
      ]);
      if (chrome) wrapped = anatomy.chrome(wrapped, scrollHandle, chrome, composed);
    }
    return wrapped;
  };

  return {
    kind: 'impl',
    trait: path('g::Render'),
    self: rType(N),
    items: [
      fn(
        'render',
        [
          selfRef(true),
          param(
            hasSlot(body.view) ||
              hostStmts.length ||
              anatomy.drawn.length ||
              gpuiHasTransition(body, caps) ||
              caps.motion ||
              caps.overlay?.edge ||
              caps.presence ||
              rovingWrapped
              ? 'window'
              : '_window',
            {
              kind: 'ref',
              mut: true,
              to: rType('g::Window'),
            }
          ),
          param('cx', cxType),
        ],
        { kind: 'impl', bounds: [{ kind: 'path', path: path('g::IntoElement') }] },
        {
          stmts: [
            ...RENDER_TRAITS.map(
              (t): Stmt => ({
                kind: 'item',
                item: { kind: 'use', tree: { path: ['g', t], alias: '_' } },
              })
            ),
            // A fact that is published here can leave a hook for the frame being drawn.
            ...hostStmts,
            ...anatomy.drawn,
            ...renderGeometryStmts,
            ...renderAxisStmts,
            ...contextMenuStmts(ctx),
            ...gpuiMotionStmt(b, caps),
            ...gpuiEdgeStmt(b, caps),
            ...gpuiPresenceStmt(b, caps),
            ...renderScrollStmts,
            ...(caps.roving
              ? [
                  {
                    kind: 'let' as const,
                    pat: rIdent('__pui_roving_config'),
                    init: gpuiRovingConfigExpr(b, caps, 'self'),
                  },
                ]
              : []),
            ...texts,
            ...(holdsText
              ? [
                  {
                    kind: 'let' as const,
                    pat: rIdent('part_text', true),
                    init: rCall('String::new'),
                  },
                ]
              : []),
            ...root.stmts,
            ...(shared ? [{ kind: 'let' as const, pat: rIdent('view'), init: root.tail! }] : []),
          ],
          // View geometry binds layout bounds to revisions; view axis binds captured drag samples;
          // view epoch reports window departure; a part stays joined while its view is drawn.
          tail: hosted
            ? scoped
              ? {
                  kind: 'if',
                  cond: inactive(selfPath),
                  then: {
                    stmts: [],
                    tail: rMethod(gpuiPositioned(b, caps, view, anchor), 'into_any_element'),
                  },
                  else: {
                    stmts: [],
                    tail: rMethod(
                      gpuiPositioned(b, caps, wrappedTail(), anchor),
                      'into_any_element'
                    ),
                  },
                }
              : gpuiPositioned(b, caps, wrappedTail(), anchor)
            : root.tail && gpuiPositioned(b, caps, root.tail, anchor),
        }
      ),
    ],
  };
}
