import {
  asDialogContent,
  type DialogContentExposes,
  type DialogContentProps,
} from '@proto.ui/prototypes-base';
import type {
  ShadcnDialogContentExposes,
  ShadcnDialogContentProps,
  ShadcnDialogRootProps,
} from '@proto.ui/prototypes-shadcn';

declare const baseProps: DialogContentProps;
declare const baseExposes: DialogContentExposes;
declare const shadcnProps: ShadcnDialogContentProps;
declare const shadcnExposes: ShadcnDialogContentExposes;
declare const shadcnRootProps: ShadcnDialogRootProps;

// Base Content carries its own timing and publishes its presence.
baseProps.enterDuration;
baseProps.leaveDuration;
baseExposes.transitionState;
// @ts-expect-error only the owner of the open value moves the presence
baseExposes.controls;

// The hook gives its caller handles, and no prototype state.
const dialog = {} as ReturnType<typeof asDialogContent>;
dialog.open;
dialog.transitionState;
dialog.isPresent;

// A design-language library maintains a narrower translated public API.
shadcnRootProps.alert;
shadcnExposes.open;
// @ts-expect-error alert mode is owned by Dialog Root rather than Content
shadcnProps.alert;
// @ts-expect-error Shadcn motion policy is internal rather than a public prop
shadcnProps.enterDuration;
// @ts-expect-error Shadcn does not publish Transition controls in its final expose type
shadcnExposes.controls;
