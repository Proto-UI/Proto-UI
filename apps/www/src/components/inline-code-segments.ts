export interface InlineCodeSegment {
  text: string;
  code: boolean;
}

/** Splits `code` spans into text/code segments so Astro renders real <code> nodes without raw backticks or HTML injection. */
export function inlineCodeSegments(value: string): InlineCodeSegment[] {
  const segments: InlineCodeSegment[] = [];
  for (const [index, part] of value.split(/`([^`\n]+)`/g).entries()) {
    if (!part) continue;
    segments.push({ text: part, code: index % 2 === 1 });
  }
  return segments.length > 0 ? segments : [{ text: value, code: false }];
}
