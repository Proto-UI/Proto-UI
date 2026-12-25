import {
  delay,
  tw,
  type DelayTask,
  type DefHandle,
  type ObservedStateHandle,
  type RendererHandle,
} from '@proto.ui/core';
import type {
  CheckboxGroupItemProps,
  CheckboxGroupItemExposes,
} from '@proto.ui/prototypes-base/checkbox-group';
import { CHECK_MARK, CHECKBOX, CHOICE_DISABLED, CHOICE_ON, MIXED_MARK } from '../choice-paint';
import { COMMAND_FOCUS } from '../interactive-surface';

// The Group owns these row state reads and its box paint.
export function checkboxGroupGlyph(
  def: DefHandle<CheckboxGroupItemProps, CheckboxGroupItemExposes>,
  state: {
    checked: ObservedStateHandle<boolean, any>;
    indeterminate: ObservedStateHandle<boolean, any>;
    disabled: ObservedStateHandle<boolean, any>;
    focusVisible: ObservedStateHandle<boolean, any>;
  }
) {
  let refresh: DelayTask | null = null;
  const update = (run: { update(): void }, event: { type: string }) => {
    if (event.type !== 'next') return;
    refresh?.cancel();
    refresh = delay(0, () => {
      refresh = null;
      run.update();
    });
  };
  state.checked.watch(update);
  state.indeterminate.watch(update);
  state.disabled.watch(update);
  state.focusVisible.watch(update);
  const cancel = () => {
    refresh?.cancel();
    refresh = null;
  };
  def.lifecycle.onUnmounted(cancel);
  def.lifecycle.onBeforeDispose(cancel);
  return (r: RendererHandle<any>) => {
    const mixed = state.indeterminate.get();
    const checked = state.checked.get();
    const style = tw(
      'pointer-events-none',
      CHECKBOX,
      checked || mixed ? CHOICE_ON : '',
      state.disabled.get() ? CHOICE_DISABLED : '',
      state.focusVisible.get() ? COMMAND_FOCUS : ''
    );
    const mark = mixed ? MIXED_MARK : checked ? CHECK_MARK : null;
    return r.el(
      'span',
      { style },
      mark &&
        r.svg.root(
          {
            viewBox: '0 0 16 16',
            width: 16,
            height: 16,
            'aria-hidden': 'true',
            fill: 'none',
            stroke: 'currentColor',
            strokeWidth: 2,
            strokeLinecap: 'round',
            strokeLinejoin: 'round',
          },
          r.svg.path({ d: mark })
        )
    );
  };
}
