import type { SurfaceRootProps } from '@proto.ui/prototypes-base/surface';

export interface DuostrapSurfaceRootProps extends SurfaceRootProps {
  /** Passive ordinary Button paint. The native owner supplies interaction facts. */
  actionProfile?: 'none' | 'button';
  /** Blue navbar transparent navigation only; ordinary surfaces retain their palette. */
  colorContext?: 'default' | 'navbar';
}
