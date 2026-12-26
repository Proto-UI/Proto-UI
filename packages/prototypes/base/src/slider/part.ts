import type { Definition } from '@proto.ui/core/authoring';
import { SLIDER_CONTEXT } from './authoring';
import type { SliderValueHookResult } from './types';

/** The Root's facts as read-only states of one part. */
export function setupSliderFacts(def: Definition): SliderValueHookResult {
  const context = def.context.consume(SLIDER_CONTEXT);
  const value = def.state.define<number>('value', { initialize: () => 0 });
  const percentage = def.state.define<number>('percentage', {
    initialize: () => 0,
    constraints: { min: 0, max: 100 },
  });
  const displayPercentage = def.state.define<number>('displayPercentage', {
    initialize: () => 0,
    constraints: { min: 0, max: 100 },
  });
  const disabled = def.state.define<boolean>('disabled', { initialize: () => false });
  const readOnly = def.state.define<boolean>('readOnly', { initialize: () => false });
  const orientation = def.state.define<'horizontal' | 'vertical'>('orientation', {
    initialize: () => 'horizontal',
  });
  const direction = def.state.define<'ltr' | 'rtl'>('direction', { initialize: () => 'ltr' });
  const valueText = def.state.define<string>('valueText', { initialize: () => '' });
  const syncFacts = def.action('syncFacts', (run) => {
    const next = run.get(context);
    run.set(value, next.value);
    run.set(percentage, next.percentage);
    run.set(displayPercentage, next.displayPercentage);
    run.set(disabled, next.disabled);
    run.set(readOnly, next.readOnly);
    run.set(orientation, next.orientation);
    run.set(direction, next.direction);
    run.set(valueText, next.valueText);
  });
  def.observe(context, syncFacts);
  def.lifecycle.onCreated(syncFacts);
  def.expose.state('value', value);
  def.expose.state('percentage', percentage);
  def.expose.state('displayPercentage', displayPercentage);
  def.expose.state('disabled', disabled);
  def.expose.state('readOnly', readOnly);
  def.expose.state('orientation', orientation);
  def.expose.state('direction', direction);
  return {
    value,
    percentage,
    displayPercentage,
    disabled,
    readOnly,
    orientation,
    direction,
    valueText,
  };
}
