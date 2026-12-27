import {
  asAccessible,
  asControlLabel,
  asFocusable,
  asTrigger,
  defineAsHook,
  definePrototype,
  type AsHook,
  type ActionHandle,
  type Focusable,
  type PressCommitFacts,
} from '@proto.ui/core/authoring';
import { CHECKBOX_CONTEXT, CHECKBOX_FAMILY } from './shared';
import type { StateHandle } from '@proto.ui/core/authoring';

export interface CheckboxRootHookResult {
  readonly checked: StateHandle<boolean>;
  readonly disabled: StateHandle<boolean>;
  readonly readOnly: StateHandle<boolean>;
  readonly required: StateHandle<boolean>;
  readonly hovered: StateHandle<boolean>;
  readonly pressed: StateHandle<boolean>;
  readonly indeterminate: StateHandle<boolean>;
  readonly focused: Focusable['focused'];
  readonly focusVisible: Focusable['focusVisible'];
  readonly focusSelf: Focusable['focusSelf'];
  readonly resetValue: ActionHandle<[], boolean>;
}

export const asCheckboxRoot: AsHook<CheckboxRootHookResult> = defineAsHook<CheckboxRootHookResult>({
  name: 'as-checkbox-root',
  setup(def) {
    def.anatomy.claim(CHECKBOX_FAMILY, { role: 'root' });
    asTrigger();
    const props = def.props.define({
      checked: { type: 'boolean', optional: true },
      defaultChecked: { type: 'boolean', default: false, empty: 'fallback' },
      disabled: { type: 'boolean', default: false, empty: 'fallback' },
      readOnly: { type: 'boolean', default: false, empty: 'fallback' },
      required: { type: 'boolean', default: false, empty: 'fallback' },
      indeterminate: { type: 'boolean', optional: true },
      defaultIndeterminate: { type: 'boolean', default: false, empty: 'fallback' },
    });
    const checked = def.state.define<boolean>('checked', {
      initialize: (read) => {
        const c = read.get(props.checked);
        return c.kind === 'present' ? c.value : read.get(props.defaultChecked);
      },
    });
    const indeterminate = def.state.define<boolean>('indeterminate', {
      initialize: (read) => {
        const i = read.get(props.indeterminate);
        return i.kind === 'present' ? i.value : read.get(props.defaultIndeterminate);
      },
    });
    const initialChecked = def.state.define<boolean>('initialChecked', {
      initialize: (read) => read.get(checked),
    });
    const initialIndeterminate = def.state.define<boolean>('initialIndeterminate', {
      initialize: (read) => read.get(indeterminate),
    });
    const disabled = def.state.define<boolean>('disabled', {
      initialize: (read) => read.get(props.disabled),
    });
    const readOnly = def.state.define<boolean>('readOnly', {
      initialize: (read) => read.get(props.readOnly),
    });
    const required = def.state.define<boolean>('required', {
      initialize: (read) => read.get(props.required),
    });
    const hovered = def.state.define<boolean>('hovered', { initialize: () => false });
    const pressed = def.state.define<boolean>('pressed', { initialize: () => false });
    const focusable = asFocusable();
    focusable.configure({ disabled });
    const checkedA11y = def.derive<'true' | 'false' | 'mixed'>('checkedA11y', (read) =>
      read.get(indeterminate) ? 'mixed' : read.get(checked) ? 'true' : 'false'
    );
    const checkedChange = def.expose.event<{ checked: boolean; indeterminate: boolean }>(
      'checkedChange'
    );
    const indeterminateChange = def.expose.event<{ indeterminate: boolean }>('indeterminateChange');
    def.context.provide(CHECKBOX_CONTEXT, (read) => ({
      checked: read.get(checked),
      indeterminate: read.get(indeterminate),
      disabled: read.get(disabled),
    }));

    const syncProps = def.action('syncProps', (run) => {
      const c = run.get(props.checked),
        i = run.get(props.indeterminate);
      if (c.kind === 'present') run.set(checked, c.value);
      if (i.kind === 'present') run.set(indeterminate, i.value);
      const nextDisabled = run.get(props.disabled),
        nextReadOnly = run.get(props.readOnly);
      run.set(disabled, nextDisabled);
      run.set(readOnly, nextReadOnly);
      run.set(required, run.get(props.required));
      if (nextDisabled) {
        run.set(hovered, false);
        run.set(pressed, false);
      }
      if (nextReadOnly) run.set(pressed, false);
    });
    def.observe(
      [props.checked, props.indeterminate, props.disabled, props.readOnly, props.required],
      syncProps
    );
    def.lifecycle.onCreated(syncProps);

    const activate = def.action('activate', (run) => {
      run.set(pressed, false);
      if (run.get(disabled) || run.get(readOnly)) return;
      const mixed = run.get(indeterminate),
        next = !run.get(checked);
      if (mixed) {
        if (run.get(props.indeterminate).kind === 'omitted') run.set(indeterminate, false);
        run.emit(indeterminateChange, { indeterminate: false });
      }
      if (run.get(props.checked).kind === 'omitted') run.set(checked, next);
      run.emit(checkedChange, {
        checked: next,
        indeterminate: mixed ? false : run.get(indeterminate),
      });
    });
    const resetValue = def.action('resetValue', (run) => {
      run.set(pressed, false);
      const c = run.get(props.checked).kind === 'present',
        i = run.get(props.indeterminate).kind === 'present';
      if (!c) run.set(checked, run.get(initialChecked));
      if (!i) run.set(indeterminate, run.get(initialIndeterminate));
      if (i) run.emit(indeterminateChange, { indeterminate: run.get(initialIndeterminate) });
      if (c)
        run.emit(checkedChange, {
          checked: run.get(initialChecked),
          indeterminate: run.get(initialIndeterminate),
        });
      return true;
    });

    const clearTransient = def.action('clearTransient', (run) => {
      run.set(hovered, false);
      run.set(pressed, false);
    });
    def.lifecycle.onUnmounted(clearTransient);
    const accessible = asAccessible();
    accessible.role('checkbox');
    accessible.nameFromContent();
    accessible.state('checked', checkedA11y);
    accessible.state('disabled', disabled);
    accessible.state('readOnly', readOnly);
    accessible.state('required', required);
    accessible.action('activate', activate);
    asControlLabel().target(activate);
    const onPressCommit = def.action<[PressCommitFacts], void>('onPressCommit', (run, facts) => {
      run.set(pressed, false);
      if (run.get(disabled) || run.get(readOnly) || facts.key === 'Enter') return;
      const mixed = run.get(indeterminate),
        next = !run.get(checked);
      if (mixed) {
        if (run.get(props.indeterminate).kind === 'omitted') run.set(indeterminate, false);
        run.emit(indeterminateChange, { indeterminate: false });
      }
      if (run.get(props.checked).kind === 'omitted') run.set(checked, next);
      run.emit(checkedChange, {
        checked: next,
        indeterminate: mixed ? false : run.get(indeterminate),
      });
    });
    def.event.on('press.commit', onPressCommit);
    def.event.onGlobal(
      'key.down',
      def.action('onKeyDown', () => {}),
      {
        preventDefault: (read, event) =>
          !read.get(disabled) && read.get(focusable.focused) && event.key === ' ',
      }
    );
    def.event.on(
      'pointer.enter',
      def.action('pointerEnter', (run) => {
        if (!run.get(disabled)) run.set(hovered, true);
      })
    );
    const leave = def.action('pointerLeave', (run) => {
      run.set(hovered, false);
      run.set(pressed, false);
    });
    def.event.on('pointer.leave', leave);
    def.event.on('pointer.cancel', leave);
    def.event.on('press.cancel', leave);
    def.event.on(
      'pointer.down',
      def.action('pointerDown', (run) => {
        if (!run.get(disabled) && !run.get(readOnly)) run.set(pressed, true);
      })
    );
    def.event.on(
      'pointer.up',
      def.action('pointerUp', (run) => run.set(pressed, false))
    );
    def.expose.state('checked', checked);
    def.expose.state('disabled', disabled);
    def.expose.state('readOnly', readOnly);
    def.expose.state('required', required);
    def.expose.state('hovered', hovered);
    def.expose.state('pressed', pressed);
    def.expose.state('indeterminate', indeterminate);
    def.expose.state('focused', focusable.focused);
    def.expose.state('focusVisible', focusable.focusVisible);
    def.expose.method('focusSelf', focusable.focusSelf);
    def.expose.action('resetValue', resetValue);
    return {
      checked,
      disabled,
      readOnly,
      required,
      hovered,
      pressed,
      indeterminate,
      focused: focusable.focused,
      focusVisible: focusable.focusVisible,
      focusSelf: focusable.focusSelf,
      resetValue,
    };
  },
});

const checkboxRoot = definePrototype({
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'block',
        vue3: 'block',
        vue2: 'block',
        'web-components': 'block',
        gpui: 'box',
        flutter: 'box',
      },
    },
  },
  name: 'base-checkbox-root',
  setup() {
    asCheckboxRoot();
    return (r) => r.slot();
  },
});
export default checkboxRoot;
