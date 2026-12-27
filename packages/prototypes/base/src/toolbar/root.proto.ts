import { asAccessible, defineAsHook, definePrototype, type AsHook } from '@proto.ui/core/authoring';
import { TOOLBAR_CONTEXT, TOOLBAR_FAMILY, type ToolbarOrientation } from './shared';
import type { ToolbarRootHookResult } from './types';

export const asToolbarRoot: AsHook<ToolbarRootHookResult> = defineAsHook<ToolbarRootHookResult>({
  name: 'as-toolbar-root',
  setup(def) {
    def.anatomy.claim(TOOLBAR_FAMILY, { role: 'root' });
    const props = def.props.define({
      disabled: { type: 'boolean', default: false, empty: 'fallback' },
      orientation: {
        type: 'enum',
        options: ['horizontal', 'vertical'] as const,
        default: 'horizontal',
        empty: 'fallback',
      },
      loop: { type: 'boolean', default: true, empty: 'fallback' },
      a11yLabel: { type: 'string', default: '', empty: 'fallback' },
    });

    const disabled = def.state.define<boolean>('disabled', {
      initialize: (read) => read.get(props.disabled),
    });
    const orientation = def.state.define<ToolbarOrientation>('orientation', {
      initialize: (read) => read.get(props.orientation),
    });
    const label = def.state.define<string>('label', {
      initialize: (read) => read.get(props.a11yLabel),
    });
    const current = def.state.define<string>('current', {
      initialize: () => '',
    });

    const roving = def.view.focusRoving({
      navigation: 'arrow',
      orientation,
      loop: props.loop,
      entry: 'first',
    });

    def.context.provide(TOOLBAR_CONTEXT, (read) => ({
      disabled: read.get(disabled),
      current: read.get(current),
      orientation: read.get(orientation),
    }));

    const reconcileCurrent = def.action('reconcileCurrent', (run) => {
      const enabled = run.anatomy.order.partsOf(TOOLBAR_FAMILY, 'button').where('disabled', false);
      const activeId = run.get(current);
      if (activeId !== '' && enabled.indexOfId(activeId) >= 0) return;
      run.set(current, enabled.length > 0 ? enabled.at(0).id() : '');
    });

    const setCurrent = def.action<[string], void>('setCurrent', (run, requested) => {
      const enabled = run.anatomy.order.partsOf(TOOLBAR_FAMILY, 'button').where('disabled', false);
      const candidate = requested !== '' ? requested : run.get(current);
      if (candidate !== '' && enabled.indexOfId(candidate) >= 0) {
        run.set(current, candidate);
        return;
      }
      run.set(current, enabled.length > 0 ? enabled.at(0).id() : '');
    });

    const syncProps = def.action('syncProps', (run) => {
      run.set(disabled, run.get(props.disabled));
      run.set(orientation, run.get(props.orientation));
      run.set(label, run.get(props.a11yLabel));
      const enabled = run.anatomy.order.partsOf(TOOLBAR_FAMILY, 'button').where('disabled', false);
      const activeId = run.get(current);
      if (activeId === '' || enabled.indexOfId(activeId) < 0) {
        run.set(current, enabled.length > 0 ? enabled.at(0).id() : '');
      }
    });

    def.observe([props.disabled, props.orientation, props.loop, props.a11yLabel], syncProps);
    def.lifecycle.onCreated(syncProps);
    def.anatomy.subscribeParts(TOOLBAR_FAMILY, 'button', reconcileCurrent);

    const focusFirst = def.action('focusFirst', () => roving.focusFirst());
    const focusLast = def.action('focusLast', () => roving.focusLast());

    const a11y = asAccessible();
    a11y.role('toolbar');
    a11y.name(label);
    a11y.state('orientation', orientation);
    a11y.state('disabled', disabled);

    def.expose.state('disabled', disabled);
    def.expose.action('setCurrent', setCurrent);
    def.expose.action('focusFirst', focusFirst);
    def.expose.action('focusLast', focusLast);

    return { disabled, orientation, setCurrent, focusFirst, focusLast };
  },
});

const toolbarRoot = definePrototype({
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
  name: 'base-toolbar-root',
  setup() {
    asToolbarRoot();
    return (r) => r.slot();
  },
});

export default toolbarRoot;
