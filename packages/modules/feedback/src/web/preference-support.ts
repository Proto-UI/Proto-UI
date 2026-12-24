/**
 * Whether this engine has no way to report the transparency preference.
 *
 * Only an engine that understands `or` and `not` can answer. A known feature matches one side of the
 * query, an unknown one matches neither. Any doubt gives false, so the preference stays unanswered.
 */
export function transparencyUnreportable(view: Window | null | undefined): boolean {
  const known = (feature: string) =>
    view!.matchMedia(`(${feature}) or (not (${feature}))`).matches === true;
  try {
    return known('prefers-reduced-motion') && !known('prefers-reduced-transparency');
  } catch {
    return false;
  }
}
