import {
  asAccessible,
  type ActionContext,
  type Definition,
  type PressCommitFacts,
  type ReadHandle,
  type StateHandle,
} from '@proto.ui/core/authoring';
import {
  extensionItem,
  menuLevel,
  type MenuExtensionItem,
  type MenuExtensionsEnv,
} from './extensions-item-helpers';
import type { MenuExtensionFocusReason } from './extensions-types';
import { invoke, parts } from './parts';

export function setupMenuGroup<P extends object>(def: Definition, env: MenuExtensionsEnv<P>) {
  def.anatomy.claim(env.family, { role: 'group' });
  def.anatomy.claim(env.groupScopeFamily, { role: 'root' });
  const props = def.props.define({ a11yLabel: { type: 'string', default: '', empty: 'fallback' } });
  const labelled = def.state.define<boolean>('labelled', { initialize: () => false });
  const sync = def.action('syncLabel', (run) =>
    run.set(labelled, run.anatomy.order.partsOf(env.groupScopeFamily, 'label').length > 0)
  );
  def.anatomy.subscribeParts(env.groupScopeFamily, 'label', sync);
  def.lifecycle.onCreated(sync);
  const a11y = asAccessible();
  a11y.role('group');
  a11y.name(
    def.derive('groupName', (read) => (read.get(labelled) ? '' : read.get(props.a11yLabel)))
  );
  a11y.relation('labelledBy', {
    target: { kind: 'part', family: env.groupScopeFamily, role: 'label', key: 'label' },
  });
  return {};
}
export function setupMenuLabel<P extends object>(def: Definition, env: MenuExtensionsEnv<P>) {
  def.anatomy.claim(env.family, { role: 'label' });
  def.anatomy.claim(env.groupScopeFamily, { role: 'label' });
  asAccessible().part(env.groupScopeFamily, { key: 'label' });
  return {};
}
export function setupMenuSeparator<P extends object>(def: Definition, env: MenuExtensionsEnv<P>) {
  def.anatomy.claim(env.family, { role: 'separator' });
  const a11y = asAccessible();
  a11y.role('separator');
  a11y.state(
    'orientation',
    def.derive<'horizontal'>('separatorOrientation', () => 'horizontal')
  );
  return {};
}

type Selection = { value: string; reason: MenuExtensionFocusReason };
function selectItem<P extends object>(
  def: Definition,
  env: MenuExtensionsEnv<P>,
  item: { disabled: ReadHandle<boolean>; open: ReadHandle<boolean>; value: ReadHandle<string> },
  commit: (run: ActionContext, selection: Selection) => void
) {
  const props = def.props.define({
    closeOnCommit: { type: 'boolean', optional: true, empty: 'fallback' },
    closeOnSelect: { type: 'boolean', default: false, empty: 'fallback' },
  });
  const select = def.expose.event<Selection>('select');
  def.event.on(
    'press.commit',
    def.action('select', (run, event: PressCommitFacts) => {
      if (run.get(item.disabled) || !run.get(item.open)) return;
      const selection: Selection = {
        value: run.get(item.value),
        reason: event.key !== '' ? 'keyboard' : 'pointer',
      };
      commit(run, selection);
      run.emit(select, selection);
      const close = run.get(props.closeOnCommit);
      if (close.kind === 'present' ? close.value : run.get(props.closeOnSelect))
        env.requestParentClose(run, 'item.select', selection.reason);
    })
  );
}

export function setupMenuCheckboxItem<P extends object>(
  def: Definition,
  env: MenuExtensionsEnv<P>
): MenuExtensionItem & { checked: StateHandle<boolean>; indeterminate: StateHandle<boolean> } {
  const item = extensionItem(def, env, 'menuitemcheckbox');
  const props = def.props.define({
    checked: { type: 'boolean', optional: true, empty: 'fallback' },
    defaultChecked: { type: 'boolean', default: false, empty: 'fallback' },
    indeterminate: { type: 'boolean', optional: true, empty: 'fallback' },
  });
  const checked = def.state.define<boolean>('checked', {
    initialize: (read) => {
      const input = read.get(props.checked);
      return input.kind === 'present' ? input.value : read.get(props.defaultChecked);
    },
  });
  const indeterminate = def.state.define<boolean>('indeterminate', {
    initialize: (read) => {
      const input = read.get(props.indeterminate);
      return input.kind === 'present' && input.value;
    },
  });
  def.observe(
    [props.checked, props.indeterminate],
    def.action('syncCheck', (run) => {
      const value = run.get(props.checked),
        mixed = run.get(props.indeterminate);
      if (value.kind === 'present') run.set(checked, value.value);
      if (mixed.kind === 'present') run.set(indeterminate, mixed.value);
    })
  );
  asAccessible().state(
    'checked',
    def.derive<'true' | 'false' | 'mixed'>('checkedA11y', (read) =>
      read.get(indeterminate) ? 'mixed' : read.get(checked) ? 'true' : 'false'
    )
  );
  def.expose.state('checked', checked);
  def.expose.state('indeterminate', indeterminate);
  const change = def.expose.event<Selection & { checked: boolean }>('checkedChange');
  selectItem(def, env, item, (run, selection) => {
    const next = run.get(indeterminate) || !run.get(checked);
    if (run.get(props.checked).kind === 'omitted') run.set(checked, next);
    if (run.get(props.indeterminate).kind === 'omitted') run.set(indeterminate, false);
    run.emit(change, { ...selection, checked: next });
  });
  return { ...item, checked, indeterminate };
}

export function setupMenuRadioGroup<P extends object>(def: Definition, env: MenuExtensionsEnv<P>) {
  def.anatomy.claim(env.family, { role: 'radioGroup' });
  def.anatomy.claim(env.radioGroupFamily, { role: 'root' });
  const level = menuLevel(def, env);
  const props = def.props.define({
    value: { type: 'string', optional: true, empty: 'fallback' },
    defaultValue: { type: 'string', default: '', empty: 'fallback' },
    disabled: { type: 'boolean', default: false, empty: 'fallback' },
    a11yLabel: { type: 'string', default: '', empty: 'fallback' },
  });
  const value = def.state.define<string>('value', {
    initialize: (read) => {
      const input = read.get(props.value);
      return input.kind === 'present' ? input.value : read.get(props.defaultValue);
    },
  });
  const disabled = def.state.define<boolean>('disabled', { initialize: () => false });
  const sync = def.action('syncRadioGroup', (run) => {
    const input = run.get(props.value);
    if (input.kind === 'present') run.set(value, input.value);
    run.set(disabled, run.get(level.disabled) || run.get(props.disabled));
  });
  def.observe([props.value, props.disabled, level.disabled], sync);
  def.lifecycle.onCreated(sync);
  const a11y = asAccessible();
  a11y.role('group');
  a11y.name(props.a11yLabel);
  a11y.state('disabled', disabled);
  def.context.provide(env.radioGroupContext, (read) => ({
    value: read.get(value),
    disabled: read.get(disabled),
  }));
  def.expose.state('value', value);
  def.expose.state('disabled', disabled);
  const change = def.expose.event<{ value: string; reason: string }>('valueChange');
  let live = false;
  const attach = def.action('attach', () => {
    live = true;
  });
  const detach = def.action('detach', () => {
    live = false;
  });
  def.lifecycle.onCreated(attach);
  def.lifecycle.onMounted(attach);
  def.lifecycle.onUnmounted(detach);
  def.lifecycle.onBeforeDispose(detach);
  def.expose.action(
    'requestValue',
    def.action('requestValue', (run, next: string, reason: string = 'programmatic') => {
      if (!live || run.get(disabled) || next === '') return false;
      if (run.get(props.value).kind === 'omitted') run.set(value, next);
      run.emit(change, { value: next, reason });
      return true;
    }),
    { disposed: false }
  );
  return { value, disabled };
}

export function setupMenuRadioItem<P extends object>(
  def: Definition,
  env: MenuExtensionsEnv<P>
): MenuExtensionItem & { checked: StateHandle<boolean> } {
  def.anatomy.claim(env.radioGroupFamily, { role: 'radioItem' });
  const group = def.context.consumeOptional(env.radioGroupContext);
  const groupDisabled = def.derive('groupDisabled', (read) => {
    const ctx = read.get(group);
    return ctx.kind === 'some' && ctx.value.disabled;
  });
  const item = extensionItem(def, env, 'menuitemradio', groupDisabled);
  const checked = def.state.define<boolean>('checked', { initialize: () => false });
  const sync = def.action('syncRadio', (run) => {
    const value = run.get(item.value);
    run.set(checked, value !== '' && run.context.tryRead(env.radioGroupContext)?.value === value);
  });
  def.observe([group, item.value], sync);
  def.lifecycle.onCreated(sync);
  def.lifecycle.onMounted(sync);
  def.expose.state('checked', checked);
  asAccessible().state('checked', checked);
  selectItem(def, env, item, (run, selection) => {
    if (run.get(group).kind === 'some')
      invoke(
        parts(run, env.radioGroupFamily, 'root')[0],
        'requestValue',
        selection.value,
        selection.reason
      );
  });
  return { ...item, checked };
}
