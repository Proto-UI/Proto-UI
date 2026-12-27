import { FIELD_LABEL_PAIR } from '../field/shared';
import { asOptionalFieldControl } from '../field/control-binding.proto';
import {
  defineAsHook,
  delay,
  type DelayTask,
  definePrototype,
  type DefHandle,
  type RunHandle,
  type RendererHandle,
} from '@proto.ui/core';
import { asAccessible, asControlLabel } from '@proto.ui/hooks';
import { CHECKBOX_GROUP_CONTEXT, CHECKBOX_GROUP_FAMILY, normalizeSelection } from './shared';
import type {
  CheckboxGroupRootProps,
  CheckboxGroupRootExposes,
  CheckboxGroupRootAsHookContract,
} from './types';
function setup(def: DefHandle<CheckboxGroupRootProps, CheckboxGroupRootExposes>) {
  const binding = asOptionalFieldControl();
  def.anatomy.claim(CHECKBOX_GROUP_FAMILY, { role: 'root' });
  const array = (v: unknown) => Array.isArray(v) && v.every((x) => typeof x === 'string');
  def.props.define({
    value: { type: 'object', empty: 'fallback', validator: array },
    defaultValue: { type: 'object', empty: 'fallback', validator: array },
    disabled: { type: 'boolean', empty: 'fallback' },
    readOnly: { type: 'boolean', empty: 'fallback' },
    ariaLabel: { type: 'string', empty: 'fallback' },
  });
  def.props.setDefaults({ defaultValue: [], disabled: false, readOnly: false, ariaLabel: '' });
  const checked = def.state.bool('checked', false),
    indeterminate = def.state.bool('indeterminate', false),
    disabled = def.state.bool('disabled', false),
    readOnly = def.state.bool('readOnly', false),
    label = def.state.string('label', '');
  for (const [key, state] of Object.entries({ checked, indeterminate, disabled, readOnly }))
    def.expose.state(key as 'checked', state);
  const a11y = asAccessible();
  a11y.role('group');
  a11y.name(label);
  a11y.state('disabled', disabled);
  def.context.provide(CHECKBOX_GROUP_CONTEXT, {
    value: [],
    disabled: false,
    readOnly: false,
    checked: false,
    indeterminate: false,
  });
  let run: RunHandle<CheckboxGroupRootProps> | null = null,
    value: string[] = [];
  // Item 正在提交激活时，再向它发起同步查询会排队。按部件身份保存最近的属性，
  // 以当前 anatomy 顺序读取，避免重排、同值项和已分离的 Item 混在一起。
  const itemFacts = new Map<string, { value: string; disabled: boolean }>();
  const items = () =>
    run?.anatomy.order.partsOf(CHECKBOX_GROUP_FAMILY, 'item').flatMap((part) => {
      const known = part.id && itemFacts.get(part.id);
      if (known) return [known];
      const read = part.getExpose('__groupItem');
      const item = typeof read === 'function' ? read() : null;
      if (typeof item?.value !== 'string' || typeof item.disabled !== 'boolean') return [];
      const facts = { value: item.value as string, disabled: item.disabled as boolean };
      if (part.id) itemFacts.set(part.id, facts);
      return [facts];
    }) ?? [];
  let initialValue: string[] = [],
    previousFocused = false;
  let viewEpoch = 0;
  let changeTask: DelayTask | null = null;
  let changeEpoch = 0;
  let pendingBeforeKey: string | null = null;
  const cancelChangeReport = () => {
    changeEpoch++;
    changeTask?.cancel();
    changeTask = null;
    pendingBeforeKey = null;
  };
  const scheduleChangeReport = (beforeKey: string) => {
    const baseline = pendingBeforeKey ?? beforeKey;
    cancelChangeReport();
    pendingBeforeKey = baseline;
    const epoch = ++changeEpoch;
    const expectedView = viewEpoch;
    const expectedRun = run;
    changeTask = delay(0, () => {
      if (epoch !== changeEpoch || viewEpoch !== expectedView || run !== expectedRun || !run)
        return;
      changeTask = null;
      pendingBeforeKey = null;
      if (disabled.get() || readOnly.get()) return;
      if (JSON.stringify(value) !== baseline) {
        binding.report({ value: [...value], focused: previousFocused, reason: 'change' });
      }
    });
  };
  const publish = () => {
    if (!run) return;
    const current = run,
      epoch = viewEpoch;
    const p = run.props.get();
    disabled.set(binding.state.fieldDisabled.get(), 'reason: group policy');
    if (run !== current || viewEpoch !== epoch) return;
    readOnly.set(binding.state.fieldReadOnly.get(), 'reason: group policy');
    if (run !== current || viewEpoch !== epoch) return;
    if (disabled.get() || readOnly.get()) cancelChangeReport();
    label.set(p.ariaLabel ?? '', 'reason: group name');
    const enabled = items().filter((i) => !i.disabled);
    const count = enabled.filter((i) => value.includes(i.value)).length;
    checked.set(enabled.length > 0 && count === enabled.length, 'reason: group aggregate');
    if (run !== current || viewEpoch !== epoch) return;
    indeterminate.set(count > 0 && count < enabled.length, 'reason: group aggregate');
    if (run !== current || viewEpoch !== epoch) return;
    run.context.update(CHECKBOX_GROUP_CONTEXT, {
      value: [...value],
      disabled: disabled.get(),
      readOnly: readOnly.get(),
      checked: checked.get(),
      indeterminate: indeterminate.get(),
    });
    if (run !== current || viewEpoch !== epoch) return;
    binding.report({
      value: [...value],
      initialValue: [...initialValue],
      focused: previousFocused,
      reason: 'sync',
    });
  };
  const request = (next: string[]) => {
    if (!run || disabled.get() || readOnly.get()) return false;
    const beforeKey = JSON.stringify(value);
    if (beforeKey === JSON.stringify(next)) return false;
    const current = run,
      epoch = viewEpoch;
    const controlled = run.props.isProvided('value');
    if (!controlled) value = next;
    publish();
    if (run !== current || viewEpoch !== epoch) return true;
    run.expose.emit('valueChange', { value: [...next] });
    if (run !== current || viewEpoch !== epoch) return true;
    if (JSON.stringify(value) !== beforeKey) {
      cancelChangeReport();
      binding.report({ value: [...value], focused: previousFocused, reason: 'change' });
    } else if (controlled) {
      scheduleChangeReport(beforeKey);
    }
    return true;
  };
  def.expose.method('resetValue', () => {
    if (!run) return false;
    const current = run,
      epoch = viewEpoch;
    cancelChangeReport();
    if (!run.props.isProvided('value')) value = [...initialValue];
    publish();
    if (run !== current || viewEpoch !== epoch) return true;
    if (run.props.isProvided('value')) run.expose.emit('valueChange', { value: [...initialValue] });
    return true;
  });
  let focusTask: DelayTask | null = null;
  const scheduleFocus = () => {
    focusTask?.cancel();
    // The host reports blur before the next item focus. Sample after that turn,
    // through the runtime delay scope, so internal moves are not a group blur.
    focusTask = delay(0, () => {
      focusTask = null;
      if (!run) return;
      const focused = run.anatomy
        .partsOf(CHECKBOX_GROUP_FAMILY, 'item')
        .concat(run.anatomy.partsOf(CHECKBOX_GROUP_FAMILY, 'all'))
        .some(
          (part) => (part.getExpose('focused') as { get?: () => boolean } | null)?.get?.() === true
        );
      const reason = previousFocused && !focused ? 'blur' : 'sync';
      previousFocused = focused;
      binding.report({ value: [...value], focused, reason });
    });
  };
  def.expose.method('__focus', scheduleFocus);
  const focusSelf = () => {
    if (!run || disabled.get()) return;
    const part = run.anatomy.order
      .partsOf(CHECKBOX_GROUP_FAMILY, 'item')
      .find(
        (part) => (part.getExpose('disabled') as { get?: () => boolean } | null)?.get?.() !== true
      );
    const focus = part?.getExpose('focusSelf');
    if (typeof focus === 'function') focus();
  };
  def.expose.method('focusSelf', focusSelf);
  asControlLabel().target((_run, request) => {
    if (request.isCurrent()) focusSelf();
  }, FIELD_LABEL_PAIR);
  for (const state of [binding.state.fieldDisabled, binding.state.fieldReadOnly])
    state.watch((_run, e) => {
      if (e.type === 'next') publish();
    });
  def.expose.method('getValue', () => [...value]);
  def.expose.method('__itemsChanged', (id?: string, key?: string, off?: boolean) => {
    if (id && key !== undefined && off !== undefined)
      itemFacts.set(id, { value: key, disabled: off });
    else itemFacts.clear();
    publish();
  });
  def.expose.method('requestToggle', (key) => {
    const matches = items().filter((i) => i.value === key);
    if (matches.length !== 1 || matches[0].disabled) return false;
    return request(value.includes(key) ? value.filter((v) => v !== key) : [...value, key]);
  });
  def.expose.method('requestAll', () => {
    const allItems = items();
    if (new Set(allItems.map((item) => item.value)).size !== allItems.length) return false;
    const enabled = [...new Set(allItems.filter((i) => !i.disabled).map((i) => i.value))];
    return request(
      checked.get()
        ? value.filter((v) => !enabled.includes(v))
        : normalizeSelection([...value, ...enabled])
    );
  });
  def.expose.event('valueChange', { payload: 'json' });
  def.lifecycle.onCreated((current) => {
    run = current;
    value = normalizeSelection(
      current.props.isProvided('value')
        ? current.props.get().value
        : current.props.get().defaultValue
    );
    initialValue = [...value];
    publish();
  });
  def.lifecycle.onMounted((current) => {
    run = current;
    publish();
  });
  def.lifecycle.onUpdated(publish);
  def.lifecycle.onUnmounted(() => {
    viewEpoch++;
    itemFacts.clear();
    cancelChangeReport();
    focusTask?.cancel();
    focusTask = null;
    previousFocused = false;
    run = null;
  });
  def.lifecycle.onBeforeDispose(() => {
    viewEpoch++;
    itemFacts.clear();
    cancelChangeReport();
    focusTask?.cancel();
    focusTask = null;
    run = null;
  });
  def.props.watchAll((current) => {
    run = current;
    if (current.props.isProvided('value')) value = normalizeSelection(current.props.get().value);
    publish();
  });
  def.anatomy.subscribeParts(CHECKBOX_GROUP_FAMILY, 'item', (current, parts) => {
    run = current;
    const liveIds = new Set(parts.map((part) => part.id));
    for (const id of itemFacts.keys()) if (!liveIds.has(id)) itemFacts.delete(id);
    publish();
    scheduleFocus();
  });
  return (r: RendererHandle<any>) => r.slot();
}
export const asCheckboxGroupRoot = defineAsHook<
  CheckboxGroupRootProps,
  CheckboxGroupRootExposes,
  CheckboxGroupRootAsHookContract
>({ name: 'as-checkbox-group-root', setup });
export default definePrototype({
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
  name: 'base-checkbox-group-root',
  setup,
});
