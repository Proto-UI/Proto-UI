import {
  SPLIT_ROOT_ATTR,
  SPLIT_SURFACE_ATTR,
  SYSTEM_REDUCED_MOTION_MEDIA_QUERY,
  buildSplitHostSelector,
  hasMotionReduceVariant,
  isHitEnvelopeToken,
  isReducedMotionTransition,
  isStaticPlaceholderColorToken,
  isStaticSelectionToken,
  splitVariants,
  type CssRule,
} from './selectors.js';

const SPLIT_COMPILED_RECEIPT = '--pui-split-compiled-receipt';
const SPLIT_METRIC_SIDES = ['top', 'right', 'bottom', 'left'] as const;
const SPLIT_LOGICAL_PADDING_AXES = new Set(['padding-inline', 'padding-block']);
const SPLIT_LOGICAL_PADDING_EDGES = new Set([
  'padding-inline-start',
  'padding-inline-end',
  'padding-block-start',
  'padding-block-end',
]);

// Bind each generated split selector to its declaration recipe. This detects
// stale or locally altered companions; it is not an authenticity signature.
function splitCompiledReceipt(selector: string, declarations: readonly string[]): string {
  const input = `${selector.replace(/\s/g, '')}{${declarations.join('').replace(/\s/g, '')}}`;
  let hash = 2166136261;
  for (let index = 0; index < input.length; index += 1) {
    hash = Math.imul(hash ^ input.charCodeAt(index), 16777619);
  }
  return `${SPLIT_COMPILED_RECEIPT}: ${(hash >>> 0).toString(36)};`;
}

const RULE_INDENT = ['', '  ', '    ', '      '] as const;

/** Write a selector list and its declarations at the containing layer or media depth. */
export function pushCssRule(
  lines: string[],
  selectors: string | readonly string[],
  declarations: readonly string[],
  depth: 0 | 1 | 2 | 3,
  receipt?: 'split'
): void {
  const indent = RULE_INDENT[depth];
  const selector = typeof selectors === 'string' ? selectors : selectors.join(`,\n${indent}`);
  lines.push(`${indent}${selector} {`);
  for (const declaration of declarations) lines.push(`${indent}  ${declaration}`);
  if (receipt) lines.push(`${indent}  ${splitCompiledReceipt(selector, declarations)}`);
  lines.push(`${indent}}`);
}

export function renderShadowSplitCss(rules: readonly CssRule[], surfaceCss: string): string {
  const baseSelector = `:host([${SPLIT_ROOT_ATTR}])`;
  const baseDeclarations = [
    '--pui-split-motion-recipe: h1;',
    '--pui-split-percentage-translation-recipe: v1;',
    '--pui-split-participation-coordinate-recipe: i1;',
    '--pui-split-intrinsic-nowrap-recipe: v1;',
    '--pui-split-intrinsic-full-width-recipe: v1;',
    '--pui-split-dialog-motion-recipe: k1;',
    '--pui-split-native-text-recipe: l1;',
    '--pui-split-logical-border-recipe: v1;',
    '--pui-split-inline-display: initial;',
    // Each nested Root composes its own transform, never inherited operands.
    '--pui-translate-x: initial;',
    '--pui-translate-y: initial;',
    '--pui-scale-x: initial;',
    '--pui-scale-y: initial;',
    '--pui-split-rest-transform: initial;',
    ...['enter-scale', 'exit-scale', 'enter-opacity', 'exit-opacity', 'animation-duration'].map(
      (property) => `--pui-${property}: initial;`
    ),
    'display: grid;',
    'grid-template-columns: minmax(0, 1fr);',
    'grid-template-rows: minmax(0, 1fr);',
    'box-sizing: border-box;',
    'border-style: solid;',
    'border-color: transparent;',
    ...SPLIT_METRIC_SIDES.flatMap((side) => [
      `--pui-split-padding-${side}: 0px;`,
      `--pui-split-border-${side}: 0px;`,
      `padding-${side}: var(--pui-split-padding-${side});`,
      `border-${side}-width: var(--pui-split-border-${side});`,
    ]),
  ];
  const lines = [
    '/* Private E1 split recipe; generated synchronously from the document token closure. */',
    '@layer proto-ui {',
  ];
  pushCssRule(lines, baseSelector, baseDeclarations, 0, 'split');
  lines.push(
    // Preserve intrinsic contributions through a one-child flex shell for
    // this bounded combination. An explicit min-content/max-content minimum
    // would incorrectly force the cross-axis size in a narrow column parent.
    ':host([data-pui-split-root-style~="inline-flex"][data-pui-split-root-style~="flex-1"][data-pui-split-root-style~="whitespace-nowrap"]) {',
    '  --pui-split-inline-display: inline-flex;',
    '}',
    ':host([data-pui-split-root-style~="inline-flex"][data-pui-split-root-style~="flex-1"][data-pui-split-root-style~="whitespace-nowrap"]) > [data-pui-split-surface] {',
    '  flex: 1 1 auto;',
    '}',
    `:host([${SPLIT_ROOT_ATTR}]) > [${SPLIT_SURFACE_ATTR}]:not(input, textarea) {`,
    '  box-sizing: border-box;',
    '  min-width: 0;',
    '  min-height: 0;',
    '  align-self: stretch;',
    '  justify-self: stretch;',
    '  --pui-split-border-inline-start: var(--pui-split-border-left);',
    '  --pui-split-border-inline-end: var(--pui-split-border-right);',
    '  --pui-split-border-block-start: var(--pui-split-border-top);',
    '  --pui-split-border-block-end: var(--pui-split-border-bottom);',
    ...SPLIT_METRIC_SIDES.map(
      (side) =>
        `  margin-${side}: calc(0px - var(--pui-split-padding-${side}) - var(--pui-split-border-${side}));`
    ),
    '}',
    `:host([${SPLIT_ROOT_ATTR}]) > [${SPLIT_SURFACE_ATTR}]:not(input, textarea):dir(rtl) {`,
    '  --pui-split-border-inline-start: var(--pui-split-border-right);',
    '  --pui-split-border-inline-end: var(--pui-split-border-left);',
    '}',
    // Native editors keep their own intrinsic box and UA editing engine.
    // Unlike the ordinary grid surface, they own their padding/border once.
    ':host([data-pui-split-root-style][data-pui-split-text-control]) {',
    '  display: block;',
    '  padding: 0;',
    '  border-width: 0;',
    '}',
    '}',
    // Keep composed-property defaults and animation ordering in the existing renderer.
    // Only Root-selected surface tokens reach this data attribute.
    surfaceCss,
    '@layer proto-ui {'
  );
  const isSurfacePseudoOnly = (token: string) =>
    isStaticSelectionToken(token) ||
    isStaticPlaceholderColorToken(token) ||
    isHitEnvelopeToken(token);
  const emitSplitHostRule = (targetLines: string[], rule: CssRule) => {
    const selector = buildSplitHostSelector(rule.token);
    // Empty-declaration markers still need a compiled membership receipt.
    // This non-paint property does not introduce group/peer selector semantics.
    const hostDeclarations = rule.css.length
      ? rule.css.flatMap(splitHostDeclarations)
      : ['--pui-split-compiled-marker: 1;'];
    // The authored suppression belongs to the actual focus boundary too.
    // Keep its transparent outline on the surface (forced-colors fallback),
    // not on both boxes; a ring alone never authorizes removing the UA outline.
    // Reuse the token selector so rule conditions and revocation stay atomic.
    if (splitVariants(rule.token).at(-1) === 'outline-none') {
      hostDeclarations.push('outline: none;');
    }
    if (hostDeclarations.length) {
      pushCssRule(targetLines, selector, hostDeclarations, 1, 'split');
    }
    const nativeTextHostReset = rule.css.flatMap(splitNativeTextHostResetDeclarations);
    if (nativeTextHostReset.length) {
      pushCssRule(
        targetLines,
        `${selector}:host([data-pui-split-text-control])`,
        nativeTextHostReset,
        1,
        'split'
      );
    }
    const surfaceCompensation = rule.css.flatMap(splitSurfaceCompensationDeclarations);
    if (surfaceCompensation.length) {
      pushCssRule(
        targetLines,
        `${selector} > [${SPLIT_SURFACE_ATTR}]:not(input, textarea)`,
        surfaceCompensation,
        1,
        'split'
      );
    }
    if (splitVariants(rule.token).at(-1) === 'hidden') {
      pushCssRule(
        targetLines,
        `${selector}:host([data-pui-split-text-control])`,
        ['display: none;'],
        1,
        'split'
      );
    }
  };
  for (const rule of rules) {
    // C-FEEDBACK-STYLE-0004: static pseudo-element styles (selection,
    // placeholder, hit-envelope ::before) paint inner pseudo-elements, not
    // the Root box or its sizing/geometry contributions. motion-reduce:*
    // host rules are emitted inside @media (prefers-reduced-motion: reduce).
    if (isSurfacePseudoOnly(rule.token) || hasMotionReduceVariant(rule.token)) continue;
    emitSplitHostRule(lines, rule);
  }
  // The split host owns geometry; its preference override must follow the
  // host's ordinary declarations. The inner surface is handled separately.
  const motionReduceHostLines: string[] = [];
  for (const rule of rules) {
    if (hasMotionReduceVariant(rule.token) && !isSurfacePseudoOnly(rule.token)) {
      emitSplitHostRule(motionReduceHostLines, rule);
    }
  }
  const motionRules = rules.filter(
    (rule) => !hasMotionReduceVariant(rule.token) && isReducedMotionTransition(rule)
  );
  if (motionReduceHostLines.length > 0 || motionRules.length > 0) {
    lines.push(`@media ${SYSTEM_REDUCED_MOTION_MEDIA_QUERY} {`);
    lines.push(...motionReduceHostLines);
    for (const rule of motionRules)
      pushCssRule(
        lines,
        buildSplitHostSelector(rule.token),
        ['transition-property: none;'],
        1,
        'split'
      );
    lines.push('}');
  }
  lines.push('}', '');
  return lines.join('\n');
}

/** Physical declaration decomposition, not a replacement application-role classifier. */
export function splitHostDeclarations(declaration: string): string[] {
  const separator = declaration.indexOf(':');
  const property = declaration.slice(0, separator).trim();
  const value = declaration
    .slice(separator + 1)
    .trim()
    .replace(/;$/, '');
  // 位移只在宿主上合成一次，内部表面随宿主移动。
  if (
    (property === 'animation-name' && /^pui-slide-(in|out)$/.test(value)) ||
    property === '--pui-slide-anchor'
  )
    return [declaration];
  // K1: the same token drives boundary geometry and surface opacity. Only
  // the generated enter/exit names are decomposed; no arbitrary keyframes.
  if (property === 'animation-name' && /^pui-(enter|exit)$/.test(value))
    return [`animation-name: ${value.replace('pui-', 'pui-split-geometry-')};`];
  // The explicit enter endpoint follows the same declaration/condition as
  // resting geometry. Preserve the underlying none when no transform token
  // exists; the browser still owns interpolation and filled computed values.
  if (property === 'transform') return [declaration, `--pui-split-rest-transform: ${value};`];
  if (
    /^animation-(duration|delay|timing-function|fill-mode)$/.test(property) ||
    /^--pui-(enter-scale|exit-scale|animation-duration)$/.test(property)
  )
    return [declaration];
  if (property.startsWith('padding')) {
    // Font-relative em resolves against the element's own font size. Split
    // rendering may route the Root's font-size token to the inner surface,
    // so host padding and surface compensation would resolve the same em
    // against different bases. Reject until a basis-preserving decomposition
    // exists.
    if (/^\d*\.?\d+em$/.test(value)) {
      throw new Error(
        `[shadow split CSS] font-relative padding has no preserved basis in split rendering: ${declaration}`
      );
    }
    if (!/^(?:0|\d*\.?\d+(?:px|rem|vw|vh|vmin|vmax))$/.test(value)) {
      throw new Error(
        `[shadow split CSS] padding contribution needs a verified length recipe: ${declaration}`
      );
    }
    const sides =
      property === 'padding'
        ? SPLIT_METRIC_SIDES
        : SPLIT_LOGICAL_PADDING_AXES.has(property) || SPLIT_LOGICAL_PADDING_EDGES.has(property)
          ? []
          : [property.slice('padding-'.length)];
    return [declaration, ...sides.map((side) => `--pui-split-padding-${side}: ${value};`)];
  }
  if (/^border(?:-(top|right|bottom|left))?-width$/.test(property)) {
    const side = property.match(/^border-(top|right|bottom|left)-width$/)?.[1];
    return (side ? [side] : SPLIT_METRIC_SIDES).map((s) => `--pui-split-border-${s}: ${value};`);
  }
  if (property === 'display') {
    if (value === 'none') return ['display: none;'];
    if (['block', 'flex', 'grid'].includes(value)) return ['display: grid;'];
    if (value === 'inline-flex') return ['display: var(--pui-split-inline-display, inline-grid);'];
    return [];
  }
  if (
    /^(width|height|min-width|min-height|max-width|max-height|aspect-ratio|margin(?:-.+)?|scroll-margin-block|position|inset(?:-.+)?|top|right|bottom|left|z-index|isolation|flex(?:-grow|-shrink|-basis)?|order|align-self|font(?:-.+)?|line-height|letter-spacing|transform|transform-origin|--pui-(?:translate|scale)-[xy]|will-change|pointer-events|visibility|transition-(?:property|duration|delay|timing-function))$/.test(
      property
    )
  ) {
    return [declaration];
  }
  return [];
}

function splitSurfaceCompensationDeclarations(declaration: string): string[] {
  const separator = declaration.indexOf(':');
  const property = declaration.slice(0, separator).trim();
  if (!property.startsWith('padding')) return [];
  const value = declaration
    .slice(separator + 1)
    .trim()
    .replace(/;$/, '');
  const physical = (side: (typeof SPLIT_METRIC_SIDES)[number]) =>
    `margin-${side}: calc(0px - ${value} - var(--pui-split-border-${side}));`;
  if (property === 'padding') return SPLIT_METRIC_SIDES.map(physical);
  if (SPLIT_LOGICAL_PADDING_AXES.has(property)) {
    const axis = property.slice('padding-'.length);
    return ['start', 'end'].map(
      (edge) =>
        `margin-${axis}-${edge}: calc(0px - ${value} - var(--pui-split-border-${axis}-${edge}));`
    );
  }
  if (SPLIT_LOGICAL_PADDING_EDGES.has(property)) {
    const edge = property.slice('padding-'.length);
    return [`margin-${edge}: calc(0px - ${value} - var(--pui-split-border-${edge}));`];
  }
  const side = property.slice('padding-'.length);
  return SPLIT_METRIC_SIDES.includes(side as (typeof SPLIT_METRIC_SIDES)[number])
    ? [physical(side as (typeof SPLIT_METRIC_SIDES)[number])]
    : [];
}

function splitNativeTextHostResetDeclarations(declaration: string): string[] {
  const separator = declaration.indexOf(':');
  const property = declaration.slice(0, separator).trim();
  return property.startsWith('padding') ? [`${property}: 0;`] : [];
}
