import type {
  SwitchRootAsHookContract,
  SwitchRootExposes,
  SwitchRootProps,
  SwitchRootStateHandles,
  SwitchThumbAsHookContract,
  SwitchThumbExposes,
  SwitchThumbProps,
  SwitchThumbStateHandles,
} from '@proto.ui/prototypes-base/switch';

export type LiquidGlassSwitchRootProps = SwitchRootProps;
export type LiquidGlassSwitchRootExposes = SwitchRootExposes;
export type LiquidGlassSwitchRootStateHandles = SwitchRootStateHandles;
export type LiquidGlassSwitchRootAsHookContract = SwitchRootAsHookContract;

export type LiquidGlassSwitchThumbProps = SwitchThumbProps & {
  /** `opaque` keeps the knob white while it is held. */
  material?: 'auto' | 'opaque';
};
export type LiquidGlassSwitchThumbExposes = SwitchThumbExposes;
export type LiquidGlassSwitchThumbStateHandles = SwitchThumbStateHandles;
export type LiquidGlassSwitchThumbAsHookContract = SwitchThumbAsHookContract;
