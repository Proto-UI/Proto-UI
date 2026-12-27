/** WC Runtime hooks over the shared native custom-element portal projection. */
import { createWebComponentPortalMount as createPortalMount } from '@proto.ui/adapter-base/platform/web-component-portal';
import {
  getPrototypeByInstance,
  isProtoInstance,
  markProtoInstance,
  setProtoParent,
} from './platform/instance-tree';
import { withWebComponentCallerDomMove, withWebComponentOwnedRelocation } from './owned-relocation';

export {
  beginWebComponentPortalViewAcquisition,
  registerWebComponentPortalColorScheme,
  refreshWebComponentPortalProjection,
  getWebComponentPortalOrigin,
  isWebComponentPortaled,
  abandonWebComponentPortalProjection,
  getWebComponentPortalProjectionForOrigin,
  isWebComponentPortalTargetOwnedBy,
  adoptWebComponentPortalProjections,
} from '@proto.ui/adapter-base/platform/web-component-portal';
export { isWebComponentOwnedRelocating as isWebComponentPortalRelocating } from './owned-relocation';

export function createWebComponentPortalMount() {
  return createPortalMount({
    relocate: (el, destination, move) =>
      withWebComponentOwnedRelocation([el], destination, () =>
        withWebComponentCallerDomMove([el], move)
      ),
    isOwner: isProtoInstance,
    setParent: setProtoParent,
    refreshParent(el, parent, current) {
      const proto = getPrototypeByInstance(el);
      const token = (el as HTMLElement & { _instanceToken?: object })._instanceToken;
      if (!proto || !token) return;
      setProtoParent(el, parent);
      if (current()) markProtoInstance(el, proto, token);
    },
  });
}
