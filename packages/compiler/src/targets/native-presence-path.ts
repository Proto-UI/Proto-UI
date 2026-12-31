/** What a native host cannot do with a presence path, or nothing. */
import type { PresenceLength, PresencePath } from '../ir.ts';

export function nativePresencePathIssue(path: PresencePath): string | undefined {
  const { closed, entered } = path;
  if (entered.opacity === 0) return 'has no path to an invisible root';
  const lengths: PresenceLength[] = [];
  for (const { top, translate } of [closed, entered]) {
    if (top) lengths.push(top);
    if (!translate) continue;
    if ('cases' in translate) return 'does not choose between translations of a path yet';
    lengths.push(...translate);
  }
  if (lengths.some(({ rootText }) => rootText)) return 'has no root text size for a path';
}
