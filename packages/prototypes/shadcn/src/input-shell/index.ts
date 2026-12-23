import type { Prototype } from '@proto.ui/core';
import { inputShell as inputShellProto, INPUT_SHELL_PROJECTED_STYLES } from './root.proto';
import type { InputShellProps } from './types';

export const inputShell: Prototype<InputShellProps> = inputShellProto as Prototype<InputShellProps>;
export { INPUT_SHELL_PROJECTED_STYLES };
export { inputShellControl } from './control.proto';
export { bindInputShellControl } from './bind-control';
export type * from './types';
export type { InputShellOwner, InputShellTarget, InputShellControlInstance } from './bind-control';
