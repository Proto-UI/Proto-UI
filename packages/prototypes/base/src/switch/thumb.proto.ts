import { defineAsHook, definePrototype, type AsHook } from '@proto.ui/core/authoring';
import { SWITCH_CONTEXT, SWITCH_FAMILY, type SwitchContextValue } from './shared';
import type { SwitchThumbHookResult } from './types';

export const asSwitchThumb: AsHook<SwitchThumbHookResult> = defineAsHook<SwitchThumbHookResult>({
  name: 'as-switch-thumb',
  setup(def) {
    def.anatomy.claim(SWITCH_FAMILY, { role: 'thumb' });
    const checked = def.state.define<boolean>('checked', { initialize: () => false });
    const disabled = def.state.define<boolean>('disabled', { initialize: () => false });
    const percentage = def.state.define<number>('percentage', {
      initialize: () => 0,
      constraints: { min: 0, max: 100 },
    });
    const pressed = def.state.define<boolean>('pressed', { initialize: () => false });
    const dragging = def.state.define<boolean>('dragging', { initialize: () => false });
    const draggable = def.state.define<boolean>('draggable', { initialize: () => false });
    const direction = def.state.define<'ltr' | 'rtl'>('direction', { initialize: () => 'ltr' });
    const context = def.context.consume(SWITCH_CONTEXT);
    const syncContext = def.action('syncContext', (run) => {
      const next: SwitchContextValue = run.get(context);
      run.set(checked, next.checked);
      run.set(disabled, next.disabled);
      run.set(percentage, next.percentage);
      run.set(pressed, next.pressed);
      run.set(dragging, next.dragging);
      run.set(draggable, next.draggable);
      run.set(direction, next.direction);
    });
    def.observe(context, syncContext);
    def.lifecycle.onCreated(syncContext);

    const isChecked = def.action('isChecked', (run) => run.get(checked));
    def.expose.state('checked', checked);
    def.expose.state('percentage', percentage);
    def.expose.state('dragging', dragging);
    def.expose.action('isChecked', isChecked);
    return { checked, percentage, pressed, dragging, isChecked, disabled, draggable, direction };
  },
});

const switchThumb = definePrototype({
  rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
  name: 'base-switch-thumb',
  setup() {
    asSwitchThumb();
    return (r) => r.slot();
  },
});

export default switchThumb;
