/**
 * Style tokens for hosts without CSS. Each token becomes a typed record of longhands with every
 * theme variable, length and colour resolved. The Flutter and GPUI support code applies the records
 * and knows no token name. The caller supplies the declarations of a token, because the style
 * vocabulary belongs to the CLI and the site.
 */
import {
  componentBodies,
  stmtExprs,
  trivialPureValue,
  walkExpr,
  walkStmts,
  type ComponentBody,
  type ComponentIR,
  type RootView,
  type ViewNode,
} from '../ir.ts';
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
// transitions from the tokens themselves, and the host places the line under a text. That line can be some pixels nearer to the text than on the Web.
const WITHOUT_EFFECT = new Set([
  '-webkit-tap-highlight-color',
  '-webkit-user-select',
  'appearance',
  'outline',
  'outline-offset',
  'outline-style',
  'resize',
  'text-underline-offset',
  'isolation',
  'touch-action',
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
  'overflow-wrap': ['normal', 'break-word', 'anywhere'],
  'justify-items': ['stretch', 'flex-start', 'flex-end', 'center'],
  'text-decoration-line': ['none', 'underline', 'line-through'],
  'font-style': ['normal', 'italic'],
  'font-variant-numeric': ['normal', 'tabular-nums'],
  'text-overflow': ['clip', 'ellipsis'],
  cursor: ['pointer', 'default', 'not-allowed', 'text'],
  'pointer-events': ['none', 'auto'],
  'overflow-x': ['visible', 'hidden', 'clip'],
  'overflow-y': ['visible', 'hidden', 'clip'],
};
/** The values that a native host has by itself. It has no others. */
const AS_IT_IS: Readonly<Record<string, RegExp>> = {
  'text-decoration-color': /^currentcolor$/i,
  'text-decoration-thickness': /^(auto|from-font|1px)$/,
  'text-wrap': /^(wrap|pretty)$/,
  'transition-delay': /^0m?s$/,
};
const LENGTHS = new Set(['width', 'height', 'min-width', 'min-height', 'max-width', 'max-height']);
const NUMBERS = new Set(['flex-grow', 'flex-shrink', 'z-index']);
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
      return ['ringColor', color(name, value)];
    case '--pui-ring-offset-color':
      return ['ringOffsetColor', color(name, value)];
    case '--pui-ring-inset':
      return ['ringInset', value === 'inset' ? 1 : 0];
    case '--pui-shadow':
      return ['shadow', shadows(name, value)];
    case '--pui-translate-x':
      return ['translateX', length(name, value)];
    case '--pui-translate-y':
      return ['translateY', length(name, value)];
    case '--pui-scale-x':
      return ['scaleX', factor(name, value)];
    case '--pui-scale-y':
      return ['scaleY', factor(name, value)];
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
    // A bare `1fr` is at least as wide as its content, which no native grid does.
    const share = /^minmax\(0(?:px)?,\s*([\d.]+)fr\)$/.exec(track);
    return [share ? [Number(share[1])] : length(property, track)];
  });
}

function color(property: string, value: string): number | null {
  const parsed = parseColor(value);
  return parsed === undefined ? unsupported(property, value) : parsed;
}

/** A plain number or a percentage. */
function factor(property: string, value: string): number {
  const [px, share] = evaluateLength(value) ?? [0, evaluateNumber(value)];
  return px === 0 && share !== undefined ? share : unsupported(property, value);
}

/** The longhands of one declaration whose variables are already replaced. */
function longhands(property: string, value: string): [string, NativeStyleValue][] {
  if (WITHOUT_EFFECT.has(property)) return [];
  // Every native box has its padding and border inside.
  if (property === 'box-sizing' && value === 'border-box') return [];
  if (AS_IT_IS[property]?.test(value)) return [];
  if (KEYWORDS[property]?.includes(value))
    return [[property === 'text-decoration-line' ? 'textDecoration' : camel(property), value]];
  if (LENGTHS.has(property)) {
    if (value === 'auto' || value === 'none') return [[camel(property), 'auto']];
    if (value === 'fit-content') return [[camel(property), 'content']];
    return [[camel(property), length(property, value)]];
  }
  if (property === 'opacity')
    return [['opacity', Math.min(1, Math.max(0, factor(property, value)))]];
  if (NUMBERS.has(property) && Number.isFinite(Number(value)))
    return [[camel(property), Number(value)]];
  if (property === 'font-weight' && /^[1-9]00$/.test(value)) return [['fontWeight', Number(value)]];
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
      // The elements inside inherit a percentage as a length, unlike a multiple.
      if (multiple === undefined && value.includes('%')) return unsupported(property, value);
      return [['lineHeight', multiple === undefined ? length(property, value) : [0, multiple]]];
    }
    case 'letter-spacing':
      return value.endsWith('em') && !value.endsWith('rem')
        ? [['letterSpacing', [0, Number.parseFloat(value)]]]
        : [['letterSpacing', [value === 'normal' ? 0 : pixels(property, value), 0]]];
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

/** The one of the two fonts of a theme that a stack names. A stack of the device names one by its
 * generic family. */
function fontFamily(stack: string, theme: Readonly<Record<string, string>>): 'sans' | 'mono' {
  const plain = (value = '') => value.replace(/\s+/g, ' ').trim();
  if (plain(stack) === plain(theme['--pui-font-mono'])) return 'mono';
  if (plain(stack) === plain(theme['--pui-font-sans'])) return 'sans';
  if (/^(ui-|system-ui|-apple-system|sans-serif|monospace)/.test(stack)) {
    if (/\bmonospace\b/.test(stack)) return 'mono';
    if (/\bsans-serif\b/.test(stack)) return 'sans';
  }
  return unsupported('font-family', plain(stack));
}

/** A value with the variables of the theme in it. */
function themed(property: string, authored: string, theme: Readonly<Record<string, string>>) {
  const value = substitute(authored, theme);
  if (value === undefined)
    throw new Unsupported(`${property}: ${authored} names a variable that the theme has not.`);
  return value;
}

/**
 * The line that sets an opaque surface apart. The edge of glass takes its place, so a renderer makes
 * the border of an element with `glassLine` clear while the element shows glass.
 */
const NEUTRAL_LINE = 'var(--pui-border)';

function record(rule: TokenRule, theme: Readonly<Record<string, string>>): NativeStyle {
  const set: Record<string, NativeStyleValue> = {};
  for (const [property, authored] of rule.declarations) {
    if (property === 'border-color' && authored === NEUTRAL_LINE) set.glassLine = 1;
    // These join longhands that the record already carries on their own.
    if ((property === 'box-shadow' || property === 'transform') && authored.includes('var(--pui-'))
      continue;
    if (property === '--pui-ring-shadow' || property === '--pui-ring-offset-shadow') {
      // The theme colours a ring that no token colours.
      const [name, fallback] =
        property === '--pui-ring-shadow'
          ? ['ringFallback', 'var(--pui-ring)']
          : ['ringOffsetFallback', 'var(--pui-background)'];
      set[name!] = color(property, themed(property, fallback!, theme));
      continue;
    }
    // Read by an animation only, which has a property of its own.
    if (property.startsWith('--pui-animation-')) continue;
    const value = themed(property, authored, theme);
    if (property === 'font-family') set.fontFamily = fontFamily(value, theme);
    else if (property === 'box-shadow') {
      set.shadow = shadows(property, value);
    } else if (property.startsWith('--')) {
      const input = composedInput(property, value);
      if (!input) return unsupported(property, value);
      set[input[0]] = input[1];
    } else for (const [name, parsed] of longhands(property, value)) set[name] = parsed;
  }
  return { order: rule.order, ...(rule.from && { from: rule.from }), set };
}

const isLength = (value: NativeStyleValue): value is NativeLength =>
  Array.isArray(value) && value.length === 2 && value.every((part) => typeof part === 'number');

/** Whether a target draws a value of one longhand. */
type Draws = (value: NativeStyleValue) => boolean;

const any: Draws = () => true;
const oneOf =
  (...values: readonly NativeStyleValue[]): Draws =>
  (value) =>
    values.includes(value);
const either =
  (...draws: readonly Draws[]): Draws =>
  (value) =>
    draws.some((draw) => draw(value));
const inPixels: Draws = (value) => typeof value === 'number' || (isLength(value) && value[1] === 0);
const inPixelsFrom0: Draws = (value) =>
  inPixels(value) && (isLength(value) ? value[0] : (value as number)) >= 0;
/** Pixels or a share of the container, but not a sum of both. */
const inOneUnit: Draws = (value) => isLength(value) && (value[0] === 0 || value[1] === 0);
const isFull: Draws = (value) => isLength(value) && value[0] === 0 && value[1] === 1;
const isZero: Draws = (value) => isLength(value) && value.every((part) => part === 0);
/** `null` is `currentColor`, which not every place of a target can take. */
const isColor: Draws = (value) => typeof value === 'number';

const each = (names: readonly string[], draws: Draws) =>
  Object.fromEntries(names.map((name) => [name, draws]));
const sides = (name: string, draws: Draws, end = '') =>
  each(
    SIDES.map((side) => `${name}${side}${end}`),
    draws
  );

/** What both renderers draw in the same way. */
const COMMON: Readonly<Record<string, Draws>> = {
  background: isColor,
  color: any,
  opacity: any,
  fontSize: inPixels,
  fontWeight: any,
  fontFamily: any,
  textAlign: any,
  // Flutter breaks any word that does not fit.
  overflowWrap: any,
  textDecoration: any,
  justifyContent: any,
  shadow: any,
  ringWidth: any,
  ringOffsetWidth: any,
  ringInset: any,
  ringFallback: any,
  ringOffsetFallback: any,
  glassLine: any,
  ...sides('padding', inPixels),
  ...sides('border', inPixels, 'Width'),
  ...each(
    CORNERS.map((corner) => `radius${corner}`),
    inPixels
  ),
};

/**
 * What the support code of a target draws: `proto_style.dart` and `style.rs`. A longhand that is
 * not here, and a value that its entry does not take, is a reason to reject the token.
 */
const DRAWN: Readonly<
  Record<
    'flutter' | 'gpui',
    {
      name: string;
      draws: Readonly<Record<string, Draws>>;
      /** Generated code gives several children a fixed column or row, and reads no style for it. */
      fixedFlow?: true;
      /** Listeners and focus are outside the styled box, so they stay when it is not displayed. */
      keepsHiddenInput?: true;
      /** Generated code draws the text of a part as it is written. */
      fixedCase?: true;
      /** The sides of a border have colors of their own, so `border-color` competes with each. */
      sideColors?: true;
      /** The caller draws these for the root and the content of a slot. The part has no code for
       * them, so its inner elements and its own texts cannot have them. */
      byCaller?: {
        readonly box: Readonly<Record<string, Draws>>;
        readonly text: Readonly<Record<string, Draws>>;
      };
      /** A box moves by its insets, so a box with insets of its own cannot move. */
      movesByInset?: true;
    }
  >
> = {
  flutter: {
    name: 'Flutter',
    fixedFlow: true,
    keepsHiddenInput: true,
    fixedCase: true,
    sideColors: true,
    draws: {
      ...COMMON,
      display: oneOf(
        'block',
        'inline',
        'inline-block',
        'flex',
        'inline-flex',
        'grid',
        'inline-grid',
        'none'
      ),
      position: any,
      flexDirection: oneOf('row', 'column'),
      flexWrap: oneOf('nowrap', 'wrap'),
      alignItems: any,
      alignSelf: any,
      flexGrow: any,
      flexShrink: any,
      flexBasis: either(oneOf('auto'), isLength),
      rowGap: inPixels,
      columnGap: inPixels,
      gridColumns: any,
      gridTracks: any,
      gridSpan: any,
      justifyItems: any,
      aspectRatio: any,
      ...each(['width', 'height'], either(oneOf('auto', 'content'), isLength)),
      ...each(['minWidth', 'minHeight', 'maxWidth', 'maxHeight'], either(oneOf('auto'), isLength)),
      ...each(['top', 'right', 'bottom', 'left'], either(oneOf('auto'), isLength)),
      ...sides('margin', either(oneOf('auto'), inPixels)),
      borderColor: any,
      ...sides('border', any, 'Color'),
      backgroundClip: any,
      ringColor: any,
      ringOffsetColor: any,
      whiteSpace: any,
      lineHeight: any,
      letterSpacing: any,
      textTransform: any,
      textShadow: any,
      textOverflow: any,
      fontStyle: any,
      fontVariantNumeric: any,
      ...each(['translateX', 'translateY', 'scaleX', 'scaleY', 'rotate'], any),
      ...each(['overflowX', 'overflowY', 'clip'], any),
      zIndex: any,
      cursor: any,
      pointerEvents: any,
    },
  },
  gpui: {
    name: 'GPUI',
    byCaller: {
      box: { backgroundClip: oneOf('padding-box'), display: oneOf('inline') },
      text: {
        letterSpacing: (value) => !isZero(value),
        textTransform: (value) => value !== 'none',
      },
    },
    movesByInset: true,
    draws: {
      ...COMMON,
      ...sides('padding', inOneUnit),
      display: oneOf('block', 'inline', 'flex', 'inline-flex', 'grid', 'inline-grid', 'none'),
      position: any,
      flexDirection: any,
      flexWrap: any,
      alignItems: any,
      alignSelf: any,
      flexGrow: any,
      flexShrink: any,
      flexBasis: either(oneOf('auto'), inOneUnit),
      rowGap: inPixels,
      columnGap: inPixels,
      gridColumns: any,
      gridSpan: any,
      aspectRatio: any,
      clip: any,
      textOverflow: any,
      // The fonts have no italic, and GPUI slants none.
      fontStyle: oneOf('normal'),
      fontVariantNumeric: any,
      ...each(
        ['width', 'height', 'minWidth', 'minHeight', 'maxWidth', 'maxHeight'],
        either(oneOf('auto'), inOneUnit)
      ),
      ...each(['top', 'right', 'bottom', 'left'], either(oneOf('auto'), inOneUnit)),
      ...sides('margin', either(oneOf('auto'), inOneUnit)),
      borderColor: isColor,
      ringColor: isColor,
      ringOffsetColor: isColor,
      whiteSpace: oneOf('normal', 'nowrap'),
      lineHeight: inOneUnit,
      letterSpacing: any,
      textTransform: any,
      backgroundClip: any,
      ...each(['translateX', 'translateY'], inPixels),
      ...each(['overflowX', 'overflowY'], any),
      cursor: any,
      pointerEvents: any,
    },
  },
};

const printed = (value: NativeStyleValue) =>
  value === null
    ? 'currentColor'
    : isLength(value)
      ? [value[1] && `${value[1] * 100}%`, value[0] && `${value[0]}px`]
          .filter(Boolean)
          .join(' + ') || '0'
      : typeof value === 'object'
        ? 'this value'
        : `${value}`;

/** The styles that a target can draw, with a reason for each token that it cannot. */
export function stylesFor(target: keyof typeof DRAWN, styles: NativeStyles): NativeStyles {
  const { name, draws, sideColors } = DRAWN[target];
  const rejected = new Map(styles.rejected);
  for (const table of [styles.light, styles.dark])
    for (const [token, { set }] of Object.entries(table))
      for (const [longhand, value] of Object.entries(set)) {
        const draw = Object.hasOwn(draws, longhand) ? draws[longhand] : undefined;
        if (!draw?.(value))
          rejected.set(token, `${name} does not draw ${longhand}: ${printed(value)}.`);
      }
  const kept = (table: NativeStyleTable) =>
    Object.fromEntries(
      Object.entries(table)
        .filter(([token]) => !rejected.has(token))
        .map(([token, style]) => {
          const { borderColor, ...set } = style.set;
          if (!sideColors || borderColor === undefined) return [token, style];
          const colors = SIDES.map((side) => [`border${side}Color`, borderColor]);
          return [token, { ...style, set: { ...Object.fromEntries(colors), ...set } }];
        })
    );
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
    // The renderers read the timing from the names of the tokens.
    if (
      (rule.from || variants.length) &&
      rule.declarations.some(([property]) => property.startsWith('transition-'))
    ) {
      rejected.set(token, 'A native transition has one timing for every width and colour scheme.');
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

/**
 * The style functions of a root that receives input and is not disabled while they apply. The
 * listeners of a disabled part already do nothing.
 */
function interactiveStyles(body: ComponentBody): ReadonlySet<string> {
  if (!body.connections?.length) return new Set();
  const input = (inputs: readonly { name: string; fn: string }[], name: string) =>
    inputs.find((entry) => entry.name === name)?.fn;
  const value = (fn: string | undefined) => {
    const expr = trivialPureValue(body.behaviors.find(({ binding }) => binding.id === fn));
    return expr && JSON.stringify(expr);
  };
  const accessible = body.capabilities.find(({ kind }) => kind === 'accessible');
  const disabled = accessible && value(input(accessible.inputs, 'disabled'));
  const rules = body.capabilities.filter(({ kind }) => kind === 'style-rule');
  const view = body.view?.kind === 'element' ? body.view.style : undefined;
  return new Set(
    [
      view,
      ...rules
        .filter(({ inputs }) => !disabled || value(input(inputs, 'when')) !== disabled)
        .map(({ inputs }) => input(inputs, 'style')),
    ].filter((fn) => fn !== undefined)
  );
}

const ALIGNMENT: ReadonlySet<string> = new Set(['justifyContent', 'alignItems']);
const FLOW: ReadonlySet<string> = new Set([
  ...ALIGNMENT,
  'flexDirection',
  'flexWrap',
  'rowGap',
  'columnGap',
]);

/** Whether a style places its box by itself, so that a target has no insets left to move it. */
const isPlaced = (style: NativeStyle | undefined): boolean =>
  style !== undefined &&
  (style.set.position === 'absolute' ||
    ['top', 'right', 'bottom', 'left'].some((side) => isLength(style.set[side] ?? null)));

/** Whether a component writes text by itself, and not only through its slot. */
export function hasOwnText(ir: ComponentIR): boolean {
  const writes = (node: ViewNode | RootView): boolean =>
    node.kind === 'text' ||
    (node.kind === 'view-choice'
      ? [...node.whenTrue, ...node.whenFalse].some(writes)
      : node.kind === 'element' && node.children.some(writes));
  return componentBodies(ir).some((body) => writes(body.view));
}

const styleOf = ({ inputs }: ComponentBody['capabilities'][number]) =>
  inputs.find(({ name }) => name === 'style')?.fn;

const rootStyles = (body: ComponentBody): ReadonlySet<string | undefined> =>
  new Set([
    body.view.kind === 'element' ? body.view.style : undefined,
    ...body.capabilities.filter(({ kind }) => kind === 'style-rule').map(styleOf),
  ]);

/**
 * The style functions of the elements that hold several children, and of those that hold one of
 * their own. The caller lays out the content of a slot, so an element with only a slot is in neither.
 */
function flowStyles(body: ComponentBody) {
  const several = new Set<string | undefined>();
  const single = new Set<string | undefined>();
  const place = (children: readonly ViewNode[], styles: readonly (string | undefined)[]): void => {
    const [only] = children;
    if (children.length === 1 && only?.kind === 'view-choice') {
      place(only.whenTrue, styles);
      place(only.whenFalse, styles);
    } else if (children.length > 1) styles.forEach((fn) => several.add(fn));
    else if (only && only.kind !== 'slot') styles.forEach((fn) => single.add(fn));
  };
  const visit = (node: ViewNode, styles: readonly (string | undefined)[] = []): void => {
    if (node.kind === 'view-choice')
      for (const child of [...node.whenTrue, ...node.whenFalse]) visit(child);
    if (node.kind !== 'element') return;
    place(node.children, [...styles, node.style]);
    node.children.forEach((child) => visit(child));
  };
  visit(body.view, body.capabilities.filter(({ kind }) => kind === 'style-rule').map(styleOf));
  return { several, single };
}

/**
 * One located diagnostic for each token of a component that has no record. With `target`, also for
 * one that the target cannot draw at its place.
 */
export function nativeStyleDiagnostics(
  ir: ComponentIR,
  { rejected, light, dark }: Pick<NativeStyles, 'rejected'> & Partial<NativeStyles>,
  target?: keyof typeof DRAWN
): ComponentIRDiagnostic[] {
  const seen = new Set<string>();
  const out: ComponentIRDiagnostic[] = [];
  for (const { token, source } of componentTokens(ir)) {
    const reason = rejected.get(token);
    if (reason === undefined || seen.has(token)) continue;
    seen.add(token);
    out.push(new ComponentIRDiagnostic('style-token', source, `${token}: ${reason}`, [ir.id]));
  }
  if (!target) return out;
  const { name, fixedFlow, keepsHiddenInput, fixedCase, byCaller, movesByInset } = DRAWN[target];
  const refuse = (
    body: ComponentBody,
    fns: ReadonlySet<string | undefined>,
    undrawn: (longhand: string, value: NativeStyleValue) => boolean,
    reason: string
  ) => {
    for (const fn of body.behaviors)
      if (fns.has(fn.binding.id))
        for (const { token, source } of behaviorTokens(fn.body)) {
          const sets = [light, dark].flatMap((table) => Object.entries(table?.[token]?.set ?? {}));
          if (sets.some(([longhand, value]) => undrawn(longhand, value)))
            out.push(
              new ComponentIRDiagnostic('style-token', source, `${token}: ${reason}`, [ir.id])
            );
        }
  };
  // Letters go down from one part to the parts in it.
  const written = hasOwnText(ir);
  for (const body of componentBodies(ir)) {
    if (fixedCase && written)
      refuse(
        body,
        new Set(body.behaviors.map(({ binding }) => binding.id)),
        (longhand, value) => longhand === 'textTransform' && value !== 'none',
        `${name} does not change the letters of a part's own text.`
      );
    // Both targets put the listeners outside the styled box, so its hit test does not stop them.
    refuse(
      body,
      interactiveStyles(body),
      (longhand, value) => longhand === 'pointerEvents' && value === 'none',
      `${name} cannot take an enabled part out of the hit test.`
    );
    if (
      keepsHiddenInput &&
      (body.connections?.length || body.capabilities.some(({ kind }) => kind === 'focus'))
    )
      refuse(
        body,
        rootStyles(body),
        (longhand, value) => longhand === 'display' && value === 'none',
        `${name} cannot take the input of a hidden part away.`
      );
    if (byCaller) {
      const roots = rootStyles(body);
      const inner = new Set(
        body.behaviors.map(({ binding }) => binding.id).filter((fn) => !roots.has(fn))
      );
      const reason = `${name} draws it at the root of a part only, and for the content of a slot.`;
      const has =
        (...groups: readonly Readonly<Record<string, Draws>>[]) =>
        (longhand: string, value: NativeStyleValue) =>
          groups.some((group) => group[longhand]?.(value));
      refuse(body, inner, has(byCaller.box, byCaller.text), reason);
      refuse(body, roots, has({ display: oneOf('inline') }), reason);
      if (written) refuse(body, roots, has(byCaller.text), reason);
    }
    if (movesByInset) {
      const placed = body.behaviors.some((fn) =>
        behaviorTokens(fn.body).some(({ token }) =>
          [light, dark].some((table) => isPlaced(table?.[token]))
        )
      );
      if (placed)
        refuse(
          body,
          new Set(body.behaviors.map(({ binding }) => binding.id)),
          (longhand, value) => /^translate/.test(longhand) && !isZero(value),
          `${name} cannot move a box that has a place of its own.`
        );
    }
    if (!fixedFlow) continue;
    const { several, single } = flowStyles(body);
    const reason = `${name} does not lay out the elements inside a part with it.`;
    refuse(
      body,
      several,
      (longhand, value) =>
        FLOW.has(longhand) || (longhand === 'display' && value !== 'block' && value !== 'none'),
      reason
    );
    refuse(body, single, (longhand) => ALIGNMENT.has(longhand), reason);
  }
  return out;
}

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
