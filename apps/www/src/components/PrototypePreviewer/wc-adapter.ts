import { createCanonicalMotionPalette } from './canonical-motion-palette';
import { createPreviewMaterialSink } from './preview-material-sink';
import {
  AdaptToWebComponent,
  getElementProps,
  getElementAssociations,
  setElementAssociations,
  setElementProps,
} from '@proto.ui/adapter-web-component';
import type { Prototype } from '@proto.ui/core';
export { getElementProps, getElementAssociations, setElementAssociations, setElementProps };

export function ensurePreviewAdapterRegistered(wcName: string, proto: Prototype<any, any>): string {
  if (!customElements.get(wcName)) {
    const Ctor = AdaptToWebComponent(proto, {
      register: false,
      createVisualSink: createPreviewMaterialSink,
      residentMotion: { palette: createCanonicalMotionPalette },
      registerAs: wcName,
    });
    customElements.define(wcName, Ctor);
  }
  return wcName;
}
