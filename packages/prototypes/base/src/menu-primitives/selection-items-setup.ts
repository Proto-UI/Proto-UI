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
import { closeMenu } from './rows';

export function setupMenuGroup(def: Definition, env: MenuExtensionsEnv): {} {
  def.anatomy.claim(env.family, { role: 'group' });
  def.anatomy.claim(env.groupFamily, { role: 'root' });
  const props = def.props.define({ a11yLabel: { type: 'string', default: '', empty: 'fallback' } });
  const labelled = def.state.define<boolean>('labelled', { initialize: () => false });
  def.anatomy.subscribeParts(env.groupFamily, 'label', (run, labels) =>
    run.set(labelled, labels.length > 0)
  );
  def.lifecycle.onCreated(
    def.action('findLabel', (run) =>
      run.set(labelled, run.anatomy.order.partsOf(env.groupFamily, 'label').length > 0)
    )
  );
  const a11y = asAccessible();
  a11y.role('group');
  a11y.name(
    def.derive('groupName', (read) => (read.get(labelled) ? '' : read.get(props.a11yLabel)))
  );
  a11y.relation('labelledBy', {
    target: { kind: 'part', family: env.groupFamily, role: 'label', key: 'label' },
  });
  return {};
}
export function setupMenuLabel(def: Definition, env: MenuExtensionsEnv): {} {
  def.anatomy.claim(env.family, { role: 'label' });
  def.anatomy.claim(env.groupFamily, { role: 'label' });
  asAccessible().part(env.groupFamily, { key: 'label' });
  return {};
}
export function setupMenuSeparator(def: Definition, env: MenuExtensionsEnv): {} {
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
function selectItem(
  def: Definition,
  env: MenuExtensionsEnv,
  item: { disabled: ReadHandle<boolean>; open: ReadHandle<boolean>; value: ReadHandle<string> },
  commit: (run: ActionContext, value: string, reason: MenuExtensionFocusReason) => void
): void {
  const props = def.props.define({
    closeOnCommit: { type: 'boolean', optional: true, empty: 'fallback' },
    closeOnSelect: { type: 'boolean', default: false, empty: 'fallback' },
  });
  const select = def.expose.event<Selection>('select');
  const closes = closeMenu(env.family);
  def.event.on(
    'press.commit',
    def.action<[PressCommitFacts], void>('select', (run, event) => {
      if (run.get(item.disabled) || !run.get(item.open)) return;
      const value = run.get(item.value);
      const reason: MenuExtensionFocusReason = event.key === '' ? 'pointer' : 'keyboard';
      commit(run, value, reason);
      run.emit(select, { value, reason });
      const close = run.get(props.closeOnCommit);
      if (close.kind === 'present' ? close.value : run.get(props.closeOnSelect))
        closes(run, 'item.select', reason);
    })
  );
}

export function setupMenuCheckboxItem(
  def: Definition,
  env: MenuExtensionsEnv
): MenuExtensionItem & { checked: StateHandle<boolean>; indeterminate: StateHandle<boolean> } {
  const item = extensionItem(
    def,
    env,
    'menuitemcheckbox',
    def.derive<boolean>('groupDisabled', () => false)
  );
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
      const value = run.get(props.checked);
      const mixed = run.get(props.indeterminate);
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
  selectItem(def, env, item, (run, value, reason) => {
    const next = run.get(indeterminate) || !run.get(checked);
    if (run.get(props.checked).kind === 'omitted') run.set(checked, next);
    if (run.get(props.indeterminate).kind === 'omitted') run.set(indeterminate, false);
    run.emit(change, { value, reason, checked: next });
  });
  return { ...item, checked, indeterminate };
}

export function setupMenuRadioGroup(
  def: Definition,
  env: MenuExtensionsEnv
): {
  value: StateHandle<string>;
  disabled: StateHandle<boolean>;
} {
  def.anatomy.claim(env.family, { role: 'radioGroup' });
  def.anatomy.claim(env.radioFamily, { role: 'root' });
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
  def.context.provide(env.radioContext, (read) => ({
    value: read.get(value),
    disabled: read.get(disabled),
  }));
  def.expose.state('value', value);
  def.expose.state('disabled', disabled);
  const change = def.expose.event<{ value: string; reason: string }>('valueChange');
  const live = def.state.define<boolean>('__authoring_live', { initialize: () => false });
  const attach = def.action('attach', (run) => run.set(live, true));
  def.lifecycle.onCreated(attach);
  def.lifecycle.onMounted(attach);
  def.lifecycle.onUnmounted(def.action('detach', (run) => run.set(live, false)));
  def.expose.action(
    'requestValue',
    def.action<[value: string, reason?: string], boolean>(
      'requestValue',
      (run, next, reason = 'programmatic') => {
        if (!run.get(live) || run.get(disabled) || next === '') return false;
        if (run.get(props.value).kind === 'omitted') run.set(value, next);
        run.emit(change, { value: next, reason });
        return true;
      }
    ),
    { disposed: false }
  );
  return { value, disabled };
}

export function setupMenuRadioItem(
  def: Definition,
  env: MenuExtensionsEnv
): MenuExtensionItem & { checked: StateHandle<boolean> } {
  def.anatomy.claim(env.radioFamily, { role: 'radioItem' });
  const group = def.context.consumeOptional(env.radioContext);
  const groupDisabled = def.derive<boolean>('groupDisabled', (read) => {
    const ctx = read.get(group);
    return ctx.kind === 'some' && ctx.value.disabled;
  });
  const item = extensionItem(def, env, 'menuitemradio', groupDisabled);
  const checked = def.state.define<boolean>('checked', { initialize: () => false });
  const sync = def.action('syncRadio', (run) => {
    const value = run.get(item.value);
    const ctx = run.get(group);
    run.set(checked, value !== '' && ctx.kind === 'some' && ctx.value.value === value);
  });
  def.observe([group, item.value], sync);
  def.lifecycle.onCreated(sync);
  def.lifecycle.onMounted(sync);
  def.expose.state('checked', checked);
  asAccessible().state('checked', checked);
  selectItem(def, env, item, (run, value, reason) => {
    if (run.get(group).kind === 'none') return;
    const groups = run.anatomy.order.partsOf(env.radioFamily, 'root');
    if (groups.length > 0) groups.at(0).call('requestValue', value, reason);
  });
  return { ...item, checked };
}
