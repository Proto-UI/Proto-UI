/** The libraries with a complete set of controls. Plain JavaScript, because the site config reads it. */
export const SITE_FAMILIES = /** @type {const} */ ([
  'shadcn',
  'brutalist',
  'duostrap',
  'liquid-glass',
]);

/** @param {unknown} value @returns {value is (typeof SITE_FAMILIES)[number]} */
export const isSiteFamily = (value) => SITE_FAMILIES.some((family) => family === value);

/** The library whose clothes a page wears. @param {string} path */
export function familyOfPath(path) {
  const library = /(?:^|\/)ui-libraries\/([^/]+)(?:\/|$)/i.exec(path)?.[1]?.toLowerCase();
  return isSiteFamily(library) ? library : 'shadcn';
}
