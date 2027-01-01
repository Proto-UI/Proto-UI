import type { ExposeEvent, ExposeMethod, ExposeState } from '@proto.ui/core';
import type { DerivedHandle, Focusable, StateHandle } from '@proto.ui/core/authoring';

export interface ResizableRootProps {
  /** The size of each Panel in percent, in order. A given list belongs to the owner. */
  sizes?: readonly number[];
  /** The sizes at the start when the group keeps them itself. Two halves without it. */
  defaultSizes?: readonly number[];
  /** How far an arrow key moves a Handle, in percent. */
  step?: number;
  disabled?: boolean;
  readOnly?: boolean;
  orientation?: 'horizontal' | 'vertical';
  direction?: 'ltr' | 'rtl';
}
export interface ResizablePanelProps {
  /** The Panel's place in the list of sizes. */
  index?: number;
  /** The least size in percent while the Panel is open. */
  min?: number;
  /** The greatest size in percent. */
  max?: number;
  /** Lets the Panel close to `collapsedSize` when it gets smaller than half of the way to it. */
  collapsible?: boolean;
  collapsedSize?: number;
}
export interface ResizableHandleProps {
  /** The Panel before the Handle. The Handle moves the edge between it and the next one. */
  index?: number;
}
export type ResizableRootExposes = {
  sizes: ExposeState<readonly number[]>;
  requestResize: ExposeMethod<(index: number, next: number, commit?: boolean) => boolean>;
  requestSizes: ExposeMethod<(next: readonly number[], commit?: boolean) => boolean>;
  cancelResize: ExposeMethod<() => boolean>;
  sizesChange: ExposeEvent<{ sizes: readonly number[] }>;
  sizesCommit: ExposeEvent<{ sizes: readonly number[] }>;
};
export type ResizablePanelExposes = { size: ExposeState<number> };
export type ResizableHandleExposes = {
  value: ExposeState<number>;
  focusVisible: ExposeState<boolean>;
  disabled: ExposeState<boolean>;
};
export interface ResizableRootHookResult {
  readonly sizes: StateHandle<number[]>;
  readonly orientation: StateHandle<'horizontal' | 'vertical'>;
  readonly direction: StateHandle<'ltr' | 'rtl'>;
}
export interface ResizablePanelHookResult {
  readonly size: StateHandle<number>;
}
export interface ResizableHandleHookResult {
  readonly value: StateHandle<number>;
  readonly min: StateHandle<number>;
  readonly max: StateHandle<number>;
  /** The separator's own direction, across that of the group. */
  readonly orientation: StateHandle<'horizontal' | 'vertical'>;
  readonly disabled: DerivedHandle<boolean>;
  readonly dragging: StateHandle<boolean>;
  readonly focusVisible: Focusable['focusVisible'];
}
