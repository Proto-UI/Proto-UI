/**
 * Emits the token-to-declaration fixture that keeps the Rust style compiler
 * honest against the TypeScript one.
 *
 * The fixture is produced by *running* `renderProtoStyleTokenCss`, the same
 * function the CLI uses to emit the website stylesheet, rather than by
 * re-reading its tables. A table transcription can drift silently; a recorded
 * result of the real compiler cannot.
 *
 * Only un-varianted tokens are recorded as element declarations. State
 * variants (`data-[hovered]:`, `dark:`, ...) are Web lowering performed by
 * `rule-expose-state-web`; native Rules instead evaluate to a flat token list.
 * The author-side static `selection:` target is a separate case: Web maps it
 * to `::selection`, but this GPUI vocabulary has no selection realization.
 * Keep it outside both declarations and noDeclarations so the Rust consumer
 * reports UnknownToken rather than silently painting or ignoring the target.
 *
 * Scope is the Prototype token set only. Website demo `className`s are a
 * different system: they go through the site's real Tailwind, and this
 * compiler does not implement them (`sr-only`, for one, produces nothing
 * here). They are out of scope for the native lane, which has no demos, and
 * in the browser lane the demo wrapper nodes stay ordinary DOM.
 *
 *   pnpm gpui:style-fixture            # write
 *   pnpm check:gpui-style-fixture      # verify it is current
 *
 * `--fixture <path>` targets a different file, which lets a test prove that a
 * stale fixture actually fails the check instead of asserting that it would.
 */
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  renderPrefixedThemeCss,
  renderProtoStyleTokenCss,
} from '../../packages/cli/src/services/proto-style-css';
import { BRUTALIST_THEME_CSS } from '../../packages/cli/src/generated/brutalist-theme';
import { SHADCN_THEME_CSS } from '../../packages/cli/src/legacy/type';
import { BRUTALIST_STYLE_TOKENS } from '../../packages/cli/src/generated/brutalist-style-tokens';
import { SHADCN_STYLE_TOKENS } from '../../packages/cli/src/generated/shadcn-style-tokens';
import { DRAFT_FAMILY_STYLE_TOKENS } from '../../packages/cli/src/generated/draft-family-style-tokens';
import { renderThemeCss as renderBootstrapTheme } from '../../packages/prototypes/duostrap/src/theme';
import { renderThemeCss as renderLiquidGlassTheme } from '../../packages/prototypes/liquid-glass/src/theme';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const OUT = path.join(ROOT, 'native/gpui/fixtures/style-tokens.json');
const THEME_OUT = path.join(ROOT, 'native/gpui/fixtures/theme-tokens.json');

/** Base prototypes carry only structural tokens; they are collected from source. */
function collectBaseTokens(): string[] {
  const dir = path.join(ROOT, 'packages/prototypes/base/src');
  const tokens = new Set<string>();
  const walk = (current: string): void => {
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) {
        walk(full);
        continue;
      }
      if (!entry.name.endsWith('.ts') || entry.name.includes('.test.')) continue;
      const source = readFileSync(full, 'utf8');
      for (const match of source.matchAll(/\btw\(\s*('([^']*)'|"([^"]*)")/g)) {
        const literal = match[2] ?? match[3] ?? '';
        for (const token of literal.split(/\s+/).filter(Boolean)) tokens.add(token);
      }
    }
  };
  walk(dir);
  return [...tokens];
}

/** Only tokens targeting the element itself belong in this declaration fixture. */
function isUnvarianted(token: string): boolean {
  let depth = 0;
  for (const character of token) {
    if (character === '[') depth += 1;
    else if (character === ']') depth -= 1;
    else if (character === ':' && depth === 0) return false;
  }
  return true;
}

type TokenRule = { token: string; declarations: Record<string, string> };

/**
 * Extracts the `:where([data-pui-style~="<token>"]) { ... }` rule for each
 * token. The preamble the compiler always emits (box-sizing, the custom
 * property reset, native control normalization) is deliberately not recorded:
 * a host without CSS inheritance needs none of it, and recording it would make
 * every token's fixture entry identical noise.
 */
function extractRules(
  css: string,
  tokens: string[]
): { rules: TokenRule[]; order: string[]; unsupportedSelectors: string[] } {
  const wanted = new Map(tokens.map((token) => [token, [] as string[]]));
  const order: string[] = [];
  // A rule inside `@media` or `@starting-style` holds only under its condition,
  // which a token's entry cannot carry, so only the unconditional rules are
  // recorded. `@starting-style` matters as much as `@media`: the compiler
  // appends `:where([data-pui-style~="opacity-100"]) { opacity: 0; }` to the
  // `surface-fade` selector there, and that tail is the conditional entry
  // state of the surface, not a declaration `opacity-100` carries.
  const conditional: Array<[number, number]> = [];
  for (const block of css.matchAll(/@(?:media|starting-style)[^{]*\{/g)) {
    let depth = 1;
    let end = block.index! + block[0].length;
    while (depth > 0 && end < css.length) {
      if (css[end] === '{') depth += 1;
      else if (css[end] === '}') depth -= 1;
      end += 1;
    }
    conditional.push([block.index!, end]);
  }
  const rulePattern = /:where\(\[data-pui-style~="((?:[^"\\]|\\.)*)"\]\)\s*\{([^}]*)\}/g;
  for (const match of css.matchAll(rulePattern)) {
    if (conditional.some(([start, end]) => match.index! > start && match.index! < end)) continue;
    const token = match[1]!.replace(/\\(.)/g, '$1');
    const body = match[2]!;
    if (!wanted.has(token)) continue;
    // Emission order is cascade order. The compiler stable-sorts its rules so
    // that `duration-*`, `ease-*`, `delay-*` and `leading-*` land after the
    // composite utilities they override, which is how an explicit
    // `leading-none` beats the line-height inside `text-sm` regardless of the
    // order an author wrote them in. Recording the order carries that
    // precedence without restating the rule.
    if (!order.includes(token)) order.push(token);
    wanted.get(token)!.push(body);
  }

  // Pseudo-element paint/hit geometry belongs to a generated Web box, not the
  // native owner. Never flatten it onto GPUI or call it a harmless marker.
  const pseudoTokens = new Set(
    [
      ...css.matchAll(/:where\(\[data-pui-style~="((?:[^"\\]|\\.)*)"\]\)::(?:before|after)\s*\{/g),
    ].map((match) => match[1]!.replace(/\\(.)/g, '$1'))
  );
  const unsupportedSelectors = tokens.filter((token) => pseudoTokens.has(token));
  const rules: TokenRule[] = [];
  for (const token of tokens) {
    if (pseudoTokens.has(token)) continue;
    const bodies = wanted.get(token) ?? [];
    const declarations: Record<string, string> = {};
    for (const body of bodies) {
      // A value that asks what the browser can do follows the plain value that native hosts use.
      const plain = body.replace(/[\w-]+: if\(.*\);/g, '');
      for (const entry of plain.split(';')) {
        const index = entry.indexOf(':');
        if (index < 0) continue;
        const property = entry.slice(0, index).trim();
        const value = entry.slice(index + 1).trim();
        if (property && value) declarations[property] = value;
      }
    }
    rules.push({ token, declarations });
  }
  return { rules, order: order.filter((token) => !pseudoTokens.has(token)), unsupportedSelectors };
}

/**
 * Splits one prefixed theme stylesheet into a complete variable map per mode.
 *
 * Only two blocks are read: `:root` is the light mode, and the explicit dark
 * selector overrides it. The `@media (prefers-color-scheme: dark)` block the
 * compiler also emits carries the same values behind a system-preference
 * fallback, so recording it would duplicate the dark map; a host resolves the
 * mode itself through `RULE_META_GET_CAP('colorScheme')`.
 *
 * Declarations are recorded verbatim, including `lab(...)` colours and
 * `calc()`/`max()` expressions. Converting them here would put colour-space
 * and arithmetic logic in this generator, where it is not Proto UI semantics;
 * a consumer resolves them with ordinary, well-specified rules.
 */
function extractTheme(css: string): {
  light: Record<string, string>;
  dark: Record<string, string>;
} {
  const blocks = new Map<string, string>();
  const blockPattern = /([^{}]+)\{([^{}]*)\}/g;
  for (const match of css.matchAll(blockPattern)) {
    const selector = match[1]!.trim().replace(/\s+/g, ' ');
    blocks.set(selector, (blocks.get(selector) ?? '') + match[2]!);
  }

  const read = (selector: string): Record<string, string> => {
    const declarations: Record<string, string> = {};
    for (const entry of (blocks.get(selector) ?? '').split(';')) {
      const index = entry.indexOf(':');
      if (index < 0) continue;
      const property = entry.slice(0, index).trim();
      const value = entry.slice(index + 1).trim();
      // Later wins: a theme may redefine a ramp value, as Brutalist does for
      // `--pui-radius-sm`.
      if (property.startsWith('--')) declarations[property] = value;
    }
    return declarations;
  };

  const light = read(':root');
  const dark = { ...light, ...read(":root.dark, :root[data-theme='dark']") };
  return { light, dark };
}

function fixturePath(argv: readonly string[]): string {
  const index = argv.indexOf('--fixture');
  if (index < 0) return OUT;
  const value = argv[index + 1];
  if (!value) throw new Error('[gpui:style-fixture] --fixture needs a path');
  return path.resolve(value);
}

function themePath(argv: readonly string[]): string {
  const index = argv.indexOf('--theme-fixture');
  if (index < 0) return THEME_OUT;
  const value = argv[index + 1];
  if (!value) throw new Error('[gpui:style-fixture] --theme-fixture needs a path');
  return path.resolve(value);
}

function buildThemeFixture(): string {
  // Use the family renderers, not copied palettes. They default to prefixed
  // variables, so request raw names before the common CLI prefix/radius pass.
  const familyOptions = {
    variablePrefix: '',
    darkSelector: ":root.dark, :root[data-theme='dark']",
  };
  const themes = {
    shadcn: extractTheme(renderPrefixedThemeCss(SHADCN_THEME_CSS)),
    brutalist: extractTheme(renderPrefixedThemeCss(BRUTALIST_THEME_CSS)),
    'duostrap': extractTheme(renderPrefixedThemeCss(renderBootstrapTheme(familyOptions))),
    'liquid-glass': extractTheme(renderPrefixedThemeCss(renderLiquidGlassTheme(familyOptions))),
  };
  const fixture = {
    note: 'Generated by scripts/gpui/generate-style-fixture.mts from the TypeScript compiler. Do not edit by hand.',
    sources: {
      shadcn: 'packages/cli/src/legacy/type.ts (SHADCN_THEME_CSS)',
      brutalist: 'packages/cli/src/generated/brutalist-theme.ts (BRUTALIST_THEME_CSS)',
      'duostrap': 'packages/prototypes/duostrap/src/theme.ts (renderThemeCss)',
      'liquid-glass': 'packages/prototypes/liquid-glass/src/theme.ts (renderThemeCss)',
      renderer: 'packages/cli/src/services/proto-style-css.ts (renderPrefixedThemeCss)',
    },
    counts: Object.fromEntries(
      Object.entries(themes).map(([name, modes]) => [
        name,
        { light: Object.keys(modes.light).length, dark: Object.keys(modes.dark).length },
      ])
    ),
    themes,
  };
  return `${JSON.stringify(fixture, null, 2)}\n`;
}

function compare(label: string, target: string, serialized: string): boolean {
  let current: string;
  try {
    current = readFileSync(target, 'utf8');
  } catch {
    console.error(
      `[gpui:style-fixture] missing ${path.relative(ROOT, target)}; run pnpm gpui:style-fixture`
    );
    return false;
  }
  if (current !== serialized) {
    console.error(
      `[gpui:style-fixture] ${path.relative(ROOT, target)} is stale; run pnpm gpui:style-fixture`
    );
    return false;
  }
  console.log(`[gpui:style-fixture] ${label} current`);
  return true;
}

export function main(argv: readonly string[] = process.argv.slice(2)): void {
  const check = argv.includes('--check');
  const out = fixturePath(argv);

  const union = new Set<string>([
    ...collectBaseTokens(),
    ...SHADCN_STYLE_TOKENS,
    ...BRUTALIST_STYLE_TOKENS,
    ...Object.values(DRAFT_FAMILY_STYLE_TOKENS).flat(),
  ]);
  const tokens = [...union].filter(isUnvarianted).sort();
  const css = renderProtoStyleTokenCss(tokens);
  const { rules, order, unsupportedSelectors } = extractRules(css, tokens);

  const compiled = rules.filter((rule) => Object.keys(rule.declarations).length > 0);
  const marker = rules.filter((rule) => Object.keys(rule.declarations).length === 0);

  const fixture = {
    note: 'Generated by scripts/gpui/generate-style-fixture.mts from the TypeScript compiler. Do not edit by hand.',
    source: 'packages/cli/src/services/proto-style-css.ts',
    counts: {
      tokens: tokens.length,
      compiled: compiled.length,
      noDeclarations: marker.length,
      unsupportedSelectors: unsupportedSelectors.length,
    },
    /** Tokens the compiler resolves to declarations. */
    tokens: Object.fromEntries(compiled.map((rule) => [rule.token, rule.declarations])),
    /**
     * Tokens in the order the compiler emits their rules, which is the order
     * the cascade applies them in. A consumer composing several tokens must
     * follow this rather than the order they arrived in, or an explicit
     * override utility loses to the composite it is meant to beat.
     */
    order,
    /**
     * Tokens from the Prototype set that this compiler emits nothing for.
     * `peer` and `group/*` are deliberate: they exist only so the site's real
     * Tailwind can target them, and a host without selectors ignores them.
     *
     * The compiler cannot distinguish a deliberate marker from a token it has
     * never heard of, so a consumer must treat this as an explicit allowlist
     * and reject any *other* token that resolves to nothing, rather than
     * silently rendering it unstyled.
     */
    noDeclarations: marker.map((rule) => rule.token),
    // Deliberately absent from the native vocabulary: existing UnknownToken
    // diagnostics expose this Web-only gap instead of silently dropping it.
    unsupportedSelectors,
  };

  const serialized = `${JSON.stringify(fixture, null, 2)}\n`;
  const digest = createHash('sha256').update(serialized).digest('hex').slice(0, 12);
  const themeSerialized = buildThemeFixture();
  const theme = themePath(argv);

  if (check) {
    const tokensOk = compare(
      `${fixture.counts.compiled} compiled, ${fixture.counts.noDeclarations} without declarations (sha256:${digest})`,
      out,
      serialized
    );
    const themeOk = compare('themes', theme, themeSerialized);
    if (!tokensOk || !themeOk) process.exitCode = 1;
    return;
  }

  writeFileSync(out, serialized);
  writeFileSync(theme, themeSerialized);
  console.log(
    `[gpui:style-fixture] wrote ${path.relative(ROOT, out)}: ${fixture.counts.compiled} compiled, ${fixture.counts.noDeclarations} without declarations (sha256:${digest})`
  );
  console.log(`[gpui:style-fixture] wrote ${path.relative(ROOT, theme)}`);
}

// Only run when executed directly; a test imports `main` instead.
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
