import type {
  ResizableHandleProps,
  ResizablePanelProps,
  ResizableRootProps,
} from '@proto.ui/prototypes-base/resizable';
import type { ShadcnStyleProps } from '../style-scope/context';

export type ShadcnResizableRootProps = ResizableRootProps & ShadcnStyleProps;
export type ShadcnResizablePanelProps = ResizablePanelProps & ShadcnStyleProps;
export type ShadcnResizableHandleProps = ResizableHandleProps &
  ShadcnStyleProps & {
    /** Optional decorative grip surface inside the single handle owner. */
    withHandle?: boolean;
  };
