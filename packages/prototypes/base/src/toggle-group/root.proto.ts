import {
  asAccessible,
  defineAsHook,
  definePrototype,
  list,
  type ActionContext,
  type AsHook,
  type AxisSample,
  type StateHandle,
} from '@proto.ui/core/authoring';
import {
  containsString,
  normalizeValues,
  TOGGLE_GROUP_CONTEXT,
  TOGGLE_GROUP_FAMILY,
  type ToggleGroupContext,
  type ToggleGroupDirection,
  type ToggleGroupOrientation,
} from './shared';
import type { ToggleGroupRootHookResult } from './types';

const ROOT_ORIENTATIONS = ['horizontal', 'vertical'] as const;

const within = (place: number, last: number): number =>
  place < 0 ? 0 : place > last ? last : place;
/** The item nearest to a place in the group. */
const nearest = (place: number, last: number): number =>
  within(place, last) + 0.5 - ((within(place, last) + 0.5) % 1);

function syncReconciledParts(
  run: ActionContext,
  count: StateHandle<number>,
  current: StateHandle<string>,
  currentExplicit: StateHandle<boolean>,
  selected: readonly string[]
) {
  const parts = run.anatomy.order.partsOf(TOGGLE_GROUP_FAMILY, 'item');
  const enabled = parts.where('disabled', false);
  run.set(count, parts.length);
  const activeId = run.get(current);
  const activeEnabled = activeId !== '' && enabled.indexOfId(activeId) >= 0;
  if (run.get(currentExplicit)) {
    if (activeEnabled) return;
    run.set(currentExplicit, false);
  }
  const selectedEnabled = enabled.whereIn('value', selected);
  const preferred =
    selectedEnabled.length > 0
      ? selectedEnabled.at(0).id()
      : enabled.length > 0
        ? enabled.at(0).id()
        : '';
  run.set(current, preferred);
}

export const asToggleGroupRoot: AsHook<ToggleGroupRootHookResult> =
  defineAsHook<ToggleGroupRootHookResult>({
    name: 'as-toggle-group-root',
    setup(def) {
      def.anatomy.claim(TOGGLE_GROUP_FAMILY, { role: 'root' });
      const props = def.props.define({
        value: { type: 'string-list', optional: true },
        defaultValue: { type: 'string-list', default: [], empty: 'fallback' },
        multiple: { type: 'boolean', default: false, empty: 'fallback' },
        disabled: { type: 'boolean', default: false, empty: 'fallback' },
        readOnly: { type: 'boolean', default: false, empty: 'fallback' },
        orientation: {
          type: 'enum',
          options: ROOT_ORIENTATIONS,
          default: 'horizontal',
          empty: 'fallback',
        },
        direction: { type: 'enum', options: ['ltr', 'rtl'], default: 'ltr', empty: 'fallback' },
        disallowEmptySelection: { type: 'boolean', optional: true },
        loop: { type: 'boolean', default: true, empty: 'fallback' },
        a11yLabel: { type: 'string', default: '', empty: 'fallback' },
      });

      const value = def.state.define<string[]>('value', {
        initialize: (read) => {
          const controlled = read.get(props.value);
          const multiple = read.get(props.multiple);
          return normalizeValues(
            controlled.kind === 'present' ? controlled.value : read.get(props.defaultValue),
            multiple
          );
        },
      });
      const disabled = def.state.define<boolean>('disabled', {
        initialize: (read) => read.get(props.disabled),
      });
      const orientation = def.state.define<ToggleGroupOrientation>('orientation', {
        initialize: (read) => read.get(props.orientation),
      });
      const direction = def.state.define<ToggleGroupDirection>('direction', {
        initialize: (read) => read.get(props.direction),
      });
      const keepsSelectionByDefault = def.state.define<boolean>('keepsSelectionByDefault', {
        initialize: () => false,
      });
      const hasIndicator = def.state.define<boolean>('hasIndicator', { initialize: () => false });
      const dragging = def.state.define<boolean>('dragging', { initialize: () => false });
      const dragPlace = def.state.define<number>('dragPlace', { initialize: () => 0 });
      /** The item under the finger when a drag began, and -1 for none. */
      const pressedAt = def.state.define<number>('pressedAt', { initialize: () => -1 });
      const axisEpoch = def.state.define<number>('axisEpoch', { initialize: () => 0 });
      const requested = def.state.define<boolean>('requested', { initialize: () => false });
      const label = def.state.define<string>('label', {
        initialize: (read) => read.get(props.a11yLabel),
      });
      const current = def.state.define<string>('current', { initialize: () => '' });
      const currentExplicit = def.state.define<boolean>('currentExplicit', {
        initialize: () => false,
      });
      const count = def.state.define<number>('count', { initialize: () => 0 });

      const roving = def.view.focusRoving({
        navigation: 'arrow',
        orientation,
        loop: props.loop,
        entry: 'first',
      });

      def.context.provide(TOGGLE_GROUP_CONTEXT, (read): ToggleGroupContext => {
        const currentId = read.get(current);
        return {
          value: list.copy(read.get(value)),
          disabled: read.get(disabled),
          readOnly: read.get(props.readOnly),
          orientation: read.get(orientation),
          direction: read.get(direction),
          dragging: read.get(dragging),
          dragPlace: read.get(dragPlace),
          current: currentId === '' ? { kind: 'none' } : { kind: 'some', value: currentId },
        };
      });

      // What the hand began with is no longer there, so the mark goes back.
      const dropDrag = (run: ActionContext) => {
        run.set(pressedAt, -1);
        if (!run.get(dragging)) return;
        run.set(dragging, false);
        run.set(axisEpoch, run.get(axisEpoch) + 1);
      };
      const reconcileSelection = def.action('reconcileSelection', (run) => {
        dropDrag(run);
        syncReconciledParts(run, count, current, currentExplicit, run.get(value));
      });

      const setCurrent = def.action<[string], void>('setCurrent', (run, requested) => {
        const enabled = run.anatomy.order
          .partsOf(TOGGLE_GROUP_FAMILY, 'item')
          .where('disabled', false);
        if (requested !== '' && enabled.indexOfId(requested) >= 0) {
          run.set(current, requested);
          run.set(currentExplicit, true);
          return;
        }
        if (requested !== '') run.set(currentExplicit, false);
        syncReconciledParts(run, count, current, currentExplicit, run.get(value));
      });

      const valueChange = def.expose.event<{ value: readonly string[] }>('valueChange');
      /** Asks for one item and says in `requested` whether the group has asked for a new value. */
      const toggle = (run: ActionContext, itemValue: string) => {
        run.set(requested, false);
        if (run.get(props.disabled) || run.get(props.readOnly)) return;
        if (itemValue === '') return;
        const matches = run.anatomy.order
          .partsOf(TOGGLE_GROUP_FAMILY, 'item')
          .where('value', itemValue);
        if (matches.length !== 1 || matches.at(0).get('disabled')) return;
        const previous = list.copy(run.get(value));
        const rule = run.get(props.disallowEmptySelection);
        const keeps = rule.kind === 'present' ? rule.value : run.get(keepsSelectionByDefault);
        run.set(current, matches.at(0).id());
        run.set(currentExplicit, true);
        if (keeps && !run.get(props.multiple) && containsString(previous, itemValue)) return;
        const next = containsString(previous, itemValue)
          ? list.without(previous, itemValue)
          : run.get(props.multiple)
            ? list.append(previous, itemValue)
            : [itemValue];
        if (run.get(props.value).kind === 'omitted') run.set(value, next);
        run.set(requested, true);
        run.emit(valueChange, { value: next });
      };
      const requestToggle = def.action<[string], boolean>('requestToggle', (run, itemValue) => {
        toggle(run, itemValue);
        return run.get(requested);
      });

      // P-BASE-TOGGLE-GROUP-DRAG: a hand on the selected item takes its mark along.
      const onAxis = def.action<[AxisSample], void>('onAxis', (run, sample) => {
        if (sample.phase === 'cancel') {
          run.set(pressedAt, -1);
          run.set(dragging, false);
          return;
        }
        const items = run.anatomy.order.partsOf(TOGGLE_GROUP_FAMILY, 'item');
        const last = items.length - 1;
        if (last < 1) return;
        const vertical = run.get(orientation) === 'vertical';
        const under = nearest((vertical ? sample.ratioY : sample.ratioX) * last, last);
        const selected = items.whereIn('value', run.get(value));
        const from =
          selected.length === 1 ? items.indexOfState('value', selected.at(0).get('value')) : -1;
        if (sample.phase === 'start') {
          run.set(pressedAt, under);
          if (under !== from || selected.at(0).get('disabled')) return;
          run.set(dragPlace, from);
          run.set(dragging, true);
        }
        const place = from + (vertical ? sample.totalY : sample.totalX) * last;
        const held = run.get(dragging);
        if (held) run.set(dragPlace, within(place, last));
        if (sample.phase !== 'end') return;
        // Without the mark in hand, only the item that was pressed can be chosen, as by a tap.
        const target = held ? nearest(place, last) : under === run.get(pressedAt) ? under : -1;
        run.set(pressedAt, -1);
        run.set(dragging, false);
        if (target < 0 || (held && target === from)) return;
        toggle(run, items.at(target).get('value'));
      });
      def.view.axis({
        mode: orientation,
        direction,
        activation: 'directional',
        contactBasis: 'cancel-on-extent-change',
        family: TOGGLE_GROUP_FAMILY,
        inputRole: 'root',
        geometryRole: 'root',
        travelRole: 'indicator',
        disabled: def.derive(
          'axisDisabled',
          (read) => read.get(disabled) || read.get(props.multiple) || !read.get(hasIndicator)
        ),
        readOnly: props.readOnly,
        reverse: false,
        epoch: axisEpoch,
        onSample: onAxis,
      });
      def.lifecycle.onCreated(
        def.action('seekIndicator', (run) =>
          run.set(
            hasIndicator,
            run.anatomy.order.partsOf(TOGGLE_GROUP_FAMILY, 'indicator').length === 1
          )
        )
      );
      def.anatomy.subscribeParts(TOGGLE_GROUP_FAMILY, 'indicator', (run, marks) =>
        run.set(hasIndicator, marks.length === 1)
      );
      const leave = def.action('leave', dropDrag);
      def.observe(value, leave);
      def.lifecycle.onUnmounted(leave);

      const syncValue = def.action('syncValue', (run) => {
        const controlled = run.get(props.value);
        const multiple = run.get(props.multiple);
        if (controlled.kind === 'present') {
          run.set(value, normalizeValues(controlled.value, multiple));
        } else {
          run.set(value, normalizeValues(run.get(value), multiple));
        }
        syncReconciledParts(run, count, current, currentExplicit, run.get(value));
      });

      const syncProps = def.action('syncProps', (run) => {
        run.set(disabled, run.get(props.disabled));
        run.set(orientation, run.get(props.orientation));
        run.set(direction, run.get(props.direction));
        run.set(label, run.get(props.a11yLabel));
      });

      const getValue = def.action('getValue', (run) => list.copy(run.get(value)));
      const focusFirst = def.action('focusFirst', () => roving.focusFirst());
      const focusLast = def.action('focusLast', () => roving.focusLast());

      def.observe([props.value, props.multiple], syncValue);
      def.observe([props.disabled, props.orientation, props.direction, props.a11yLabel], syncProps);
      def.anatomy.subscribeParts(TOGGLE_GROUP_FAMILY, 'item', reconcileSelection);
      def.lifecycle.onCreated(reconcileSelection);
      def.lifecycle.onCreated(syncValue);

      const accessible = asAccessible();
      accessible.role('group');
      accessible.name(label);
      accessible.state('disabled', disabled);
      accessible.state('orientation', orientation);

      def.expose.state('value', value);
      def.expose.state('disabled', disabled);
      def.expose.state('count', count);
      def.expose.action('getValue', getValue);
      def.expose.action('requestToggle', requestToggle);
      def.expose.action('setCurrent', setCurrent);
      def.expose.action('reconcileSelection', reconcileSelection);
      def.expose.action('focusFirst', focusFirst);
      def.expose.action('focusLast', focusLast);

      return {
        value,
        disabled,
        orientation,
        direction,
        dragging,
        keepsSelectionByDefault,
        count,
        setCurrent,
        requestToggle,
      };
    },
  });

const toggleGroupRoot = definePrototype({
  name: 'base-toggle-group-root',
  setup() {
    asToggleGroupRoot();
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default toggleGroupRoot;
