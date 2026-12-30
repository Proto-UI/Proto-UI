import type { Prototype } from '@proto.ui/core';
import type { TransitionProps, TransitionExposes } from '@proto.ui/prototypes-base/transition';
import transitionProto from './transition.proto';

export const transition: Prototype<TransitionProps, TransitionExposes> =
  transitionProto as unknown as Prototype<TransitionProps, TransitionExposes>;
export default transition;
export { transition as duostrapTransition };
export type {
  TransitionState,
  TransitionInterrupt,
  TransitionProps,
  TransitionConfig,
  TransitionControls,
  TransitionInitialOpenSource,
  TransitionInitialOpenBinding,
  TransitionExposes,
  TransitionHandles,
  TransitionAsHookContract,
} from '@proto.ui/prototypes-base/transition';
