import {
  asAccessible,
  asControlLabel,
  asFocusable,
  asTrigger,
  defineAsHook,
  definePrototype,
  type AsHook,
  type AxisSample,
} from '@proto.ui/core/authoring';
import { SWITCH_CONTEXT, SWITCH_FAMILY } from './shared';
import type { SwitchRootHookResult } from './types';

export const asSwitchRoot: AsHook<SwitchRootHookResult> = defineAsHook<SwitchRootHookResult>({
  name: 'as-switch-root',
  setup(def) {
    def.anatomy.claim(SWITCH_FAMILY, { role: 'root' });
    asTrigger();
    const props = def.props.define({
      checked: { type: 'boolean', optional: true },
      defaultChecked: { type: 'boolean', default: false },
      disabled: { type: 'boolean', default: false },
      draggable: { type: 'boolean', default: false },
      direction: { type: 'enum', options: ['ltr', 'rtl'], default: 'ltr' },
    });
    const checked = def.state.define<boolean>('checked', {
      initialize: (read) => {
        const value = read.get(props.checked);
        return value.kind === 'present' ? value.value : read.get(props.defaultChecked);
      },
    });
    const disabled = def.state.define<boolean>('disabled', {
      initialize: (read) => read.get(props.disabled),
    });
    const draggable = def.state.define<boolean>('draggable', {
      initialize: (read) => read.get(props.draggable),
    });
    const direction = def.state.define<'ltr' | 'rtl'>('direction', {
      initialize: (read) => read.get(props.direction),
    });
    const hovered = def.state.define<boolean>('hovered', { initialize: () => false });
    const pressed = def.state.define<boolean>('pressed', { initialize: () => false });
    const dragging = def.state.define<boolean>('dragging', { initialize: () => false });
    const percentage = def.state.define<number>('percentage', {
      initialize: (read) => (read.get(checked) ? 100 : 0),
      constraints: { min: 0, max: 100 },
    });
    const dragStart = def.state.define<number>('dragStart', {
      initialize: (read) => (read.get(checked) ? 1 : 0),
    });
    const focus = asFocusable();
    focus.configure({ disabled });
    const focusVisible = def.state.define('focusVisible', {
      initialize: (read) => read.get(focus.focusVisible),
    });
    const syncFocusVisible = def.action('syncFocusVisible', (run) => {
      run.set(focusVisible, run.get(focus.focusVisible));
    });
    def.observe(focus.focusVisible, syncFocusVisible);
    const checkedChange = def.expose.event<{ checked: boolean }>('checkedChange');
    def.context.provide(SWITCH_CONTEXT, (read) => ({
      checked: read.get(checked),
      disabled: read.get(disabled),
      percentage: read.get(percentage),
      dragging: read.get(dragging),
      draggable: read.get(draggable),
      direction: read.get(direction),
    }));

    const syncProps = def.action('syncProps', (run) => {
      const nextChecked = run.get(props.checked);
      if (nextChecked.kind === 'present') run.set(checked, nextChecked.value);
      run.set(disabled, run.get(props.disabled));
      run.set(draggable, run.get(props.draggable));
      run.set(direction, run.get(props.direction));
      if (!run.get(dragging)) run.set(percentage, run.get(checked) ? 100 : 0);
    });
    const clearTransient = def.action('clearTransient', (run) => {
      run.set(hovered, false);
      run.set(pressed, false);
      run.set(dragging, false);
      run.set(percentage, run.get(checked) ? 100 : 0);
    });
    const activate = def.action('activate', (run) => {
      if (run.get(disabled)) return;
      run.set(pressed, false);
      const next = !run.get(checked);
      if (run.get(props.checked).kind === 'omitted') run.set(checked, next);
      run.emit(checkedChange, { checked: next });
      run.set(percentage, next ? 100 : 0);
    });
    const resetChecked = def.action('resetChecked', (run) => {
      if (run.get(props.checked).kind === 'present') return false;
      const next = run.get(props.defaultChecked);
      run.set(checked, next);
      run.set(percentage, next ? 100 : 0);
      return true;
    });
    const onAxis = def.action<[AxisSample], void>('onAxis', (run, sample) => {
      if (sample.phase === 'cancel' || run.get(disabled) || !run.get(draggable)) {
        if (sample.phase === 'cancel') run.set(dragging, false);
        run.set(percentage, run.get(checked) ? 100 : 0);
        return;
      }
      if (sample.phase === 'start') {
        run.set(dragStart, run.get(checked) ? 1 : 0);
        run.set(dragging, true);
        run.set(pressed, true);
      }
      if (!run.get(dragging)) return;
      const rawProgress = run.get(dragStart) + sample.totalX;
      const progress = rawProgress < 0 ? 0 : rawProgress > 1 ? 1 : rawProgress;
      run.set(percentage, progress * 100);
      if (sample.phase === 'end') {
        run.set(dragging, false);
        run.set(pressed, false);
        const next = progress >= 0.5;
        if (next !== run.get(checked)) {
          if (run.get(props.checked).kind === 'omitted') run.set(checked, next);
          run.emit(checkedChange, { checked: next });
        }
        run.set(percentage, next ? 100 : 0);
      }
    });

    def.observe([props.checked, props.disabled, props.draggable, props.direction], syncProps);
    def.lifecycle.onCreated(syncProps);
    def.lifecycle.onUnmounted(clearTransient);

    const accessible = asAccessible();
    accessible.role('switch');
    accessible.nameFromContent();
    accessible.state('checked', checked);
    accessible.state('disabled', disabled);
    accessible.action('activate', activate);
    asControlLabel().target(activate);

    def.event.onGlobal(
      'key.down',
      def.action('onKeyDown', () => {}),
      {
        preventDefault: (read, event) =>
          !read.get(disabled) && read.get(focus.focused) && event.key === ' ',
      }
    );
    def.event.on('press.commit', activate);
    def.event.on(
      'pointer.enter',
      def.action('pointerEnter', (run) => {
        if (!run.get(disabled)) run.set(hovered, true);
      })
    );
    def.event.on('pointer.leave', clearTransient);
    def.event.on('pointer.cancel', clearTransient);
    def.event.on('press.cancel', clearTransient);
    def.event.on(
      'pointer.down',
      def.action('pointerDown', (run) => {
        if (!run.get(disabled)) run.set(pressed, true);
      })
    );
    def.event.on(
      'pointer.up',
      def.action('pointerUp', (run) => run.set(pressed, false))
    );
    const reverse = def.derive('reverse', (read) => read.get(direction) === 'rtl');
    def.view.axis({
      mode: 'horizontal',
      disabled: def.derive('axisDisabled', (read) => read.get(disabled) || !read.get(draggable)),
      reverse,
      onSample: onAxis,
    });

    def.expose.state('checked', checked);
    def.expose.state('disabled', disabled);
    def.expose.state('hovered', hovered);
    def.expose.state('focused', focus.focused);
    def.expose.state('focusVisible', focusVisible);
    def.expose.state('pressed', pressed);
    def.expose.state('percentage', percentage);
    def.expose.state('dragging', dragging);
    def.expose.state('draggable', draggable);
    def.expose.state('direction', direction);
    def.expose.action('reset', resetChecked);
    def.expose.method('focusSelf', focus.focusSelf);
    return {
      checked,
      disabled,
      hovered,
      focused: focus.focused,
      focusVisible: focus.focusVisible,
      pressed,
      percentage,
      dragging,
      focusSelf: focus.focusSelf,
      checkedChange,
      resetChecked,
      draggable,
      direction,
    };
  },
});

const switchRoot = definePrototype({
  name: 'base-switch-root',
  setup() {
    asSwitchRoot();
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default switchRoot;
