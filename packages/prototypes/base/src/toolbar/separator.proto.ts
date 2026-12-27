import {
  asAccessible,
  defineAsHook,
  definePrototype,
  type ActionContext,
  type AsHook,
} from '@proto.ui/core/authoring';
import { TOOLBAR_CONTEXT, TOOLBAR_FAMILY, type ToolbarOrientation } from './shared';
import type { ToolbarSeparatorHookResult } from './types';

export const asToolbarSeparator: AsHook<ToolbarSeparatorHookResult> =
  defineAsHook<ToolbarSeparatorHookResult>({
    name: 'as-toolbar-separator',
    setup(def) {
      def.anatomy.claim(TOOLBAR_FAMILY, { role: 'separator' });
      const orientation = def.state.define<ToolbarOrientation>('orientation', {
        initialize: () => 'vertical',
      });
      const context = def.context.consumeOptional(TOOLBAR_CONTEXT);

      const syncFromContext = (run: ActionContext) => {
        const consumed = run.get(context);
        if (consumed.kind === 'some') {
          run.set(
            orientation,
            consumed.value.orientation === 'horizontal' ? 'vertical' : 'horizontal'
          );
          return;
        }
        run.set(orientation, 'vertical');
      };

      const syncContext = def.action('syncContext', (run) => {
        syncFromContext(run);
      });

      def.observe(context, syncContext);
      def.lifecycle.onCreated(syncContext);
      def.anatomy.subscribeParts(TOOLBAR_FAMILY, 'root', (run, parts) => {
        if (parts.length > 0) syncFromContext(run);
      });

      const a11y = asAccessible();
      a11y.role('separator');
      a11y.state('orientation', orientation);

      return { orientation };
    },
    projectHandle(_captured, setupResult) {
      return {
        ...setupResult,
        render: () => null,
      } as ToolbarSeparatorHookResult;
    },
  });

const toolbarSeparator = definePrototype({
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
  name: 'base-toolbar-separator',
  setup() {
    asToolbarSeparator();
    return () => null;
  },
});

export default toolbarSeparator;
