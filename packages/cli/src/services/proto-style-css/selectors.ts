export const PUI_STYLE_ATTR = 'data-pui-style';
export const PUI_COLOR_SCHEME_ATTR = 'data-pui-color-scheme';
export const SPLIT_ROOT_ATTR = 'data-pui-split-root-style';
export const SPLIT_SURFACE_ATTR = 'data-pui-split-surface';
export const SYSTEM_DARK_MEDIA_QUERY = '(prefers-color-scheme: dark)';
export const SYSTEM_REDUCED_MOTION_MEDIA_QUERY = '(prefers-reduced-motion: reduce)';
export const SYSTEM_THEME_FALLBACK_ROOT =
  ":root:not(.dark):not(.light):not([data-theme='dark']):not([data-theme='light'])";

export type ProtoStyleCssTarget = 'document' | 'shadow' | 'shadow-split';

export type CssRule = {
  token: string;
  css: string[];
};

export function isReducedMotionTransition(rule: CssRule): boolean {
  const utility = splitVariants(rule.token).at(-1);
  return utility === 'transition-transform' || utility === 'transition-[background-position]';
}

export function buildSplitHostSelector(token: string): string {
  const variants = splitVariants(token).slice(0, -1);
  let selector = `[${SPLIT_ROOT_ATTR}~="${escapeCssString(token)}"]`;
  let dark = false;
  for (const variant of variants) {
    if (variant === 'dark') dark = true;
    else if (variant === 'motion-reduce') continue;
    else if (variant === 'selection' && isStaticSelectionToken(token)) continue;
    else if (variant === 'placeholder' && isStaticPlaceholderColorToken(token)) continue;
    else {
      if (
        !/^(hover|active|disabled|focus-visible|data-\[.+\]|not-\[data-[\w-]+\]|aria-[\w-]+)$/.test(
          variant
        )
      ) {
        throw new Error(`[shadow split CSS] unsupported condition in ${token}`);
      }
      selector = applyVariant(selector, variant)[0]!;
    }
  }
  // Document dark context uses :where(): moving it onto :host must not add
  // specificity and reverse its precedence against exposed-state conditions.
  return `${dark ? `:where(:host([${PUI_COLOR_SCHEME_ATTR}='dark']))` : ''}:host(${selector})`;
}

export function sortUtilityOverrides(rules: CssRule[]): void {
  // Tailwind cascade ordering: `transition-*` utilities carry the default
  // duration/timing, so explicit `duration-*`/`ease-*`/`delay-*` overrides must
  // be emitted after them. Explicit `leading-*` utilities also override the
  // line-height emitted by composite `text-*` utilities. The incoming token
  // list is alphabetical. Directional colors and corners likewise follow
  // their all-edge shorthands, regardless of token spelling or input order.
  // Explicit outline longhands follow the transparent outline-none shorthand;
  // authors can keep its boundary suppression while painting a 1px focus line.
  const overridePriority = (rule: CssRule): number => {
    const utility = splitVariants(rule.token).at(-1) ?? '';
    if (/^(duration|ease|delay)-/.test(utility)) return 1;
    if (/^rounded-[trbl]-/.test(utility)) return 1;
    if (/^border-b-(?:[a-z]|\[#)/.test(utility)) return 1;
    if (
      rule.css.some((declaration) => /^outline-(?:style|width|color|offset):/.test(declaration)) &&
      !rule.css.some((declaration) => declaration.startsWith('outline:'))
    )
      return 1;
    if (/^leading-/.test(utility)) return 2;
    return 0;
  };
  // Dark context deliberately has zero specificity. Its declarations must
  // follow unconditioned utilities, before the more specific state recipes.
  // Keep shorthand/longhand priority and existing ties within each group.
  const conditionPriority = (rule: CssRule): number => {
    const variants = splitVariants(rule.token).slice(0, -1);
    if (variants.length === 0) return 0;
    return variants.length === 1 && variants[0] === 'dark' ? 1 : 2;
  };
  rules.sort(
    (a, b) =>
      conditionPriority(a) - conditionPriority(b) || overridePriority(a) - overridePriority(b)
  );
}

export function buildSelectors(
  token: string,
  {
    target = 'document',
    systemPreferenceFallback = false,
  }: {
    target?: ProtoStyleCssTarget;
    systemPreferenceFallback?: boolean;
  } = {}
): string[] {
  if (target === 'shadow-split') {
    const selector = `${buildSplitHostSelector(token)} > [${SPLIT_SURFACE_ATTR}][${PUI_STYLE_ATTR}~="${escapeCssString(token)}"]`;
    if (isStaticSelectionToken(token)) return applyVariant(selector, 'selection');
    if (isStaticPlaceholderColorToken(token)) return applyVariant(selector, 'placeholder');
    if (isHitEnvelopeToken(token)) return [`${selector}::before`];
    return [selector];
  }
  const parts = splitVariants(token);
  const variants = parts.slice(0, -1);
  let selectors = [`:where([${PUI_STYLE_ATTR}~="${escapeCssString(token)}"])`];
  let dark = false;

  for (const variant of variants) {
    if (variant === 'dark') {
      dark = true;
      continue;
    }
    if (variant === 'motion-reduce') {
      continue;
    }
    selectors = selectors.flatMap((selector) => applyVariant(selector, variant));
  }

  if (dark) {
    if (target === 'shadow') {
      return selectors.map(
        (selector) => `:where(:host([${PUI_COLOR_SCHEME_ATTR}='dark'])) ${selector}`
      );
    }

    if (systemPreferenceFallback) {
      return selectors.map((selector) => `:where(${SYSTEM_THEME_FALLBACK_ROOT}) ${selector}`);
    }

    selectors = selectors.flatMap((selector) => [
      `:where(.dark) ${selector}`,
      `:where(.dark)${selector}`,
      `:where([data-theme='dark']) ${selector}`,
      `:where([data-theme='dark'])${selector}`,
    ]);
  }

  if (isHitEnvelopeToken(token)) selectors = selectors.map((selector) => `${selector}::before`);
  return selectors;
}

export function isHitEnvelopeToken(token: string): boolean {
  return splitVariants(token).at(-1) === 'hit-envelope-translate-1';
}

export function hasDarkVariant(token: string): boolean {
  return splitVariants(token).slice(0, -1).includes('dark');
}

export function isStaticPlaceholderColorToken(token: string): boolean {
  return /^placeholder:text-(foreground|muted-foreground|placeholder|primary|destructive)$/.test(
    token
  );
}

export function isStaticSelectionToken(token: string): boolean {
  if (!token.startsWith('selection:')) return false;
  const parts = splitVariants(token);
  return parts.length === 2 && token === `selection:${parts[1]}`;
}

export function hasMotionReduceVariant(token: string): boolean {
  return splitVariants(token).slice(0, -1).includes('motion-reduce');
}

export function applyVariant(selector: string, variant: string): string[] {
  if (variant === 'selection') return [`${selector}::selection`];
  if (variant === 'hover') return [`${selector}:hover`];
  if (variant === 'active') return [`${selector}:active`];
  if (variant === 'disabled') return [`${selector}:disabled`];
  if (variant === 'focus-visible') return [`${selector}:focus-visible`];
  if (variant === 'placeholder') return [`${selector}::placeholder`];

  const notDataMatch = variant.match(/^not-\[data-([a-zA-Z0-9-]+)\]$/);
  if (notDataMatch) {
    return [`${selector}:not([data-${notDataMatch[1]}])`];
  }

  if (variant.startsWith('aria-')) {
    const name = variant.slice('aria-'.length);
    return [`${selector}[aria-${name}='true']`];
  }

  const dataMatch = variant.match(/^data-\[(.+)\]$/);
  if (dataMatch) {
    const body = dataMatch[1] ?? '';
    const eq = body.indexOf('=');
    if (eq >= 0) {
      const name = body.slice(0, eq);
      const value = body.slice(eq + 1).replace(/^['\"]|['\"]$/g, '');
      return [`${selector}[data-${name}='${escapeCssString(value)}']`];
    }
    return [`${selector}[data-${body}]`];
  }

  return [selector];
}

export function splitVariants(token: string): string[] {
  const parts: string[] = [];
  let current = '';
  let depth = 0;

  for (const char of token) {
    if (char === '[') depth += 1;
    if (char === ']') depth = Math.max(0, depth - 1);
    if (char === ':' && depth === 0) {
      parts.push(current);
      current = '';
      continue;
    }
    current += char;
  }

  parts.push(current);
  return parts.filter(Boolean);
}

/**
 * `composedShadow` and `transformValue` read custom properties through a
 * `var(name, fallback)` fallback, and the fallback only applies while the
 * property is unset. Custom properties inherit, so once an ancestor sets one,
 * every styled descendant that composes the same shorthand paints the
 * ancestor's value again at its own size: a focus ring repeats on any
 * descendant carrying a shadow token, and a pressed scale is applied a second
 * time by a descendant carrying a translate token.
 *
 * Resetting each one to `initial` restores the guaranteed-invalid value, so the
 * fallback declared next to each `var()` fires again and stays the single place
 * that value is written. The selector is `:where()` so the reset never outranks
 * a token rule, and it is first in the layer so any equally weighted token rule
 * still wins on order.
 */
export function composedPropertyReset(): string[] {
  const properties = [
    'ring-offset-shadow',
    'ring-shadow',
    'shadow',
    'ring-inset',
    'ring-width',
    'ring-offset-width',
    'ring-color',
    'ring-offset-color',
    'translate-x',
    'translate-y',
    'scale-x',
    'scale-y',
  ];

  return [
    `  :where([${PUI_STYLE_ATTR}]) {`,
    ...properties.map((property) => `    --pui-${property}: initial;`),
    '  }',
    '',
  ];
}

export function nativeControlNormalization(): string[] {
  return [
    `  :where(button[${PUI_STYLE_ATTR}], input[${PUI_STYLE_ATTR}], select[${PUI_STYLE_ATTR}], textarea[${PUI_STYLE_ATTR}]) {`,
    '    font: inherit;',
    '    font-feature-settings: inherit;',
    '    font-variation-settings: inherit;',
    '    letter-spacing: inherit;',
    '    color: inherit;',
    '    margin: 0;',
    '    padding: 0;',
    '    border: 0;',
    '    background: transparent;',
    '    opacity: 1;',
    '  }',
    '',
  ];
}

export function escapeCssString(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/'/g, "\\'");
}

/**
 * Serializes a complete CSS string literal including its quote delimiters.
 * Line breaks and control characters use hex escapes with a trailing space so
 * they stay inside one single-line string token. U+0000 and unpaired surrogates
 * map to U+FFFD, matching CSS input preprocessing.
 */
export function serializeCssString(value: string, quote: "'" | '"' = "'"): string {
  let escaped = '';
  for (const char of value) {
    const code = char.codePointAt(0)!;
    if (char === '\\' || char === quote) {
      escaped += `\\${char}`;
    } else if (code === 0 || (code >= 0xd800 && code <= 0xdfff)) {
      escaped += '\\FFFD ';
    } else if (code <= 0x1f || code === 0x7f || code === 0x2028 || code === 0x2029) {
      escaped += `\\${code.toString(16).toUpperCase()} `;
    } else {
      escaped += char;
    }
  }
  return `${quote}${escaped}${quote}`;
}
