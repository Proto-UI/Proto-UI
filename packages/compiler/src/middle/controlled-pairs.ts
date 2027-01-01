import type { ComponentBody, ControlledPair } from '../ir.ts';

/** A controlled prop whose value the part keeps in a field of its own. */
export type DynamicPair = ControlledPair & { local: string };

export const dynamicPairs = (body: ComponentBody): readonly DynamicPair[] =>
  body.controlled?.filter((pair): pair is DynamicPair => pair.local !== undefined) ?? [];
