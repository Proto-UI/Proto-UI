import type { Renderer } from '@proto.ui/core/authoring';

/** What a 0.3 skin of a part takes over besides the facts: the children stay where they are. */
export function projectChildren<Result>(captured: object): Result {
  return { ...captured, render: (renderer: Renderer) => renderer.slot() } as Result;
}
