import { isPlaceholderColorTokenV0 } from './placeholder.ts';

const PREFIXES_V0 =
  /* @__PURE__ */ 'bg- p- px- py- pt- pr- pb- pl- ps- pe- gap-x- gap-y- gap- leading- m- mx- my- mt- mr- mb- ml- w- h- min-w- min-h- max-w- max-h- justify- items- content- cursor- opacity- shadow- tracking- transition- duration- ease- rounded'.split(
    ' '
  );

const TEXT_SIZE_TOKENS = /* @__PURE__ */ new Set(
  'xs sm base lg xl 2xl 3xl 4xl 5xl 6xl 7xl 8xl 9xl'.split(' ')
);

const TEXT_ALIGN_TOKENS = /* @__PURE__ */ new Set('left right center justify start end'.split(' '));

const EXACT_GROUPS_V0: ReadonlyMap<string, string> = /* @__PURE__ */ (() => {
  const map = new Map<string, string>([
    ['-mx-4', 'mx-'],
    ['-mb-4', 'mb-'],
  ]);
  const groups = [
    'box-border box-content',
    'float-left float-right',
    'text-balance',
    'border-collapse border-separate',
    'border-spacing-0',
    'align-top align-middle align-bottom',
    'scroll-py-1 scroll-py-1.5',
    'scroll-my-1 scroll-my-1.5',
    'backdrop-blur-xs backdrop-filter-[blur(40px)_saturate(1.5)]',
    'resize-y resize-none',
    'field-sizing-content field-sizing-fixed',
    'select-auto select-text select-none',
    'flex inline-flex block inline-block table table-row table-cell table-caption',
    'flex-row flex-row-reverse flex-col flex-col-reverse',
    'border border-0 border-[0.33px] border-2 border-[3px] border-4 border-8',
    'border-solid border-dashed border-dotted border-double border-hidden border-none',
  ];
  groups.forEach((tokens, index) => {
    const key = ` ${index}`;
    for (const token of tokens.split(' ')) map.set(token, key);
  });
  return map;
})();

// 组名仅取决于 token。限制条目数与长度，避免动态任意值长期占用内存。
const groupKeys = new Map<string, string>();

export function getSemanticGroupKeyV0(token: string): string {
  const cached = groupKeys.get(token);
  if (cached !== undefined) return cached;
  const key = classifyGroup(token);
  if (typeof token === 'string' && token.length <= 128) {
    if (groupKeys.size >= 1024) groupKeys.clear();
    groupKeys.set(token, key);
  }
  return key;
}

function classifyGroup(token: string): string {
  const exact = EXACT_GROUPS_V0.get(token);
  if (exact) return exact;
  if (/^font-(normal|medium|semibold|bold|black|\[100\])$/.test(token)) return 'font weight';
  if (isPlaceholderColorTokenV0(token)) return 'placeholder:text-color';
  if (/^(?:-z-(?:1|10)|z-(?:10|40|50|\[(?:2|1000|1051)\]))$/.test(token)) return 'finite z index';
  // Keep allowlisted selector targets isolated from the element's ordinary
  // style groups, while still resolving conflicts within the target by the
  // underlying utility (for example selection:bg-* is last-wins separately
  // from both selection:text-* and bg-*).
  if (token.startsWith('selection:')) return `selection:${getSemanticGroupKeyV0(token.slice(10))}`;
  // `inset-*` sets several sides, so it is not in the group of any one of them.
  const side = token.match(/^-?((translate-[xy]|rounded-[trbl]|left|right|top|bottom)-)/);
  if (side) return side[1]!;
  const directionalBorderWidth = token.match(/^border-([trblxy])(?:-(0|2|4|8))?$/);
  if (directionalBorderWidth) {
    return `border-${directionalBorderWidth[1]}-width`;
  }
  if (token.startsWith('border-b-')) return 'border-b-color';
  if (token.startsWith('border-')) {
    return 'border-color';
  }
  if (token.startsWith('bg-clip-')) return 'bg-clip-';
  if (token.startsWith('text-')) {
    const suffix = token.slice(5);
    if (TEXT_ALIGN_TOKENS.has(suffix)) return 'text-align';
    if (
      /^\[(?:#[0-9a-fA-F]+|(?:rgb|hsl|oklch|oklab|lab|lch|hwb|color-mix)\(|var\(--|color:)/.test(
        suffix
      )
    )
      return 'text-color';
    if (TEXT_SIZE_TOKENS.has(suffix) || suffix.startsWith('[')) return 'text-size';
    return 'text-color';
  }
  for (const p of PREFIXES_V0) {
    if (token.startsWith(p)) return p;
  }
  // fallback grouping: token itself
  return token;
}

/**
 * Semantic merge for tw tokens (v0).
 *
 * - group by prefix matching (conservative list)
 * - last-wins within group
 * - output order by first occurrence of each group
 */
export function mergeTwTokensV0(tokens: string[]): { tokens: string[] } {
  const lastByGroup = new Map<string, string>();
  for (const t of tokens) {
    if (t) lastByGroup.set(getSemanticGroupKeyV0(t), t);
  }
  return { tokens: [...lastByGroup.values()] };
}
