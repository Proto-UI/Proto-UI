import { isPlaceholderColorTokenV0 } from './placeholder.ts';

// Arbitrary values may legitimately contain punctuation (calc, var, quoted
// content, colors). Only unescaped structure outside those values is a selector.
function selectionPayloadHasSelectorSyntax(token: string): boolean {
  const characters = Array.from(token);
  let bracketDepth = 0;
  let quote: string | undefined;
  let escaped = false;
  for (const [index, character] of characters.entries()) {
    if (escaped) {
      escaped = false;
      continue;
    }
    if (character === '\\') {
      escaped = true;
      continue;
    }
    if (bracketDepth > 0) {
      if (quote !== undefined) {
        if (character === quote) quote = undefined;
      } else if (character === "'" || character === '"') {
        quote = character;
      } else if (character === '[') {
        bracketDepth += 1;
      } else if (character === ']') {
        bracketDepth -= 1;
      }
      continue;
    }
    if (character === '[') {
      // Utility arbitrary values use `-[...]`; a bare attribute selector does not.
      if (index === 0 || characters[index - 1] !== '-') return true;
      bracketDepth = 1;
      continue;
    }
    if (character === ']') return true;
    if (/[&>+~,*|#]/.test(character)) return true;
    if (
      character === '.' &&
      !(/[0-9]/.test(characters[index - 1] ?? '') && /[0-9]/.test(characters[index + 1] ?? ''))
    ) {
      return true;
    }
  }
  return bracketDepth !== 0 || quote !== undefined || escaped;
}

/**
 * Validate a Tailwind-flavored token for feedback v0.
 *
 * Forbidden:
 * - ':' (variants / pseudo / selector), except static `selection:` or exact finite placeholder color tokens
 *
 * Allowed:
 * - arbitrary values in brackets: `w-[2px]`, `h-[var(--x)]`
 * - decimals / slash tokens / css functions / css variables
 *   as long as token stays a single whitespace-free token and does not
 *   introduce `:` variant syntax.
 */
export function assertTwTokenV0(token: string, ctx?: string): void {
  const where = ctx !== undefined && ctx !== '' ? ` (${ctx})` : '';

  if (typeof token !== 'string' || token.trim() === '') {
    throw new Error(`[feedback] invalid tw token${where}: empty`);
  }

  // Token must be single token (no whitespace)
  if (/\s/.test(token)) {
    throw new Error(`[feedback] invalid tw token${where}: contains whitespace: "${token}"`);
  }

  // Keep host-selector / variant syntax out of prototype authoring.
  if (token.startsWith('.') || token.startsWith('#')) {
    throw new Error(
      `[feedback] invalid tw token${where}: selector-like token is forbidden in "${token}"`
    );
  }

  if (isPlaceholderColorTokenV0(token)) return;

  if (token.includes(':')) {
    const selectionPrefix = 'selection:';
    const selectionPrefixCharacters = Array.from(selectionPrefix);
    const selectionPayload = token.slice(selectionPrefixCharacters.length);
    if (token.startsWith(selectionPrefix) && !selectionPayload.includes(':')) {
      if (/^select-(auto|text|none)$/.test(selectionPayload)) {
        throw new Error(
          `[feedback] invalid tw token${where}: content-selection affordances require the subject, not its selection highlight: "${token}"`
        );
      }
      if (selectionPayloadHasSelectorSyntax(selectionPayload)) {
        throw new Error(
          `[feedback] invalid tw token${where}: selector-like selection payload is forbidden in "${token}"`
        );
      }
      assertTwTokenV0(selectionPayload, ctx);
      return;
    }
    throw new Error(`[feedback] invalid tw token${where}: forbidden character ":" in "${token}"`);
  }

  // Allow bracket arbitrary values with the same "no variant syntax / no
  // whitespace" rule applied to the bracket payload.
  const left = token.indexOf('[');
  const right = token.lastIndexOf(']');

  if (left !== -1 || right !== -1) {
    if (!(left !== -1 && right !== -1 && right > left)) {
      throw new Error(`[feedback] invalid tw token${where}: malformed bracket in "${token}"`);
    }

    const inside = token.slice(left + 1, right);

    if (inside === '') {
      throw new Error(`[feedback] invalid tw token${where}: empty bracket value in "${token}"`);
    }

    if (/[\s]/.test(inside)) {
      throw new Error(
        `[feedback] invalid tw token${where}: bracket value contains whitespace in "${token}"`
      );
    }

    if (inside.includes(':')) {
      throw new Error(
        `[feedback] invalid tw token${where}: bracket value contains ":" in "${token}"`
      );
    }
  }
}

// 仅缓存短 token 的纯派生结果，限制动态任意值的常驻开销。
export function memoizeToken<T>(resolve: (token: string) => T) {
  const cache = new Map<string, T>();
  return (token: string): T => {
    const cached = cache.get(token);
    if (cached !== undefined) return cached;
    const result = resolve(token);
    if (typeof token === 'string' && token.length <= 128) {
      if (cache.size >= 1024) cache.clear();
      cache.set(token, result);
    }
    return result;
  };
}
