// The RuntimeBox reserves this namespace before augmenting an authored recipe.
export const RUNTIME_SURFACE_REF = '__website_runtime_preview_surface__';
const portalPrefix = RUNTIME_SURFACE_REF + '-portal-';

export const runtimePortalRef = (index: number) => portalPrefix + index;
export const isRuntimePortalRef = (ref: string) =>
  ref.startsWith(portalPrefix) && /^(?:0|[1-9][0-9]*)$/.test(ref.slice(portalPrefix.length));
