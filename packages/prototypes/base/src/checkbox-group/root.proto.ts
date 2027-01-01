import {
  asControlLabel,
  asAccessible,
  defineAsHook,
  definePrototype,
  delay,
  list,
  type ActionContext,
  type AsHook,
  type Renderer,
  type StateHandle,
  type DerivedHandle,
  type TemplateNode,
} from '@proto.ui/core/authoring';
import { FIELD_LABEL_PAIR } from '../field/authoring';
import { setupFieldControl, setupFieldPolicy } from '../field/control-setup';
import { CHECKBOX_GROUP_CONTEXT, CHECKBOX_GROUP_FAMILY } from './authoring';

export interface CheckboxGroupRootHookResult {
  readonly checked: StateHandle<boolean>;
  readonly indeterminate: StateHandle<boolean>;
  readonly disabled: DerivedHandle<boolean>;
  readonly readOnly: DerivedHandle<boolean>;
  render(renderer: Renderer): TemplateNode | null;
}

const sameSelection = (left: readonly string[], right: readonly string[]) =>
  list.length(left) === list.length(right) && list.length(list.withoutAll(left, right)) === 0;

export const asCheckboxGroupRoot: AsHook<CheckboxGroupRootHookResult> =
  defineAsHook<CheckboxGroupRootHookResult>({
    name: 'as-checkbox-group-root',
    setup(def) {
      def.anatomy.claim(CHECKBOX_GROUP_FAMILY, { role: 'root' });
      const props = def.props.define({
        value: { type: 'string-list', optional: true, empty: 'fallback' },
        defaultValue: { type: 'string-list', default: [], empty: 'fallback' },
        disabled: { type: 'boolean', default: false, empty: 'fallback' },
        readOnly: { type: 'boolean', default: false, empty: 'fallback' },
        required: { type: 'boolean', default: false, empty: 'fallback' },
        ariaLabel: { type: 'string', default: '', empty: 'fallback' },
      });
      const value = def.state.define<string[]>('selection', {
        initialize: (read) => {
          const controlled = read.get(props.value);
          return list.unique(
            controlled.kind === 'present' ? controlled.value : read.get(props.defaultValue)
          );
        },
      });
      const initialValue = def.state.define<string[]>('initialSelection', {
        initialize: (read) => list.copy(read.get(value)),
      });
      const checked = def.state.define<boolean>('checked', { initialize: () => false });
      const indeterminate = def.state.define<boolean>('indeterminate', { initialize: () => false });
      const focused = def.state.define<boolean>('groupFocused', { initialize: () => false });
      const mounted = def.state.define<boolean>('groupMounted', { initialize: () => false });
      // Every item of a disabled group is disabled.
      const focusSelf = def.action('focusSelf', (run) => {
        const items = run.anatomy.order
          .partsOf(CHECKBOX_GROUP_FAMILY, 'item')
          .where('disabled', false);
        if (items.length > 0) items.at(0).focusSelf();
      });
      def.expose.state('checked', checked);
      def.expose.state('indeterminate', indeterminate);
      const policy = setupFieldPolicy(def, props);
      def.expose.state('disabled', policy.disabled);
      def.expose.state('readOnly', policy.readOnly);
      const accessible = asAccessible();
      accessible.role('group');
      accessible.state('disabled', policy.disabled);
      accessible.name(props.ariaLabel);
      def.context.provide(CHECKBOX_GROUP_CONTEXT, (read) => ({
        value: list.copy(read.get(value)),
        disabled: read.get(policy.disabled),
        readOnly: read.get(policy.readOnly),
        checked: read.get(checked),
        indeterminate: read.get(indeterminate),
      }));

      const count = (run: ActionContext) => {
        const enabled = run.anatomy.order
          .partsOf(CHECKBOX_GROUP_FAMILY, 'item')
          .where('groupDisabled', false)
          .values('groupValue');
        const chosen = list.length(list.retain(enabled, run.get(value)));
        const all = list.length(enabled) > 0 && chosen === list.length(enabled);
        run.set(checked, all);
        run.set(indeterminate, chosen > 0 && !all);
      };
      const countItems = def.action('countGroupItems', count);

      // An owner may accept a choice after the event. The Field hears of it once, from the value it
      // had before the first of the choices that are still open.
      const before = def.state.define<string[]>('reportBefore', { initialize: () => [] });
      const waiting = def.state.define<boolean>('reportWaiting', { initialize: () => false });
      const reportTick = def.state.define<number>('reportTick', { initialize: () => 0 });
      const reportLater = def.task<[], void>(
        'reportGroupChange',
        { policy: 'latest', lifetime: 'view' },
        async (task) => {
          const waited = await task.await(delay, 0);
          if (waited.kind === 'ok') task.set(reportTick, task.get(reportTick) + 1);
        }
      );
      const forgetReport = (run: ActionContext) => {
        run.cancel(reportLater);
        run.set(waiting, false);
      };
      // The owner hears of a request after the group has followed it, unless its view is gone by then.
      const valueChange = def.expose.event<{ value: string[] }>('valueChange');
      const views = def.state.define<number>('groupViews', { initialize: () => 0 });
      const asked = def.state.define<string[]>('askedSelection', { initialize: () => [] });
      const askedView = def.state.define<number>('askedView', { initialize: () => 0 });
      const requests = def.state.define<number>('groupRequests', { initialize: () => 0 });
      const tellOwner = (run: ActionContext, next: readonly string[]) => {
        run.set(asked, list.copy(next));
        run.set(askedView, run.get(views));
        run.set(requests, run.get(requests) + 1);
      };
      def.observe(
        requests,
        def.action('reportGroupRequest', (run) => {
          if (run.get(mounted) && run.get(askedView) === run.get(views))
            run.emit(valueChange, { value: list.copy(run.get(asked)) });
        })
      );
      const resetValue = def.action<[], boolean>('resetValue', (run) => {
        if (!run.get(mounted)) return false;
        forgetReport(run);
        const initial = list.copy(run.get(initialValue));
        if (run.get(props.value).kind === 'omitted') {
          run.set(value, initial);
          count(run);
        } else tellOwner(run, initial);
        return true;
      });
      def.expose.action('resetValue', resetValue);
      const field = setupFieldControl<string[]>(
        def,
        {
          reset: resetValue,
          focus: focusSelf,
          value,
          initialValue,
          focused,
          composing: def.derive<boolean>('groupComposing', () => false),
          disabled: props.disabled,
          readOnly: props.readOnly,
          required: props.required,
        },
        policy
      );
      def.observe(
        reportTick,
        def.action('deliverGroupChange', (run) => {
          if (!run.get(waiting)) return;
          run.set(waiting, false);
          if (!sameSelection(run.get(before), run.get(value))) field.notify(run, 'change');
        })
      );

      const request = (run: ActionContext, next: string[]) => {
        const previous = run.get(value);
        tellOwner(run, next);
        if (run.get(props.value).kind === 'omitted') {
          run.set(value, next);
          count(run);
          field.notify(run, 'change');
          return;
        }
        if (!run.get(waiting)) run.set(before, list.copy(previous));
        run.set(waiting, true);
        run.start(reportLater);
      };
      const refuses = (run: ActionContext) =>
        !run.get(mounted) || run.get(policy.disabled) || run.get(policy.readOnly);
      def.expose.action(
        'requestToggle',
        def.action<[string], boolean>('requestToggle', (run, key) => {
          if (refuses(run)) return false;
          const items = run.anatomy.order
            .partsOf(CHECKBOX_GROUP_FAMILY, 'item')
            .where('groupValue', key);
          if (items.length !== 1 || items.at(0).get('groupDisabled')) return false;
          const current = run.get(value);
          request(
            run,
            list.contains(current, key) ? list.without(current, key) : list.append(current, key)
          );
          return true;
        })
      );
      def.expose.action(
        'requestAll',
        def.action<[], boolean>('requestAll', (run) => {
          if (refuses(run)) return false;
          const items = run.anatomy.order.partsOf(CHECKBOX_GROUP_FAMILY, 'item');
          const enabled = items.where('groupDisabled', false).values('groupValue');
          if (list.length(enabled) === 0) return false;
          if (list.length(list.unique(items.values('groupValue'))) !== items.length) return false;
          const current = run.get(value);
          request(
            run,
            run.get(checked)
              ? list.withoutAll(current, enabled)
              : list.unique(list.concat(current, enabled))
          );
          return true;
        })
      );
      def.expose.action(
        'getValue',
        def.action('getValue', (run) => list.copy(run.get(value)))
      );

      // The host reports the end of one focus before the start of the next. Read both afterwards, so
      // that a step between two items is no blur of the group.
      const focusTick = def.state.define<number>('focusTick', { initialize: () => 0 });
      const readFocusLater = def.task<[], void>(
        'readGroupFocus',
        { policy: 'latest', lifetime: 'view' },
        async (task) => {
          const waited = await task.await(delay, 0);
          if (waited.kind === 'ok') task.set(focusTick, task.get(focusTick) + 1);
        }
      );
      def.observe(
        focusTick,
        def.action('readGroupFocus', (run) => {
          const now =
            run.anatomy.order.partsOf(CHECKBOX_GROUP_FAMILY, 'item').where('focused', true).length >
              0 ||
            run.anatomy.order.partsOf(CHECKBOX_GROUP_FAMILY, 'all').where('focused', true).length >
              0;
          const left = run.get(focused) && !now;
          run.set(focused, now);
          if (left) field.notify(run, 'blur');
        })
      );
      def.expose.action(
        '__focus',
        def.action('groupFocusMoved', (run) => {
          if (run.get(mounted)) run.start(readFocusLater);
        })
      );
      def.expose.action('focusSelf', focusSelf);
      asControlLabel().target(focusSelf, FIELD_LABEL_PAIR);

      def.expose.action('__itemsChanged', countItems);
      def.anatomy.subscribeParts(
        CHECKBOX_GROUP_FAMILY,
        'item',
        def.action('groupItemsMoved', (run) => {
          count(run);
          if (run.get(mounted)) run.start(readFocusLater);
        })
      );
      def.observe(
        props.value,
        def.action('takeGroupValue', (run) => {
          const next = run.get(props.value);
          if (next.kind === 'present') run.set(value, list.unique(next.value));
          count(run);
        })
      );
      def.observe(
        [policy.disabled, policy.readOnly],
        def.action('forgetGroupReport', forgetReport)
      );
      def.lifecycle.onMounted(
        def.action('mountGroup', (run) => {
          run.set(mounted, true);
          run.set(focused, false);
          count(run);
        })
      );
      def.lifecycle.onUnmounted(
        def.action('unmountGroup', (run) => {
          run.set(mounted, false);
          run.set(views, run.get(views) + 1);
          forgetReport(run);
        })
      );
      return {
        checked,
        indeterminate,
        disabled: policy.disabled,
        readOnly: policy.readOnly,
        render: (renderer: Renderer) => renderer.slot(),
      };
    },
    projectHandle(captured) {
      return {
        ...captured,
        render: (renderer: Renderer) => renderer.slot(),
      } as unknown as CheckboxGroupRootHookResult;
    },
  });

const checkboxGroupRoot = definePrototype({
  name: 'base-checkbox-group-root',
  setup() {
    asCheckboxGroupRoot();
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
export default checkboxGroupRoot;
