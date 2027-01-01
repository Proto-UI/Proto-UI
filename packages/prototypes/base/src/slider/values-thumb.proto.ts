import {
  asAccessible,
  asFocusable,
  defineAsHook,
  definePrototype,
  text,
  type AsHook,
  type KeyFacts,
} from '@proto.ui/core/authoring';
import { SLIDER_VALUES_FAMILY } from './values-authoring';
import { isValuesKey } from './values-numeric';
import { projectSliderValuesPart, setupSliderValuesPart } from './values-part';
import type { SliderValuesThumbHookResult } from './values-types';

export const asSliderValuesThumb: AsHook<SliderValuesThumbHookResult> =
  defineAsHook<SliderValuesThumbHookResult>({
    name: 'as-slider-values-thumb',
    setup(def) {
      const { context, index, valueText, locked, facts } = setupSliderValuesPart(def, 'thumb');
      const names = def.props.define({
        ariaLabel: { type: 'string', default: '', empty: 'fallback' },
      });
      const label = def.derive<string>('label', (read) => {
        const own = read.get(names.ariaLabel);
        return own === '' ? read.get(context).label : own;
      });
      const focus = asFocusable();
      focus.configure({ disabled: facts.disabled });
      const dragging = def.derive<boolean>('dragging', (read) => {
        const root = read.get(context);
        return (
          !read.get(facts.disabled) && root.interacting && root.activeIndex === read.get(index)
        );
      });
      const hovered = def.state.define<boolean>('hovered', { initialize: () => false });
      const leave = def.action('leaveThumb', (run) => {
        run.set(hovered, false);
      });
      def.event.on(
        'pointer.enter',
        def.action('enterThumb', (run) => {
          if (!run.get(facts.disabled)) run.set(hovered, true);
        })
      );
      def.event.on('pointer.leave', leave);
      def.event.on('pointer.cancel', leave);
      def.observe(
        facts.disabled,
        def.action('disableThumb', (run) => {
          if (run.get(facts.disabled)) run.set(hovered, false);
        })
      );
      def.lifecycle.onUnmounted(leave);

      // The Root hears by itself which Thumbs come and go.
      const slot = def.derive<string>('slot', (read) => text.fromNumber(read.get(index)));
      def.expose.state('__slot', slot);
      def.expose.state('__locked', locked);
      def.observe(
        [slot, locked],
        def.action('tellSlot', (run) => {
          // Out of its Root a Thumb has nobody to tell.
          if (run.anatomy.order.indexOfSelf(SLIDER_VALUES_FAMILY) < 0) return;
          const roots = run.anatomy.order.partsOf(SLIDER_VALUES_FAMILY, 'root');
          if (roots.length === 1) roots.at(0).call('__syncThumbs');
        })
      );
      def.observe(
        focus.focused,
        def.action('tellFocus', (run) => {
          if (run.anatomy.order.indexOfSelf(SLIDER_VALUES_FAMILY) < 0) return;
          const roots = run.anatomy.order.partsOf(SLIDER_VALUES_FAMILY, 'root');
          if (roots.length === 1) roots.at(0).call('__focusMoved');
        })
      );

      // The host asks this before it hands a key on, and can only read a State then.
      const still = def.state.define<boolean>('still', { initialize: () => true });
      const syncStill = def.action('syncStill', (run) => {
        run.set(still, run.get(facts.disabled) || run.get(facts.readOnly));
      });
      def.observe([facts.disabled, facts.readOnly], syncStill);
      def.lifecycle.onMounted(syncStill);
      def.event.onGlobal(
        'key.down',
        def.action<[KeyFacts], void>('onKeyDown', (run, event) => {
          if (!run.get(focus.focused) || run.get(still)) return;
          if (event.altKey || event.ctrlKey || event.metaKey || !isValuesKey(event.key)) return;
          const roots = run.anatomy.order.partsOf(SLIDER_VALUES_FAMILY, 'root');
          if (roots.length === 1)
            roots.at(0).call('requestKeyboardValue', run.get(index), event.key, event.shiftKey);
        }),
        {
          preventDefault: (read, event) =>
            read.get(focus.focused) &&
            !read.get(still) &&
            !event.altKey &&
            !event.ctrlKey &&
            !event.metaKey &&
            isValuesKey(event.key),
        }
      );

      const accessible = asAccessible();
      accessible.role('slider');
      accessible.name(label);
      accessible.state(
        'valueMin',
        def.derive<number>('min', (read) => read.get(context).min)
      );
      accessible.state(
        'valueMax',
        def.derive<number>('max', (read) => read.get(context).max)
      );
      accessible.state('valueNow', facts.value);
      accessible.state('valueText', valueText);
      accessible.state('orientation', facts.orientation);
      accessible.state('disabled', facts.disabled);
      accessible.state('readOnly', facts.readOnly);
      accessible.relation('labelledBy', {
        target: { kind: 'part', family: SLIDER_VALUES_FAMILY, role: 'label', key: 'label' },
      });

      def.expose.state('focused', focus.focused);
      def.expose.state('focusVisible', focus.focusVisible);
      def.expose.state('dragging', dragging);
      def.expose.state('hovered', hovered);
      def.expose.method('focusSelf', focus.focusSelf);
      return {
        ...facts,
        focused: focus.focused,
        focusVisible: focus.focusVisible,
        dragging,
        hovered,
      };
    },
    projectHandle: (captured) => projectSliderValuesPart(captured),
  });

const sliderValuesThumb = definePrototype({
  name: 'base-slider-values-thumb',
  setup() {
    asSliderValuesThumb();
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default sliderValuesThumb;
