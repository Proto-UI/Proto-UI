const SITE_LIBRARY_FAMILIES = ['shadcn', 'brutalist', 'duostrap', 'liquid-glass'] as const;

/** Library whose controls and colours a page wears. Runtime/adapter choice is a separate axis. */
export type SiteLibraryFamily = (typeof SITE_LIBRARY_FAMILIES)[number];

export function isSiteLibraryFamily(value: unknown): value is SiteLibraryFamily {
  return SITE_LIBRARY_FAMILIES.some((family) => family === value);
}

/** Whole-site compositions need the complete control families. Partial library
 * demos have their own explicit registry and cannot be silently admitted here. */
export function requireSiteLibraryFamily(value: unknown): SiteLibraryFamily {
  if (isSiteLibraryFamily(value)) return value;
  throw new Error(`[SiteLibraryFamily] unsupported whole-site family: ${String(value)}`);
}

/** Library routes own the document family; Base and editorial routes use the site default. */
export function resolveSiteLibraryFamily(pathname: string): SiteLibraryFamily {
  const [, library] =
    /^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?ui-libraries\/([^/]+)(?:\/|$)/i.exec(pathname) ?? [];
  const family = library?.toLowerCase();
  return isSiteLibraryFamily(family) ? family : 'shadcn';
}

export function resolvePreviewControlFamily(
  pathname: string,
  explicitFamily?: string | null
): SiteLibraryFamily {
  return isSiteLibraryFamily(explicitFamily) ? explicitFamily : resolveSiteLibraryFamily(pathname);
}

/** Site-shell Buttons use dedicated compiled-WC tags so they never collide with
 * previewer/copy-command `wc-<family>-button` adapter elements. */
export function siteButtonTag(family: SiteLibraryFamily) {
  return `wc-site-${family}-button` as const;
}

export function runtimePreviewFamily(root: HTMLElement): SiteLibraryFamily {
  for (let scope: HTMLElement | null = root; scope; scope = scope.parentElement) {
    const family =
      scope.dataset.projectionFamily ??
      scope.dataset.previewControlFamily ??
      scope.dataset.siteLibraryFamily;
    if (isSiteLibraryFamily(family)) return family;
    if (scope.classList.contains('brutalist-demo-frame')) return 'brutalist';
  }
  return resolvePreviewControlFamily(root.ownerDocument.defaultView?.location.pathname ?? '/');
}

export function siteControlTags(family: SiteLibraryFamily) {
  return {
    Button: siteButtonTag(family),
    SelectRoot: `wc-${family}-select-root`,
    SelectTrigger: `wc-${family}-select-trigger`,
    SelectValue: `wc-${family}-select-value`,
    SelectContent: `wc-${family}-select-content`,
    SelectItem: `wc-${family}-select-item`,
    SelectSurface: `wc-${family}-select-surface`,
    SelectViewport: `wc-${family}-select-viewport`,
    SelectGroup: `wc-${family}-select-group`,
    SelectItemText: `wc-${family}-select-item-text`,
  } as const;
}

/** Call only at the active page scope's successful projection commit. */
export function applySiteLibraryFamily(doc: Document, family: SiteLibraryFamily): void {
  if (doc.documentElement.dataset.siteLibraryFamily !== family)
    doc.documentElement.dataset.siteLibraryFamily = family;
  // A same-family commit still reconciles any newly mounted or stale scopes.
  doc.querySelectorAll<HTMLElement>('[data-site-family-scope]').forEach((scope) => {
    if (scope.dataset.siteLibraryFamily !== family) scope.dataset.siteLibraryFamily = family;
  });
}
