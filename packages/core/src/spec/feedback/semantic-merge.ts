import { isPlaceholderColorTokenV0 } from './placeholder';

const PREFIXES_V0 = [
  'bg-',
  'p-',
  'px-',
  'py-',
  'pt-',
  'pr-',
  'pb-',
  'pl-',
  'm-',
  'mx-',
  'my-',
  'mt-',
  'mr-',
  'mb-',
  'ml-',
  'w-',
  'h-',
  'min-w-',
  'min-h-',
  'max-w-',
  'max-h-',
  'justify-',
  'items-',
  'content-',
  'cursor-',
  'opacity-',
  'shadow-',
  'tracking-',
  'transition-',
  'rounded',
] as const;

const TEXT_SIZE_TOKENS = new Set([
  'xs',
  'sm',
  'base',
  'lg',
  'xl',
  '2xl',
  '3xl',
  '4xl',
  '5xl',
  '6xl',
  '7xl',
  '8xl',
  '9xl',
]);

const TEXT_ALIGN_TOKENS = new Set(['left', 'right', 'center', 'justify', 'start', 'end']);

const EXACT_GROUPS_V0: ReadonlyMap<string, string> = /* @__PURE__ */ (() => {
  const map = new Map<string, string>();
  const add = (group: string, tokens: string) => {
    for (const token of tokens.split(' ')) map.set(token, group);
  };
  add('mx-', '-mx-4');
  add('mb-', '-mb-4');
  add(' timing', 'ease-linear ease-in-out');
  add(' box', 'box-border box-content');
  add(' float', 'float-left float-right');
  add(' wrap', 'text-balance');
  add(' border-model', 'border-collapse border-separate');
  add(' border-spacing', 'border-spacing-0');
  add(' align', 'align-top align-middle align-bottom');
  add(' scroll-py', 'scroll-py-1 scroll-py-1.5');
  add(' scroll-my', 'scroll-my-1 scroll-my-1.5');
  add(' backdrop', 'backdrop-blur-xs backdrop-filter-[blur(40px)_saturate(1.5)]');
  add(' resize', 'resize-y resize-none');
  add(' field-size', 'field-sizing-content field-sizing-fixed');
  add(' select', 'select-auto select-text select-none');
  add(' display', 'flex inline-flex block inline-block table table-row table-cell table-caption');
  add(' flex-dir', 'flex-row flex-row-reverse flex-col flex-col-reverse');
  add(' border-w', 'border border-0 border-2 border-[3px] border-4 border-8');
  add(
    ' border-s',
    'border-solid border-dashed border-dotted border-double border-hidden border-none'
  );
  return map;
})();

export function getSemanticGroupKeyV0(token: string): string {
  const exact = EXACT_GROUPS_V0.get(token);
  if (exact) return exact;
  if (/^font-(normal|medium|semibold|bold|black|\[100\])$/.test(token)) return 'font weight';
  const roundedSide = token.match(/^rounded-([trbl])-/);
  if (roundedSide) return `rounded-${roundedSide[1]}-`;
  if (isPlaceholderColorTokenV0(token)) return 'placeholder:text-color';
  if (/^(?:-z-(?:1|10)|z-(?:10|40|50|\[(?:2|1000|1051)\]))$/.test(token)) return 'finite z index';
  // Keep allowlisted selector targets isolated from the element's ordinary
  // style groups, while still resolving conflicts within the target by the
  // underlying utility (for example selection:bg-* is last-wins separately
  // from both selection:text-* and bg-*).
  if (token.startsWith('selection:')) return `selection:${getSemanticGroupKeyV0(token.slice(10))}`;
  const translateAxis = token.match(/^-?translate-([xy])-/);
  if (translateAxis) return `translate-${translateAxis[1]}-`;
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
  const groupOrder: string[] = [];
  const seen = new Set<string>();
  const lastByGroup = new Map<string, string>();

  for (const t of tokens) {
    const g = getSemanticGroupKeyV0(t);

    if (!seen.has(g)) {
      seen.add(g);
      groupOrder.push(g);
    }
    // last-wins
    lastByGroup.set(g, t);
  }

  const out: string[] = [];
  for (const g of groupOrder) {
    const v = lastByGroup.get(g);
    if (v) out.push(v);
  }

  return { tokens: out };
}
