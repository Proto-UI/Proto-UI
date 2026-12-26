/**
 * Target-neutral SVG drawing plan. Geometry, transforms and lengths are parsed once here, and paint
 * inheritance and group opacity are resolved, so a host prints native drawing calls and generated
 * code carries no path data to parse. Only root size, colors and stroke width may stay dynamic;
 * they keep the id of the behavior that computes them.
 */
import {
  bitsToNumber,
  trivialPureValue,
  type ComponentBody,
  type Expr,
  type SourceSpan,
  type SvgView,
} from './ir.ts';

export type SvgPoint = readonly [x: number, y: number];
/** Path data in absolute coordinates, with shorthands expanded and degenerate arcs removed. */
type SvgPathCommand =
  | { kind: 'move' | 'line'; to: SvgPoint }
  | { kind: 'cubic'; a: SvgPoint; b: SvgPoint; to: SvgPoint }
  | { kind: 'quadratic'; a: SvgPoint; to: SvgPoint }
  /** `rotation` is in degrees, and 0 when both radii are equal. */
  | { kind: 'arc'; rx: number; ry: number; rotation: number; large: boolean; sweep: boolean; to: SvgPoint } // prettier-ignore
  | { kind: 'close' };
/** `[a b c d e f]`, mapping `(x, y)` to `(ax + cy + e, bx + dy + f)`. */
export type SvgMatrix = readonly [number, number, number, number, number, number];
export type SvgShape =
  | { kind: 'path'; commands: readonly SvgPathCommand[] }
  | { kind: 'line'; from: SvgPoint; to: SvgPoint }
  | { kind: 'rect'; x: number; y: number; width: number; height: number; rx: number; ry: number }
  | { kind: 'ellipse'; cx: number; cy: number; rx: number; ry: number };
/** No paint, the ambient text color, a fixed 0xAARRGGBB color, or text read at run time, where an
 * invalid value means the inherited one. */
export type SvgColor = 'none' | 'current' | number | { fn: string; inherited: SvgColor };
export type SvgWidth = number | { fn: string; inherited: SvgWidth };
export interface SvgStroke {
  readonly color: SvgColor;
  readonly width: SvgWidth;
  readonly cap: 'butt' | 'round' | 'square';
  readonly join: 'miter' | 'round' | 'bevel';
}
export type SvgDrawNode =
  | {
      kind: 'shape';
      shape: SvgShape;
      fill: SvgColor;
      evenOdd: boolean;
      stroke: SvgStroke;
      /** Folded into the one paint operation this shape has. */
      opacity: number;
    }
  /** `layer` is the opacity of children that overlap and must be composited as one picture. */
  | { kind: 'group'; matrix?: SvgMatrix; layer?: number; children: readonly SvgDrawNode[] }
  | {
      kind: 'choice';
      selector: string;
      cases: readonly { key: string; children: readonly SvgDrawNode[] }[];
    };
export type SvgSize = number | { fn: string };
export interface SvgDrawing {
  readonly viewBox: readonly [x: number, y: number, width: number, height: number];
  readonly width?: SvgSize;
  readonly height?: SvgSize;
  /** Both dimensions are 100% of the space the parent offers. */
  readonly fills?: true;
  /** Hidden from assistive technology, together with any name the component gives its root. */
  readonly hidden: boolean;
  readonly children: readonly SvgDrawNode[];
}

const IDENTITY: SvgMatrix = [1, 0, 0, 1, 0, 0];
const NUMBER = '[+-]?(?:\\d+\\.?\\d*|\\.\\d+)(?:[eE][+-]?\\d+)?';
const LENGTH_RE = new RegExp(`^\\s*(${NUMBER})(px|in|cm|mm|q|pt|pc)?\\s*$`, 'i');
/** CSS absolute units in CSS pixels. */
const UNITS: Readonly<Record<string, number>> = {
  px: 1,
  in: 96,
  cm: 96 / 2.54,
  mm: 96 / 25.4,
  q: 96 / 101.6,
  pt: 4 / 3,
  pc: 16,
};

/** Nine digits hold every single-precision coordinate; summing relative steps leaves noise after. */
const tidy = (value: number): number =>
  Math.abs(value) < 1e-12 ? 0 : Number(value.toPrecision(9));

/** A cursor over SVG number lists; a comma is allowed only between two values. */
class NumberCursor {
  #at = 0;
  readonly #text: string;
  constructor(text: string) {
    this.#text = text;
    this.#take(/\s*/y);
  }
  #take(pattern: RegExp): string | undefined {
    pattern.lastIndex = this.#at;
    const match = pattern.exec(this.#text);
    if (match) this.#at = pattern.lastIndex;
    return match?.[0];
  }
  get done(): boolean {
    return this.#at === this.#text.length;
  }
  /** Whether another value follows, so the current command repeats. */
  get repeats(): boolean {
    return /[+\-.\d]/.test(this.#text[this.#at] ?? '');
  }
  command(): string | undefined {
    const found = this.#take(/[MmZzLlHhVvCcSsQqTtAa]/y);
    if (found) this.#take(/\s*/y);
    return found;
  }
  flag(): number | undefined {
    const found = this.#take(/[01]/y);
    return found === undefined ? undefined : this.#next(Number(found));
  }
  number(): number | undefined {
    const found = this.#take(new RegExp(NUMBER, 'y'));
    return found === undefined ? undefined : this.#next(Number(found));
  }
  #next(value: number): number {
    // Leave a trailing comma unread, so it is reported rather than ignored.
    this.#take(/\s*,\s*(?=[+\-.\d])|\s+/y);
    return value;
  }
}

function numberList(text: string): number[] | undefined {
  const cursor = new NumberCursor(text);
  const out: number[] = [];
  while (!cursor.done) {
    const value = cursor.number();
    if (value === undefined) return undefined;
    out.push(value);
  }
  return out;
}

const ARGUMENTS: Readonly<Record<string, number>> = {
  M: 2,
  L: 2,
  H: 1,
  V: 1,
  C: 6,
  S: 4,
  Q: 4,
  T: 2,
  A: 7,
  Z: 0,
};

/** Path data as absolute commands, or undefined when it is not valid SVG path data. */
function parseSvgPath(data: string): readonly SvgPathCommand[] | undefined {
  const cursor = new NumberCursor(data);
  const out: SvgPathCommand[] = [];
  let [x, y] = [0, 0];
  let [startX, startY] = [0, 0];
  /** The last control point, which the shorthand of the same curve kind reflects. */
  let control: { kind: 'cubic' | 'quadratic'; at: SvgPoint } | undefined;
  while (!cursor.done) {
    let letter = cursor.command();
    if (!letter || (!out.length && letter.toUpperCase() !== 'M')) return undefined;
    do {
      const command: string = letter.toUpperCase();
      const relative: boolean = letter !== command;
      const values: number[] = [];
      for (let i = 0; i < ARGUMENTS[command]!; i++) {
        const value = command === 'A' && (i === 3 || i === 4) ? cursor.flag() : cursor.number();
        if (value === undefined || !Number.isFinite(value)) return undefined;
        values.push(value);
      }
      const point = (i: number): SvgPoint => [
        values[i]! + (relative ? x : 0),
        values[i + 1]! + (relative ? y : 0),
      ];
      const reflected = (kind: 'cubic' | 'quadratic'): SvgPoint =>
        control?.kind === kind ? [2 * x - control.at[0], 2 * y - control.at[1]] : [x, y];
      let next: typeof control;
      let to: SvgPoint = [x, y];
      switch (command) {
        case 'M':
          to = [startX, startY] = point(0);
          out.push({ kind: 'move', to });
          break;
        case 'L':
          out.push({ kind: 'line', to: (to = point(0)) });
          break;
        case 'H':
          out.push({ kind: 'line', to: (to = [values[0]! + (relative ? x : 0), y]) });
          break;
        case 'V':
          out.push({ kind: 'line', to: (to = [x, values[0]! + (relative ? y : 0)]) });
          break;
        case 'C':
        case 'S': {
          const full = command === 'C';
          const a = full ? point(0) : reflected('cubic');
          const b = point(full ? 2 : 0);
          out.push({ kind: 'cubic', a, b, to: (to = point(full ? 4 : 2)) });
          next = { kind: 'cubic', at: b };
          break;
        }
        case 'Q':
        case 'T': {
          const full = command === 'Q';
          const a = full ? point(0) : reflected('quadratic');
          out.push({ kind: 'quadratic', a, to: (to = point(full ? 2 : 0)) });
          next = { kind: 'quadratic', at: a };
          break;
        }
        case 'A': {
          to = point(5);
          const [rx, ry] = [Math.abs(values[0]!), Math.abs(values[1]!)];
          if (to[0] === x && to[1] === y) break;
          if (!rx || !ry) out.push({ kind: 'line', to });
          else
            out.push({
              kind: 'arc',
              rx,
              ry,
              rotation: rx === ry ? 0 : values[2]!,
              large: values[3] === 1,
              sweep: values[4] === 1,
              to,
            });
          break;
        }
        case 'Z':
          out.push({ kind: 'close' });
          to = [startX, startY];
          break;
      }
      [x, y] = to;
      control = next;
      // Further coordinate pairs after a move are lines; a close takes no values to repeat.
      if (command === 'M') letter = relative ? 'l' : 'L';
      if (command === 'Z') break;
    } while (cursor.repeats);
  }
  const at = ([px, py]: SvgPoint): SvgPoint => [tidy(px), tidy(py)];
  return out.map((command) => {
    switch (command.kind) {
      case 'close':
        return command;
      case 'cubic':
        return { ...command, a: at(command.a), b: at(command.b), to: at(command.to) };
      case 'quadratic':
        return { ...command, a: at(command.a), to: at(command.to) };
      default:
        return { ...command, to: at(command.to) };
    }
  });
}

const multiply = (l: SvgMatrix, r: SvgMatrix): SvgMatrix => [
  l[0] * r[0] + l[2] * r[1],
  l[1] * r[0] + l[3] * r[1],
  l[0] * r[2] + l[2] * r[3],
  l[1] * r[2] + l[3] * r[3],
  l[0] * r[4] + l[2] * r[5] + l[4],
  l[1] * r[4] + l[3] * r[5] + l[5],
];

/** A transform list as one matrix, or undefined when it is not a valid SVG transform list. */
function parseSvgTransform(text: string): SvgMatrix | undefined {
  let out = IDENTITY;
  const each = /\s*,?\s*(matrix|translate|scale|rotate|skewX|skewY)\s*\(([^()]*)\)\s*/y;
  while (each.lastIndex < text.length) {
    const match = each.exec(text);
    const v = match && numberList(match[2]!);
    if (!match || !v) return text.trim() ? undefined : out;
    const radians = ((v[0] ?? 0) * Math.PI) / 180;
    const [sin, cos] = [Math.sin(radians), Math.cos(radians)];
    let next: SvgMatrix | undefined;
    const name = match[1]!;
    if (name === 'matrix' && v.length === 6) next = [v[0]!, v[1]!, v[2]!, v[3]!, v[4]!, v[5]!];
    else if (name === 'translate' && (v.length === 1 || v.length === 2))
      next = [1, 0, 0, 1, v[0]!, v[1] ?? 0];
    else if (name === 'scale' && (v.length === 1 || v.length === 2))
      next = [v[0]!, 0, 0, v[1] ?? v[0]!, 0, 0];
    else if (name === 'rotate' && (v.length === 1 || v.length === 3)) {
      const [cx, cy] = [v[1] ?? 0, v[2] ?? 0];
      next = [cos, sin, -sin, cos, cx - cos * cx + sin * cy, cy - sin * cx - cos * cy];
    } else if (name === 'skewX' && v.length === 1) next = [1, 0, Math.tan(radians), 1, 0, 0];
    else if (name === 'skewY' && v.length === 1) next = [1, Math.tan(radians), 0, 1, 0, 0];
    if (!next) return undefined;
    out = multiply(out, next);
  }
  return out;
}

const NAMED_COLORS =
  'aliceblue:f0f8ff antiquewhite:faebd7 aqua:00ffff aquamarine:7fffd4 azure:f0ffff beige:f5f5dc bisque:ffe4c4 black:000000 blanchedalmond:ffebcd blue:0000ff blueviolet:8a2be2 brown:a52a2a burlywood:deb887 cadetblue:5f9ea0 chartreuse:7fff00 chocolate:d2691e coral:ff7f50 cornflowerblue:6495ed cornsilk:fff8dc crimson:dc143c cyan:00ffff darkblue:00008b darkcyan:008b8b darkgoldenrod:b8860b darkgray:a9a9a9 darkgreen:006400 darkgrey:a9a9a9 darkkhaki:bdb76b darkmagenta:8b008b darkolivegreen:556b2f darkorange:ff8c00 darkorchid:9932cc darkred:8b0000 darksalmon:e9967a darkseagreen:8fbc8f darkslateblue:483d8b darkslategray:2f4f4f darkslategrey:2f4f4f darkturquoise:00ced1 darkviolet:9400d3 deeppink:ff1493 deepskyblue:00bfff dimgray:696969 dimgrey:696969 dodgerblue:1e90ff firebrick:b22222 floralwhite:fffaf0 forestgreen:228b22 fuchsia:ff00ff gainsboro:dcdcdc ghostwhite:f8f8ff gold:ffd700 goldenrod:daa520 gray:808080 green:008000 greenyellow:adff2f grey:808080 honeydew:f0fff0 hotpink:ff69b4 indianred:cd5c5c indigo:4b0082 ivory:fffff0 khaki:f0e68c lavender:e6e6fa lavenderblush:fff0f5 lawngreen:7cfc00 lemonchiffon:fffacd lightblue:add8e6 lightcoral:f08080 lightcyan:e0ffff lightgoldenrodyellow:fafad2 lightgray:d3d3d3 lightgreen:90ee90 lightgrey:d3d3d3 lightpink:ffb6c1 lightsalmon:ffa07a lightseagreen:20b2aa lightskyblue:87cefa lightslategray:778899 lightslategrey:778899 lightsteelblue:b0c4de lightyellow:ffffe0 lime:00ff00 limegreen:32cd32 linen:faf0e6 magenta:ff00ff maroon:800000 mediumaquamarine:66cdaa mediumblue:0000cd mediumorchid:ba55d3 mediumpurple:9370db mediumseagreen:3cb371 mediumslateblue:7b68ee mediumspringgreen:00fa9a mediumturquoise:48d1cc mediumvioletred:c71585 midnightblue:191970 mintcream:f5fffa mistyrose:ffe4e1 moccasin:ffe4b5 navajowhite:ffdead navy:000080 oldlace:fdf5e6 olive:808000 olivedrab:6b8e23 orange:ffa500 orangered:ff4500 orchid:da70d6 palegoldenrod:eee8aa palegreen:98fb98 paleturquoise:afeeee palevioletred:db7093 papayawhip:ffefd5 peachpuff:ffdab9 peru:cd853f pink:ffc0cb plum:dda0dd powderblue:b0e0e6 purple:800080 rebeccapurple:663399 red:ff0000 rosybrown:bc8f8f royalblue:4169e1 saddlebrown:8b4513 salmon:fa8072 sandybrown:f4a460 seagreen:2e8b57 seashell:fff5ee sienna:a0522d silver:c0c0c0 skyblue:87ceeb slateblue:6a5acd slategray:708090 slategrey:708090 snow:fffafa springgreen:00ff7f steelblue:4682b4 tan:d2b48c teal:008080 thistle:d8bfd8 tomato:ff6347 turquoise:40e0d0 violet:ee82ee wheat:f5deb3 white:ffffff whitesmoke:f5f5f5 yellow:ffff00 yellowgreen:9acd32';
export const CSS_NAMED_COLORS: ReadonlyMap<string, number> = new Map(
  NAMED_COLORS.split(' ').map((entry) => {
    const [color, hex] = entry.split(':');
    return [color!, 0xff000000 + Number.parseInt(hex!, 16)];
  })
);

/** A CSS color this plan can name, or undefined for any other text. */
function parseSvgColor(text: string): 'none' | 'current' | number | undefined {
  const value = text.trim().toLowerCase();
  if (value === 'none') return 'none';
  if (value === 'currentcolor') return 'current';
  if (value === 'transparent') return 0;
  const hex = /^#(?:([\da-f]{3,4})|([\da-f]{6})([\da-f]{2})?)$/.exec(value);
  if (hex) {
    const digits = hex[1]?.replace(/./g, '$&$&') ?? `${hex[2]}${hex[3] ?? ''}`;
    return Number.parseInt(`${digits.slice(6) || 'ff'}${digits.slice(0, 6)}`, 16);
  }
  const rgb = /^rgba?\(([^()]*)\)$/.exec(value);
  if (rgb) {
    const parts = rgb[1]!.trim().split(/[\s,/]+/);
    const channels = parts.map((part, i) => {
      const [, number, percent] = /^([+-]?(?:\d+\.?\d*|\.\d+))(%)?$/.exec(part) ?? [];
      const scale = i === 3 ? (percent ? 2.55 : 255) : percent ? 2.55 : 1;
      return Math.round(Math.min(255, Math.max(0, Number(number) * scale)));
    });
    if ((parts.length !== 3 && parts.length !== 4) || channels.some(Number.isNaN)) return undefined;
    const [r, g, b, a = 255] = channels;
    return ((a << 24) | (r! << 16) | (g! << 8) | b!) >>> 0;
  }
  return CSS_NAMED_COLORS.get(value);
}

/** Whether a shape has an inside to fill; a line, or a path of separate segments, has none. */
function encloses(shape: SvgShape): boolean {
  if (shape.kind !== 'path') return shape.kind !== 'line';
  let segments = 0;
  return shape.commands.some((command) => {
    if (command.kind === 'move') segments = 0;
    else if (command.kind === 'line') segments++;
    return segments > 1 || !['move', 'line', 'close'].includes(command.kind);
  });
}

/** How many paint operations can overlap when a node is drawn once. */
function paintCount(node: SvgDrawNode): number {
  if (node.kind === 'shape')
    return (
      (node.fill === 'none' ? 0 : 1) +
      (node.stroke.color === 'none' || node.stroke.width === 0 ? 0 : 1)
    );
  const total = (nodes: readonly SvgDrawNode[]) =>
    nodes.reduce((sum, child) => sum + paintCount(child), 0);
  return node.kind === 'group'
    ? total(node.children)
    : Math.max(0, ...node.cases.map((arm) => total(arm.children)));
}

/** Apply an element's opacity: one paint operation takes it as alpha, several need a layer. */
function dim(node: SvgDrawNode, opacity: number): SvgDrawNode {
  if (opacity === 1) return node;
  if (paintCount(node) > 1)
    return node.kind === 'group'
      ? { ...node, layer: (node.layer ?? 1) * opacity }
      : { kind: 'group', layer: opacity, children: [node] };
  const all = (nodes: readonly SvgDrawNode[]) => nodes.map((child) => dim(child, opacity));
  if (node.kind === 'shape') return { ...node, opacity: node.opacity * opacity };
  if (node.kind === 'group') return { ...node, children: all(node.children) };
  return {
    ...node,
    cases: node.cases.map((arm) => ({ ...arm, children: all(arm.children) })),
  };
}

interface Inherited {
  readonly fill: SvgColor;
  readonly evenOdd: boolean;
  readonly stroke: SvgStroke;
}
const INITIAL: Inherited = {
  fill: 0xff000000,
  evenOdd: false,
  stroke: { color: 'none', width: 1, cap: 'butt', join: 'miter' },
};

/**
 * Plan one `svg` root of `body`. `fail` reports, at the attribute, whatever cannot be drawn exactly.
 */
export function planSvg(
  body: ComponentBody,
  root: SvgView,
  fail: (source: SourceSpan, message: string) => never
): SvgDrawing {
  const behaviors = new Map(body.behaviors.map((fn) => [fn.binding.id, fn]));
  const attributes = (view: SvgView) => {
    const found = new Map(view.attributes.map((attribute) => [attribute.name, attribute]));
    const source = (name: string) => found.get(name)?.source ?? view.source;
    /** The attribute's fixed text or number, `{ fn }` when it is computed, or undefined. */
    const read = (name: string): string | number | { fn: string } | undefined => {
      const attribute = found.get(name);
      if (!attribute) return undefined;
      const value = trivialPureValue(behaviors.get(attribute.fn));
      if (value?.kind === 'lit') {
        if (value.value.kind === 'text') return value.value.value;
        if (value.value.kind === 'number') return bitsToNumber(value.value.bits);
      }
      return { fn: attribute.fn };
    };
    const fixed = (name: string): string | number | undefined => {
      const value = read(name);
      return typeof value === 'object'
        ? fail(source(name), `SVG ${view.tag} ${name} must be a constant; only root size, fill, stroke and strokeWidth may change.`) // prettier-ignore
        : value;
    };
    const invalid = (name: string, value: unknown): never =>
      fail(source(name), `Unsupported SVG ${view.tag} ${name} ${JSON.stringify(value)}.`);
    const toLength = (name: string, value: string | number): number => {
      if (typeof value === 'number') return Number.isFinite(value) ? value : invalid(name, value);
      const match = LENGTH_RE.exec(value);
      if (!match) return invalid(name, value);
      return Number(match[1]) * UNITS[(match[2] ?? 'px').toLowerCase()]!;
    };
    const length = (name: string, minimum = -Infinity): number | undefined => {
      const value = fixed(name);
      if (value === undefined) return undefined;
      const parsed = toLength(name, value);
      return parsed < minimum ? invalid(name, value) : tidy(parsed);
    };
    const keyword = <T extends string>(name: string, allowed: readonly T[], inherited: T): T => {
      const value = fixed(name);
      if (value === undefined) return inherited;
      return allowed.find((item) => item === value) ?? invalid(name, value);
    };
    const parsed = <T>(name: string, parse: (text: string) => T | undefined): T | undefined => {
      const value = fixed(name);
      return value === undefined ? undefined : (parse(String(value)) ?? invalid(name, value));
    };
    const color = (name: string, inherited: SvgColor): SvgColor => {
      const value = read(name);
      if (value === undefined) return inherited;
      if (typeof value === 'object')
        return behaviors.get(value.fn)?.binding.type === 'number'
          ? fail(source(name), `SVG ${view.tag} ${name} must be text when it can change.`)
          : { ...value, inherited };
      return parseSvgColor(String(value)) ?? invalid(name, value);
    };
    const size = (name: string): SvgSize | undefined => {
      const value = read(name);
      if (typeof value !== 'object') return length(name, 0);
      return behaviors.get(value.fn)?.binding.type === 'number'
        ? value
        : fail(source(name), `SVG ${view.tag} ${name} must be a number when it can change.`);
    };
    return { found, source, read, fixed, invalid, length, keyword, parsed, color, size };
  };
  type Attributes = ReturnType<typeof attributes>;

  const paint = (a: Attributes, inherited: Inherited): Inherited => {
    if (a.found.has('clipRule'))
      fail(a.source('clipRule'), 'SVG clipRule has no effect without a clipping path.');
    const width = a.size('strokeWidth');
    return {
      fill: a.color('fill', inherited.fill),
      evenOdd:
        a.keyword('fillRule', ['nonzero', 'evenodd'], inherited.evenOdd ? 'evenodd' : 'nonzero') ===
        'evenodd',
      stroke: {
        color: a.color('stroke', inherited.stroke.color),
        width:
          width === undefined
            ? inherited.stroke.width
            : typeof width === 'number'
              ? width
              : { ...width, inherited: inherited.stroke.width },
        cap: a.keyword('strokeLinecap', ['butt', 'round', 'square'], inherited.stroke.cap),
        join: a.keyword('strokeLinejoin', ['miter', 'round', 'bevel'], inherited.stroke.join),
      },
    };
  };
  const points = (a: Attributes): readonly SvgPathCommand[] => {
    const values = a.parsed('points', (text) => {
      const list = numberList(text);
      return list && list.length % 2 === 0 ? list : undefined;
    })!;
    const out: SvgPathCommand[] = [];
    for (let i = 0; i < values.length; i += 2)
      out.push({
        kind: i ? 'line' : 'move',
        to: [tidy(values[i]!), tidy(values[i + 1]!)],
      });
    return out;
  };
  /** The element's geometry, or undefined when SVG disables rendering it. */
  const shape = (view: SvgView, a: Attributes): SvgShape | undefined => {
    switch (view.tag) {
      case 'path': {
        const commands = a.parsed('d', parseSvgPath)!;
        return commands.length ? { kind: 'path', commands } : undefined;
      }
      case 'polyline':
      case 'polygon': {
        const commands = points(a);
        if (!commands.length) return undefined;
        return {
          kind: 'path',
          commands: view.tag === 'polygon' ? [...commands, { kind: 'close' }] : commands,
        };
      }
      case 'line':
        return {
          kind: 'line',
          from: [a.length('x1')!, a.length('y1')!],
          to: [a.length('x2')!, a.length('y2')!],
        };
      case 'circle':
      case 'ellipse': {
        const rx = a.length(view.tag === 'circle' ? 'r' : 'rx', 0)!;
        const ry = view.tag === 'circle' ? rx : a.length('ry', 0)!;
        return rx && ry
          ? { kind: 'ellipse', cx: a.length('cx')!, cy: a.length('cy')!, rx, ry }
          : undefined;
      }
      case 'rect': {
        const [width, height] = [a.length('width', 0)!, a.length('height', 0)!];
        // One missing radius takes the other's value; each is at most half its side.
        const [ownX, ownY] = [a.length('rx', 0), a.length('ry', 0)];
        const rx = Math.min(ownX ?? ownY ?? 0, width / 2);
        const ry = Math.min(ownY ?? ownX ?? 0, height / 2);
        if (!width || !height) return undefined;
        const round = Boolean(rx && ry);
        return {
          kind: 'rect',
          x: a.length('x') ?? 0,
          y: a.length('y') ?? 0,
          width,
          height,
          rx: round ? rx : 0,
          ry: round ? ry : 0,
        };
      }
      default:
        return undefined;
    }
  };
  /** Path data chosen from constant subpaths by a pure condition. */
  const dynamicPath = (
    a: Attributes
  ): { selector: string; choices: readonly string[] } | undefined => {
    const value = a.read('d');
    if (typeof value !== 'object') return undefined;
    const fn = behaviors.get(value.fn);
    if (!fn || fn.params.length || fn.body.length !== 1) return undefined;
    const statement = fn.body[0]!;
    const expr = statement.kind === 'return' ? statement.value : undefined;
    if (expr?.kind !== 'cond') return undefined;
    const text = (part: Expr): string | undefined =>
      part.kind === 'lit' && part.value.kind === 'text' ? part.value.value : undefined;
    const thenText = text(expr.then);
    const elseText = text(expr.else);
    if (thenText === undefined || elseText === undefined) return undefined;
    return { selector: value.fn, choices: [...new Set([thenText, elseText])] };
  };
  const nodes = (views: SvgView['children'], inherited: Inherited): SvgDrawNode[] =>
    views.flatMap((view): SvgDrawNode[] => {
      if (view.kind === 'geometry-choice')
        return [
          {
            kind: 'choice',
            selector: view.selector,
            cases: view.cases.map((arm) => ({
              key: arm.key,
              children: nodes(arm.children, inherited),
            })),
          },
        ];
      const a = attributes(view);
      const own = paint(a, inherited);
      const matrix = a.parsed('transform', parseSvgTransform);
      const opacity = Math.min(1, a.length('opacity') ?? 1);
      let node: SvgDrawNode;
      if (view.tag === 'g') node = { kind: 'group', children: nodes(view.children, own) };
      else {
        const chosen = view.tag === 'path' ? dynamicPath(a) : undefined;
        if (chosen) {
          const cases = chosen.choices.map((text) => {
            const commands = parseSvgPath(text) ?? a.invalid('d', text);
            const geometry: SvgShape | undefined = commands.length
              ? { kind: 'path', commands }
              : undefined;
            return {
              key: text,
              children: geometry
                ? [
                    {
                      kind: 'shape' as const,
                      shape: geometry,
                      fill: encloses(geometry) ? own.fill : 'none',
                      evenOdd: own.evenOdd,
                      stroke: own.stroke,
                      opacity: 1,
                    },
                  ]
                : [],
            };
          });
          node = { kind: 'choice', selector: chosen.selector, cases };
        } else {
          const geometry = shape(view, a);
          if (!geometry) return [];
          node = {
            kind: 'shape',
            shape: geometry,
            fill: encloses(geometry) ? own.fill : 'none',
            evenOdd: own.evenOdd,
            stroke: own.stroke,
            opacity: 1,
          };
        }
      }
      // A matrix without an inverse disables rendering.
      const singular = matrix && Math.abs(matrix[0] * matrix[3] - matrix[1] * matrix[2]) < 1e-12;
      if (singular || opacity <= 0 || !paintCount(node)) return [];
      node = dim(node, opacity);
      return matrix && matrix.some((value, i) => value !== IDENTITY[i])
        ? [
            node.kind === 'group' && !node.matrix
              ? { ...node, matrix }
              : { kind: 'group', matrix, children: [node] },
          ]
        : node.kind === 'group' && node.layer === undefined && !node.matrix
          ? [...node.children]
          : [node];
    });

  const a = attributes(root);
  if (a.found.has('transform'))
    fail(a.source('transform'), 'Apply an SVG transform inside the root, not to the root itself.');
  const viewBox = a.parsed('viewBox', (text) => {
    const list = numberList(text);
    return list?.length === 4 && list[2]! > 0 && list[3]! > 0 ? list : undefined;
  })!;
  const fills = ['width', 'height'].every((name) => a.read(name) === '100%');
  const opacity = Math.min(1, a.length('opacity') ?? 1);
  const drawn: SvgDrawNode = { kind: 'group', children: nodes(root.children, paint(a, INITIAL)) };
  const whole = opacity <= 0 ? undefined : dim(drawn, opacity);
  return {
    viewBox: [viewBox[0]!, viewBox[1]!, viewBox[2]!, viewBox[3]!],
    ...(fills ? { fills } : { width: a.size('width'), height: a.size('height') }),
    hidden: String(a.fixed('aria-hidden')) === 'true',
    children: !whole
      ? []
      : whole.kind === 'group' && whole.layer === undefined
        ? whole.children
        : [whole],
  };
}
