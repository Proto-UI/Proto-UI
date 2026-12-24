import type { Prototype } from '@proto.ui/core';
import type {
  ToolbarRootProps,
  ToolbarRootExposes,
  ToolbarButtonExposes,
  ToolbarSeparatorProps,
  ToolbarSeparatorExposes,
} from '@proto.ui/prototypes-base/toolbar';
import toolbarRootProto from './root.proto';
import toolbarButtonProto, { type DuostrapToolbarButtonProps } from './button.proto';
import toolbarSeparatorProto from './separator.proto';

const toolbarRoot: Prototype<ToolbarRootProps, ToolbarRootExposes> = toolbarRootProto as Prototype<
  ToolbarRootProps,
  ToolbarRootExposes
>;
const toolbarButton: Prototype<DuostrapToolbarButtonProps, ToolbarButtonExposes> =
  toolbarButtonProto as Prototype<DuostrapToolbarButtonProps, ToolbarButtonExposes>;
const toolbarSeparator: Prototype<ToolbarSeparatorProps, ToolbarSeparatorExposes> =
  toolbarSeparatorProto as Prototype<ToolbarSeparatorProps, ToolbarSeparatorExposes>;

export { toolbarRoot, toolbarButton, toolbarSeparator };
export default toolbarRoot;
export type {
  DuostrapToolbarButtonProps,
  DuostrapToolbarButtonVariant,
  DuostrapToolbarButtonSize,
} from './button.proto';
export type {
  ToolbarRootProps,
  ToolbarRootExposes,
  ToolbarButtonProps,
  ToolbarButtonExposes,
  ToolbarSeparatorProps,
  ToolbarSeparatorExposes,
} from '@proto.ui/prototypes-base/toolbar';
