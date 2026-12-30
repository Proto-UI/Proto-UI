/**
 * Style tokens for hosts without CSS. Each token becomes a typed record of longhands with every
 * theme variable, length and colour resolved. The Flutter and GPUI support code applies the records
 * and knows no token name. The caller supplies the declarations of a token, because the style
 * vocabulary belongs to the CLI and the site.
 */
import { componentBodies, stmtExprs, walkExpr, walkStmts, type ComponentIR } from '../ir.ts';
import {
  evaluateLength,
  evaluateNumber,
  parseColor,
  splitTop,
  substitute,
} from './native-style-values.ts';
import { ComponentIRDiagnostic } from './validate.ts';

/** A length is `[pixels, fraction of the containing block]`. A colour is `0xAARRGGBB`. */
export type NativeLength = readonly [px: number, fraction: number];
/** One grid column: a length, or `[weight]` of the room that is left. */
export type NativeTrack = NativeLength | readonly [weight: number];
export type NativeStyleValue =
  | number
  | string
  | null
  | NativeLength
  | readonly NativeShadow[]
  | readonly NativeTrack[];

export interface NativeShadow {
  readonly inset: boolean;
  readonly x: number;
  readonly y: number;
  readonly blur: number;
  readonly spread: number;
  readonly color: number;
}

export interface NativeStyle {
  /** The cascade position. A greater one wins over a smaller one, whatever the order of tokens. */
  readonly order: number;
  /** The least width of the viewport, in pixels, at which the record applies. */
  readonly from?: number;
  readonly set: Readonly<Record<string, NativeStyleValue>>;
}

export interface TokenRule {
  readonly declarations: readonly (readonly [property: string, value: string])[];
  readonly variants?: readonly string[];
  /** The least width of the viewport, in pixels. */
  readonly from?: number;
  readonly order: number;
}

export interface NativeStyleSource {
  /** The rule of one token. Undefined for a token that the vocabulary does not have. */
  rule(token: string): TokenRule | undefined;
  readonly themes: {
    readonly light: Readonly<Record<string, string>>;
    readonly dark: Readonly<Record<string, string>>;
  };
}

export type NativeStyleTable = Readonly<Record<string, NativeStyle>>;
export interface NativeStyles {
  readonly light: NativeStyleTable;
  readonly dark: NativeStyleTable;
  /** Why a token has no record. */
  readonly rejected: ReadonlyMap<string, string>;
}

// Each of these changes nothing on a host that has no such browser default. The support code reads
// transitions from the tokens themselves, a native text breaks any word that does not fit, and the host
// places the line under a text.
const WITHOUT_EFFECT = new Set([
  '-webkit-tap-highlight-color',
  '-webkit-user-select',
  'appearance',
  'box-sizing',
  'outline',
  'outline-offset',
  'outline-style',
  'overflow-wrap',
  'resize',
  'text-decoration-color',
  'text-decoration-thickness',
  'text-underline-offset',
  'text-wrap',
  'isolation',
  'touch-action',
  'transition-delay',
  'transition-duration',
  'transition-property',
  'transition-timing-function',
  'user-select',
  'will-change',
]);

const SIDES = ['Top', 'Right', 'Bottom', 'Left'] as const;
const EDGES: Readonly<Record<string, readonly (typeof SIDES)[number][]>> = {
  '': SIDES,
  '-inline': ['Left', 'Right'],
  '-block': ['Top', 'Bottom'],
  '-inline-start': ['Left'],
  '-inline-end': ['Right'],
  '-top': ['Top'],
  '-right': ['Right'],
  '-bottom': ['Bottom'],
  '-left': ['Left'],
};
const CORNERS = ['TopLeft', 'TopRight', 'BottomRight', 'BottomLeft'];

const KEYWORDS: Readonly<Record<string, readonly string[]>> = {
  display: [
    'flex',
    'inline-flex',
    'grid',
    'inline-grid',
    'block',
    'inline-block',
    'inline',
    'none',
    'contents',
  ],
  position: ['static', 'relative', 'absolute'],
  'flex-direction': ['row', 'column', 'row-reverse', 'column-reverse'],
  'flex-wrap': ['nowrap', 'wrap', 'wrap-reverse'],
  'align-items': ['flex-start', 'flex-end', 'center', 'stretch', 'baseline'],
  'align-self': ['auto', 'flex-start', 'flex-end', 'center', 'stretch'],
  'justify-content': ['flex-start', 'flex-end', 'center', 'space-between', 'space-around'],
  'text-align': ['left', 'start', 'center', 'right', 'end'],
  'white-space': ['normal', 'nowrap', 'pre-wrap', 'break-spaces'],
  'background-clip': ['border-box', 'padding-box'],
  'text-transform': ['none', 'uppercase', 'lowercase', 'capitalize'],
  'justify-items': ['stretch', 'flex-start', 'flex-end', 'center'],
  'font-style': ['normal', 'italic'],
  'font-variant-numeric': ['normal', 'tabular-nums'],
  'text-overflow': ['clip', 'ellipsis'],
  cursor: ['pointer', 'default', 'not-allowed', 'text'],
  'pointer-events': ['none', 'auto'],
  'overflow-x': ['visible', 'hidden', 'clip'],
  'overflow-y': ['visible', 'hidden', 'clip'],
};
const LENGTHS = new Set(['width', 'height', 'min-width', 'min-height', 'max-width', 'max-height']);
const NUMBERS = new Set(['opacity', 'font-weight', 'flex-grow', 'flex-shrink', 'z-index']);
const INHERITED_COLOR = null;

const camel = (name: string) => name.replace(/-(\w)/g, (_, letter: string) => letter.toUpperCase());

class Unsupported extends Error {}
const unsupported = (property: string, value: string): never => {
  throw new Unsupported(`${property}: ${value} has no native equivalent yet.`);
};

/** The parts of a ring and a transform come from several tokens, so each part is a longhand. */
function composedInput(name: string, value: string): [string, NativeStyleValue] | undefined {
  switch (name) {
    case '--pui-ring-width':
      return ['ringWidth', pixels(name, value)];
    case '--pui-ring-offset-width':
      return ['ringOffsetWidth', pixels(name, value)];
    case '--pui-ring-color':
      return ['ringColor', parseColor(value) ?? INHERITED_COLOR];
    case '--pui-ring-offset-color':
      return ['ringOffsetColor', parseColor(value) ?? INHERITED_COLOR];
    case '--pui-ring-inset':
      return ['ringInset', value === 'inset' ? 1 : 0];
    case '--pui-shadow':
      return ['shadow', shadows(name, value)];
    case '--pui-translate-x':
      return ['translateX', length(name, value)];
    case '--pui-translate-y':
      return ['translateY', length(name, value)];
    case '--pui-scale-x':
      return ['scaleX', Number(value)];
    case '--pui-scale-y':
      return ['scaleY', Number(value)];
    default:
      return undefined;
  }
}

function length(property: string, value: string): NativeLength {
  return evaluateLength(value) ?? unsupported(property, value);
}

function pixels(property: string, value: string): number {
  const [px, fraction] = length(property, value);
  return fraction === 0 ? px : unsupported(property, value);
}

function shadows(property: string, value: string): readonly NativeShadow[] {
  if (value === 'none' || value === '0 0 #0000') return [];
  return splitTop(value, ',').map((layer) => {
    const parts = splitTop(layer, ' ');
    const inset = parts.includes('inset');
    const color = parts.map(parseColor).find((part) => typeof part === 'number');
    const [x, y, blur = 0, spread = 0] = parts
      .filter((part) => part !== 'inset' && parseColor(part) === undefined)
      .map((part) => pixels(property, part));
    if (x === undefined || y === undefined || color === undefined)
      return unsupported(property, value);
    return { inset, x, y, blur, spread, color };
  });
}

function tracks(property: string, value: string): NativeTrack[] {
  return splitTop(value, ' ').flatMap((track) => {
    const repeated = /^repeat\((\d+),\s*(.+)\)$/.exec(track);
    if (repeated)
      return Array.from({ length: Number(repeated[1]) }, () =>
        tracks(property, repeated[2]!)
      ).flat();
    const share = /^(?:minmax\(0(?:px)?,\s*)?([\d.]+)fr\)?$/.exec(track);
    return [share ? [Number(share[1])] : length(property, track)];
  });
}

function color(property: string, value: string): number | null {
  const parsed = parseColor(value);
  return parsed === undefined ? unsupported(property, value) : parsed;
}

/** The longhands of one declaration whose variables are already replaced. */
function longhands(property: string, value: string): [string, NativeStyleValue][] {
  if (WITHOUT_EFFECT.has(property)) return [];
  if (KEYWORDS[property]?.includes(value)) return [[camel(property), value]];
  if (LENGTHS.has(property)) {
    if (value === 'auto' || value === 'none') return [[camel(property), 'auto']];
    if (value === 'fit-content' || value === 'max-content') return [[camel(property), 'content']];
    return [[camel(property), length(property, value)]];
  }
  if (property === 'opacity' && /^[\d.]+%$/.test(value))
    return [['opacity', Number(value.slice(0, -1)) / 100]];
  if (NUMBERS.has(property) && Number.isFinite(Number(value)))
    return [[camel(property), Number(value)]];
  const spacing = /^(padding|margin)(-.+)?$/.exec(property);
  if (spacing && EDGES[spacing[2] ?? '']) {
    const parts = splitTop(value, ' ');
    if (parts.length > 1) return unsupported(property, value);
    const edge = value === 'auto' ? 'auto' : length(property, value);
    return EDGES[spacing[2] ?? '']!.map(
      (side) => [`${spacing[1]}${side}`, edge] as [string, NativeStyleValue]
    );
  }
  const inset = /^(?:inset(-.+)?|(top|right|bottom|left))$/.exec(property);
  if (inset) {
    const edges = EDGES[inset[2] ? `-${inset[2]}` : (inset[1] ?? '')];
    if (edges)
      return edges.map((side) => [
        side.toLowerCase(),
        value === 'auto' ? 'auto' : length(property, value),
      ]);
  }
  const border = /^border(-top|-right|-bottom|-left)?-(width|color|style)$/.exec(property);
  if (border) {
    const [, side = '', kind] = border;
    if (kind === 'style') return value === 'solid' ? [] : unsupported(property, value);
    const sides = splitTop(value, ' ');
    if (kind === 'color' && sides.length > 1) {
      const [top, right = top, bottom = top, left = right] = sides;
      return [top, right, bottom, left].map((part, at) => [
        `border${SIDES[at]}Color`,
        color(property, part!),
      ]);
    }
    const parsed = kind === 'width' ? pixels(property, value) : color(property, value);
    if (kind === 'color' && !side) return [['borderColor', parsed]];
    return EDGES[side]!.map((edge) => [
      `border${edge}${kind === 'width' ? 'Width' : 'Color'}`,
      parsed,
    ]);
  }
  const radius = /^border(?:-(top|bottom)-(left|right))?-radius$/.exec(property);
  if (radius) {
    const size = pixels(property, value);
    const only = radius[1] && camel(`-${radius[1]}-${radius[2]}`);
    return (only ? [only] : CORNERS).map((corner) => [`radius${corner}`, size]);
  }
  switch (property) {
    case 'overflow':
      return ['X', 'Y'].flatMap((axis) => longhands(`overflow-${axis.toLowerCase()}`, value));
    case 'background-color':
      return [['background', color(property, value)]];
    case 'color':
      return [['color', value === 'inherit' ? INHERITED_COLOR : color(property, value)]];
    case 'text-shadow':
      return [['textShadow', shadows(property, value)]];
    case 'aspect-ratio': {
      const [width, height = 1] = value.split('/').map(Number);
      return width && height ? [['aspectRatio', width / height]] : unsupported(property, value);
    }
    case 'gap':
      return [
        ['rowGap', pixels(property, value)],
        ['columnGap', pixels(property, value)],
      ];
    case 'row-gap':
    case 'column-gap':
      return [[camel(property), pixels(property, value)]];
    case 'font-size':
      return [['fontSize', pixels(property, value)]];
    // A plain number is a multiple of the font size. A length is absolute.
    case 'line-height': {
      const multiple = evaluateNumber(value);
      return [['lineHeight', multiple === undefined ? length(property, value) : [0, multiple]]];
    }
    case 'letter-spacing':
      return value.endsWith('em') && !value.endsWith('rem')
        ? [['letterSpacing', [0, Number.parseFloat(value)]]]
        : [['letterSpacing', [value === 'normal' ? 0 : pixels(property, value), 0]]];
    case 'font-family':
      return [['fontFamily', /mono/i.test(value) ? 'mono' : 'sans']];
    case 'text-decoration-line':
      return [['textDecoration', value]];
    case 'rotate':
      return /^-?[\d.]+deg$/.test(value)
        ? [['rotate', Number.parseFloat(value)]]
        : unsupported(property, value);
    case 'grid-template-columns': {
      const columns = tracks(property, value);
      // Equal columns are the one kind that every target has.
      return [
        columns.every((track) => track.length === 1 && track[0] === 1)
          ? ['gridColumns', columns.length]
          : ['gridTracks', columns],
      ];
    }
    case 'grid-column': {
      const [, span] = /^span (\d+) \/ span \1$/.exec(value) ?? [];
      if (span) return [['gridSpan', Number(span)]];
      return value === '1 / -1' ? [['gridSpan', 'all']] : unsupported(property, value);
    }
    // Hides the box from the eye only.
    case 'clip-path':
      return value === 'inset(50%)' ? [['clip', 'all']] : unsupported(property, value);
    case 'flex': {
      if (/^\d+$/.test(value)) return longhands(property, `${value} 1 0px`);
      const [grow, shrink, basis] = splitTop(value === 'none' ? '0 0 auto' : value, ' ');
      if (!basis) return unsupported(property, value);
      return [
        ['flexGrow', Number(grow)],
        ['flexShrink', Number(shrink)],
        ['flexBasis', basis === 'auto' ? 'auto' : length(property, basis)],
      ];
    }
    case 'flex-basis':
      return [['flexBasis', value === 'auto' ? 'auto' : length(property, value)]];
    default:
      return unsupported(property, value);
  }
}

function record(rule: TokenRule, theme: Readonly<Record<string, string>>): NativeStyle {
  const set: Record<string, NativeStyleValue> = {};
  for (const [property, authored] of rule.declarations) {
    // These join longhands that the record already carries on their own.
    if ((property === 'box-shadow' || property === 'transform') && authored.includes('var(--pui-'))
      continue;
    if (property === '--pui-ring-shadow' || property === '--pui-ring-offset-shadow') {
      // The theme colours a ring that no token colours.
      const [name, fallback] =
        property === '--pui-ring-shadow'
          ? ['ringFallback', 'var(--pui-ring)']
          : ['ringOffsetFallback', 'var(--pui-background)'];
      set[name!] = parseColor(substitute(fallback!, theme) ?? '') ?? INHERITED_COLOR;
      continue;
    }
    // Read by an animation only, which has a property of its own.
    if (property.startsWith('--pui-animation-')) continue;
    const value = substitute(authored, theme);
    if (value === undefined)
      throw new Unsupported(`${property}: ${authored} names a variable that the theme has not.`);
    if (property === 'box-shadow') {
      set.shadow = shadows(property, value);
    } else if (property.startsWith('--')) {
      const input = composedInput(property, value);
      if (!input) return unsupported(property, value);
      set[input[0]] = input[1];
    } else for (const [name, parsed] of longhands(property, value)) set[name] = parsed;
  }
  return { order: rule.order, ...(rule.from && { from: rule.from }), set };
}

/** Longhands that the support code of a target cannot draw. */
const UNDRAWN = {
  flutter: {
    name: 'Flutter',
    longhands: [],
    draws: (longhand) =>
      /^(lineHeight|letterSpacing|translate[XY]|(min|max)?(width|height)|top|right|bottom|left|flexBasis)$/i.test(
        longhand
      ),
  },
  gpui: {
    name: 'GPUI',
    longhands: [
      'backgroundClip',
      'gridTracks',
      'justifyItems',
      'textShadow',
      'textTransform',
      'letterSpacing',
      'rotate',
      'scaleX',
      'scaleY',
      'translateX',
      'translateY',
      ...SIDES.map((side) => `border${side}Color`),
    ],
    // GPUI has pixels or a share, and only pixels for a border and a corner.
    draws: (longhand, [pixels]) => pixels === 0 && !/^(border|radius)/.test(longhand),
  },
} satisfies Record<
  string,
  {
    name: string;
    longhands: readonly string[];
    /** Whether the target has this length, which is not only pixels. */
    draws: (longhand: string, length: NativeLength) => boolean;
  }
>;

/** The styles that a target can draw, with a reason for each token that it cannot. */
export function stylesFor(target: keyof typeof UNDRAWN, styles: NativeStyles): NativeStyles {
  const { name, longhands, draws } = UNDRAWN[target];
  const rejected = new Map(styles.rejected);
  for (const [token, { set }] of Object.entries(styles.dark)) {
    const missing = longhands.find((longhand) => longhand in set);
    if (missing) rejected.set(token, `${name} has no ${missing} on an element.`);
    for (const [longhand, value] of Object.entries(set))
      if (isLength(value) && value[1] !== 0 && !draws(longhand, value))
        rejected.set(token, `${name} has no ${longhand} of ${value[1] * 100}% and ${value[0]}px.`);
  }
  const kept = (table: NativeStyleTable) =>
    Object.fromEntries(Object.entries(table).filter(([token]) => !rejected.has(token)));
  return { light: kept(styles.light), dark: kept(styles.dark), rejected };
}

/** Resolves tokens for both colour schemes. A `dark:` token has an empty record in the light one. */
export function lowerNativeStyles(
  tokens: Iterable<string>,
  source: NativeStyleSource
): NativeStyles {
  const light: Record<string, NativeStyle> = {};
  const dark: Record<string, NativeStyle> = {};
  const rejected = new Map<string, string>();
  for (const token of new Set(tokens)) {
    const rule = source.rule(token);
    if (!rule) {
      rejected.set(token, 'The style vocabulary has no such token.');
      continue;
    }
    const variants = rule.variants ?? [];
    const other = variants.find((variant) => variant !== 'dark');
    if (other) {
      rejected.set(token, `The ${other} variant has no native equivalent yet.`);
      continue;
    }
    try {
      const inLight = variants.length ? { order: rule.order, set: {} } : undefined;
      const lit = inLight ?? record(rule, source.themes.light);
      dark[token] = record(rule, source.themes.dark);
      light[token] = lit;
    } catch (error) {
      if (!(error instanceof Unsupported)) throw error;
      rejected.set(token, error.message);
    }
  }
  return { light, dark, rejected };
}

/** Every token that a component's rules or template carry, with the statement that writes it. */
export function* componentTokens(ir: ComponentIR) {
  for (const body of componentBodies(ir))
    for (const fn of body.behaviors)
      for (const { token, source } of behaviorTokens(fn.body)) yield { token, source };
}

function behaviorTokens(body: Parameters<typeof walkStmts>[0]) {
  const found: { token: string; source: ComponentIR['source'] }[] = [];
  walkStmts(body, (stmt) =>
    stmtExprs(stmt).forEach((value) =>
      walkExpr(value, (expr) => {
        if (expr.kind === 'lit' && expr.value.kind === 'tokens')
          for (const token of expr.value.values) found.push({ token, source: stmt.source });
      })
    )
  );
  return found;
}

/** One located diagnostic for each token of a component that has no record. */
export function nativeStyleDiagnostics(
  ir: ComponentIR,
  { rejected }: Pick<NativeStyles, 'rejected'>
): ComponentIRDiagnostic[] {
  const seen = new Set<string>();
  const out: ComponentIRDiagnostic[] = [];
  for (const { token, source } of componentTokens(ir)) {
    const reason = rejected.get(token);
    if (reason === undefined || seen.has(token)) continue;
    seen.add(token);
    out.push(new ComponentIRDiagnostic('style-token', source, `${token}: ${reason}`, [ir.id]));
  }
  return out;
}

const isLength = (value: NativeStyleValue): value is NativeLength =>
  Array.isArray(value) && value.length === 2 && value.every((part) => typeof part === 'number');

const rustNumber = (value: number) => (Number.isInteger(value) ? `${value}.` : `${value}`);

const isShadow = (value: object): value is NativeShadow => 'blur' in value;

function rustValue(value: NativeStyleValue): string {
  if (value === null) return 'Value::Current';
  if (typeof value === 'number') return `Value::Number(${rustNumber(value)})`;
  if (typeof value === 'string') return `Value::Text(${JSON.stringify(value)})`;
  if (isLength(value)) return `Value::Length(${value.map(rustNumber).join(', ')})`;
  const layers = value
    .filter(isShadow)
    .map(
      ({ inset, x, y, blur, spread, color }) =>
        `Shadow { inset: ${inset}, x: ${rustNumber(x)}, y: ${rustNumber(y)}, blur: ${rustNumber(blur)}, spread: ${rustNumber(spread)}, color: ${color} }`
    );
  return `Value::Shadows(&[${layers.join(', ')}])`;
}

/** One table as a constant for the `style` module of the GPUI support crate. `fonts` gives the family
 * behind the names `sans` and `mono`. */
export function printGpuiStyles(
  name: string,
  table: NativeStyleTable,
  fonts: Readonly<Record<string, string>>
): string {
  const rows = Object.entries(table)
    // Rust orders strings by their bytes. So does this, for the ASCII names of tokens.
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([token, { order, from = 0, set }]) => {
      const pairs = Object.entries(set).map(
        ([property, value]) =>
          `(${JSON.stringify(property)}, ${rustValue(property === 'fontFamily' ? (fonts[value as string] ?? value) : value)})`
      );
      return `    (${JSON.stringify(token)}, ${order}, ${rustNumber(from)}, &[${pairs.join(', ')}]),`;
    });
  return `pub const ${name}: &[Record] = &[\n${rows.join('\n')}\n];\n`;
}
