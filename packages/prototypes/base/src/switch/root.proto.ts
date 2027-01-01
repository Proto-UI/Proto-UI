import {
  asAccessible,
  asControlLabel,
  asFocusable,
  asTrigger,
  defineAsHook,
  definePrototype,
  type ActionContext,
  type ActionHandle,
  type AsHook,
  type AxisSample,
  type Definition,
  type DerivedHandle,
} from '@proto.ui/core/authoring';
import type { CheckedFieldFacts } from '../field/choice-report';
import { SWITCH_CONTEXT, SWITCH_FAMILY } from './shared';
import type { SwitchRootHookResult } from './types';

/** What a Field adds: one policy for the control and the Field around it. */
type SwitchPolicy = Record<'disabled' | 'readOnly', DerivedHandle<boolean>>;

/** The caller names the label that `activate` answers to. */
export function setupSwitchRoot(
  def: Definition,
  policy?: SwitchPolicy
): SwitchRootHookResult & CheckedFieldFacts & { resetValue: ActionHandle<[], boolean> } {
  const inField = typeof policy !== 'undefined';
  def.anatomy.claim(SWITCH_FAMILY, { role: 'root' });
  asTrigger();
  const props = def.props.define({
    checked: { type: 'boolean', optional: true },
    defaultChecked: { type: 'boolean', default: false },
    draggable: { type: 'boolean', default: true },
    direction: { type: 'enum', options: ['ltr', 'rtl'], default: 'ltr' },
  });
  const isDisabled = inField
    ? policy.disabled
    : def.props.define({ disabled: { type: 'boolean', default: false } }).disabled;
  /** Only a Field can lock a Switch that is not disabled. */
  const isLocked = inField ? policy.readOnly : def.derive<boolean>('unlocked', () => false);
  const checked = def.state.define<boolean>('checked', {
    initialize: (read) => {
      const value = read.get(props.checked);
      return value.kind === 'present' ? value.value : read.get(props.defaultChecked);
    },
  });
  const disabled = def.state.define<boolean>('disabled', {
    initialize: (read) => read.get(isDisabled),
  });
  const draggable = def.state.define<boolean>('draggable', {
    initialize: (read) => read.get(props.draggable),
  });
  const direction = def.state.define<'ltr' | 'rtl'>('direction', {
    initialize: (read) => read.get(props.direction),
  });
  const hovered = def.state.define<boolean>('hovered', { initialize: () => false });
  const pressed = def.state.define<boolean>('pressed', { initialize: () => false });
  const dragging = def.state.define<boolean>('dragging', { initialize: () => false });
  const percentage = def.state.define<number>('percentage', {
    initialize: (read) => (read.get(checked) ? 100 : 0),
    constraints: { min: 0, max: 100 },
  });
  const dragStart = def.state.define<number>('dragStart', {
    initialize: (read) => (read.get(checked) ? 1 : 0),
  });
  const controlled = def.state.define<boolean>('controlled', {
    initialize: (read) => read.get(props.checked).kind === 'present',
  });
  const initialChecked = def.state.define<boolean>('initialChecked', {
    initialize: (read) => read.get(checked),
  });
  const live = def.state.define<boolean>('live', { initialize: () => false });
  const proposals = def.state.define<number>('proposals', { initialize: () => 0 });
  const proposedFrom = def.state.define<boolean>('proposedFrom', { initialize: () => false });
  const axisEpoch = def.state.define<number>('axisEpoch', { initialize: () => 0 });
  const focus = asFocusable();
  focus.configure({ disabled });
  const checkedChange = def.expose.event<{ checked: boolean }>('checkedChange');
  def.context.provide(SWITCH_CONTEXT, (read) => ({
    checked: read.get(checked),
    disabled: read.get(disabled),
    percentage: read.get(percentage),
    pressed: read.get(pressed),
    dragging: read.get(dragging),
    draggable: read.get(draggable),
    direction: read.get(direction),
  }));

  const stopDrag = (run: ActionContext) => {
    if (!run.get(dragging)) return;
    run.set(dragging, false);
    run.set(pressed, false);
    run.set(axisEpoch, run.get(axisEpoch) + 1);
  };
  const settle = (run: ActionContext) => run.set(percentage, run.get(checked) ? 100 : 0);
  const request = (run: ActionContext, next: boolean) => {
    const before = run.get(checked);
    if (run.get(props.checked).kind === 'omitted') run.set(checked, next);
    // A controlled Switch goes back before it asks.
    settle(run);
    run.emit(checkedChange, { checked: next });
    if (inField) {
      if (run.get(proposals) === 0) run.set(proposedFrom, before);
      run.set(proposals, run.get(proposals) + 1);
    }
  };
  const syncProps = def.action('syncProps', (run) => {
    const nextCheckedProp = run.get(props.checked);
    const nextControlled = nextCheckedProp.kind === 'present';
    const prevChecked = run.get(checked);
    const nextChecked = nextCheckedProp.kind === 'present' ? nextCheckedProp.value : prevChecked;
    const nextDisabled = run.get(isDisabled);
    const nextDraggable = run.get(props.draggable);
    const nextDirection = run.get(props.direction);
    const checkedChanged = nextControlled !== run.get(controlled) || nextChecked !== prevChecked;
    const policyChanged =
      checkedChanged ||
      nextDisabled !== run.get(disabled) ||
      nextDraggable !== run.get(draggable) ||
      nextDirection !== run.get(direction);

    run.set(controlled, nextControlled);
    if (nextControlled) run.set(checked, nextChecked);
    run.set(disabled, nextDisabled);
    run.set(draggable, nextDraggable);
    run.set(direction, nextDirection);

    if (nextDisabled) {
      run.set(hovered, false);
      run.set(pressed, false);
    }
    if (policyChanged) {
      stopDrag(run);
      run.set(percentage, nextChecked ? 100 : 0);
    } else if (!run.get(dragging)) {
      run.set(percentage, nextChecked ? 100 : 0);
    }
  });
  const clearTransient = def.action('clearTransient', (run) => {
    run.set(live, false);
    run.set(hovered, false);
    run.set(pressed, false);
    stopDrag(run);
    settle(run);
  });
  const activate = def.action('activate', (run) => {
    run.set(pressed, false);
    if (run.get(disabled) || run.get(isLocked)) return;
    stopDrag(run);
    request(run, !run.get(checked));
  });
  const resetChecked = def.action('resetChecked', (run) => {
    if (run.get(props.checked).kind === 'present') return false;
    stopDrag(run);
    run.set(checked, run.get(props.defaultChecked));
    settle(run);
    return true;
  });
  /** A Field goes back to the value that it compares with. A controlled owner is asked. */
  const resetValue = def.action<[], boolean>('resetValue', (run) => {
    if (!run.get(live)) return false;
    run.set(proposals, 0);
    run.set(pressed, false);
    stopDrag(run);
    const controlled = run.get(props.checked).kind === 'present';
    if (!controlled) run.set(checked, run.get(initialChecked));
    settle(run);
    if (controlled) run.emit(checkedChange, { checked: run.get(initialChecked) });
    return true;
  });
  const onAxis = def.action<[AxisSample], void>('onAxis', (run, sample) => {
    if (sample.phase === 'cancel') {
      run.set(hovered, false);
      run.set(dragging, false);
      run.set(pressed, false);
      run.set(percentage, run.get(checked) ? 100 : 0);
      return;
    }
    if (sample.phase === 'start') {
      if (run.get(disabled) || run.get(isLocked) || !run.get(draggable)) return;
      const start = run.get(checked) ? 1 : 0;
      run.set(dragStart, start);
      run.set(dragging, true);
      run.set(pressed, true);
      const rawStart = start + sample.totalX;
      const startProgress = rawStart < 0 ? 0 : rawStart > 1 ? 1 : rawStart;
      run.set(percentage, startProgress * 100);
      return;
    }
    if (!run.get(dragging)) return;
    if (run.get(disabled) || !run.get(draggable)) {
      stopDrag(run);
      settle(run);
      return;
    }
    const rawProgress = run.get(dragStart) + sample.totalX;
    const progress = rawProgress < 0 ? 0 : rawProgress > 1 ? 1 : rawProgress;
    if (sample.phase === 'end') {
      run.set(dragging, false);
      run.set(pressed, false);
      const next = progress >= 0.5;
      if (next === run.get(checked)) settle(run);
      else request(run, next);
      return;
    }
    run.set(percentage, progress * 100);
  });

  def.observe([props.checked, isDisabled, props.draggable, props.direction], syncProps);
  if (inField)
    def.observe(
      [policy.disabled, policy.readOnly],
      def.action('syncSwitchPolicy', (run) => {
        run.set(proposals, 0);
        stopDrag(run);
        settle(run);
      })
    );
  def.lifecycle.onCreated(syncProps);
  def.lifecycle.onMounted(
    def.action('becomeLive', (run) => {
      run.set(live, true);
      run.set(proposals, 0);
    })
  );
  def.lifecycle.onUnmounted(clearTransient);

  const accessible = asAccessible();
  accessible.role('switch');
  accessible.nameFromContent();
  accessible.state('checked', checked);
  accessible.state('disabled', disabled);
  accessible.action('activate', activate);

  def.event.onGlobal(
    'key.down',
    def.action('onKeyDown', () => {}),
    {
      preventDefault: (read, event) =>
        !read.get(disabled) && read.get(focus.focused) && event.key === ' ',
    }
  );
  def.event.on('press.commit', activate);
  def.event.on(
    'pointer.enter',
    def.action('pointerEnter', (run) => {
      if (!run.get(disabled)) run.set(hovered, true);
    })
  );
  def.event.on(
    'pointer.leave',
    def.action('pointerLeave', (run) => {
      run.set(hovered, false);
      if (!run.get(dragging)) run.set(pressed, false);
    })
  );
  const cancelTransientPointer = def.action('cancelTransientPointer', (run) => {
    if (run.get(dragging)) return;
    run.set(hovered, false);
    run.set(pressed, false);
  });
  def.event.on('pointer.cancel', cancelTransientPointer);
  def.event.on('press.cancel', cancelTransientPointer);
  def.event.on(
    'pointer.down',
    def.action('pointerDown', (run) => {
      if (!run.get(disabled) && !run.get(isLocked)) run.set(pressed, true);
    })
  );
  def.event.on(
    'pointer.up',
    def.action('pointerUp', (run) => {
      if (!run.get(dragging)) run.set(pressed, false);
    })
  );
  def.view.axis({
    mode: 'horizontal',
    direction,
    activation: 'directional',
    contactBasis: 'cancel-on-extent-change',
    family: SWITCH_FAMILY,
    inputRole: 'root',
    geometryRole: 'root',
    travelRole: 'thumb',
    disabled: def.derive(
      'axisDisabled',
      (read) => read.get(disabled) || !read.get(draggable) || read.get(isLocked)
    ),
    reverse: false,
    epoch: axisEpoch,
    onSample: onAxis,
  });

  def.expose.state('checked', checked);
  def.expose.state('disabled', disabled);
  def.expose.state('hovered', hovered);
  def.expose.state('focused', focus.focused);
  def.expose.state('focusVisible', focus.focusVisible);
  def.expose.state('pressed', pressed);
  def.expose.state('percentage', percentage);
  def.expose.state('dragging', dragging);
  def.expose.action('reset', resetChecked);
  def.expose.method('focusSelf', focus.focusSelf);
  return {
    checked,
    disabled,
    hovered,
    focused: focus.focused,
    focusVisible: focus.focusVisible,
    pressed,
    percentage,
    dragging,
    focusSelf: focus.focusSelf,
    checkedChange,
    resetChecked,
    resetValue,
    initialChecked,
    proposals,
    proposedFrom,
    activate,
    draggable,
    direction,
  };
}

export const asSwitchRoot: AsHook<SwitchRootHookResult> = defineAsHook<SwitchRootHookResult>({
  name: 'as-switch-root',
  setup(def) {
    const root = setupSwitchRoot(def);
    asControlLabel().target(root.activate);
    return root;
  },
});

const switchRoot = definePrototype({
  name: 'base-switch-root',
  setup() {
    asSwitchRoot();
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default switchRoot;
