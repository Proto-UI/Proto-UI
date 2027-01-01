import {
  asAccessible,
  asFocusable,
  defineAsHook,
  definePrototype,
  list,
  type ActionContext,
  type AsHook,
  type AxisSample,
  type KeyFacts,
} from '@proto.ui/core/authoring';
import { RESIZABLE_CONTEXT, RESIZABLE_FAMILY } from './authoring';
import { edgeMax, edgeMin } from './layout';
import { projectChildren } from './part';
import type { ResizableHandleHookResult } from './types';
export type { ResizableHandleProps } from './types';

/** An arrow key of the other direction is not for the Handle. */
function movesEdge(key: string, across: string): boolean {
  return across === 'vertical'
    ? key === 'ArrowLeft' || key === 'ArrowRight'
    : key === 'ArrowUp' || key === 'ArrowDown';
}

export const asResizableHandle: AsHook<ResizableHandleHookResult> =
  defineAsHook<ResizableHandleHookResult>({
    name: 'as-resizable-handle',
    setup(def) {
      def.anatomy.claim(RESIZABLE_FAMILY, { role: 'handle' });
      const props = def.props.define({
        index: { type: 'number', default: 0, empty: 'fallback' },
      });
      const context = def.context.consume(RESIZABLE_CONTEXT);
      const least = def.derive<number>('least', (read) => {
        const root = read.get(context);
        const limits = { min: root.min, max: root.max, stop: root.stop };
        return edgeMin(root.sizes, limits, read.get(props.index));
      });
      const most = def.derive<number>('most', (read) => {
        const root = read.get(context);
        const limits = { min: root.min, max: root.max, stop: root.stop };
        return edgeMax(root.sizes, limits, read.get(props.index));
      });
      const disabled = def.derive<boolean>('disabled', (read) => {
        const root = read.get(context);
        return root.disabled || !root.valid || read.get(least) < 0;
      });
      const focus = asFocusable();
      focus.configure({ disabled });

      // The facts that a skin and the host read. What comes from the Root is not known in setup.
      const value = def.state.define<number>('value', {
        initialize: () => 50,
        constraints: { min: 0, max: 100 },
      });
      const min = def.state.define<number>('min', {
        initialize: () => 0,
        constraints: { min: 0, max: 100 },
      });
      const max = def.state.define<number>('max', {
        initialize: () => 100,
        constraints: { min: 0, max: 100 },
      });
      const orientation = def.state.define<'horizontal' | 'vertical'>('orientation', {
        initialize: () => 'vertical',
      });
      /** Answers no key. */
      const still = def.state.define<boolean>('still', { initialize: () => true });
      const collapsible = def.state.define<boolean>('panelCollapsible', {
        initialize: () => false,
      });
      const syncFacts = def.action('syncFacts', (run) => {
        const root = run.get(context);
        const index = run.get(props.index);
        const known = run.get(least) >= 0;
        run.set(value, list.at(root.sizes, index, 0));
        run.set(min, known ? run.get(least) : 0);
        run.set(max, known ? run.get(most) : 100);
        run.set(orientation, root.orientation === 'horizontal' ? 'vertical' : 'horizontal');
        run.set(still, run.get(disabled) || root.readOnly);
        run.set(collapsible, list.at(root.stop, index, -1) >= 0);
      });
      def.observe([context, props.index], syncFacts);
      def.lifecycle.onCreated(syncFacts);

      const dragging = def.state.define<boolean>('dragging', { initialize: () => false });
      /** The size of the Panel before the Handle when the pointer took it. */
      const from = def.state.define<number>('heldFrom', { initialize: () => 0 });
      const cancel = (run: ActionContext) => {
        if (!run.get(dragging)) return;
        run.set(dragging, false);
        const roots = run.anatomy.order.partsOf(RESIZABLE_FAMILY, 'root');
        if (roots.length === 1) roots.at(0).call('cancelResize');
      };
      const drag = (run: ActionContext, sample: AxisSample) => {
        if (sample.phase === 'start') {
          run.set(from, list.at(run.get(context).sizes, run.get(props.index), 0));
          run.set(dragging, true);
          return;
        }
        if (sample.phase === 'cancel') {
          cancel(run);
          return;
        }
        if (!run.get(dragging)) return;
        const last = sample.phase === 'end';
        if (last) run.set(dragging, false);
        const travel = run.get(orientation) === 'vertical' ? sample.totalX : sample.totalY;
        const roots = run.anatomy.order.partsOf(RESIZABLE_FAMILY, 'root');
        if (roots.length === 1)
          roots
            .at(0)
            .call('requestResize', run.get(props.index), run.get(from) + travel * 100, last);
      };
      def.view.axis({
        mode: def.derive<'horizontal' | 'vertical'>(
          'axis',
          (read) => read.get(context).orientation
        ),
        direction: def.derive<'ltr' | 'rtl'>('way', (read) => read.get(context).direction),
        disabled,
        readOnly: def.derive<boolean>('readOnly', (read) => read.get(context).readOnly),
        contactBasis: 'cancel-on-extent-change',
        epoch: def.derive<number>('epoch', (read) => read.get(context).epoch),
        family: RESIZABLE_FAMILY,
        inputRole: 'handle',
        geometryRole: 'root',
        deltaBasisRole: 'panel',
        onSample: def.action<[AxisSample], void>('onAxis', drag),
      });
      def.observe(
        props.index,
        def.action('leaveEdge', (run) => {
          cancel(run);
        })
      );
      // The Root hears by itself that the Handle is gone.
      def.lifecycle.onUnmounted(
        def.action('releaseHandle', (run) => {
          run.set(dragging, false);
        })
      );

      def.event.onGlobal(
        'key.down',
        def.action<[KeyFacts], void>('onKeyDown', (run, event) => {
          if (!run.get(focus.focused) || run.get(still)) return;
          if (event.altKey || event.ctrlKey || event.metaKey) return;
          const root = run.get(context);
          const index = run.get(props.index);
          const size = list.at(root.sizes, index, 0);
          const stop = list.at(root.stop, index, -1);
          const step = root.step * (event.shiftKey ? 10 : 1);
          const forward =
            event.key === 'ArrowDown' ||
            event.key === (root.direction === 'rtl' ? 'ArrowLeft' : 'ArrowRight');
          const arrow = movesEdge(event.key, run.get(orientation));
          const toggle = event.key === 'Enter' && stop >= 0;
          if (!arrow && !toggle && event.key !== 'Home' && event.key !== 'End') return;
          const next = arrow
            ? size + (forward ? step : -step)
            : toggle
              ? size === stop
                ? list.at(root.min, index, 0)
                : stop
              : event.key === 'Home'
                ? run.get(least)
                : run.get(most);
          const roots = run.anatomy.order.partsOf(RESIZABLE_FAMILY, 'root');
          if (roots.length === 1) roots.at(0).call('requestResize', index, next, true);
        }),
        {
          preventDefault: (read, event) =>
            read.get(focus.focused) &&
            !read.get(still) &&
            !event.altKey &&
            !event.ctrlKey &&
            !event.metaKey &&
            (event.key === 'Home' ||
              event.key === 'End' ||
              (event.key === 'Enter' && read.get(collapsible)) ||
              movesEdge(event.key, read.get(orientation))),
        }
      );

      const accessible = asAccessible();
      accessible.role('separator');
      accessible.name('Resize panels');
      accessible.state('valueNow', value);
      accessible.state('valueMin', min);
      accessible.state('valueMax', max);
      accessible.state('orientation', orientation);
      accessible.state('disabled', disabled);
      def.expose.state('value', value);
      def.expose.state('focusVisible', focus.focusVisible);
      def.expose.state('disabled', disabled);
      return { value, min, max, orientation, disabled, dragging, focusVisible: focus.focusVisible };
    },
    projectHandle: (captured) => projectChildren(captured),
  });

const resizableHandle = definePrototype({
  name: 'base-resizable-handle',
  setup() {
    asResizableHandle();
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default resizableHandle;
