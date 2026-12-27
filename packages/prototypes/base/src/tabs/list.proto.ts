import { asAccessible, defineAsHook, definePrototype, type AsHook } from '@proto.ui/core/authoring';
import { TABS_AUTHORING_CONTEXT, TABS_FAMILY } from './shared';
import type { TabsListHookResult } from './types';

export const asTabsList: AsHook<TabsListHookResult> = defineAsHook<TabsListHookResult>({
  name: 'as-tabs-list',
  setup(def) {
    def.anatomy.claim(TABS_FAMILY, { role: 'list' });
    const props = def.props.define({
      orientation: { type: 'enum', options: ['horizontal', 'vertical'], default: 'horizontal' },
      loop: { type: 'boolean', default: false },
      a11yLabel: { type: 'string', default: '' },
    });
    const orientation = def.state.define<'horizontal' | 'vertical'>('orientation', {
      initialize: (read) => read.get(props.orientation),
    });
    const label = def.state.define<string>('a11yLabel', {
      initialize: (read) => read.get(props.a11yLabel),
    });
    const context = def.context.consumeOptional(TABS_AUTHORING_CONTEXT);
    const roving = def.view.focusRoving({
      navigation: 'arrow',
      orientation,
      loop: props.loop,
      entry: 'manual',
    });
    const sync = def.action('syncContext', (run) => {
      const consumed = run.get(context);
      const nextOrientation =
        consumed.kind === 'some' ? consumed.value.orientation : run.get(props.orientation);
      run.set(orientation, nextOrientation);
      run.set(label, run.get(props.a11yLabel));
    });
    def.observe([context, props.orientation, props.a11yLabel], sync);
    def.lifecycle.onCreated(sync);

    const focusFirst = def.action('focusFirst', () => roving.focusFirst());
    const focusLast = def.action('focusLast', () => roving.focusLast());
    const focusNext = def.action('focusNext', () => roving.focusNext());
    const focusPrev = def.action('focusPrev', () => roving.focusPrev());
    const focusSelected = def.action('focusSelected', () => roving.focusSelected());

    const accessible = asAccessible();
    accessible.role('tablist');
    accessible.state('orientation', orientation);
    accessible.name(label);
    def.expose.state('orientation', orientation);
    def.expose.state('a11yLabel', label);
    def.expose.action('focusFirst', focusFirst);
    def.expose.action('focusLast', focusLast);
    def.expose.action('focusNext', focusNext);
    def.expose.action('focusPrev', focusPrev);
    def.expose.action('focusSelected', focusSelected);
    return { orientation, focusFirst, focusLast, focusNext, focusPrev, focusSelected };
  },
});

const tabsList = definePrototype({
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
  name: 'base-tabs-list',
  setup() {
    asTabsList();
    return (r) => r.slot();
  },
});

export default tabsList;
