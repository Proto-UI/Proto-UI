export { createWebMaterialProvider } from './provider';
export { createWebMaterialSink, type WebMaterialOptions } from './sink';
export {
  createCanvasBackdropLease,
  inspectCanvasBackdrop,
  materialLayoutRect,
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
} from '@proto.ui/module-feedback/internal/style';
