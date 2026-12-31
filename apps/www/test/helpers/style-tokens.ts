/** The style tokens of a part and the classes of its caller. A Web part has its tokens in an attribute. */
export const styleTokens = (part: Element | null | undefined): string[] =>
  `${part?.getAttribute('data-pui-style') ?? ''} ${part?.getAttribute('class') ?? ''}`
    .split(/\s+/)
    .filter(Boolean);
