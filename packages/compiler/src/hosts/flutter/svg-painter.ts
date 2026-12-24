/** Flutter CustomPainter lowering stages: paints, geometry, paint-tree walk, class and layout AST. */
import type { Arg, Class, Expr, Member, Param, Stmt, Type } from '../../emit/dart-ast.ts';
import { LOCAL_RESERVED } from '../../emit/dart-names.ts';
import { NameAllocator } from '../../emit/names.ts';
import type {
  SvgColor,
  SvgDrawing,
  SvgDrawNode,
  SvgMatrix,
  SvgPoint,
  SvgShape,
  SvgSize,
  SvgStroke,
  SvgWidth,
} from '../../svg-drawing.ts';

export interface FlutterSvgHost {
  /** A Flutter library name, prefixed when the library needs it. */
  fw(name: string): string;
  support(name: string): string;
  /** The current value of a behavior, read from the widget's State. */
  value(fn: string): Expr;
}

const name = (n: string): Expr => ({ kind: 'name', name: n });
const member = (on: Expr, n: string): Expr => ({ kind: 'member', on, name: n });
const call = (fn: Expr, args: Arg[] = []): Extract<Expr, { kind: 'call' }> => ({
  kind: 'call',
  fn,
  args,
});
const constant = (fn: Expr, args: Arg[]): Expr => ({ kind: 'call', const: true, fn, args });
const named = (n: string, value: Expr): Arg => ({ kind: 'named', name: n, value });
const bin = (op: Extract<Expr, { kind: 'binary' }>['op'], left: Expr, right: Expr): Expr => ({
  kind: 'binary',
  op,
  left,
  right,
});
const assign = (property: string, value: Expr): Expr => bin('=', name(property), value);
const num = (value: number): Expr =>
  Number.isSafeInteger(value) ? { kind: 'int', value: value || 0 } : { kind: 'double', value };
const run = (expr: Expr): Stmt => ({ kind: 'expr', expr });

interface PaintUse {
  readonly key: string;
  readonly hint: string;
  readonly init: Expr;
  /** The color may be absent or the width zero, so nothing is painted. */
  readonly nullable: boolean;
}

export interface SvgPainterState {
  readonly host: FlutterSvgHost;
  readonly fw: FlutterSvgHost['fw'];
  readonly styled: boolean;
  readonly type: (n: string, nullable?: boolean) => Type;
  readonly context: Expr;
  readonly reserved: string[];
  readonly names: NameAllocator;
  readonly fields: Map<string, { name: string; type: Type; value: Expr }>;
  readonly statics: Member[];
  readonly shared: Map<string, Expr>;
  ambient: boolean;
}

export function createSvgPainterState(host: FlutterSvgHost, styled: boolean): SvgPainterState {
  const { fw } = host;
  const type = (n: string, nullable = false): Type => ({ name: fw(n), nullable });
  const reserved = [
    ...LOCAL_RESERVED,
    'addListener',
    'canvas',
    'hitTest',
    'oldDelegate',
    'paint',
    'removeListener',
    'semanticsBuilder',
    'shouldRebuildSemantics',
    'shouldRepaint',
    'size',
  ];
  const names = new NameAllocator(reserved);
  const fields = new Map<string, { name: string; type: Type; value: Expr }>();
  const context = name('context');
  const statics: Member[] = [];
  const shared = new Map<string, Expr>();
  return {
    host,
    fw,
    styled,
    type,
    context,
    reserved,
    names,
    fields,
    statics,
    shared,
    ambient: false,
  };
}

function svgField(
  state: SvgPainterState,
  hint: string,
  plan: unknown,
  fieldType: Type,
  value: () => Expr
): Expr {
  const { names, fields } = state;
  const key = JSON.stringify([hint, plan]);
  let found = fields.get(key);
  if (!found) {
    found = { name: names.take(hint), type: fieldType, value: value() };
    fields.set(key, found);
  }
  return name(found.name);
}

const svgArgb = (fw: FlutterSvgHost['fw'], value: number): Expr =>
  constant(name(fw('Color')), [name(`0x${value.toString(16).toUpperCase().padStart(8, '0')}`)]);

const dimmed = (value: number, opacity: number) =>
  (Math.round((value >>> 24) * opacity) * 0x1000000 + (value & 0xffffff)) >>> 0;

/** A color while the widget builds; null paints nothing. */
function builtSvgColor(state: SvgPainterState, color: SvgColor): Expr {
  const { host, fw, context } = state;
  if (color === 'none') return { kind: 'null' };
  if (typeof color === 'number') return svgArgb(fw, color);
  state.ambient = true;
  if (color === 'current') return call(name(host.support('protoCurrentColor')), [context]);
  return call(name(host.support('protoSvgColor')), [
    context,
    host.value(color.fn),
    ...(color.inherited === 'none' ? [] : [builtSvgColor(state, color.inherited)]),
  ]);
}

function builtSvgWidth(state: SvgPainterState, width: SvgWidth): Expr {
  const { host } = state;
  return typeof width === 'number'
    ? num(width)
    : call(name(host.support('protoSvgWidth')), [
        host.value(width.fn),
        ...(width.inherited === 1 ? [] : [builtSvgWidth(state, width.inherited)]),
      ]);
}

function svgPaintUse(
  state: SvgPainterState,
  color: SvgColor,
  opacity: number,
  stroke?: SvgStroke
): PaintUse | undefined {
  const { fw, host, type } = state;
  if (color === 'none' || stroke?.width === 0) return undefined;
  const kind = stroke ? 'stroke' : 'fill';
  const key = JSON.stringify([kind, color, opacity, stroke]);
  const width =
    stroke &&
    (typeof stroke.width === 'number'
      ? num(stroke.width)
      : svgField(state, 'strokeWidth', stroke.width, { name: 'double' }, () =>
          builtSvgWidth(state, stroke.width)
        ));
  const cap =
    stroke && stroke.cap !== 'butt' ? member(name(fw('StrokeCap')), stroke.cap) : undefined;
  const join =
    stroke && stroke.join !== 'miter' ? member(name(fw('StrokeJoin')), stroke.join) : undefined;
  if (typeof color === 'object' || typeof stroke?.width === 'object') {
    const value =
      typeof color === 'number'
        ? svgArgb(fw, color)
        : color === 'current'
          ? svgField(state, 'currentColor', color, type('Color'), () => builtSvgColor(state, color))
          : svgField(state, kind, color, type('Color', true), () => builtSvgColor(state, color));
    return {
      key,
      hint: `${kind}Paint`,
      nullable: true,
      init: call(name(host.support(stroke ? 'protoSvgStroke' : 'protoSvgFill')), [
        value,
        ...(width ? [width] : []),
        ...(cap ? [named('cap', cap)] : []),
        ...(join ? [named('join', join)] : []),
        ...(opacity === 1 ? [] : [named('opacity', num(opacity))]),
      ]),
    };
  }
  let value: Expr;
  if (color === 'current') {
    value = svgField(state, 'currentColor', color, type('Color'), () =>
      builtSvgColor(state, color)
    );
    if (opacity !== 1)
      value = call(member(value, 'withValues'), [
        named('alpha', bin('*', member(value, 'a'), num(opacity))),
      ]);
  } else value = svgArgb(fw, dimmed(color, opacity));
  return {
    key,
    hint: `${kind}Paint`,
    nullable: false,
    init: {
      kind: 'cascade',
      on: call(name(fw('Paint'))),
      sections: [
        ...(stroke ? [assign('style', member(name(fw('PaintingStyle')), 'stroke'))] : []),
        assign('color', value),
        ...(width ? [assign('strokeWidth', width)] : []),
        ...(cap ? [assign('strokeCap', cap)] : []),
        ...(join ? [assign('strokeJoin', join)] : []),
      ],
    },
  };
}

function svgOnce(state: SvgPainterState, hint: string, plan: unknown, init: () => Expr): Expr {
  const { names, shared, statics } = state;
  const key = JSON.stringify([hint, plan]);
  let found = shared.get(key);
  if (!found) {
    const constName = `_${names.take(hint)}`;
    statics.push({ kind: 'field', mods: 'static final', name: constName, init: init() });
    shared.set(key, (found = name(constName)));
  }
  return found;
}

const svgOffset = (fw: FlutterSvgHost['fw'], [x, y]: SvgPoint): Expr =>
  constant(name(fw('Offset')), [num(x), num(y)]);
const svgCanvas = (method: string, args: Arg[]) => call(member(name('canvas'), method), args);
const svgRect = (
  fw: FlutterSvgHost['fw'],
  x: number,
  y: number,
  width: number,
  height: number
): Expr =>
  constant(member(name(fw('Rect')), 'fromLTWH'), [num(x), num(y), num(width), num(height)]);

type SvgPathCommand = Extract<SvgShape, { kind: 'path' }>['commands'][number];

function svgPathCommand(state: SvgPainterState, command: SvgPathCommand): Expr {
  const { fw } = state;
  const coordinates = (...points: SvgPoint[]) => points.flat().map(num);
  switch (command.kind) {
    case 'move':
      return call(name('moveTo'), coordinates(command.to));
    case 'line':
      return call(name('lineTo'), coordinates(command.to));
    case 'cubic':
      return call(name('cubicTo'), coordinates(command.a, command.b, command.to));
    case 'quadratic':
      return call(name('quadraticBezierTo'), coordinates(command.a, command.to));
    case 'arc':
      return call(name('arcToPoint'), [
        svgOffset(fw, command.to),
        named(
          'radius',
          command.rx === command.ry
            ? constant(member(name(fw('Radius')), 'circular'), [num(command.rx)])
            : constant(member(name(fw('Radius')), 'elliptical'), [num(command.rx), num(command.ry)])
        ),
        ...(command.rotation ? [named('rotation', num(command.rotation))] : []),
        ...(command.large ? [named('largeArc', { kind: 'bool', value: true })] : []),
        ...(command.sweep ? [] : [named('clockwise', { kind: 'bool', value: false })]),
      ]);
    case 'close':
      return call(name('close'));
  }
}

function svgPath(
  state: SvgPainterState,
  shape: Extract<SvgShape, { kind: 'path' }>,
  evenOdd: boolean
): Expr {
  const { fw } = state;
  return svgOnce(state, 'path', [shape, evenOdd], () => ({
    kind: 'cascade',
    on: call(name(fw('Path'))),
    sections: [
      ...(evenOdd ? [assign('fillType', member(name(fw('PathFillType')), 'evenOdd'))] : []),
      ...shape.commands.map((command): Expr => svgPathCommand(state, command)),
    ],
  }));
}

function drawSvgShape(
  state: SvgPainterState,
  shape: SvgShape,
  evenOdd: boolean,
  paint: Expr
): Stmt {
  const { fw } = state;
  switch (shape.kind) {
    case 'path':
      return run(svgCanvas('drawPath', [svgPath(state, shape, evenOdd), paint]));
    case 'line':
      return run(
        svgCanvas('drawLine', [svgOffset(fw, shape.from), svgOffset(fw, shape.to), paint])
      );
    case 'ellipse':
      return run(
        shape.rx === shape.ry
          ? svgCanvas('drawCircle', [svgOffset(fw, [shape.cx, shape.cy]), num(shape.rx), paint])
          : svgCanvas('drawOval', [
              svgRect(fw, shape.cx - shape.rx, shape.cy - shape.ry, 2 * shape.rx, 2 * shape.ry),
              paint,
            ])
      );
    case 'rect': {
      const box = svgRect(fw, shape.x, shape.y, shape.width, shape.height);
      return run(
        shape.rx
          ? svgCanvas('drawRRect', [
              svgOnce(state, 'rrect', shape, () =>
                call(member(name(fw('RRect')), 'fromRectXY'), [box, num(shape.rx), num(shape.ry)])
              ),
              paint,
            ])
          : svgCanvas('drawRect', [box, paint])
      );
    }
  }
}

function transformSvgMatrix(state: SvgPainterState, [a, b, c, d, e, f]: SvgMatrix): Stmt[] {
  const scaleX = Math.hypot(a, b);
  const scaleY = (a * d - b * c) / scaleX;
  const near = (value: number, target: number) => Math.abs(value - target) < 1e-9;
  const angle = Math.atan2(b, a);
  const skew = (a * c + b * d) / scaleX / scaleY;
  const step = (method: string, ...values: number[]) =>
    run(
      svgCanvas(
        method,
        values.map((value) => num(Number(value.toPrecision(9))))
      )
    );
  return [
    ...(near(e, 0) && near(f, 0) ? [] : [step('translate', e, f)]),
    ...(near(angle, 0) ? [] : [step('rotate', angle)]),
    ...(near(skew, 0) ? [] : [step('skew', skew, 0)]),
    ...(near(scaleX, 1) && near(scaleY, 1) ? [] : [step('scale', scaleX, scaleY)]),
  ];
}

type Scope = ReadonlyMap<string, string>;

function collectSvgPaintUses(state: SvgPainterState, node: SvgDrawNode): PaintUse[] {
  if (node.kind === 'shape')
    return [
      svgPaintUse(state, node.fill, node.opacity),
      svgPaintUse(state, node.stroke.color, node.opacity, node.stroke),
    ].filter((use) => use !== undefined);
  if (node.kind === 'group')
    return node.children.flatMap((child) => collectSvgPaintUses(state, child));
  // What several cases paint with is prepared once, before the choice.
  const byKey = new Map<string, { use: PaintUse; count: number }>();
  for (const arm of node.cases)
    for (const [key, use] of new Map(
      arm.children
        .flatMap((child) => collectSvgPaintUses(state, child))
        .map((use) => [use.key, use])
    ))
      byKey.set(key, { use, count: (byKey.get(key)?.count ?? 0) + 1 });
  return [...byKey.values()].filter(({ count }) => count > 1).map(({ use }) => use);
}

export function drawSvgBlock(
  state: SvgPainterState,
  nodes: readonly SvgDrawNode[],
  outer: Scope,
  locals = new NameAllocator(state.reserved)
): Stmt[] {
  const scope = new Map(outer);
  const out: Stmt[] = [];
  for (const use of nodes.flatMap((node) => collectSvgPaintUses(state, node))) {
    if (scope.has(use.key)) continue;
    const local = locals.take(use.hint);
    scope.set(use.key, local);
    out.push({ kind: 'final', name: local, init: use.init });
  }
  for (const node of nodes) out.push(...drawSvgNode(state, node, scope, locals));
  return out;
}

function drawSvgNode(
  state: SvgPainterState,
  node: SvgDrawNode,
  scope: Scope,
  locals: NameAllocator
): Stmt[] {
  const { fw, host } = state;
  if (node.kind === 'shape')
    return collectSvgPaintUses(state, node).map((use) => {
      const paint = name(scope.get(use.key)!);
      const statement = drawSvgShape(state, node.shape, node.evenOdd, paint);
      return use.nullable
        ? { kind: 'if', cond: bin('!=', paint, { kind: 'null' }), then: [statement] }
        : statement;
    });
  if (node.kind === 'choice')
    return [
      {
        kind: 'switch',
        subject: svgField(state, 'geometry', node.selector, { name: 'String' }, () =>
          host.value(node.selector)
        ),
        cases: node.cases.map((arm) => ({
          value: { kind: 'string', value: arm.key },
          body: drawSvgBlock(state, arm.children, scope, locals.scope()),
        })),
      },
    ];
  return [
    run(
      node.layer === undefined
        ? svgCanvas('save', [])
        : svgCanvas('saveLayer', [
            { kind: 'null' },
            {
              kind: 'cascade',
              on: call(name(fw('Paint'))),
              sections: [assign('color', svgArgb(fw, dimmed(0xff000000, node.layer)))],
            },
          ])
    ),
    ...(node.matrix ? transformSvgMatrix(state, node.matrix) : []),
    ...node.children.flatMap((child) => drawSvgNode(state, child, scope, locals)),
    run(svgCanvas('restore', [])),
  ];
}

export function buildSvgPainterClass(
  state: SvgPainterState,
  painter: string,
  drawing: SvgDrawing
): Class {
  const { fw, host, type, fields, statics } = state;
  const { viewBox } = drawing;
  const painted = drawSvgBlock(state, drawing.children, new Map());
  const paintBody: Stmt[] = painted.length
    ? [
        run(
          call(name(host.support('protoSvgViewBox')), [
            name('canvas'),
            name('size'),
            svgRect(fw, ...viewBox),
          ])
        ),
        ...painted,
      ]
    : [];
  const declared = [...fields.values()];
  const ctor: Param[] = declared.map((item) => ({
    name: item.name,
    formal: 'this',
    required: true,
  }));
  const old = name('oldDelegate');
  const changed = declared.map((item) => bin('!=', name(item.name), member(old, item.name)));
  const painterClass: Class = {
    kind: 'class',
    mods: 'final',
    name: painter,
    extends: type('CustomPainter'),
    members: [
      {
        kind: 'ctor',
        const: true,
        name: painter,
        params: [],
        ...(ctor.length ? { named: ctor } : {}),
      },
      ...(declared.length
        ? [
            undefined,
            ...declared.map(
              (item): Member => ({
                kind: 'field',
                mods: 'final',
                type: item.type,
                name: item.name,
              })
            ),
          ]
        : []),
      ...statics.flatMap((item) => [undefined, item]),
      undefined,
      {
        kind: 'method',
        override: true,
        ret: { name: 'void' },
        name: 'paint',
        params: [
          { name: 'canvas', type: type('Canvas') },
          { name: 'size', type: type('Size') },
        ],
        body: paintBody,
      },
      undefined,
      {
        kind: 'method',
        override: true,
        ret: { name: 'bool' },
        name: 'shouldRepaint',
        params: [{ name: 'oldDelegate', type: { name: painter } }],
        body: changed.length
          ? changed.reduce((left, right) => bin('||', left, right))
          : { kind: 'bool', value: false },
      },
    ],
  };
  return painterClass;
}

export function buildSvgLayoutWidget(
  state: SvgPainterState,
  drawing: SvgDrawing,
  painter: string
): Expr {
  const { fw, host, styled } = state;
  const { viewBox } = drawing;
  const declared = [...state.fields.values()];
  // Layout: a missing dimension follows the viewBox ratio; with neither, the drawing fills the
  // available width, and takes the CSS default width where that is unbounded.
  const ratio = viewBox[2] / viewBox[3];
  const dimension = (size: SvgSize): Expr =>
    typeof size === 'number' ? num(size) : host.value(size.fn);
  const scaled = (size: SvgSize, by: number): Expr =>
    typeof size === 'number'
      ? num(Number((size * by).toPrecision(9)))
      : by === 1
        ? dimension(size)
        : bin('*', dimension(size), num(by));
  const { width, height } = drawing;
  const w = width ?? (height === undefined ? undefined : scaled(height, ratio));
  const h = height ?? (width === undefined ? undefined : scaled(width, 1 / ratio));
  const asExpr = (value: SvgSize | Expr): Expr =>
    typeof value === 'object' && 'kind' in value ? value : dimension(value);
  const paintCall = (size?: Expr, child?: Expr): Expr => ({
    kind: 'call',
    fn: name(fw('CustomPaint')),
    args: [
      ...(size ? [named('size', size)] : []),
      named(
        'painter',
        call(
          name(painter),
          declared.map((item) => named(item.name, item.value))
        )
      ),
      ...(child ? [named('child', child)] : []),
    ],
  });
  const proportions = [
    name(fw('AspectRatio')),
    [named('aspectRatio', num(Number(ratio.toPrecision(9))))],
  ] satisfies [Expr, Arg[]];
  let widget: Expr;
  if (w === undefined || h === undefined)
    widget = call(name(fw('LimitedBox')), [
      named('maxWidth', num(300)),
      named(
        'child',
        // `Center` takes all the space that has an end, and follows the ratio where it has none.
        drawing.fills
          ? paintCall(undefined, call(name(fw('Center')), [named('child', call(...proportions))]))
          : call(proportions[0], [...proportions[1], named('child', paintCall())])
      ),
    ]);
  else {
    const [we, he] = [asExpr(w), asExpr(h)];
    const square = JSON.stringify(we) === JSON.stringify(he);
    const size = call(square ? member(name(fw('Size')), 'square') : name(fw('Size')), [
      we,
      ...(square ? [] : [he]),
    ]);
    const fixed = typeof (width ?? height) === 'number' && typeof (height ?? width) === 'number';
    // The whole widget is constant when its painter is, which covers its size.
    widget = paintCall(fixed && declared.length ? { ...size, const: true } : size);
  }
  const steady = !declared.length && typeof width !== 'object' && typeof height !== 'object';
  if (steady && widget.kind === 'call') widget = { ...widget, const: true };
  if (state.ambient && styled)
    widget = call(name(fw('Builder')), [
      named('builder', { kind: 'closure', params: [{ name: 'context' }], body: widget }),
    ]);
  return widget;
}
