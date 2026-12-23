import type { Prototype } from '@proto.ui/core';
import type {
  SwitchRootExposes,
  SwitchRootProps,
  SwitchThumbExposes,
  SwitchThumbProps,
} from '@proto.ui/prototypes-base/switch';
import rootProto from './root.proto';
import thumbProto from './thumb.proto';

export const switchRoot: Prototype<SwitchRootProps, SwitchRootExposes> = rootProto as Prototype<
  SwitchRootProps,
  SwitchRootExposes
>;
export const switchThumb: Prototype<SwitchThumbProps, SwitchThumbExposes> = thumbProto as Prototype<
  SwitchThumbProps,
  SwitchThumbExposes
>;

export type {
  SwitchRootProps,
  SwitchRootExposes,
  SwitchThumbProps,
  SwitchThumbExposes,
} from '@proto.ui/prototypes-base/switch';
