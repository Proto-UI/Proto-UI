import type { ProjectionFamilyId } from './PrototypePreviewer/projection-families';

/**
 * Shared underline (`variant="line"`) tab list surface style for both
 * PrototypePreviewer and CodeExample across all four library families.
 *
 * Keeps horizontal overflow strictly on the x-axis (`overflowY: 'hidden'`) and
 * reserves bottom padding on Shadcn so its `bottom: -5px; h-0.5` active bar
 * fits completely inside the scrollport (`scrollHeight <= clientHeight`).
 */
export function underlineTabsListSurfaceStyle(family: ProjectionFamilyId): Record<string, string> {
  return {
    maxWidth: '100%',
    overflowX: 'auto',
    overflowY: 'hidden',
    flexWrap: 'nowrap',
    justifyContent: 'flex-start',
    ...(family === 'shadcn'
      ? {
          height: 'auto',
          paddingTop: '0.25rem',
          paddingBottom: '0.5rem',
          paddingInline: '0.1875rem',
          gap: '0.375rem',
        }
      : {}),
  };
}

export const UNDERLINE_TAB_TRIGGER_SURFACE_STYLE: Readonly<Record<string, string>> = {
  flex: 'none',
  whiteSpace: 'nowrap',
};
