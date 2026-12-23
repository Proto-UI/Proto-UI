import type { Prototype } from '@proto.ui/core';
import rootProto from './root.proto';
import thumbProto from './thumb.proto';
import type {
  LiquidGlassSwitchRootExposes,
  LiquidGlassSwitchRootProps,
  LiquidGlassSwitchThumbExposes,
  LiquidGlassSwitchThumbProps,
} from './types';

export const switchRoot: Prototype<LiquidGlassSwitchRootProps, LiquidGlassSwitchRootExposes> =
  rootProto as Prototype<LiquidGlassSwitchRootProps, LiquidGlassSwitchRootExposes>;
export const switchThumb: Prototype<LiquidGlassSwitchThumbProps, LiquidGlassSwitchThumbExposes> =
  thumbProto as Prototype<LiquidGlassSwitchThumbProps, LiquidGlassSwitchThumbExposes>;

export { switchRoot as liquidGlassSwitchRoot, switchThumb as liquidGlassSwitchThumb };
export type {
  LiquidGlassSwitchRootProps,
  LiquidGlassSwitchRootExposes,
  LiquidGlassSwitchRootStateHandles,
  LiquidGlassSwitchRootAsHookContract,
  LiquidGlassSwitchThumbProps,
  LiquidGlassSwitchThumbExposes,
  LiquidGlassSwitchThumbStateHandles,
  LiquidGlassSwitchThumbAsHookContract,
} from './types';
