import { defineAsHook, definePrototype, type DefHandle, type ExposeState } from '@proto.ui/core';
import { asControlLabel } from '@proto.ui/hooks';
import { asOptionalFieldControl } from './control-binding.proto';
import { FIELD_LABEL_PAIR } from './shared';
import { asFieldSelectTriggerCore } from '../select/trigger.proto';
import type {
  SelectTriggerProps,
  SelectTriggerExposes,
  SelectTriggerAsHookContract,
} from '../select/types';
import type { FieldControlBindingProps, FieldControlBindingHandles } from './types';
export type FieldSelectTriggerProps = SelectTriggerProps & FieldControlBindingProps;
export type FieldSelectTriggerExposes = SelectTriggerExposes & {
  invalid: ExposeState<boolean>;
  pending: ExposeState<boolean>;
};
export type FieldSelectTriggerAsHookContract = SelectTriggerAsHookContract & {
  asHooks: { 'as-optional-field-control': FieldControlBindingHandles };
};

type SelectTriggerBridge = {
  getMethod?: (name: string) => unknown;
};

function setupFieldSelectTrigger(
  def: DefHandle<FieldSelectTriggerProps, FieldSelectTriggerExposes>
): void {
  const binding = asOptionalFieldControl();
  const trigger = asFieldSelectTriggerCore();
  let disposed = false;
  def.lifecycle.onBeforeDispose(() => {
    disposed = true;
  });
  const state = trigger.stateHandles;
  if (!state) throw new Error('[base-field-select-trigger] missing Select trigger states.');
  const bridge = trigger as SelectTriggerBridge;
  const focusSelf = bridge.getMethod?.('focusSelf') as
    | ((options?: { reason?: 'programmatic' | 'keyboard' | 'pointer' }) => void)
    | undefined;
  asControlLabel().target((_, request) => {
    if (!binding.state.fieldDisabled.get() && request.isCurrent())
      focusSelf?.({
        reason: request.source === 'pointer' ? 'pointer' : 'programmatic',
      });
  }, FIELD_LABEL_PAIR);
  const applyPolicy = bridge.getMethod?.('__applyFieldPolicy') as
    | ((disabled: boolean, readOnly: boolean) => void)
    | undefined;
  const apply = () => {
    if (disposed) return;
    applyPolicy?.(binding.state.fieldDisabled.get(), binding.state.fieldReadOnly.get());
  };
  binding.state.fieldDisabled.watch(apply);
  binding.state.fieldReadOnly.watch(apply);
  def.lifecycle.onCreated(apply);

  const syncPolicy = () => {
    if (disposed) return;
    binding.setPolicy({
      disabled: state.controlDisabled.get(),
      readOnly: state.controlReadOnly.get(),
    });
  };
  state.controlDisabled.watch(syncPolicy);
  state.controlReadOnly.watch(syncPolicy);
  def.lifecycle.onCreated(syncPolicy);

  state.fieldReportTick.watch((_run, event) => {
    if (disposed || event.type !== 'next') return;
    binding.report({
      value: state.fieldReportValue.get(),
      focused: state.fieldReportFocused.get(),
      composing: false,
      reason: state.fieldReportReason.get() as 'sync' | 'change' | 'blur',
    });
  });
  let reportEpoch = 0;
  let seenChanges = 0;
  const reportTimers = new Set<ReturnType<typeof setTimeout>>();
  const cancelReports = () => {
    reportEpoch++;
    for (const timer of reportTimers) clearTimeout(timer);
    reportTimers.clear();
  };
  def.lifecycle.onUnmounted(cancelReports);
  def.lifecycle.onBeforeDispose(() => {
    cancelReports();
  });
  state.fieldChangeRequests.watch((_run, event) => {
    if (disposed || event.type !== 'next') return;
    const next = Number(event.next) || 0;
    const count = next > seenChanges ? next - seenChanges : 0;
    seenChanges = next;
    for (let i = 0; i < count; i++) {
      const epoch = reportEpoch;
      const timer = setTimeout(() => {
        reportTimers.delete(timer);
        if (disposed || epoch !== reportEpoch) return;
        binding.report({
          value: state.fieldValue.get(),
          focused: state.focused.get(),
          composing: false,
          reason: 'change',
        });
      }, 0);
      reportTimers.add(timer);
    }
  });
}

export const asFieldSelectTrigger = defineAsHook<
  FieldSelectTriggerProps,
  FieldSelectTriggerExposes,
  FieldSelectTriggerAsHookContract
>({
  name: 'as-field-select-trigger',
  modules: asFieldSelectTriggerCore.modules,
  setup: setupFieldSelectTrigger,
});
export default definePrototype<FieldSelectTriggerProps, FieldSelectTriggerExposes>({
  name: 'base-field-select-trigger',
  modules: asFieldSelectTriggerCore.modules,
  setup: setupFieldSelectTrigger,
});
