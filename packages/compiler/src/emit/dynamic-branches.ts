import type { DataType, ValueType } from '../ir.ts';

/** Canonical domains distribute a union over whole list branches before lowering. */
export function dynamicBranches(
  data: (type: ValueType) => DataType | undefined,
  type: ValueType
): { leaf: string; depth: number }[] | undefined {
  const domain = data(type);
  const member = domain?.kind === 'open-record' ? data(domain.value) : domain;
  if (member?.kind !== 'dynamic') return undefined;
  const { shape } = member;
  const arms = typeof shape === 'object' && 'oneOf' in shape ? shape.oneOf : [shape];
  return arms.map((arm) => {
    let depth = 0;
    while (typeof arm === 'object' && 'list' in arm) {
      depth++;
      arm = arm.list;
    }
    if (typeof arm !== 'string') throw new Error('Expected a canonical dynamic branch.');
    return { leaf: arm, depth };
  });
}
