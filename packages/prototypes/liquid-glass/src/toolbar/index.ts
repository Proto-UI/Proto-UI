import type { Prototype } from '@proto.ui/core';
import type {
  ToolbarRootExposes,
  ToolbarButtonExposes,
  ToolbarSeparatorProps,
  ToolbarSeparatorExposes,
} from '@proto.ui/prototypes-base/toolbar';
import toolbarRootProto, { type LiquidGlassToolbarRootProps } from './root.proto';
import toolbarButtonProto, { type LiquidGlassToolbarButtonProps } from './button.proto';
import toolbarSeparatorProto from './separator.proto';

const toolbarRoot: Prototype<LiquidGlassToolbarRootProps, ToolbarRootExposes> =
  toolbarRootProto as Prototype<LiquidGlassToolbarRootProps, ToolbarRootExposes>;
const toolbarButton: Prototype<LiquidGlassToolbarButtonProps, ToolbarButtonExposes> =
  toolbarButtonProto as Prototype<LiquidGlassToolbarButtonProps, ToolbarButtonExposes>;
const toolbarSeparator: Prototype<ToolbarSeparatorProps, ToolbarSeparatorExposes> =
  toolbarSeparatorProto as Prototype<ToolbarSeparatorProps, ToolbarSeparatorExposes>;

export { toolbarRoot, toolbarButton, toolbarSeparator };
export default toolbarRoot;
export type { LiquidGlassToolbarRootProps } from './root.proto';
export type {
  LiquidGlassToolbarButtonProps,
  LiquidGlassToolbarButtonVariant,
  LiquidGlassToolbarButtonSize,
} from './button.proto';
export type {
  ToolbarRootProps,
  ToolbarRootExposes,
  ToolbarButtonProps,
  ToolbarButtonExposes,
  ToolbarSeparatorProps,
  ToolbarSeparatorExposes,
} from '@proto.ui/prototypes-base/toolbar';
