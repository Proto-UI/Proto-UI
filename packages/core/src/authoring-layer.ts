import type { OverlayModuleHandle, OverlayTargetAlignmentBinding } from './overlay';
import type { TargetAlignmentStatus } from './positioning';
import type { PropsBaseType } from '@proto.ui/types';
import type { AnatomyFamily } from './anatomy';
import type {
  ActionHandle,
  DismissReason,
  FocusScopeOptions,
  FocusScopeViewHandle,
  OverlayViewHandle,
  PreferenceHandle,
  PreferenceKey,
  PresenceConfigurePatch,
  PresenceInterrupt,
  PresenceOwnerHandle,
  PresenceSample,
  ReadContext,
  ReadHandle,
  ViewDefinition,
} from './authoring-types';
import type { FocusableHandle, FocusEntryHandle, FocusScopeHandle } from './focus';
import type { DefHandle, RunHandle } from './handles';

type ViewInput = 'overlay' | 'positioning' | 'boundary' | 'presence';
export type AuthoringLayerOptions<K extends ViewInput> = Exclude<
  Parameters<ViewDefinition[K]>[0],
  { onFocusOutside: unknown }
>;
export type AuthoringLayerInput<T> = T | ReadHandle<T>;

/** What a definition gives the overlay module, which carries out the layer that it declares. */
export type AuthoringLayerHost = {
  def: DefHandle<PropsBaseType>;
  /** Calls back when the motion of this part has come to rest. */
  motionSettled(done: () => void): () => void;
  focus:
    | {
        getScope(): FocusScopeHandle;
        getEntry(): FocusEntryHandle;
        getFocusable(): FocusableHandle;
      }
    | undefined;
  hasRole(family: AnatomyFamily, role: string): boolean;
  resolve<T extends string | number | boolean>(read: ReadContext, input: AuthoringLayerInput<T>): T;
  read(): ReadContext;
  sync(compute: (read: ReadContext) => unknown, apply: (value: unknown) => void): void;
  preference?<K extends PreferenceKey>(key: K): PreferenceHandle<K>;
  run(): RunHandle<PropsBaseType> | undefined;
  withdrawAlignment(): void;
  deliver<T extends DismissReason | PresenceSample>(
    action: ActionHandle<[T], void>,
    value: T
  ): void;
};

export type AuthoringLayer = {
  [K in ViewInput]: (
    options: AuthoringLayerOptions<K>
  ) => K extends 'overlay' ? OverlayViewHandle : void;
} & {
  readonly alignmentHost?: OverlayModuleHandle<PropsBaseType>;
  focusScope(options: FocusScopeOptions): FocusScopeViewHandle;
  capturePreparation?(): (() => void) | null;
  presenceControl?(action: 'enter' | 'leave' | 'complete'): void;
  presenceConfigure?(patch: PresenceConfigurePatch): void;
  presenceInterrupt?(mode: AuthoringLayerInput<PresenceInterrupt>): void;
  presenceSetPresent?(shown: boolean): void;
  presenceOwner?(): PresenceOwnerHandle | undefined;
};

/** Invalidate before releasing so even synchronous host callbacks see the new owner. */
export function createAuthoringAlignment(
  layer: AuthoringLayer,
  family: AnatomyFamily,
  report: (current: () => boolean, value: TargetAlignmentStatus) => void
) {
  let active: object | undefined;
  let host: AuthoringLayer['alignmentHost'];
  function withdraw() {
    if (!active) return;
    active = undefined;
    host?.registerTargetAlignment?.(null);
  }
  function submit(request: Omit<OverlayTargetAlignmentBinding, 'family' | 'onAlignment'> | null) {
    if (!request) return withdraw();
    host = layer.alignmentHost;
    if (!host && 'alignmentHost' in layer) return;
    const ticket = (active = {});
    const current = () => active === ticket;
    const onAlignment = (value: TargetAlignmentStatus) => {
      if (current()) report(current, value);
    };
    if (!host?.registerTargetAlignment)
      return onAlignment({ status: 'unavailable', reason: 'unsupported-host' });
    host.registerTargetAlignment({ ...request, family, onAlignment });
  }
  return { submit, withdraw };
}
