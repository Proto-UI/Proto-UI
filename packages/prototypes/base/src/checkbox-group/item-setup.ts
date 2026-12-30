import {
  asAccessible,
  asControlLabel,
  asFocusable,
  asTrigger,
  list,
  type ActionContext,
  type Definition,
  type Focusable,
  type PressCommitFacts,
  type StateHandle,
} from '@proto.ui/core/authoring';
import { CHECKBOX_GROUP_CONTEXT, CHECKBOX_GROUP_FAMILY } from './authoring';

export interface CheckboxGroupItemHookResult {
  readonly checked: StateHandle<boolean>;
  readonly indeterminate: StateHandle<boolean>;
  readonly disabled: StateHandle<boolean>;
  readonly readOnly: StateHandle<boolean>;
  readonly focused: Focusable['focused'];
  readonly focusVisible: Focusable['focusVisible'];
}

export function setupCheckboxGroupItem(def: Definition, all: boolean): CheckboxGroupItemHookResult {
  def.anatomy.claim(CHECKBOX_GROUP_FAMILY, { role: all ? 'all' : 'item' });
  asTrigger();
  const props = def.props.define({
    value: { type: 'string', default: '', empty: 'fallback' },
    disabled: { type: 'boolean', default: false, empty: 'fallback' },
  });
  const checked = def.state.define<boolean>('checked', { initialize: () => false });
  const indeterminate = def.state.define<boolean>('indeterminate', { initialize: () => false });
  const disabled = def.state.define<boolean>('disabled', {
    initialize: (read) => read.get(props.disabled),
  });
  const readOnly = def.state.define<boolean>('readOnly', { initialize: () => false });
  const context = def.context.consumeOptional(CHECKBOX_GROUP_CONTEXT);
  const sync = def.action('syncGroupItem', (run) => {
    const group = run.get(context);
    const selected = group.kind === 'some' ? group.value.value : [];
    const allChecked = group.kind === 'some' && group.value.checked;
    run.set(checked, all ? allChecked : list.contains(selected, run.get(props.value)));
    run.set(indeterminate, group.kind === 'some' && group.value.indeterminate && all);
    run.set(disabled, run.get(props.disabled) || (group.kind === 'some' && group.value.disabled));
    run.set(readOnly, group.kind === 'some' && group.value.readOnly);
  });
  def.observe([context, props.value, props.disabled], sync);
  def.lifecycle.onCreated(sync);
  const focus = asFocusable();
  focus.configure({ disabled });
  def.expose.state('checked', checked);
  def.expose.state('indeterminate', indeterminate);
  def.expose.state('disabled', disabled);
  def.expose.state('readOnly', readOnly);
  def.expose.state('focused', focus.focused);
  def.expose.state('focusVisible', focus.focusVisible);
  def.expose.method('focusSelf', focus.focusSelf);
  const snapshot = def.action('groupItem', (run) => ({
    value: run.get(props.value),
    disabled: run.get(props.disabled),
  }));
  def.expose.action('__groupItem', snapshot);
  if (!all) {
    // Root 订阅成员挂载和移除。这里只报告已连接成员的属性变化。
    const notify = def.action('groupItemsChanged', (run) => {
      if (run.get(context).kind === 'none') return;
      const roots = run.anatomy.order.partsOf(CHECKBOX_GROUP_FAMILY, 'root');
      if (roots.length === 0) return;
      const id = run.anatomy.order.idOfSelf(CHECKBOX_GROUP_FAMILY);
      if (id !== '')
        roots.at(0).call(
          '__itemsChanged',
          id,
          run.get(props.value) ?? '',
          run.get(props.disabled) === true
        );
    });
    def.observe([props.value, props.disabled], notify);
  }
  def.observe(
    focus.focused,
    def.action('groupFocus', (run) => {
      const roots = run.anatomy.order.partsOf(CHECKBOX_GROUP_FAMILY, 'root');
      if (roots.length > 0) roots.at(0).call('__focus');
    })
  );
  const request = (run: ActionContext) => {
    if (run.get(disabled) || run.get(readOnly)) return;
    const roots = run.anatomy.order.partsOf(CHECKBOX_GROUP_FAMILY, 'root');
    if (roots.length === 0) return;
    if (all) roots.at(0).call('requestAll');
    else roots.at(0).call('requestToggle', run.get(props.value) ?? '');
  };
  const activate = def.action('activate', (run) => request(run));
  const mixed = def.derive<'mixed' | 'true' | 'false'>('mixed', (read) =>
    read.get(indeterminate) ? 'mixed' : read.get(checked) ? 'true' : 'false'
  );
  const a11y = asAccessible();
  a11y.role('checkbox');
  a11y.nameFromContent();
  a11y.state('checked', mixed);
  a11y.state('disabled', disabled);
  a11y.state('readOnly', readOnly);
  a11y.action('activate', activate);
  asControlLabel().target(
    def.action('activateLabel', (run) => {
      if (run.get(disabled)) return;
      run.focusSelf({ reason: 'pointer' });
      request(run);
    })
  );
  def.event.on(
    'press.commit',
    def.action<[PressCommitFacts], void>('commit', (run, facts) => {
      if (facts.key !== 'Enter') request(run);
    })
  );
  def.event.onGlobal(
    'key.down',
    def.action('groupSpace', () => undefined),
    {
      preventDefault: (read, event) =>
        !read.get(disabled) && read.get(focus.focused) && event.key === ' ',
    }
  );
  return {
    checked,
    indeterminate,
    disabled,
    readOnly,
    focused: focus.focused,
    focusVisible: focus.focusVisible,
  };
}
