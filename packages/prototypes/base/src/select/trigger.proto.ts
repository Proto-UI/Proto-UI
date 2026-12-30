import {
  asAccessible,
  asControlLabel,
  asFocusable,
  asTrigger,
  defineAsHook,
  definePrototype,
  type ActionContext,
  type AsHook,
  type Definition,
  type KeyFacts,
  type PressCommitFacts,
  type PropHandle,
  type StateHandle,
} from '@proto.ui/core/authoring';
import { createSelectContentId, requestSelectOpen, SELECT_CONTEXT, SELECT_FAMILY } from './shared';

type SelectTriggerHookResult = {
  disabled: StateHandle<boolean>;
  hovered: StateHandle<boolean>;
  focused: StateHandle<boolean>;
  focusVisible: StateHandle<boolean>;
  pressed: StateHandle<boolean>;
  covered: StateHandle<boolean>;
  placeholder: StateHandle<boolean>;
  expanded: StateHandle<boolean>;
  fieldReportTick: StateHandle<number>;
  fieldChangeRequests: StateHandle<number>;
  fieldReportReason: StateHandle<string>;
  fieldReportValue: StateHandle<string>;
  fieldReportFocused: StateHandle<boolean>;
  fieldValue: StateHandle<string>;
  fieldDisabled: StateHandle<boolean>;
  fieldReadOnly: StateHandle<boolean>;
  localDisabled: PropHandle<boolean>;
  controlDisabled: StateHandle<boolean>;
  controlReadOnly: StateHandle<boolean>;
};

function queueFieldReport(
  run: ActionContext,
  reason: string,
  value: string,
  focused: boolean,
  reportTick: StateHandle<number>,
  reportReason: StateHandle<string>,
  reportValue: StateHandle<string>,
  reportFocused: StateHandle<boolean>
): void {
  run.set(reportReason, reason);
  run.set(reportValue, value);
  run.set(reportFocused, focused);
  run.set(reportTick, run.get(reportTick) + 1);
}

function setupSelectTrigger(def: Definition, withStandaloneLabelTarget: boolean) {
  def.anatomy.claim(SELECT_FAMILY, { role: 'trigger' });
  asTrigger();

  const props = def.props.define({
    accessibleLabel: { type: 'string', default: '', empty: 'fallback' },
    disabled: { type: 'boolean', default: false, empty: 'fallback' },
  });

  const context = def.context.consumeOptional(SELECT_CONTEXT);

  const disabled = def.state.define<boolean>('disabled', { initialize: () => false });
  const fieldDisabled = def.state.define<boolean>('selectFieldDisabled', {
    initialize: () => false,
  });
  const fieldReadOnly = def.state.define<boolean>('selectFieldReadOnly', {
    initialize: () => false,
  });
  const controlDisabled = def.state.define<boolean>('controlDisabled', { initialize: () => false });
  const controlReadOnly = def.state.define<boolean>('controlReadOnly', { initialize: () => false });
  const hovered = def.state.define<boolean>('hovered', { initialize: () => false });
  const pressed = def.state.define<boolean>('pressed', { initialize: () => false });
  const focused = def.state.define<boolean>('focused', { initialize: () => false });
  const focusVisible = def.state.define<boolean>('focusVisible', { initialize: () => false });
  const placeholder = def.state.define<boolean>('placeholder', { initialize: () => true });
  const covered = def.state.define<boolean>("covered", {initialize: () => false});
  const expanded = def.state.define<boolean>('expanded', { initialize: () => false });
  const accessibleLabel = def.state.define<string>('selectAccessibleLabel', {
    initialize: () => '',
  });
  const hasPopup = def.state.define<'listbox'>('selectHasPopup', {
    initialize: () => 'listbox',
  });
  const controls = def.state.define<string>('selectContentId', { initialize: () => '' });
  const fieldValue = def.state.define<string>('fieldValue', { initialize: () => '' });
  const viewActive = def.state.define<boolean>('triggerViewActive', { initialize: () => false });
  const fieldReportTick = def.state.define<number>('fieldReportTick', { initialize: () => 0 });
  const fieldChangeRequests = def.state.define<number>('fieldChangeRequests', {
    initialize: () => 0,
  });
  const fieldReportReason = def.state.define<string>('fieldReportReason', {
    initialize: () => 'sync',
  });
  const fieldReportValue = def.state.define<string>('fieldReportValue', { initialize: () => '' });
  const fieldReportFocused = def.state.define<boolean>('fieldReportFocused', {
    initialize: () => false,
  });

  const focus = asFocusable();
  focus.configure({ disabled });

  const accessible = asAccessible();
  accessible.role('combobox');
  accessible.name(accessibleLabel);
  accessible.state('disabled', disabled);
  accessible.state('expanded', expanded);
  accessible.state('hasPopup', hasPopup);
  accessible.relation('controls', { target: controls });

  const applySync = (run: ActionContext) => {
    const ctx = run.get(context);
    run.set(covered, ctx.kind === "some" && ctx.value.open && ctx.value.overTrigger === true);
    run.set(accessibleLabel, run.get(props.accessibleLabel));
    if (ctx.kind === 'some') {
      run.set(controlDisabled, ctx.value.controlDisabled);
      run.set(controlReadOnly, ctx.value.controlReadOnly);
    } else {
      run.set(controlDisabled, false);
      run.set(controlReadOnly, false);
    }
    const nextDisabled =
      run.get(fieldDisabled) ||
      run.get(props.disabled) ||
      (ctx.kind === 'some' && ctx.value.disabled);
    run.set(disabled, nextDisabled);
    if (nextDisabled) {
      run.set(hovered, false);
      run.set(pressed, false);
    }
    if (ctx.kind === 'some') {
      const closing=run.get(expanded) && !ctx.value.open;
      run.set(expanded, ctx.value.open);
      if(closing && !nextDisabled && (ctx.value.requestReason==="escape"||ctx.value.requestReason==="item.select")){
        if(ctx.value.requestFocusReason==="keyboard")run.focusSelf({reason:"keyboard"});
        else if(ctx.value.requestFocusReason==="pointer")run.focusSelf({reason:"pointer"});
        else run.focusSelf({reason:"programmatic"});
      }
      run.set(placeholder, ctx.value.value === '');
      run.set(controls, createSelectContentId(ctx.value.rootId));
      run.set(fieldValue, ctx.value.value);
      queueFieldReport(
        run,
        'sync',
        ctx.value.value,
        run.get(focus.focused),
        fieldReportTick,
        fieldReportReason,
        fieldReportValue,
        fieldReportFocused
      );
    } else {
      run.set(expanded, false);
      run.set(placeholder, true);
      run.set(controls, '');
      run.set(fieldValue, '');
    }
  };
  const sync = def.action('syncTrigger', (run) => applySync(run));

  const syncFocus = def.action('syncTriggerFocus', (run) => {
    const nextFocused = run.get(focus.focused);
    const nextVisible = run.get(focus.focusVisible);
    const previous = run.get(focused);
    run.set(focused, nextFocused);
    run.set(focusVisible, nextVisible);
    if (nextFocused !== previous) {
      const ctx = run.get(context);
      if (ctx.kind === 'some') {
        queueFieldReport(
          run,
          nextFocused ? 'sync' : 'blur',
          ctx.value.value,
          nextFocused,
          fieldReportTick,
          fieldReportReason,
          fieldReportValue,
          fieldReportFocused
        );
      }
    }
  });

  def.observe([context, props.accessibleLabel, props.disabled,fieldDisabled], sync);
  def.observe([focus.focused, focus.focusVisible], syncFocus);

  def.lifecycle.onCreated(
    def.action('triggerCreated', (run) => {
      run.set(viewActive, true);
      applySync(run);
    })
  );
  def.lifecycle.onMounted(
    def.action('triggerMounted', (run) => {
      applySync(run);
    })
  );
  def.lifecycle.onUnmounted(
    def.action('triggerUnmounted', (run) => {
      run.set(viewActive, false);
      run.set(hovered, false);
      run.set(pressed, false);
    })
  );

  const clearTransient = def.action('clearTriggerTransient', (run) => {
    run.set(hovered, false);
    run.set(pressed, false);
  });
  def.event.on(
    'pointer.enter',
    def.action('triggerPointerEnter', (run) => {
      if (!run.get(disabled)) run.set(hovered, true);
    })
  );
  def.event.on('pointer.leave', clearTransient);
  def.event.on('pointer.cancel', clearTransient);
  def.event.on('press.cancel', clearTransient);
  def.event.on(
    'pointer.down',
    def.action('triggerPointerDown', (run) => {
      if (!run.get(disabled)) run.set(pressed, true);
    })
  );
  def.event.on(
    'pointer.up',
    def.action('triggerPointerUp', (run) => {
      run.set(pressed, false);
    })
  );

  const pressCommit = def.action<[PressCommitFacts], void>('triggerPressCommit', (run, facts) => {
    run.set(pressed, false);
    if (run.get(disabled)) return;
    const ctx = run.get(context);
    if (ctx.kind === 'none') return;
    if (facts.key === 'Enter' || facts.key === ' ') {
      requestSelectOpen(run, true, 'trigger.press', 'keyboard', 'selected-or-first');
      return;
    }
    requestSelectOpen(
      run,
      !ctx.value.open,
      'trigger.press',
      facts.key === '' ? 'pointer' : 'keyboard',
      'selected-or-first'
    );
  });
  def.event.on('press.commit', pressCommit);
  const activate = def.action('triggerActivate', (run) => {
    run.set(pressed, false);
    if (run.get(disabled)) return;
    const ctx = run.get(context);
    if (ctx.kind === 'none') return;
    requestSelectOpen(run, !ctx.value.open, 'trigger.press', 'pointer', 'selected-or-first');
  });
  accessible.action('activate', activate);

  const keyDown = def.action<[KeyFacts], void>('triggerKeyDown', (run, facts) => {
    if (run.get(disabled)) return;
    const ctx = run.get(context);
    if (ctx.kind === 'none') return;
    if (facts.key === 'Tab') {
      if (ctx.value.open && run.get(focused)) {
        requestSelectOpen(run, false, 'tab', 'keyboard', '');
      }
      return;
    }
    if (facts.key !== 'ArrowDown' && facts.key !== 'ArrowUp') return;
    if (ctx.value.open) return;
    requestSelectOpen(
      run,
      true,
      facts.key === 'ArrowUp' ? 'trigger.ArrowUp' : 'trigger.ArrowDown',
      'keyboard',
      facts.key === 'ArrowUp' ? 'selected-or-last' : 'selected-or-first'
    );
  });
  def.event.on('key.down', keyDown, {
    preventDefault: (read, facts) => {
      if (read.get(disabled)) return false;
      if (facts.key === ' ') return read.get(focus.focused);
      return facts.key === 'ArrowDown' || facts.key === 'ArrowUp';
    },
  });

  const applyFieldPolicy = def.action<[boolean, boolean], void>(
    '__applyFieldPolicy',
    (run, nextDisabled, nextReadOnly) => {
      run.set(fieldDisabled, nextDisabled);
      run.set(fieldReadOnly, nextReadOnly);
      const ctx = run.get(context);
      const nextDisabledState =
        nextDisabled || run.get(props.disabled) || (ctx.kind === 'some' && ctx.value.disabled);
      run.set(disabled, nextDisabledState);
      if (nextDisabledState) {
        run.set(hovered, false);
        run.set(pressed, false);
      }
    }
  );

  const fieldChange = def.action('__fieldSelectChange', (run) => {
    run.set(fieldChangeRequests, run.get(fieldChangeRequests) + 1);
  });
  def.expose.action('__fieldSelectChange', fieldChange);
  def.expose.action('__applyFieldPolicy', applyFieldPolicy);

  if (withStandaloneLabelTarget) {
    const labelTarget = def.action("triggerLabelTarget", (run) => {if(!run.get(disabled))run.focusSelf();});
    asControlLabel().target(labelTarget);
  }

  def.expose.state('disabled', disabled);
  def.expose.state('selectFieldDisabled', fieldDisabled);
  def.expose.state('selectFieldReadOnly', fieldReadOnly);
  def.expose.state('hovered', hovered);
  def.expose.state('focused', focused);
  def.expose.state('focusVisible', focusVisible);
  def.expose.state('pressed', pressed);
  def.expose.state('placeholder', placeholder);
  def.expose.state("covered", covered);
  def.expose.state("expanded", expanded);
  def.expose.method('focusSelf', focus.focusSelf);

  return {
    disabled,
    hovered,
    focused,
    focusVisible,
    pressed,
    placeholder,
    covered,
    expanded,
    fieldReportTick,
    fieldReportReason,
    fieldReportValue,
    fieldReportFocused,
    fieldValue,
    localDisabled: props.disabled,
    fieldDisabled,
    fieldReadOnly,
    fieldChangeRequests,
    controlDisabled,
    controlReadOnly,
  };
}

export const asSelectTrigger: AsHook<SelectTriggerHookResult> = defineAsHook({
  name: 'as-select-trigger',
  setup: (def) => setupSelectTrigger(def, true),
});

export const asFieldSelectTriggerCore: AsHook<SelectTriggerHookResult> = defineAsHook({
  name: 'as-field-select-trigger-core',
  setup: (def) => setupSelectTrigger(def, false),
});

const selectTrigger = definePrototype({
  name: 'base-select-trigger',
  setup() {
    asSelectTrigger();
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default selectTrigger;
