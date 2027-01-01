import {
  asAccessible,
  asFocusable,
  defineAsHook,
  definePrototype,
  list,
  tw,
  type ActionContext,
  type AsHook,
  type AxisSample,
  type Definition,
  type DerivedHandle,
  type Focusable,
  type KeyFacts,
} from '@proto.ui/core/authoring';
import { clamp } from '../progress/range';
import { DRAWER_CONTENT_CONTEXT, DRAWER_FAMILY, type DrawerContentContextValue } from './authoring';
import type { DrawerSide } from './types';

export type DrawerHandle = {
  side: DerivedHandle<DrawerSide>;
  disabled: DerivedHandle<boolean>;
  focused: Focusable['focused'];
  focusVisible: Focusable['focusVisible'];
};

/** 1 for the arrow away from the edge, -1 for the one towards it, 0 for any other key. */
function arrowWay(key: string, side: DrawerSide): number {
  if (side === 'bottom') return key === 'ArrowUp' ? 1 : key === 'ArrowDown' ? -1 : 0;
  if (side === 'top') return key === 'ArrowDown' ? 1 : key === 'ArrowUp' ? -1 : 0;
  if (side === 'left') return key === 'ArrowRight' ? 1 : key === 'ArrowLeft' ? -1 : 0;
  return key === 'ArrowLeft' ? 1 : key === 'ArrowRight' ? -1 : 0;
}

function indexOfPoint(points: readonly number[], point: number, index: number): number {
  if (index === points.length || list.at(points, index, 0) >= point) return index;
  return indexOfPoint(points, point, index + 1);
}

export const asDrawerHandle: AsHook<DrawerHandle> = defineAsHook<DrawerHandle>({
  name: 'as-drawer-handle',
  setup(def) {
    def.anatomy.claim(DRAWER_FAMILY, { role: 'handle' });
    const props = def.props.define({
      disabled: { type: 'boolean', default: false, empty: 'fallback' },
      a11yLabel: { type: 'string', default: 'Resize drawer', empty: 'fallback' },
    });
    const content = def.context.consumeOptional(DRAWER_CONTENT_CONTEXT);
    const side = def.derive<DrawerSide>('side', (read) => {
      const panel = read.get(content);
      return panel.kind === 'some' ? panel.value.side : 'bottom';
    });
    const upright = def.derive<boolean>(
      'upright',
      (read) => read.get(side) === 'top' || read.get(side) === 'bottom'
    );
    /** It moves the panel between its points, also by keyboard. Otherwise a drag only closes it. */
    const resizes = def.derive<boolean>('resizes', (read) => {
      const panel = read.get(content);
      return panel.kind === 'some' && !panel.value.intrinsic;
    });
    const disabled = def.derive<boolean>('disabled', (read) => {
      const panel = read.get(content);
      return read.get(props.disabled) || panel.kind === 'none' || !panel.value.movable;
    });
    const focus = asFocusable();
    focus.configure({
      disabled: def.derive<boolean>(
        'focusDisabled',
        (read) => read.get(disabled) || !read.get(resizes)
      ),
    });

    const tell = (run: ActionContext, phase: string, way: number, speed: number, at: number) => {
      const contents = run.anatomy.order.partsOf(DRAWER_FAMILY, 'content');
      if (contents.length > 0) contents.at(0).call('drag', phase, way, speed, at);
    };
    const onAxis = def.action<[AxisSample], void>('onAxis', (run, sample) => {
      if (sample.phase === 'start' && run.get(resizes)) run.focusSelf({ reason: 'pointer' });
      if (run.get(upright))
        tell(run, sample.phase, sample.totalY, sample.velocityY, sample.layoutProgress);
      else tell(run, sample.phase, sample.totalX, sample.velocityX, sample.layoutProgress);
    });
    def.view.axis({
      family: DRAWER_FAMILY,
      inputRole: 'handle',
      geometryRole: 'content',
      mode: def.derive<'horizontal' | 'vertical'>('axis', (read) =>
        read.get(upright) ? 'vertical' : 'horizontal'
      ),
      // Forward is away from the edge.
      reverse: def.derive<boolean>(
        'reversed',
        (read) => read.get(side) === 'bottom' || read.get(side) === 'right'
      ),
      contactBasis: def.derive<'preserve-start' | 'cancel-on-extent-change'>('basis', (read) =>
        read.get(resizes) ? 'preserve-start' : 'cancel-on-extent-change'
      ),
      disabled,
      epoch: def.derive<number>('epoch', (read) => {
        const panel = read.get(content);
        return panel.kind === 'some' ? panel.value.epoch : 0;
      }),
      onSample: onAxis,
    });

    // The host asks both before it hears the action.
    const hears = def.state.define<boolean>('hearsKeys', { initialize: () => false });
    const keySide = def.state.define<DrawerSide>('keySide', { initialize: () => 'bottom' });
    const syncKeys = def.action('syncKeys', (run) => {
      run.set(hears, run.get(resizes) && !run.get(disabled));
      run.set(keySide, run.get(side));
    });
    def.observe([resizes, disabled, side], syncKeys);
    def.lifecycle.onCreated(syncKeys);
    const onKeyDown = def.action<[KeyFacts], void>('onKeyDown', (run, event) => {
      if (!run.get(hears) || !run.get(focus.focused)) return;
      if (event.altKey || event.ctrlKey || event.metaKey) return;
      const panel = run.get(content);
      if (panel.kind === 'none') return;
      const points = panel.value.points;
      const way = arrowWay(event.key, panel.value.side);
      const last = points.length - 1;
      const index = indexOfPoint(points, panel.value.snapPoint, 0);
      if (way < 0 && index === 0 && panel.value.dismissible) {
        const roots = run.anatomy.order.partsOf(DRAWER_FAMILY, 'root');
        if (roots.length > 0) roots.at(0).call('request', false, 'handle.dismiss', 'keyboard');
        return;
      }
      if (way === 0 && event.key !== 'Home' && event.key !== 'End') return;
      const target = event.key === 'Home' ? 0 : event.key === 'End' ? last : index + way;
      const contents = run.anatomy.order.partsOf(DRAWER_FAMILY, 'content');
      if (contents.length > 0)
        contents.at(0).call('snapTo', list.at(points, clamp(target, 0, last), 1), 'keyboard');
    });
    def.event.onGlobal('key.down', onKeyDown, {
      preventDefault: (read, event) =>
        read.get(focus.focused) &&
        read.get(hears) &&
        !event.altKey &&
        !event.ctrlKey &&
        !event.metaKey &&
        (event.key === 'Home' ||
          event.key === 'End' ||
          arrowWay(event.key, read.get(keySide)) !== 0),
    });

    const accessible = asAccessible();
    const percent = (name: string, share: (panel: DrawerContentContextValue) => number) =>
      def.derive<number>(name, (read) => {
        const panel = read.get(content);
        return panel.kind === 'some' ? share(panel.value) * 100 : 0;
      });
    accessible.role(
      def.derive<'separator' | 'presentation'>('handleRole', (read) =>
        read.get(resizes) ? 'separator' : 'presentation'
      )
    );
    accessible.tree({ hidden: def.derive<boolean>('decorative', (read) => !read.get(resizes)) });
    accessible.name(props.a11yLabel);
    accessible.state(
      'valueNow',
      percent('valueNow', (panel) => panel.snapPoint),
      { when: resizes }
    );
    accessible.state(
      'valueMin',
      percent('valueMin', (panel) => (panel.dismissible ? 0 : list.at(panel.points, 0, 1))),
      { when: resizes }
    );
    accessible.state(
      'valueMax',
      percent('valueMax', (panel) => list.at(panel.points, panel.points.length - 1, 1)),
      { when: resizes }
    );
    accessible.state(
      'orientation',
      def.derive<'horizontal' | 'vertical'>('orientation', (read) =>
        read.get(upright) ? 'horizontal' : 'vertical'
      ),
      { when: resizes }
    );
    accessible.state('disabled', disabled);
    accessible.relation('controls', {
      target: { kind: 'part', family: DRAWER_FAMILY, role: 'content', key: 'content' },
    });

    def.expose.state('disabled', disabled);
    def.expose.state('focused', focus.focused);
    def.expose.state('focusVisible', focus.focusVisible);
    def.expose.method('focusSelf', focus.focusSelf);
    return { side, disabled, focused: focus.focused, focusVisible: focus.focusVisible };
  },
});

/** A grip on the edge that the panel can be dragged by. `bottom` leaves out that one edge. */
export function setupDrawerHandlePaint(
  def: Definition,
  handle: DrawerHandle,
  edges: { bottom: boolean }
): void {
  def.rule({ when: () => true, style: tw('select-none rounded-full') });
  def.rule({ when: (read) => read.get(handle.focusVisible), style: tw('ring-2') });
  if (edges.bottom)
    def.rule({
      when: (read) => read.get(handle.side) === 'bottom',
      style: tw('absolute z-10 top-1 left-1/2 -translate-x-1/2 h-2 w-12 cursor-ns-resize'),
    });
  def.rule({
    when: (read) => read.get(handle.side) === 'top',
    style: tw('absolute z-10 bottom-1 left-1/2 -translate-x-1/2 h-2 w-12 cursor-ns-resize'),
  });
  def.rule({
    when: (read) => read.get(handle.side) === 'left',
    style: tw('absolute z-10 right-1 top-1/2 -translate-y-1/2 h-12 w-2 cursor-ew-resize'),
  });
  def.rule({
    when: (read) => read.get(handle.side) === 'right',
    style: tw('absolute z-10 left-1 top-1/2 -translate-y-1/2 h-12 w-2 cursor-ew-resize'),
  });
}

const drawerHandle = definePrototype({
  name: 'base-drawer-handle',
  setup(def) {
    setupDrawerHandlePaint(def, asDrawerHandle(), { bottom: true });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default drawerHandle;
