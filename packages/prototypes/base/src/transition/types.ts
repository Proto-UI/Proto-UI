import type { ContextKey, JsonObject } from '@proto.ui/types';
import type {
  BorrowedStateHandle,
  PresentationOwnerRef,
  PresentationCompletionConfig,
  ExposeEvent,
  ExposeMethod,
  ExposeState,
  ExposeValue,
  State,
} from '@proto.ui/core';

export type TransitionState = 'closed' | 'preparing' | 'entering' | 'entered' | 'leaving';
export type TransitionInterrupt = 'reverse' | 'wait' | 'immediate';

export type TransitionProps = {
  open?: boolean;
  defaultOpen?: boolean;
  appear?: boolean;
  enterDuration?: number;
  leaveDuration?: number;
  interrupt?: TransitionInterrupt;
};

/** Setup-only initial fallback; no selector callback or ongoing context subscription. */
export type TransitionInitialOpenSource<T extends JsonObject> = Readonly<{
  context: ContextKey<T>;
  field: { [K in keyof T]-?: T[K] extends boolean ? K : never }[keyof T] & string;
}>;

export type TransitionInitialOpenBinding = <T extends JsonObject>(
  source: TransitionInitialOpenSource<T>
) => void;

export type TransitionControls = {
  enter(): void;
  leave(): void;
  complete(): void;
  /** Current cold attempt only; null outside preparing. */
  capturePreparation(): (() => void) | null;
};

export type TransitionConfig = {
  completion?: PresentationCompletionConfig;
  /** Opt-in cold entry only; no warm animation freeze. */
  coldEntryPreparation?: boolean;
  appear?: boolean;
  enterDuration?: number;
  leaveDuration?: number | State<number>;
  interrupt?: TransitionInterrupt;
};

export type TransitionExposes = {
  getPresentationOwner: ExposeMethod<() => PresentationOwnerRef>;
  configurePresentation: ExposeMethod<(config: TransitionConfig) => void>;
  /** Authored capture/projection entry; always setup-only, never a runtime command. */
  bindInitialOpen: ExposeMethod<TransitionInitialOpenBinding>;
  /** Setup-only canonical context target, independent of standalone open props. */
  bindOpenContext: ExposeMethod<TransitionInitialOpenBinding>;
  /** Runtime retention policy; never a mounted fact or an open target. */
  retainClosedView: ExposeMethod<(retained: boolean) => void>;
  beforeEnter: ExposeEvent<void>;
  afterEnter: ExposeEvent<void>;
  beforeLeave: ExposeEvent<void>;
  afterLeave: ExposeEvent<void>;
  transitionState: ExposeState<TransitionState>;
  /** View-resource retention, including preparation; never an actual mount fact. */
  isPresent: ExposeState<boolean>;
  enter: ExposeMethod<() => void>;
  leave: ExposeMethod<() => void>;
  complete: ExposeMethod<() => void>;
  capturePreparation: ExposeMethod<() => (() => void) | null>;
  controls: ExposeValue<TransitionControls>;
};

export type TransitionHandles = {
  readonly presentationOwner: PresentationOwnerRef;
  transitionState: BorrowedStateHandle<TransitionState, TransitionProps>;
  /** View-resource retention, including preparation; never a second mount-phase fact. */
  isPresent: BorrowedStateHandle<boolean, TransitionProps>;
  controls: TransitionControls;
  /** Sets setup-time defaults. Explicit host props take precedence at runtime. */
  configure(config: TransitionConfig): void;
  /** Samples a boolean context field once at created only without explicit own open/defaultOpen. */
  bindInitialOpen: TransitionInitialOpenBinding;
  bindOpenContext: TransitionInitialOpenBinding;
  retainClosedView(retained: boolean): void;
};

export type TransitionAsHookContract = {
  state: {
    transitionState: State<TransitionState>;
    isPresent: State<boolean>;
    transitionAppearDefault: State<boolean>;
    transitionColdEntryPreparation: State<boolean>;
    transitionEnterDurationDefault: State<number>;
    transitionLeaveDurationDefault: State<number>;
    transitionInterruptDefault: State<TransitionInterrupt>;
  };
};

/** What a layer tells its host about its way in and out. Its open state belongs to its Root. */
export type PresenceExposes = Pick<
  TransitionExposes,
  'beforeEnter' | 'afterEnter' | 'beforeLeave' | 'afterLeave' | 'transitionState' | 'isPresent'
>;
export type PresenceProps = Pick<
  TransitionProps,
  'appear' | 'enterDuration' | 'leaveDuration' | 'interrupt'
>;
