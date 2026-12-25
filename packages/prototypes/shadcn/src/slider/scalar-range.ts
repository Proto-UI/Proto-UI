import type { ShadcnStyleId } from '../style-scope/ids';

// Independent scalar projection of shadcn-ui/ui@3d98900e .cn-slider* range paint.
export const SCALAR_RANGE: Record<
  ShadcnStyleId,
  { horizontal: string; vertical: string }
> = {
  vega: { horizontal: 'h-1.5 rounded-full', vertical: 'w-1.5 rounded-full' },
  nova: { horizontal: 'h-1 rounded-full', vertical: 'w-1 rounded-full' },
  maia: {
    horizontal: 'h-3 rounded-[var(--pui-radius-4xl)]',
    vertical: 'w-3 rounded-[var(--pui-radius-4xl)]',
  },
  lyra: { horizontal: 'h-1 rounded-none', vertical: 'w-1 rounded-none' },
  mira: { horizontal: 'h-1 rounded-md', vertical: 'w-1 rounded-md' },
  luma: { horizontal: 'h-2 rounded-full', vertical: 'w-2 rounded-full' },
  sera: { horizontal: 'h-0.5 rounded-none', vertical: 'w-0.5 rounded-none' },
  rhea: {
    horizontal: 'h-1 rounded-[var(--pui-radius-2xl)]',
    vertical: 'w-1 rounded-[var(--pui-radius-2xl)]',
  },
  'new-york-v4': { horizontal: 'h-1.5 rounded-full', vertical: 'w-1.5 rounded-full' },
};
