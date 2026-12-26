import { asFieldControl } from '../field/control-binding.proto';
import { FIELD_LABEL_PAIR } from '../field/shared';
import {
  type DefHandle,
  type FocusRequestOptions,
  type RendererHandle,
  type RunHandle,
} from '@proto.ui/core';
import { asAccessible, asFocusable, asControlLabel } from '@proto.ui/hooks';
import { SLIDER_FAMILY, SLIDER_CONTEXT, type SliderContext } from './authoring';
import type { SliderPartProps } from './types';
function sliderMethod(run: RunHandle<any>, key: string, ...args: unknown[]) {
  const fn = run.anatomy.partsOf(SLIDER_FAMILY, 'root')[0]?.getExpose(key);
  return typeof fn === 'function' ? fn(...args) : false;
}
/** The Field Thumb stays in the 0.3 form until Field itself moves. */
export function setupSliderFieldThumb(def: DefHandle<SliderPartProps>) {
  const binding = asFieldControl();
  def.anatomy.claim(SLIDER_FAMILY, { role: 'thumb' });
  const value = def.state.numberDiscrete('value', 0),
    percentage = def.state.numberRange('percentage', 0, { min: 0, max: 100 }),
    displayPercentage = def.state.numberRange('displayPercentage', 0, { min: 0, max: 100 }),
    disabled = def.state.bool('disabled', false),
    readOnly = def.state.bool('readOnly', false),
    orientation = def.state.string('orientation', 'horizontal'),
    direction = def.state.string('direction', 'ltr'),
    min = def.state.numberDiscrete('min', 0),
    max = def.state.numberDiscrete('max', 100),
    text = def.state.string('valueText', ''),
    label = def.state.string('label', '');
  for (const [key, s] of Object.entries({
    value,
    percentage,
    displayPercentage,
    disabled,
    readOnly,
    orientation,
    direction,
  }))
    def.expose.state(key, s);
  const a = asAccessible();
  const focus = asFocusable<SliderPartProps>();
  const hovered = def.state.bool('hovered', false);
  const pressed = def.state.bool('pressed', false);
  let pointerOrigin = false;
  let interactionPhase = 'idle';
  let reportedChanges = 0;
  const clearPointer = (reason: string, clearHover = true) => {
    pointerOrigin = false;
    pressed.set(false, reason);
    if (clearHover) hovered.set(false, reason);
  };
  def.expose.state('hovered', hovered);
  def.expose.state('pressed', pressed);
  def.event.on('pointer.enter', () => {
    if (!disabled.get()) hovered.set(true, 'reason: slider pointer hover');
  });
  def.event.on('pointer.leave', () => {
    hovered.set(false, 'reason: slider pointer leave');
    // The Track still owns a captured gesture outside the Thumb's hit box.
    if (interactionPhase !== 'active') clearPointer('reason: slider pointer left');
  });
  def.event.on('pointer.down', () => {
    // No host payload or independent gesture recognizer. Pressed begins only
    // when the existing Root/AxisInput session accepts this pointer origin.
    pointerOrigin = !disabled.get() && !readOnly.get();
  });
  def.event.on('pointer.up', () => clearPointer('reason: slider pointer up', false));
  def.event.on('pointer.cancel', () => clearPointer('reason: slider pointer canceled'));
  def.event.on('press.cancel', () => clearPointer('reason: slider input canceled'));
  focus.configure({ disabled: false });
  def.expose.state('focusVisible', focus.focusVisible);
  def.expose.method('focusSelf', (options?: FocusRequestOptions) => {
    if (!disabled.get()) focus.focusSelf(options);
  });
  a.role('slider');
  a.name(label);
  a.state('valueMin', min);
  a.state('valueMax', max);
  a.state('valueNow', value);
  a.state('valueText', text);
  a.state('orientation', orientation);
  a.state('disabled', disabled);
  a.state('readOnly', readOnly);
  const sync = (run: RunHandle<SliderPartProps>) => {
    const c = run.context.read(SLIDER_CONTEXT) as unknown as SliderContext;
    binding.setPolicy({ disabled: c.controlDisabled, readOnly: c.controlReadOnly });
    value.set(c.value, 'reason: slider part');
    percentage.set(c.percentage, 'reason: slider part');
    displayPercentage.set(c.displayPercentage, 'reason: slider Root display preview');
    disabled.set(c.disabled, 'reason: slider policy');
    readOnly.set(c.readOnly, 'reason: slider policy');
    if (c.disabled || c.readOnly) clearPointer('reason: slider input policy', c.disabled);
    if (interactionPhase !== c.interactionPhase) {
      interactionPhase = c.interactionPhase;
      if (interactionPhase === 'active')
        pressed.set(pointerOrigin, 'reason: slider accepted pointer session');
      else clearPointer('reason: slider session ended', interactionPhase === 'cancel');
    }
    orientation.set(c.orientation, 'reason: slider part');
    direction.set(c.direction, 'reason: slider direction');
    min.set(c.min, 'reason: slider bound');
    max.set(c.max, 'reason: slider bound');
    label.set(c.label, 'reason: slider label');
    text.set(c.valueText, 'reason: slider text');
    focus.setDisabled(c.disabled);
    const changed = c.changes !== reportedChanges;
    reportedChanges = c.changes;
    binding.report({
      value: c.value,
      focused: focus.focused.get(),
      reason: changed ? 'change' : 'sync',
    });
  };
  let currentRun: RunHandle<SliderPartProps> | null = null;
  let rootAvailable = false;
  def.anatomy.subscribeParts(SLIDER_FAMILY, 'root', (_run, parts) => {
    rootAvailable = parts.length === 1;
  });
  def.lifecycle.onMounted((run) => {
    currentRun = run;
    try {
      rootAvailable = run.anatomy.partsOf(SLIDER_FAMILY, 'root').length === 1;
    } catch (error) {
      if ((error as { code?: string })?.code === 'ANATOMY_CLAIM_INVALID') rootAvailable = false;
      else throw error;
    }
  });
  def.lifecycle.onUnmounted(() => {
    clearPointer('reason: slider view unmounted');
    rootAvailable = false;
    currentRun = null;
  });
  const readContext = (run: RunHandle<SliderPartProps>): SliderContext | null => {
    try {
      return run.context.read(SLIDER_CONTEXT) as unknown as SliderContext;
    } catch (error) {
      if ((error as { code?: string })?.code === 'CONTEXT_DISCONNECTED') return null;
      throw error;
    }
  };
  def.expose.method('resetValue', () =>
    currentRun ? sliderMethod(currentRun, 'resetValue') : false
  );
  focus.focused.watch((_run, event) => {
    if (event.type === 'next')
      binding.report({
        value: value.get(),
        focused: event.next,
        reason: event.next ? 'sync' : 'blur',
      });
  });
  asControlLabel().target((_run, request) => {
    if (!disabled.get() && request.isCurrent())
      focus.focusSelf({ reason: request.source === 'pointer' ? 'pointer' : 'programmatic' });
  }, FIELD_LABEL_PAIR);
  def.context.subscribe(SLIDER_CONTEXT, sync);
  def.lifecycle.onCreated(sync);
  def.event.onGlobal('key.down', (run, e) => {
    if (
      !focus.focused.get() ||
      disabled.get() ||
      readOnly.get() ||
      e.altKey ||
      e.ctrlKey ||
      e.metaKey
    )
      return;
    const c = readContext(run);
    if (!c) return;
    let next = c.value;
    const amount = c.step * (e.shiftKey ? 10 : 1);
    if (e.key === 'Home') next = c.min;
    else if (e.key === 'End') next = c.max;
    else if (e.key === 'ArrowUp') next += amount;
    else if (e.key === 'ArrowDown') next -= amount;
    else if (e.key === 'ArrowRight') next += c.direction === 'rtl' ? -amount : amount;
    else if (e.key === 'ArrowLeft') next += c.direction === 'rtl' ? amount : -amount;
    else if (e.key === 'PageUp') next += c.step * 10;
    else if (e.key === 'PageDown') next -= c.step * 10;
    else return;
    e.control.requestDefaultActionPrevention({
      reason: 'slider.keyboard',
      source: 'base-slider-field-thumb',
    });
    if (!rootAvailable) return;
    sliderMethod(run, 'requestValue', next);
    if (currentRun === run && rootAvailable) sliderMethod(run, 'commitValue');
  });
  return (r: RendererHandle<any>) => r.slot();
}
