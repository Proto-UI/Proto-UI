import { asAccessible, defineAsHook, definePrototype, type AsHook } from '@proto.ui/core/authoring';
import { TABS_AUTHORING_CONTEXT, TABS_FAMILY } from './shared';
import type { TabsRootHookResult } from './types';

export const asTabsRoot: AsHook<TabsRootHookResult> = defineAsHook<TabsRootHookResult>({
  name: 'as-tabs-root',
  setup(def) {
    def.anatomy.claim(TABS_FAMILY, { role: 'root' });
    const props = def.props.define({
      value: { type: 'string', optional: true },
      defaultValue: { type: 'string', default: '' },
      orientation: { type: 'enum', options: ['horizontal', 'vertical'], default: 'horizontal' },
      activationMode: { type: 'enum', options: ['automatic', 'manual'], default: 'automatic' },
    });
    const value = def.state.define<string>('value', {
      initialize: (read) => {
        const controlled = read.get(props.value);
        return controlled.kind === 'present' ? controlled.value : read.get(props.defaultValue);
      },
    });
    const activeValue = def.state.define<string>('activeValue', {
      initialize: (read) => {
        const controlled = read.get(props.value);
        return controlled.kind === 'present' ? controlled.value : read.get(props.defaultValue);
      },
    });
    const pendingDefaultValue = def.state.define<string>('pendingDefaultValue', {
      initialize: (read) =>
        read.get(props.value).kind === 'omitted' ? read.get(props.defaultValue) : '',
    });
    const pendingControlledActive = def.state.define<string>('pendingControlledActive', {
      initialize: (read) => {
        const controlled = read.get(props.value);
        return controlled.kind === 'present' ? controlled.value : '';
      },
    });
    const relabelled = def.state.define<number>('relabelled', { initialize: () => 0 });
    const valueChange = def.expose.event<{ value: string }>('valueChange');
    def.context.provide(TABS_AUTHORING_CONTEXT, (read) => ({
      value: read.get(value),
      activeValue: read.get(activeValue),
      orientation: read.get(props.orientation),
      activationMode: read.get(props.activationMode),
      controlled: read.get(props.value).kind === 'present',
      relabelled: read.get(relabelled),
    }));

    const validateSelection = def.action('validateSelection', (run) => {
      const parts = run.anatomy.order.partsOf(TABS_FAMILY, 'trigger');
      const enabled = parts.where('disabled', false);
      const isControlled = run.get(props.value).kind === 'present';
      const pending = isControlled
        ? run.get(pendingControlledActive)
        : run.get(pendingDefaultValue);
      const pendingFound = pending !== '' && parts.indexOfState('value', pending) >= 0;
      const enabledPending =
        pending !== '' && enabled.indexOfState('value', pending) >= 0 ? pending : '';
      if (pendingFound) {
        if (isControlled) run.set(pendingControlledActive, '');
        else run.set(pendingDefaultValue, '');
      }
      const currentValue = run.get(value);
      const valueEnabled = currentValue !== '' && enabled.indexOfState('value', currentValue) >= 0;
      const currentActive = run.get(activeValue);
      const activeEnabled =
        currentActive !== '' && enabled.indexOfState('value', currentActive) >= 0;
      const firstEnabled = enabled.length > 0 ? enabled.at(0).get('value') : '';
      const fallback = valueEnabled || firstEnabled === '' ? currentValue : firstEnabled;
      const preferredActive = enabledPending === '' ? fallback : enabledPending;
      const nextValue = isControlled ? currentValue : preferredActive;
      if (nextValue !== currentValue) run.set(value, nextValue);
      if (enabledPending !== '' || !activeEnabled) {
        run.set(activeValue, preferredActive);
      }
    });
    const setActiveValue = def.action<[string], void>('setActiveValue', (run, requested) => {
      if (requested === '') return;
      run.set(pendingDefaultValue, '');
      run.set(pendingControlledActive, '');
      run.set(activeValue, requested);
    });
    const requestValue = def.action<[string], void>('requestValue', (run, requested) => {
      if (requested === '') return;
      const parts = run.anatomy.order.partsOf(TABS_FAMILY, 'trigger');
      const selected = parts.where('value', requested);
      if (selected.length === 0 || selected.at(0).get('disabled')) return;
      run.set(pendingDefaultValue, '');
      run.set(pendingControlledActive, '');
      run.set(activeValue, requested);
      if (requested === run.get(value)) return;
      if (run.get(props.value).kind === 'omitted') run.set(value, requested);
      run.emit(valueChange, { value: requested });
    });
    const syncProps = def.action('syncProps', (run) => {
      const prevValue = run.get(value);
      const controlled = run.get(props.value);
      const isControlled = controlled.kind === 'present';
      const parts = run.anatomy.order.partsOf(TABS_FAMILY, 'trigger');
      const enabled = parts.where('disabled', false);
      const nextValue = controlled.kind === 'present' ? controlled.value : prevValue;
      const hasFocused = parts.where('focused', true).length > 0;
      const resetControlledActive =
        isControlled &&
        nextValue !== prevValue &&
        (run.get(props.activationMode) === 'automatic' || !hasFocused);
      const nextActive = resetControlledActive ? nextValue : run.get(activeValue);
      const nextPendingControlled = isControlled
        ? resetControlledActive
          ? nextValue
          : run.get(pendingControlledActive)
        : '';
      const nextPendingDefault = isControlled ? '' : run.get(pendingDefaultValue);
      if (isControlled) {
        run.set(pendingDefaultValue, '');
        run.set(value, nextValue);
        if (resetControlledActive) {
          run.set(activeValue, nextActive);
          run.set(pendingControlledActive, nextPendingControlled);
        }
      } else {
        run.set(pendingControlledActive, '');
      }
      const pending = isControlled ? nextPendingControlled : nextPendingDefault;
      const pendingFound = pending !== '' && parts.indexOfState('value', pending) >= 0;
      const enabledPending =
        pending !== '' && enabled.indexOfState('value', pending) >= 0 ? pending : '';
      if (pendingFound) {
        if (isControlled) run.set(pendingControlledActive, '');
        else run.set(pendingDefaultValue, '');
      }
      const valueEnabled = nextValue !== '' && enabled.indexOfState('value', nextValue) >= 0;
      const activeEnabled = nextActive !== '' && enabled.indexOfState('value', nextActive) >= 0;
      const firstEnabled = enabled.length > 0 ? enabled.at(0).get('value') : '';
      const fallback = valueEnabled || firstEnabled === '' ? nextValue : firstEnabled;
      const preferredActive = enabledPending === '' ? fallback : enabledPending;
      const resolvedValue = isControlled ? nextValue : preferredActive;
      if (resolvedValue !== nextValue) run.set(value, resolvedValue);
      if (enabledPending !== '' || !activeEnabled) {
        run.set(activeValue, preferredActive);
      }
    });
    def.observe([props.value, props.orientation, props.activationMode], syncProps);
    def.lifecycle.onCreated(syncProps);
    def.anatomy.subscribeParts(TABS_FAMILY, 'trigger', validateSelection);

    const accessible = asAccessible();
    accessible.role('group');
    def.expose.state('value', value);
    def.expose.action('requestValue', requestValue);
    def.expose.action('setActiveValue', setActiveValue);
    def.expose.action('validateSelection', validateSelection);
    def.expose.action(
      'relabel',
      def.action('relabel', (run) => run.set(relabelled, run.get(relabelled) + 1))
    );
    def.expose.state('activeValue', activeValue);
    const orientation = def.derive('orientation', (read) => read.get(props.orientation));
    def.expose.state('orientation', orientation);
    def.expose.state(
      'activationMode',
      def.derive('activationMode', (read) => read.get(props.activationMode))
    );
    return { value, orientation, valueChange };
  },
});

const tabsRoot = definePrototype({
  name: 'base-tabs-root',
  setup() {
    asTabsRoot();
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default tabsRoot;
