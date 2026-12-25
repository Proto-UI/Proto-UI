import type { Prototype } from '@proto.ui/core';
import styleScopeProto from './root.proto';
import type { ShadcnStyleProps } from './context';

export const styleScope: Prototype<ShadcnStyleProps> =
  styleScopeProto as unknown as Prototype<ShadcnStyleProps>;
export { default as styleScope04 } from './scope04.proto';
export { setupShadcnStyleScope, setupShadcnStyleSelection } from './selection';
export {
  SHADCN_STYLE_SCOPE_04,
  setupShadcnStyleScope04,
  setupShadcnStyleSelection04,
  type ShadcnStyleScopeValue04,
} from './authoring';
export { SHADCN_STYLE_SCOPE, normalizeShadcnStyle } from './context';
export { SHADCN_STYLE_IDS, type ShadcnStyleId } from './ids';
export type { ShadcnStyleChoice, ShadcnStyleProps, ShadcnStyleContext } from './context';
