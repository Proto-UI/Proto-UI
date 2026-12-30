import { list } from '@proto.ui/core/authoring';

export const SELECT_ALIGNMENT_CONSTRAINTS = {
  boundary: 'layout-viewport',
  margin: 10,
  minimumTargetSpanCount: 5,
  inlineOverflow: 'preserve-start',
  expandOnScroll: true,
} as const;

/** 只有首次结算允许回退，重新定位只接受唯一、可用的已提交值。 */
export function selectAlignmentIndex(
  values: readonly string[],
  firstEnabled: number,
  committed: string,
  hasValue: boolean,
  initial: boolean
) {
  const match = hasValue ? list.indexOf(values, committed) : -1;
  if (!initial && match < 0) return { kind: 'open-update-compatibility', index: -1, fallback: false } as const;
  if (values.length === 0) return { kind: 'empty-collection', index: -1, fallback: false } as const;
  if (list.unique(values).length !== values.length) return { kind: 'duplicate-value', index: -1, fallback: false } as const;
  const index = match < 0 ? firstEnabled : match;
  if (index < 0) return { kind: 'all-disabled', index: -1, fallback: false } as const;
  return { kind: 'candidate', index, fallback: match < 0 } as const;
}
