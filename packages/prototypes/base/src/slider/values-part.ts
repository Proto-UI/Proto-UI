import {
  list,
  text,
  type ConsumedContext,
  type Definition,
  type DerivedHandle,
  type Renderer,
  type StateHandle,
} from '@proto.ui/core/authoring';
import { percentage as ratioOf } from '../progress/range';
import {
  SLIDER_VALUES_CONTEXT,
  SLIDER_VALUES_FAMILY,
  type SliderValuesContext,
} from './values-authoring';
import { valuesText } from './values-numeric';
import type { SliderValuesPartHookResult } from './values-types';

/** What a 0.3 skin of a part takes over besides the facts: the children stay where they are. */
export function projectSliderValuesPart<Result>(captured: object): Result {
  return { ...captured, render: (renderer: Renderer) => renderer.slot() } as Result;
}

export interface SliderValuesPartSetup {
  readonly context: ConsumedContext<SliderValuesContext>;
  /** The slot of a Thumb. */
  readonly index: StateHandle<number>;
  readonly label: DerivedHandle<string>;
  readonly valueText: StateHandle<string>;
  /** The part's own policy, without that of the Root. */
  readonly locked: DerivedHandle<boolean>;
  readonly facts: SliderValuesPartHookResult;
}

/** What the Root says, as read-only facts of one part. */
export function setupSliderValuesPart(
  def: Definition,
  role: 'track' | 'thumb' | 'indicator' | 'label' | 'value'
): SliderValuesPartSetup {
  const thumb = role === 'thumb';
  const indicator = role === 'indicator';
  def.anatomy.claim(SLIDER_VALUES_FAMILY, { role });
  const props = def.props.define({
    index: { type: 'number', optional: true, empty: 'fallback' },
    startIndex: { type: 'number', optional: true, empty: 'fallback' },
    endIndex: { type: 'number', optional: true, empty: 'fallback' },
    disabled: { type: 'boolean', default: false, empty: 'fallback' },
    readOnly: { type: 'boolean', default: false, empty: 'fallback' },
    ariaLabel: { type: 'string', default: '', empty: 'fallback' },
    valueText: { type: 'string', default: '', empty: 'fallback' },
  });
  const context = def.context.consume(SLIDER_VALUES_CONTEXT);
  /** The view can outlive its Root, and then shows nothing that can be edited. */
  const attached = def.state.define<boolean>('attached', { initialize: () => true });
  def.anatomy.subscribeParts(SLIDER_VALUES_FAMILY, 'root', (run, parts) => {
    run.set(attached, parts.length > 0);
  });

  const index = def.state.define<number>('index', { initialize: () => (thumb ? -1 : 0) });
  if (thumb) {
    const syncIndex = def.action('syncIndex', (run) => {
      const given = run.get(props.index);
      run.set(
        index,
        given.kind === 'present' ? given.value : run.anatomy.order.indexOfSelf(SLIDER_VALUES_FAMILY)
      );
    });
    // A Thumb without an index takes its place among the others, so it has to hear of them.
    def.observe(props.index, syncIndex);
    def.anatomy.subscribeParts(SLIDER_VALUES_FAMILY, 'thumb', syncIndex);
    def.lifecycle.onMounted(syncIndex);
  }

  const held = def.derive<number>('held', (read) =>
    list.at(read.get(context).values, read.get(index), 0)
  );
  const mapped = def.derive<boolean>('mapped', (read) => {
    const slot = read.get(index);
    return slot >= 0 && slot < list.length(read.get(context).values);
  });
  const placed = def.derive<number>('placed', (read) =>
    read.get(mapped) ? ratioOf(read.get(held), read.get(context).min, read.get(context).max) : 0
  );

  // The stretch from one value to another. Without indices it is all of the range.
  const first = def.derive<number>('first', (read) => {
    const start = read.get(props.startIndex);
    if (start.kind === 'present') return start.value;
    return list.length(read.get(context).values) > 1 ? 0 : -1;
  });
  const last = def.derive<number>('last', (read) => {
    const end = read.get(props.endIndex);
    return end.kind === 'present' ? end.value : list.length(read.get(context).values) - 1;
  });
  const stretched = def.derive<boolean>('stretched', (read) => {
    const count = list.length(read.get(context).values);
    const from = read.get(first);
    const to = read.get(last);
    const start = read.get(props.startIndex);
    const end = read.get(props.endIndex);
    return (
      count > 0 &&
      (start.kind === 'omitted' || (from >= 0 && from < count && from % 1 === 0)) &&
      (end.kind === 'omitted' || (to >= 0 && to < count && to % 1 === 0)) &&
      from <= to
    );
  });
  const from = def.derive<number>('from', (read) => {
    const root = read.get(context);
    if (!read.get(stretched)) return 0;
    return ratioOf(list.at(root.values, read.get(first), root.min), root.min, root.max);
  });
  const to = def.derive<number>('to', (read) => {
    const root = read.get(context);
    if (!read.get(stretched)) return 0;
    return ratioOf(list.at(root.values, read.get(last), root.min), root.min, root.max);
  });

  const locked = def.derive<boolean>(
    'locked',
    (read) => read.get(props.disabled) || read.get(props.readOnly)
  );
  const disabled = def.derive<boolean>(
    'disabled',
    (read) =>
      !read.get(attached) ||
      read.get(props.disabled) ||
      read.get(context).disabled ||
      (thumb && !(read.get(mapped) && read.get(context).editable)) ||
      (indicator && !read.get(stretched))
  );
  const readOnly = def.derive<boolean>(
    'readOnly',
    (read) => read.get(props.readOnly) || read.get(context).readOnly
  );
  const label = def.derive<string>('label', (read) => {
    const own = read.get(props.ariaLabel);
    return own === '' ? read.get(context).label : own;
  });
  const words = def.derive<string>('words', (read) => {
    if (role === 'value') return valuesText(read.get(context).values);
    const own = read.get(props.valueText);
    return own === '' ? text.fromNumber(read.get(held)) : own;
  });

  // The facts that a skin reads. They are States, because a Web host hands them to CSS by their
  // kind and range, and what comes from the Root is not known during setup.
  const value = def.state.define<number>('value', { initialize: () => 0 });
  const percentage = def.state.define<number>('percentage', {
    initialize: () => 0,
    constraints: { min: 0, max: 100 },
  });
  const startPercentage = def.state.define<number>('startPercentage', {
    initialize: () => 0,
    constraints: { min: 0, max: 100 },
  });
  const endPercentage = def.state.define<number>('endPercentage', {
    initialize: () => 0,
    constraints: { min: 0, max: 100 },
  });
  const extent = def.state.define<number>('extent', {
    initialize: () => 0,
    constraints: { min: 0, max: 100 },
  });
  const orientation = def.state.define<'horizontal' | 'vertical'>('orientation', {
    initialize: () => 'horizontal',
  });
  const direction = def.state.define<'ltr' | 'rtl'>('direction', { initialize: () => 'ltr' });
  const valueText = def.state.define<string>('valueText', { initialize: () => '' });
  const syncFacts = def.action('syncFacts', (run) => {
    const root = run.get(context);
    const start = run.get(from);
    const end = run.get(to);
    run.set(value, run.get(held));
    run.set(percentage, run.get(placed));
    run.set(startPercentage, start);
    run.set(endPercentage, end);
    run.set(extent, end > start ? end - start : 0);
    run.set(orientation, root.orientation);
    run.set(direction, root.direction);
    run.set(valueText, run.get(words));
  });
  def.observe([context, held, placed, from, to, words], syncFacts);
  def.lifecycle.onCreated(syncFacts);

  def.expose.state('value', value);
  def.expose.state('percentage', percentage);
  def.expose.state('startPercentage', startPercentage);
  def.expose.state('endPercentage', endPercentage);
  def.expose.state('extent', extent);
  def.expose.state('index', index);
  def.expose.state('disabled', disabled);
  def.expose.state('readOnly', readOnly);
  def.expose.state('orientation', orientation);
  def.expose.state('direction', direction);
  return {
    context,
    index,
    label,
    valueText,
    locked,
    facts: {
      value,
      percentage,
      startPercentage,
      endPercentage,
      extent,
      index,
      disabled,
      readOnly,
      orientation,
      direction,
    },
  };
}
