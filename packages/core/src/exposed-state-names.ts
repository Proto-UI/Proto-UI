/** Semantics the Web projection names directly instead of normalizing. */
export const OFFICIAL_EXPOSED_STATE_NAMES: Readonly<Record<string, string>> = Object.freeze({
  '@interaction/disabled': 'disabled',
  '@interaction/hovered': 'hovered',
  '@interaction/pressed': 'pressed',
  '@interaction/focused': 'focused',
  '@focus/focused': 'focused',
  '@interaction/focusVisible': 'focus-visible',
  '@focus/focusVisible': 'focus-visible',
  '@accessibility/expanded': 'expanded',
  '@accessibility/invalid': 'invalid',
  '@accessibility/selected': 'selected',
  '@accessibility/checked': 'checked',
  '@accessibility/current': 'current',
});

export function mapOfficialSemanticName(semantic: string): string | null {
  // The table inherits `Object.prototype`, so a semantic spelled `constructor`
  // or `toString` would otherwise resolve to the inherited function.
  return Object.hasOwn(OFFICIAL_EXPOSED_STATE_NAMES, semantic)
    ? OFFICIAL_EXPOSED_STATE_NAMES[semantic]
    : null;
}

/** The attribute and the custom property that carry one exposed state on the Web. */
export function createExposeStateWebNameMap(semantic: string) {
  const base =
    mapOfficialSemanticName(semantic) ??
    semantic
      .trim()
      .replace(/[\s.]+/g, '-')
      .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
      .replace(/[^a-zA-Z0-9\-]/g, '-')
      .replace(/-+/g, '-')
      .replace(/^-+|-+$/g, '')
      .toLowerCase();

  return {
    dataAttr: `data-${base}`,
    cssVar: `--pui-${base}`,
  };
}
