import type { SurfaceRootProps } from '@proto.ui/prototypes-base/surface';
import type { ShadcnActionStyleProfile } from '../button/types';

export interface ShadcnSurfaceRootProps extends SurfaceRootProps {
  /** Passive appearance only. The native owner retains all interaction semantics. */
  actionProfile?: 'none' | ShadcnActionStyleProfile;
}
