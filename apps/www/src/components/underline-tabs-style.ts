/**
 * The one row of underlined tabs on the site: above a preview, above an example and in the bar of a
 * code block. Every library takes its own `underline` look. Only the measures are set here, so the
 * first label starts where the text of the page starts and the line is as wide as its label.
 */
export const UNDERLINE_TABS_PROPS = { appearance: 'underline', variant: 'line' } as const;

export function underlineTabsListSurfaceStyle(bar = false): Record<string, string> {
  return {
    maxWidth: '100%',
    height: bar ? '100%' : '2.25rem',
    gap: bar ? '1rem' : '1.25rem',
    // Room for the focus ring of the first and last tab.
    paddingInline: '3px',
    marginInline: '-3px',
    overflowX: 'auto',
    overflowY: 'hidden',
    flexWrap: 'nowrap',
    justifyContent: 'flex-start',
    ...(bar ? { width: 'auto' } : {}),
  };
}

export function underlineTabTriggerSurfaceStyle(bar = false): Record<string, string> {
  return {
    flex: 'none',
    whiteSpace: 'nowrap',
    height: '100%',
    // As much above the label as the line takes below it.
    paddingTop: '2px',
    paddingBottom: '0',
    fontSize: bar ? 'inherit' : '0.875rem',
    lineHeight: '1.25rem',
    outlineOffset: '-1px',
  };
}

/** What stands under the tabs has its own box. */
export const TAB_PANEL_SURFACE_STYLE: Readonly<Record<string, string>> = {
  margin: '0',
  padding: '0',
  minWidth: '0',
  minHeight: '0',
};
