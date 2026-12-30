import {
  asAccessible,
  defineAsHook,
  definePrototype,
  type ActionContext,
  type AsHook,
  type AxisSample,
} from '@proto.ui/core/authoring';
import {
  TABS_AUTHORING_CONTEXT,
  TABS_FAMILY,
  TABS_HOLD_CONTEXT,
  type TabsDirection,
} from './shared';
import type { TabsListHookResult } from './types';

const within = (place: number, last: number): number =>
  place < 0 ? 0 : place > last ? last : place;

export const asTabsList: AsHook<TabsListHookResult> = defineAsHook<TabsListHookResult>({
  name: 'as-tabs-list',
  setup(def) {
    def.anatomy.claim(TABS_FAMILY, { role: 'list' });
    const props = def.props.define({
      orientation: { type: 'enum', options: ['horizontal', 'vertical'], default: 'horizontal' },
      loop: { type: 'boolean', default: false },
      draggable: { type: 'boolean', optional: true },
      direction: { type: 'enum', options: ['ltr', 'rtl'], default: 'ltr', empty: 'fallback' },
      a11yLabel: { type: 'string', default: '' },
    });
    const orientation = def.state.define<'horizontal' | 'vertical'>('orientation', {
      initialize: (read) => read.get(props.orientation),
    });
    const label = def.state.define<string>('a11yLabel', {
      initialize: (read) => read.get(props.a11yLabel),
    });
    const context = def.context.consumeOptional(TABS_AUTHORING_CONTEXT);
    const roving = def.view.focusRoving({
      navigation: 'arrow',
      orientation,
      loop: props.loop,
      entry: 'manual',
    });
    const sync = def.action('syncContext', (run) => {
      const consumed = run.get(context);
      const nextOrientation =
        consumed.kind === 'some' ? consumed.value.orientation : run.get(props.orientation);
      run.set(orientation, nextOrientation);
      run.set(label, run.get(props.a11yLabel));
    });
    def.observe([context, props.orientation, props.a11yLabel], sync);
    def.lifecycle.onCreated(sync);

    const focusFirst = def.action('focusFirst', () => roving.focusFirst());
    const focusLast = def.action('focusLast', () => roving.focusLast());
    const focusNext = def.action('focusNext', () => roving.focusNext());
    const focusPrev = def.action('focusPrev', () => roving.focusPrev());
    const focusSelected = def.action('focusSelected', () => roving.focusSelected());

    // P-BASE-TABS-LIST-DRAG: the mark goes to the trigger under a hand and follows the hand.
    const dragsByDefault = def.state.define<boolean>('dragsByDefault', { initialize: () => false });
    const direction = def.state.define<TabsDirection>('direction', {
      initialize: (read) => read.get(props.direction),
    });
    const hasMark = def.state.define<boolean>('hasMark', { initialize: () => false });
    const held = def.state.define<boolean>('held', { initialize: () => false });
    const dragging = def.state.define<boolean>('dragging', { initialize: () => false });
    const place = def.state.define<number>('place', { initialize: () => 0 });
    const over = def.state.define<string>('over', { initialize: () => '' });
    const epoch = def.state.define<number>('epoch', { initialize: () => 0 });
    const drags = def.derive('drags', (read) => {
      const asked = read.get(props.draggable);
      return (
        read.get(hasMark) && (asked.kind === 'present' ? asked.value : read.get(dragsByDefault))
      );
    });
    def.context.provide(TABS_HOLD_CONTEXT, (read) => ({
      draggable: read.get(drags),
      held: read.get(held),
      dragging: read.get(dragging),
      place: read.get(place),
      over: read.get(held) ? read.get(over) : '',
      direction: read.get(direction),
    }));
    const take = def.action<[string], void>('take', (run, value) => {
      if (!run.get(drags)) return;
      const index = run.anatomy.order.partsOf(TABS_FAMILY, 'trigger').indexOfState('value', value);
      if (index < 0) return;
      run.set(place, index);
      run.set(over, value);
      run.set(held, true);
    });
    const letGo = def.action('letGo', (run) => {
      if (!run.get(dragging)) run.set(held, false);
    });
    // What the hand began with is no longer there, so the mark goes back.
    const drop = (run: ActionContext) => {
      if (run.get(dragging)) run.set(epoch, run.get(epoch) + 1);
      run.set(dragging, false);
      run.set(held, false);
    };
    const onAxis = def.action<[AxisSample], void>('onAxis', (run, sample) => {
      if (sample.phase === 'cancel') {
        run.set(dragging, false);
        run.set(held, false);
        return;
      }
      const triggers = run.anatomy.order.partsOf(TABS_FAMILY, 'trigger');
      const last = triggers.length - 1;
      if (last < 1) return;
      if (sample.phase === 'start') run.set(dragging, true);
      if (!run.get(dragging)) return;
      const ratio = run.get(orientation) === 'vertical' ? sample.ratioY : sample.ratioX;
      run.set(held, true);
      run.set(place, within(ratio * last, last));
      const at = within(ratio * last, last) + 0.5;
      const target = triggers.at(at - (at % 1));
      run.set(over, target.get('value'));
      if (sample.phase !== 'end') return;
      run.set(dragging, false);
      const roots = run.anatomy.order.partsOf(TABS_FAMILY, 'root');
      if (roots.length > 0 && !target.get('disabled')) {
        roots.at(0).call('requestValue', target.get('value'));
      }
      run.set(held, false);
    });
    def.view.axis({
      mode: orientation,
      direction,
      activation: 'directional',
      contactBasis: 'cancel-on-extent-change',
      family: TABS_FAMILY,
      inputRole: 'list',
      geometryRole: 'list',
      travelRole: 'indicator',
      disabled: def.derive('axisDisabled', (read) => !read.get(drags)),
      reverse: false,
      epoch,
      onSample: onAxis,
    });
    def.anatomy.subscribeParts(TABS_FAMILY, 'indicator', (run, marks) =>
      run.set(hasMark, marks.length === 1)
    );
    def.anatomy.subscribeParts(TABS_FAMILY, 'trigger', (run) => drop(run));
    const setOut = def.action('setOut', (run) => {
      run.set(direction, run.get(props.direction));
      run.set(hasMark, run.anatomy.order.partsOf(TABS_FAMILY, 'indicator').length === 1);
    });
    def.observe(props.direction, setOut);
    def.lifecycle.onCreated(setOut);
    const leave = def.action('leave', (run) => drop(run));
    // The focus that a press brings changes the context too, but not what is selected.
    const selection = def.derive('selection', (read) => {
      const consumed = read.get(context);
      return consumed.kind === 'some' ? consumed.value.value : '';
    });
    def.observe(selection, leave);
    def.lifecycle.onUnmounted(leave);

    const accessible = asAccessible();
    accessible.role('tablist');
    accessible.state('orientation', orientation);
    accessible.name(label);
    def.expose.state('orientation', orientation);
    def.expose.state('a11yLabel', label);
    def.expose.action('take', take);
    def.expose.action('letGo', letGo);
    def.expose.action('focusFirst', focusFirst);
    def.expose.action('focusLast', focusLast);
    def.expose.action('focusNext', focusNext);
    def.expose.action('focusPrev', focusPrev);
    def.expose.action('focusSelected', focusSelected);
    return {
      orientation,
      direction,
      held,
      dragging,
      dragsByDefault,
      focusFirst,
      focusLast,
      focusNext,
      focusPrev,
      focusSelected,
    };
  },
});

const tabsList = definePrototype({
  name: 'base-tabs-list',
  setup() {
    asTabsList();
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default tabsList;
