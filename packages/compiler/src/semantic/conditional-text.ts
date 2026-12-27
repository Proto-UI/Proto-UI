import type { ViewNode } from '../ir.ts';

type TextNode = Extract<ViewNode, { kind: 'text' }>;
type TextChoice = Extract<ViewNode, { kind: 'view-choice' }> & {
  whenTrue: readonly [TextNode];
  whenFalse: readonly [TextNode];
};

/** A choice with exactly one text value on either side keeps one native text identity. */
export function isSingleTextChoice(node: ViewNode): node is TextChoice {
  return (
    node.kind === 'view-choice' &&
    node.whenTrue.length === 1 &&
    node.whenFalse.length === 1 &&
    node.whenTrue[0]?.kind === 'text' &&
    node.whenFalse[0]?.kind === 'text'
  );
}
