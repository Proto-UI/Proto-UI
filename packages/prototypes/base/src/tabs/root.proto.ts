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
    const valueChange = def.expose.event<{ value: string }>('valueChange');
    def.context.provide(TABS_AUTHORING_CONTEXT, (read) => ({
      value: read.get(value),
      activeValue: read.get(activeValue),
      orientation: read.get(props.orientation),
      activationMode: read.get(props.activationMode),
      controlled: read.get(props.value).kind === 'present',
    }));

    const validateSelection = def.action('validateSelection', (run) => {
      const parts = run.anatomy.order.partsOf(TABS_FAMILY, 'trigger');
      const current = run.get(value);
      const enabled = parts.where('disabled', false);
      const firstEnabled = enabled.length === 0 ? '' : enabled.at(0).get('value');
      const currentEnabled = enabled.indexOfState('value', current) >= 0;
      if (!currentEnabled && firstEnabled !== '') {
        if (run.get(props.value).kind === 'omitted') run.set(value, firstEnabled);
        run.set(activeValue, firstEnabled);
        run.emit(valueChange, { value: firstEnabled });
      }
    });
    const requestValue = def.action<[string], void>('requestValue', (run, requested) => {
      if (requested === '') return;
      const parts = run.anatomy.order.partsOf(TABS_FAMILY, 'trigger');
      const selected = parts.where('value', requested);
      if (selected.length === 0 || selected.at(0).get('disabled')) return;
      run.set(activeValue, requested);
      if (run.get(props.value).kind === 'omitted') run.set(value, requested);
      run.emit(valueChange, { value: requested });
    });
    const syncProps = def.action('syncProps', (run) => {
      const controlled = run.get(props.value);
      if (controlled.kind === 'present') {
        run.set(value, controlled.value);
        run.set(activeValue, controlled.value);
      }
    });
    def.observe([props.value, props.orientation, props.activationMode], syncProps);
    def.lifecycle.onCreated(syncProps);
    def.anatomy.subscribeParts(TABS_FAMILY, 'trigger', validateSelection);

    const accessible = asAccessible();
    accessible.role('group');
    def.expose.state('value', value);
    def.expose.action('requestValue', requestValue);
    def.expose.state('activeValue', activeValue);
    def.expose.state(
      'orientation',
      def.derive('orientation', (read) => read.get(props.orientation))
    );
    def.expose.state(
      'activationMode',
      def.derive('activationMode', (read) => read.get(props.activationMode))
    );
    return { value, valueChange };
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
