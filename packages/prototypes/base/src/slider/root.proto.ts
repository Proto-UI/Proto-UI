import {
  asAccessible,
  defineAsHook,
  definePrototype,
  text,
  type ActionContext,
  type AsHook,
} from '@proto.ui/core/authoring';
import { FIELD_CONTEXT } from '../field/shared';
import { isFiniteNumber, percentage as ratioOf, quantize } from '../progress/range';
import { SLIDER_CONTEXT, SLIDER_FAMILY } from './authoring';
import type { SliderRootHookResult } from './types';

function finiteOr(value: number, fallback: number): number {
  return isFiniteNumber(value) ? value : fallback;
}

export const asSliderRoot: AsHook<SliderRootHookResult> = defineAsHook<SliderRootHookResult>({
  name: 'as-slider-root',
  setup(def) {
    def.anatomy.claim(SLIDER_FAMILY, { role: 'root' });
    const props = def.props.define({
      value: { type: 'number', optional: true },
      defaultValue: { type: 'number', default: 0, empty: 'fallback' },
      min: { type: 'number', default: 0, empty: 'fallback' },
      max: { type: 'number', default: 100, empty: 'fallback' },
      step: { type: 'number', default: 1, empty: 'fallback' },
      disabled: { type: 'boolean', default: false, empty: 'fallback' },
      readOnly: { type: 'boolean', default: false, empty: 'fallback' },
      orientation: {
        type: 'enum',
        options: ['horizontal', 'vertical'],
        default: 'horizontal',
        empty: 'fallback',
      },
      direction: { type: 'enum', options: ['ltr', 'rtl'], default: 'ltr', empty: 'fallback' },
      ariaLabel: { type: 'string', default: '', empty: 'fallback' },
      valueText: { type: 'string', default: '', empty: 'fallback' },
    });
    const field = def.context.consumeOptional(FIELD_CONTEXT);

    const min = def.derive<number>('min', (read) => finiteOr(read.get(props.min), 0));
    const max = def.derive<number>('max', (read) => {
      const lower = read.get(min);
      const upper = finiteOr(read.get(props.max), 100);
      return upper > lower ? upper : lower;
    });
    const step = def.derive<number>('step', (read) => {
      const authored = read.get(props.step);
      return authored > 0 && isFiniteNumber(authored) ? authored : 1;
    });
    /** The value the owner asks for on mount and on reset, on the grid in force. */
    const authored = def.derive<number>('authored', (read) => {
      const controlled = read.get(props.value);
      return finiteOr(
        controlled.kind === 'present' ? controlled.value : read.get(props.defaultValue),
        0
      );
    });

    const value = def.state.define<number>('value', {
      initialize: (read) =>
        quantize(read.get(authored), read.get(min), read.get(max), read.get(step)),
    });
    const initial = def.state.define<number>('initial', { initialize: (read) => read.get(value) });
    const start = def.state.define<number>('start', { initialize: () => 0 });
    const preview = def.state.define<number>('preview', { initialize: () => 0 });
    const dragging = def.state.define<boolean>('dragging', { initialize: () => false });
    const phase = def.state.define<'idle' | 'active' | 'commit' | 'cancel'>('phase', {
      initialize: () => 'idle',
    });
    const session = def.state.define<number>('session', { initialize: () => 0 });
    const changes = def.state.define<number>('changes', { initialize: () => 0 });
    /** The value a controlled owner was last asked for, until it answers. */
    const asked = def.state.define<number>('asked', { initialize: () => 0 });
    const awaiting = def.state.define<boolean>('awaiting', { initialize: () => false });
    const hasTrack = def.state.define<boolean>('hasTrack', { initialize: () => false });
    const hasThumb = def.state.define<boolean>('hasThumb', { initialize: () => false });

    const disabled = def.derive<boolean>('disabled', (read) => {
      const owner = read.get(field);
      return read.get(props.disabled) || (owner.kind === 'some' && owner.value.disabled);
    });
    const readOnly = def.derive<boolean>('readOnly', (read) => {
      const owner = read.get(field);
      return read.get(props.readOnly) || (owner.kind === 'some' && owner.value.readOnly);
    });
    const percentage = def.derive<number>('percentage', (read) =>
      ratioOf(read.get(value), read.get(min), read.get(max))
    );
    const displayPercentage = def.derive<number>('displayPercentage', (read) =>
      ratioOf(
        read.get(dragging) ? read.get(preview) : read.get(value),
        read.get(min),
        read.get(max)
      )
    );

    const valueChange = def.expose.event<{ value: number }>('valueChange');
    const valueCommit = def.expose.event<{ value: number }>('valueCommit');
    def.context.provide(SLIDER_CONTEXT, (read) => {
      const authoredText = read.get(props.valueText);
      return {
        value: read.get(value),
        interactionPhase: read.get(phase),
        session: read.get(session),
        changes: read.get(changes),
        ready: read.get(hasTrack) && read.get(hasThumb),
        min: read.get(min),
        max: read.get(max),
        step: read.get(step),
        percentage: read.get(percentage),
        displayPercentage: read.get(displayPercentage),
        disabled: read.get(disabled),
        readOnly: read.get(readOnly),
        controlDisabled: read.get(props.disabled),
        controlReadOnly: read.get(props.readOnly),
        orientation: read.get(props.orientation),
        direction: read.get(props.direction),
        valueText: authoredText === '' ? text.fromNumber(read.get(value)) : authoredText,
        label: read.get(props.ariaLabel),
      };
    });

    const beginInteraction = def.action('beginInteraction', (run) => {
      if (run.get(dragging) || run.get(disabled) || run.get(readOnly)) return false;
      if (
        run.anatomy.order.partsOf(SLIDER_FAMILY, 'track').length !== 1 ||
        run.anatomy.order.partsOf(SLIDER_FAMILY, 'thumb').length !== 1
      )
        return false;
      run.set(start, run.get(value));
      run.set(preview, run.get(value));
      run.set(phase, 'active');
      run.set(dragging, true);
      return true;
    });
    const endSession = (run: ActionContext, next: 'commit' | 'cancel') => {
      run.set(dragging, false);
      run.set(phase, next);
      run.set(session, run.get(session) + 1);
    };
    const cancel = (run: ActionContext) => {
      if (!run.get(dragging)) return;
      endSession(run, 'cancel');
      run.set(awaiting, false);
      if (run.get(props.value).kind === 'present') return;
      const restored = quantize(run.get(start), run.get(min), run.get(max), run.get(step));
      if (restored === run.get(value)) return;
      run.set(value, restored);
      run.emit(valueChange, { value: restored });
    };
    const cancelInteraction = def.action('cancelInteraction', (run) => {
      cancel(run);
    });
    const requestValue = def.action<[number], boolean>('requestValue', (run, requested) => {
      if (run.get(disabled) || run.get(readOnly) || !isFiniteNumber(requested)) return false;
      const next = quantize(requested, run.get(min), run.get(max), run.get(step));
      if (run.get(dragging)) run.set(preview, next);
      if (next === run.get(value)) return false;
      if (run.get(props.value).kind === 'omitted') {
        run.set(value, next);
        run.set(changes, run.get(changes) + 1);
      } else {
        run.set(asked, next);
        run.set(awaiting, true);
      }
      run.emit(valueChange, { value: next });
      return true;
    });
    const commitValue = def.action('commitValue', (run) => {
      if (run.get(disabled) || run.get(readOnly)) return;
      endSession(run, 'commit');
      run.emit(valueCommit, { value: run.get(value) });
    });
    const resetValue = def.action('resetValue', (run) => {
      const next = quantize(run.get(initial), run.get(min), run.get(max), run.get(step));
      endSession(run, 'cancel');
      run.set(awaiting, false);
      if (run.get(props.value).kind === 'omitted') run.set(value, next);
      else run.emit(valueChange, { value: next });
      return true;
    });

    def.observe(
      [props.value, props.min, props.max, props.step, props.orientation, props.direction],
      def.action('syncValue', (run) => {
        const controlled = run.get(props.value);
        const next = quantize(
          finiteOr(controlled.kind === 'present' ? controlled.value : run.get(value), 0),
          run.get(min),
          run.get(max),
          run.get(step)
        );
        if (next !== run.get(value) && run.get(awaiting) && next === run.get(asked)) {
          run.set(changes, run.get(changes) + 1);
          run.set(awaiting, false);
        }
        run.set(value, next);
        // The owner's answer replaces the drawn proposal; the interaction itself goes on.
        run.set(preview, next);
      })
    );
    def.observe(
      [disabled, readOnly],
      def.action('syncPolicy', (run) => {
        if (run.get(disabled) || run.get(readOnly)) cancel(run);
      })
    );
    // A removed input part cannot finish its own session, so the Root cancels it.
    def.anatomy.subscribeParts(SLIDER_FAMILY, 'track', (run, parts) => {
      run.set(hasTrack, parts.length === 1);
      if (parts.length !== 1) cancel(run);
    });
    def.anatomy.subscribeParts(SLIDER_FAMILY, 'thumb', (run, parts) => {
      run.set(hasThumb, parts.length === 1);
      if (parts.length !== 1) cancel(run);
    });
    def.lifecycle.onUnmounted(cancelInteraction);

    asAccessible().role('group');

    def.expose.state('value', value);
    def.expose.state('percentage', percentage);
    def.expose.state('displayPercentage', displayPercentage);
    def.expose.state('disabled', disabled);
    def.expose.state('readOnly', readOnly);
    def.expose.state('dragging', dragging);
    def.expose.state('orientation', props.orientation);
    def.expose.action('beginInteraction', beginInteraction);
    def.expose.action('requestValue', requestValue);
    def.expose.action('commitValue', commitValue);
    def.expose.action('cancelInteraction', cancelInteraction);
    def.expose.action('resetValue', resetValue);
    return {
      value,
      percentage,
      displayPercentage,
      disabled,
      readOnly,
      dragging,
      orientation: props.orientation,
      valueChange,
      valueCommit,
    };
  },
});

const sliderRoot = definePrototype({
  name: 'base-slider-root',
  setup() {
    asSliderRoot();
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default sliderRoot;
