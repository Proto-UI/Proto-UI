import type { PropsBaseType } from '@proto.ui/types';
import type { AnatomyFamily } from './anatomy';
import type {
  DismissReason,
  FocusScopeOptions,
  PresenceSample,
  ReadContext,
  ReadHandle,
  ViewDefinition,
} from './authoring-types';
import type { FocusEntryHandle, FocusScopeHandle } from './focus';
import type { DefHandle, RunHandle } from './handles';

type ViewInput = 'overlay' | 'positioning' | 'boundary' | 'presence';
export type AuthoringLayerOptions<K extends ViewInput> = Parameters<ViewDefinition[K]>[0];
export type AuthoringLayerInput<T> = T | ReadHandle<T>;

/** What a definition gives the overlay module, which carries out the layer that it declares. */
export type AuthoringLayerHost = {
  def: DefHandle<PropsBaseType>;
  /** Calls back when the motion of this part has come to rest. */
  motionSettled(done: () => void): () => void;
  focus?: { scope(): FocusScopeHandle; entry(): FocusEntryHandle };
  hasRole(family: AnatomyFamily, role: string): boolean;
  isHandle(value: unknown): boolean;
  resolve<T extends string | number | boolean>(read: ReadContext, input: AuthoringLayerInput<T>): T;
  read(): ReadContext;
  sync(compute: (read: ReadContext) => unknown, apply: (value: unknown) => void): void;
  run(): RunHandle<PropsBaseType> | undefined;
  dismissed(options: AuthoringLayerOptions<'boundary'>, reason: DismissReason): void;
  sampled(options: AuthoringLayerOptions<'presence'>, sample: PresenceSample): void;
};

export type AuthoringLayer = {
  [K in ViewInput]: (options: AuthoringLayerOptions<K>) => void;
} & { focusScope(options: FocusScopeOptions): void };
