/** The CSS values of the style vocabulary: variables, lengths and colours. */

/** Splits at a separator that no bracket holds. */
export function splitTop(text: string, separator: ',' | ' '): string[] {
  const parts: string[] = [];
  let depth = 0;
  let start = 0;
  for (let at = 0; at <= text.length; at += 1) {
    const char = text[at];
    if (char === '(') depth += 1;
    else if (char === ')') depth -= 1;
    if (at < text.length && (depth > 0 || char !== separator)) continue;
    const part = text.slice(start, at).trim();
    if (part) parts.push(part);
    start = at + 1;
  }
  return parts;
}

const closing = (text: string, open: number) => {
  let depth = 0;
  for (let at = open; at < text.length; at += 1) {
    if (text[at] === '(') depth += 1;
    else if (text[at] === ')' && (depth -= 1) === 0) return at;
  }
  return -1;
};

/** Replaces every `var()`. Undefined when a variable has neither a value nor a fallback. */
export function substitute(
  text: string,
  variables: Readonly<Record<string, string>>,
  depth = 0
): string | undefined {
  const start = text.indexOf('var(');
  if (start < 0) return text;
  const end = closing(text, start + 3);
  if (end < 0 || depth > 32) return undefined;
  const inside = text.slice(start + 4, end);
  const comma = inside.indexOf(',');
  const name = (comma < 0 ? inside : inside.slice(0, comma)).trim();
  const value = variables[name] ?? (comma < 0 ? undefined : inside.slice(comma + 1).trim());
  if (value === undefined) return undefined;
  return substitute(text.slice(0, start) + value + text.slice(end + 1), variables, depth + 1);
}

const REM = 16;
type Quantity = readonly [px: number, fraction: number, number: number];

/** `calc`, `min` and `max` over px, rem, percent and plain numbers. */
function evaluate(text: string): Quantity | undefined {
  const tokens =
    text.match(/-?(?:\d+\.?\d*|\.\d+)(?:px|rem|%)?|[a-z]+(?=\()|infinity|[-+*/(),]|\S/gi) ?? [];
  let at = 0;
  let valid = true;
  const fail = (): Quantity => {
    valid = false;
    return [0, 0, 0];
  };
  const combine = (a: Quantity, b: Quantity, sign: number): Quantity => [
    a[0] + sign * b[0],
    a[1] + sign * b[1],
    a[2] + sign * b[2],
  ];
  const scale = (a: Quantity, by: number): Quantity => [a[0] * by, a[1] * by, a[2] * by];
  const isNumber = (a: Quantity) => a[0] === 0 && a[1] === 0;

  function atom(): Quantity {
    const token = tokens[at++];
    if (token === undefined) return fail();
    if (token === '(') {
      const inner = sum();
      return tokens[at++] === ')' ? inner : fail();
    }
    if (/^[a-z]+$/i.test(token) && token !== 'infinity') {
      if (tokens[at++] !== '(') return fail();
      const items = [sum()];
      while (tokens[at] === ',') {
        at += 1;
        items.push(sum());
      }
      if (tokens[at++] !== ')') return fail();
      if (token === 'calc') return items.length === 1 ? items[0]! : fail();
      // A bound on a fraction depends on the containing block, which is unknown here.
      if ((token !== 'min' && token !== 'max') || items.some((item) => item[1] !== 0))
        return fail();
      const pick = token === 'min' ? Math.min : Math.max;
      if (items.every(isNumber)) return [0, 0, pick(...items.map((item) => item[2]))];
      // A number and a length have no order.
      if (items.some((item) => item[2] !== 0)) return fail();
      return [pick(...items.map((item) => item[0])), 0, 0];
    }
    // CSS makes a corner as round as it can be with this. It is the largest length of a browser.
    if (token === 'infinity') return [0, 0, 2 ** 25];
    const match = /^(-?[\d.]+)(px|rem|%)?$/.exec(token);
    if (!match) return fail();
    const value = Number(match[1]);
    if (match[2] === 'px') return [value, 0, 0];
    if (match[2] === 'rem') return [value * REM, 0, 0];
    return match[2] === '%' ? [0, value / 100, 0] : [0, 0, value];
  }
  function product(): Quantity {
    let left = atom();
    while (tokens[at] === '*' || tokens[at] === '/') {
      const divide = tokens[at++] === '/';
      const right = atom();
      if (divide) left = isNumber(right) && right[2] !== 0 ? scale(left, 1 / right[2]) : fail();
      else if (isNumber(right)) left = scale(left, right[2]);
      else left = isNumber(left) ? scale(right, left[2]) : fail();
    }
    return left;
  }
  function sum(): Quantity {
    let left = product();
    for (;;) {
      const next = tokens[at];
      if (next === '+' || next === '-') {
        at += 1;
        left = combine(left, product(), next === '+' ? 1 : -1);
      } else return left;
    }
  }

  const value = sum();
  return valid && at === tokens.length ? value : undefined;
}

export function evaluateLength(text: string): readonly [px: number, fraction: number] | undefined {
  const [px, fraction, number] = evaluate(text) ?? [0, 0, 1];
  // Zero is the only length without a unit.
  return number === 0 ? [px, fraction] : undefined;
}

export function evaluateNumber(text: string): number | undefined {
  const value = evaluate(text);
  return value && value[0] === 0 && value[1] === 0 ? value[2] : undefined;
}

type Linear = readonly [r: number, g: number, b: number, alpha: number];

const toLinear = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const toGamma = (c: number) => (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055);

function fromXyz(x: number, y: number, z: number, alpha: number): Linear {
  return [
    3.2409699419045226 * x - 1.537383177570094 * y - 0.4986107602930034 * z,
    -0.9692436362808796 * x + 1.8759675015077202 * y + 0.04155505740717559 * z,
    0.05563007969699366 * x - 0.20397695888897652 * y + 1.0569715142428786 * z,
    alpha,
  ];
}

/** CIE Lab with the D50 white point of CSS, adapted to D65. */
function fromLab(l: number, a: number, b: number, alpha: number): Linear {
  const fy = (l + 16) / 116;
  const cube = (f: number) => (f ** 3 > 216 / 24389 ? f ** 3 : (116 * f - 16) / (24389 / 27));
  const x = cube(fy + a / 500) * 0.9642956764295677;
  const y = l > 8 ? fy ** 3 : l / (24389 / 27);
  const z = cube(fy - b / 200) * 0.8251046025104602;
  return fromXyz(
    0.9554734527042182 * x - 0.023098536874261423 * y + 0.0632593086610217 * z,
    -0.028369706963208136 * x + 1.0099954580058226 * y + 0.021041398966943008 * z,
    0.012314001688319899 * x - 0.020507696433477912 * y + 1.3303659366080753 * z,
    alpha
  );
}

function fromOklab(l: number, a: number, b: number, alpha: number): Linear {
  const long = (l + 0.3963377773761749 * a + 0.2158037573099136 * b) ** 3;
  const medium = (l - 0.1055613458156586 * a - 0.0638541728258133 * b) ** 3;
  const short = (l - 0.0894841775298119 * a - 1.2914855480194092 * b) ** 3;
  return [
    4.0767416360759574 * long - 3.3077115392580616 * medium + 0.2309699031821044 * short,
    -1.2684379732850317 * long + 2.6093413907130416 * medium - 0.3410344131449152 * short,
    -0.0041960761386756 * long - 0.7034186179359362 * medium + 1.7076146940746117 * short,
    alpha,
  ];
}

function toOklab([r, g, b]: Linear): readonly [number, number, number] {
  const long = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const medium = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const short = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * long + 0.793617785 * medium - 0.0040720468 * short,
    1.9779984951 * long - 2.428592205 * medium + 0.4505937099 * short,
    0.0259040371 * long + 0.7827717662 * medium - 0.808675766 * short,
  ];
}

const part = (text: string, whole = 1) =>
  text.endsWith('%') ? (Number.parseFloat(text) / 100) * whole : Number(text);

const TURN: Readonly<Record<string, number>> = { deg: 360, grad: 400, rad: 2 * Math.PI, turn: 1 };

/** A hue in radians, or `NaN` for a text that is no angle. */
function hue(text: string): number {
  const [, value, unit = 'deg'] =
    /^([-+]?[\d.]+(?:e[-+]?\d+)?)(deg|grad|rad|turn)?$/.exec(text) ?? [];
  return (Number(value) / TURN[unit]!) * 2 * Math.PI;
}

function linear(text: string): Linear | undefined {
  const value = text.trim().toLowerCase();
  if (value === 'transparent') return [0, 0, 0, 0];
  if (value === 'white') return [1, 1, 1, 1];
  if (value === 'black') return [0, 0, 0, 1];
  const hex = /^#([\da-f]{3,8})$/.exec(value)?.[1];
  if (hex && hex.length !== 5 && hex.length !== 7) {
    const long = hex.length < 6 ? [...hex].map((digit) => digit + digit).join('') : hex;
    const [r, g, b, a = 255] = long.match(/../g)!.map((pair) => Number.parseInt(pair, 16));
    return [toLinear(r! / 255), toLinear(g! / 255), toLinear(b! / 255), a / 255];
  }
  const call = /^([a-z-]+)\((.*)\)$/.exec(value);
  if (!call) return undefined;
  const [, name = '', args = ''] = call;
  if (name === 'color-mix') return mix(args);
  const [channels, slash] = args.split('/');
  const items = splitTop(channels!.replaceAll(',', ' '), ' ');
  const alpha = part((slash ?? items[3] ?? '1').trim());
  if (items.length < 3 || !Number.isFinite(alpha)) return undefined;
  const [a, b, c] = items as [string, string, string];
  const color =
    name === 'rgb' || name === 'rgba'
      ? ([
          toLinear(part(a, 255) / 255),
          toLinear(part(b, 255) / 255),
          toLinear(part(c, 255) / 255),
          alpha,
        ] as const)
      : name === 'lab'
        ? fromLab(part(a, 100), part(b, 125), part(c, 125), alpha)
        : name === 'oklab'
          ? fromOklab(part(a), part(b, 0.4), part(c, 0.4), alpha)
          : name === 'oklch'
            ? fromOklab(
                part(a),
                part(b, 0.4) * Math.cos(hue(c)),
                part(b, 0.4) * Math.sin(hue(c)),
                alpha
              )
            : undefined;
  return color?.every(Number.isFinite) ? color : undefined;
}

/** `in oklab` or `in oklch`, with one weight. Colours mix premultiplied by their alpha. */
function mix(args: string): Linear | undefined {
  const [space, first, second] = splitTop(args, ',');
  const at = (text = '') => {
    const weight = /\s([\d.]+)%$/.exec(text);
    return {
      color: linear(weight ? text.slice(0, weight.index) : text),
      weight: weight && Number(weight[1]) / 100,
    };
  };
  const a = at(first);
  const b = at(second);
  if (!a.color || !b.color || (space !== 'in oklab' && space !== 'in oklch')) return undefined;
  const wa = a.weight ?? (b.weight === null ? 0.5 : 1 - b.weight);
  const wb = b.weight ?? 1 - wa;
  const total = wa + wb;
  const alpha = (a.color[3] * wa + b.color[3] * wb) / total;
  if (alpha === 0) return [0, 0, 0, 0];
  let [from, to] = [toOklab(a.color), toOklab(b.color)] as [readonly number[], readonly number[]];
  const polar = space === 'in oklch';
  if (polar) {
    const chroma = ([l, x, y]: readonly number[]) => [l!, Math.hypot(x!, y!), Math.atan2(y!, x!)];
    [from, to] = [chroma(from), chroma(to)];
    // A colour without chroma has no hue of its own. The hue takes the shorter way.
    if (from[1]! < 4e-6) from = [from[0]!, from[1]!, to[2]!];
    if (to[1]! < 4e-6) to = [to[0]!, to[1]!, from[2]!];
    const turn = to[2]! - from[2]!;
    if (Math.abs(turn) > Math.PI) to = [to[0]!, to[1]!, to[2]! - Math.sign(turn) * 2 * Math.PI];
  }
  const blend = (i: number) =>
    polar && i === 2
      ? (from[i]! * wa + to[i]! * wb) / total
      : (from[i]! * a.color![3] * wa + to[i]! * b.color![3] * wb) / (total * alpha);
  const [l, x, y] = [blend(0), blend(1), blend(2)];
  // Weights below 100% together make the result as much more transparent.
  const shown = alpha * Math.min(1, total);
  return polar ? fromOklab(l, x * Math.cos(y), x * Math.sin(y), shown) : fromOklab(l, x, y, shown);
}

/** `0xAARRGGBB`, null for `currentColor`, or undefined for a value that is no known colour. */
export function parseColor(text: string): number | null | undefined {
  if (/^currentcolor$/i.test(text.trim())) return null;
  const color = linear(text);
  if (!color) return undefined;
  const byte = (value: number) => Math.round(Math.min(1, Math.max(0, value)) * 255);
  const [r, g, b, alpha] = color;
  return (
    byte(alpha) * 0x1000000 +
    byte(toGamma(r)) * 0x10000 +
    byte(toGamma(g)) * 0x100 +
    byte(toGamma(b))
  );
}
