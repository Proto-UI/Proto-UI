import type { Prototype } from '@proto.ui/core';
import toolbarRootProto from './root.proto';
import toolbarButtonProto from './button.proto';
import toolbarSeparatorProto from './separator.proto';
import type {
  ShadcnToolbarButtonExposes,
  ShadcnToolbarButtonProps,
  ShadcnToolbarRootExposes,
  ShadcnToolbarRootProps,
  ShadcnToolbarSeparatorExposes,
  ShadcnToolbarSeparatorProps,
} from './types';

const toolbarRoot: Prototype<ShadcnToolbarRootProps, ShadcnToolbarRootExposes> =
  toolbarRootProto as Prototype<ShadcnToolbarRootProps, ShadcnToolbarRootExposes>;
const toolbarButton: Prototype<ShadcnToolbarButtonProps, ShadcnToolbarButtonExposes> =
  toolbarButtonProto as Prototype<ShadcnToolbarButtonProps, ShadcnToolbarButtonExposes>;
const toolbarSeparator: Prototype<ShadcnToolbarSeparatorProps, ShadcnToolbarSeparatorExposes> =
  toolbarSeparatorProto as Prototype<ShadcnToolbarSeparatorProps, ShadcnToolbarSeparatorExposes>;

export {
  toolbarRoot,
  toolbarRoot as shadcnToolbarRoot,
  toolbarButton,
  toolbarButton as shadcnToolbarButton,
  toolbarSeparator,
  toolbarSeparator as shadcnToolbarSeparator,
};
export default toolbarRoot;
export type * from './types';
export type {
  ShadcnToolbarRootProps as ToolbarRootProps,
  ShadcnToolbarButtonProps as ToolbarButtonProps,
  ShadcnToolbarSeparatorProps as ToolbarSeparatorProps,
} from './types';
export type {
  ToolbarRootExposes,
  ToolbarButtonExposes,
  ToolbarSeparatorExposes,
} from '@proto.ui/prototypes-base/toolbar';
