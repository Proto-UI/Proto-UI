import { createContextKey, type ActionContext } from '@proto.ui/core/authoring';
import {
  SELECT_AUTHORING_CONTEXT,
  SELECT_FAMILY,
  SELECT_GROUP_FAMILY,
  type SelectAuthoringContextValue,
  type SelectFamily,
  type SelectGroupFamily,
} from './authoring';

export {
  SELECT_AUTHORING_CONTEXT,
  SELECT_FAMILY,
  SELECT_GROUP_FAMILY,
  type SelectAuthoringContextValue,
  type SelectFamily,
  type SelectGroupFamily,
};

export type SelectFocusReason = 'programmatic' | 'keyboard' | 'pointer';
export type SelectOpenEntry = 'selected-or-first' | 'selected-or-last';

export type SelectOpenRequest = Readonly<{
  open: boolean;
  reason: string;
  focusReason: SelectFocusReason | null;
  entry?: SelectOpenEntry | null;
}>;

export type SelectValueRequest = Readonly<{
  value: string;
  textValue: string;
  reason: SelectFocusReason;
}>;

export type SelectContextValue = {
  rootId: string;
  /** Internal scalar collection fact revision, not part identity or readiness. */
  collectionRevision: number;
  /** A successful focus handoff for this opening and committed value. */
  focusHandoff: number;
  /** Handoffs through this epoch no longer exempt automatic entry. */
  focusHandoffBaseline: number;
  /** The latest controlled opening still awaits its owner prop acceptance. */
  pendingOpen: boolean;
  open: boolean;
  controlledOpen: boolean;
  value: string;
  textValue: string;
  controlledValue: boolean;
  disabled: boolean;
  /** The placement of the list puts it over the trigger. */
  overTrigger: boolean;
  /** Selection policy; read-only may still open for inspection and close normally. */
  readOnly: boolean;
  /** Uncombined Root policy, to avoid feeding inherited Field policy back as local input. */
  controlDisabled: boolean;
  controlReadOnly: boolean;
  activeValue: string;
  closeOnSelect: boolean;
  requestReason: string;
  requestFocusReason: string;
  requestEntry: string;
};

export function createSelectContentId(rootId: string): string {
  return rootId === '' ? 'pui-select-content' : rootId + '-content';
}

export function requestSelectOpen(
  run: ActionContext,
  open: boolean,
  reason: string,
  focusReason: string,
  entry: string
): void {
  const roots = run.anatomy.order.partsOf(SELECT_FAMILY, 'root');
  if (roots.length === 0) return;
  roots.at(0).call('__requestOpen', open, reason, focusReason, entry);
}

export function requestSelectTabClose(run: ActionContext): void {
  const contents = run.anatomy.order.partsOf(SELECT_FAMILY, 'content');
  if (contents.length === 1) contents.at(0).call('__cancelPendingEntry');
  requestSelectOpen(run, false, 'tab', 'keyboard', '');
}

export function requestSelectValue(
  run: ActionContext,
  value: string,
  textValue: string,
  reason: string
): void {
  const roots = run.anatomy.order.partsOf(SELECT_FAMILY, 'root');
  if (roots.length === 0) return;
  roots.at(0).call('__requestValue', value, textValue, reason);
}

export function notifySelectItemSnapshotChanged(run: ActionContext): void {
  const roots = run.anatomy.order.partsOf(SELECT_FAMILY, 'root');
  if (roots.length === 0) return;
  roots.at(0).call('__refreshSelectedText');
}

export const SELECT_CONTEXT = createContextKey<SelectContextValue>('base-select');
