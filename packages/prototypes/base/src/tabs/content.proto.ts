import {
  asAccessible,
  defineAsHook,
  definePrototype,
  tw,
  type AsHook,
} from '@proto.ui/core/authoring';
import { TABS_AUTHORING_CONTEXT, TABS_FAMILY, type TabsContextValue } from './shared';
import type { TabsContentHookResult } from './types';

export const asTabsContent: AsHook<TabsContentHookResult> = defineAsHook<TabsContentHookResult>({
  name: 'as-tabs-content',
  setup(def) {
    def.anatomy.claim(TABS_FAMILY, { role: 'content' });
    const props = def.props.define({
      value: { type: 'string', default: '' },
      keepMounted: { type: 'boolean', default: false },
    });
    const current = def.state.define<boolean>('current', { initialize: () => false });
    const hidden = def.state.define<boolean>('hidden', { initialize: () => true });
    const relationshipKey = def.state.define<string>('relationshipKey', {
      initialize: (read) => read.get(props.value),
    });
    const context = def.context.consume(TABS_AUTHORING_CONTEXT);
    const sync = def.action('syncContext', (run) => {
      const next: TabsContextValue = run.get(context);
      const own = run.get(props.value);
      run.set(relationshipKey, own);
      const isCurrent = own !== '' && own === next.value;
      run.set(current, isCurrent);
      run.set(hidden, !isCurrent);
    });
    def.observe([context, props.value], sync);
    def.lifecycle.onCreated(sync);
    def.view.focusEntry({ strategy: 'descendant-first', fallback: 'self', disabled: hidden });
    const accessible = asAccessible();
    accessible.part(TABS_FAMILY, { key: relationshipKey });
    accessible.role('tabpanel');
    accessible.state('hidden', hidden);
    accessible.relation('labelledBy', {
      target: { kind: 'part', family: TABS_FAMILY, role: 'trigger', key: relationshipKey },
    });
    const present = def.derive(
      'present',
      (read) => read.get(props.keepMounted) || read.get(current)
    );
    def.view.presence({ present, mode: 'immediate' });
    def.rule({ when: (read) => read.get(hidden), style: tw('hidden') });
    def.expose.state('value', props.value);
    def.expose.state('current', current);
    def.expose.state('hidden', hidden);
    return { current, hidden };
  },
});

const tabsContent = definePrototype({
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
  name: 'base-tabs-content',
  setup() {
    asTabsContent();
    return (r) => r.slot();
  },
});

export default tabsContent;
