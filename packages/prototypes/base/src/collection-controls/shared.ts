type Part = { getExpose(name: string): unknown };

export function callOwner<Family>(
  run: { anatomy: { partsOf(family: Family, role: 'root'): readonly Part[] } },
  family: Family,
  method: string,
  ...args: unknown[]
): unknown {
  try {
    const action = run.anatomy.partsOf(family, 'root')[0]?.getExpose(method);
    return typeof action === 'function' ? action(...args) : false;
  } catch (error) {
    if ((error as { code?: string })?.code === 'ANATOMY_CLAIM_INVALID') return false;
    throw error;
  }
}
