export { createWebMaterialSink, type WebMaterialOptions } from './sink';
export { createLiveGlassProvider, type LiveGlassOptions } from './live-glass';
export { contactPaintOutset } from './contact-profile';
export {
  createCanvasBackdropLease,
  inspectCanvasBackdrop,
  type CanvasBackdropLease,
  type CanvasBackdropFrame,
} from './source';
export { createWebMaterialPreferences, type WebMaterialPreferences } from './preferences';
export {
  resolveMaterialStyle,
  resolvePaletteColor,
  type MaterialPalette,
  type MaterialPaletteSource,
  type MaterialPaletteSnapshot,
} from './style';
