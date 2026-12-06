import type { SearchCompletionTarget } from './types';

export type ResolvedCompletionTarget = Readonly<{
  active: boolean;
  start: number;
  end: number;
  query: string;
}>;

export const fold = (value: string) => value.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();

export const normalizeSelectedValues = (input: unknown): string[] => {
  if (!Array.isArray(input)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of input) {
    if (typeof item === 'string' && item && !seen.has(item)) {
      seen.add(item);
      out.push(item);
    }
  }
  return out;
};

function isDelimiterChar(ch: string, delimiter: string): boolean {
  if (ch === '\n' || ch === '\r') return true;
  if (!delimiter || delimiter === ' ') return /\s/.test(ch);
  return delimiter.includes(ch);
}

/** Resolve the active completion target span inside the canonical input string. */
export function resolveCompletionTarget(
  text: string,
  caretOffset: number | null | undefined,
  target: SearchCompletionTarget = 'input',
  delimiter = ' ',
  prefix = ''
): ResolvedCompletionTarget {
  if (target !== 'token') {
    return { active: true, start: 0, end: text.length, query: text };
  }
  const caret =
    typeof caretOffset === 'number' && Number.isInteger(caretOffset)
      ? Math.max(0, Math.min(text.length, caretOffset))
      : text.length;
  let start = caret;
  while (start > 0 && !isDelimiterChar(text[start - 1], delimiter)) start--;
  let end = caret;
  while (end < text.length && !isDelimiterChar(text[end], delimiter)) end++;
  if (delimiter && delimiter !== ' ') {
    while (start < caret && (text[start] === ' ' || text[start] === '\t')) start++;
  }
  const token = text.slice(start, end);
  if (prefix) {
    if (!token.startsWith(prefix) || caret < start + prefix.length) {
      return { active: false, start: caret, end: caret, query: '' };
    }
    return { active: true, start, end, query: token.slice(prefix.length) };
  }
  return { active: true, start, end, query: token };
}

export function applyCompletionText(
  text: string,
  span: ResolvedCompletionTarget,
  completionText: string
): string {
  return text.slice(0, span.start) + completionText + text.slice(span.end);
}
