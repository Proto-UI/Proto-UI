import {
  asAccessible,
  asFocusable,
  defineAsHook,
  definePrototype,
  type ActionContext,
  type AsHook,
  type KeyFacts,
} from '@proto.ui/core/authoring';
import { SLIDER_CONTEXT, SLIDER_FAMILY } from './authoring';
import { setupSliderFacts } from './part';
import type { SliderThumbHookResult } from './types';
export type { SliderPartProps } from './types';

function isSliderKey(key: string): boolean {
  return (
    key === 'Home' ||
    key === 'End' ||
    key === 'ArrowUp' ||
    key === 'ArrowDown' ||
    key === 'ArrowLeft' ||
    key === 'ArrowRight' ||
    key === 'PageUp' ||
    key === 'PageDown'
  );
}

/** How many steps a key moves the value; Home and End name a bound instead. */
function keySteps(key: string, large: boolean, rtl: boolean): number {
  const amount = large ? 10 : 1;
  if (key === 'PageUp') return 10;
  if (key === 'PageDown') return -10;
  if (key === 'ArrowUp') return amount;
  if (key === 'ArrowDown') return -amount;
  if (key === 'ArrowRight') return rtl ? -amount : amount;
  return rtl ? amount : -amount;
}

export const asSliderThumb: AsHook<SliderThumbHookResult> = defineAsHook<SliderThumbHookResult>({
  name: 'as-slider-thumb',
  setup(def) {
    def.anatomy.claim(SLIDER_FAMILY, { role: 'thumb' });
    const facts = setupSliderFacts(def);
    const context = def.context.consume(SLIDER_CONTEXT);
    const focus = asFocusable();
    focus.configure({ disabled: facts.disabled });

    const hovered = def.state.define<boolean>('hovered', { initialize: () => false });
    /** The last pointer went down on the Thumb and not beside it. */
    const origin = def.state.define<boolean>('origin', { initialize: () => false });
    const pressed = def.state.define<boolean>('pressed', { initialize: () => false });
    const release = (run: ActionContext) => {
      run.set(origin, false);
      run.set(pressed, false);
    };
    def.observe(
      context,
      def.action('syncSession', (run) => {
        const root = run.get(context);
        if (root.disabled) run.set(hovered, false);
        if (root.interactionPhase === 'active' && !root.disabled && !root.readOnly) {
          // Held only while the Root has accepted the pointer, so a refused press shows nothing.
          run.set(pressed, run.get(origin));
          return;
        }
        if (run.get(pressed) || root.disabled || root.readOnly) release(run);
      })
    );
    const session = def.derive<number>('session', (read) => read.get(context).session);
    def.observe(
      session,
      def.action('clearCanceledHover', (run) => {
        if (run.get(context).interactionPhase === 'cancel') run.set(hovered, false);
      })
    );
    const clearPointer = def.action('clearPointer', (run) => {
      run.set(hovered, false);
      release(run);
    });
    def.lifecycle.onUnmounted(clearPointer);
    def.event.on('pointer.cancel', clearPointer);
    def.event.on('press.cancel', clearPointer);
    def.event.on(
      'pointer.enter',
      def.action('pointerEnter', (run) => {
        if (!run.get(facts.disabled)) run.set(hovered, true);
      })
    );
    def.event.on(
      'pointer.leave',
      def.action('pointerLeave', (run) => {
        run.set(hovered, false);
        // The Track still owns a captured pointer outside the Thumb.
        if (!run.get(pressed)) release(run);
      })
    );
    def.event.on(
      'pointer.down',
      def.action('pointerDown', (run) => {
        run.set(origin, !run.get(facts.disabled) && !run.get(facts.readOnly));
      })
    );
    def.event.on(
      'pointer.up',
      def.action('pointerUp', (run) => {
        release(run);
      })
    );

    const onKeyDown = def.action<[KeyFacts], void>('onKeyDown', (run, event) => {
      if (!run.get(focus.focused) || run.get(facts.disabled) || run.get(facts.readOnly)) return;
      if (event.altKey || event.ctrlKey || event.metaKey || !isSliderKey(event.key)) return;
      const root = run.get(context);
      const next =
        event.key === 'Home'
          ? root.min
          : event.key === 'End'
            ? root.max
            : root.value +
              root.step * keySteps(event.key, event.shiftKey, root.direction === 'rtl');
      const roots = run.anatomy.order.partsOf(SLIDER_FAMILY, 'root');
      if (roots.length !== 1) return;
      roots.at(0).call('requestValue', next);
      roots.at(0).call('commitValue');
    });
    def.event.onGlobal('key.down', onKeyDown, {
      preventDefault: (read, event) =>
        read.get(focus.focused) &&
        !read.get(facts.disabled) &&
        !read.get(facts.readOnly) &&
        !event.altKey &&
        !event.ctrlKey &&
        !event.metaKey &&
        isSliderKey(event.key),
    });
    const resetValue = def.action('resetValue', (run) => {
      const roots = run.anatomy.order.partsOf(SLIDER_FAMILY, 'root');
      if (roots.length !== 1) return false;
      roots.at(0).call('resetValue');
      return true;
    });

    const accessible = asAccessible();
    accessible.role('slider');
    accessible.name(def.derive<string>('label', (read) => read.get(context).label));
    accessible.state(
      'valueMin',
      def.derive<number>('min', (read) => read.get(context).min)
    );
    accessible.state(
      'valueMax',
      def.derive<number>('max', (read) => read.get(context).max)
    );
    accessible.state('valueNow', facts.value);
    accessible.state('valueText', facts.valueText);
    accessible.state('orientation', facts.orientation);
    accessible.state('disabled', facts.disabled);
    accessible.state('readOnly', facts.readOnly);
    accessible.relation('labelledBy', {
      target: { kind: 'part', family: SLIDER_FAMILY, role: 'label', key: 'label' },
    });

    def.expose.state('focusVisible', focus.focusVisible);
    def.expose.state('hovered', hovered);
    def.expose.state('pressed', pressed);
    def.expose.method('focusSelf', focus.focusSelf);
    def.expose.action('resetValue', resetValue);
    return { ...facts, focusVisible: focus.focusVisible, hovered, pressed };
  },
});

const sliderThumb = definePrototype({
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'block',
        vue3: 'block',
        vue2: 'block',
        'web-components': 'block',
        gpui: 'box',
        flutter: 'box',
      },
    },
  },
  name: 'base-slider-thumb',
  setup() {
    asSliderThumb();
    return (r) => r.slot();
  },
});

export default sliderThumb;
