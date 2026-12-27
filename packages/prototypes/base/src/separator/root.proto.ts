import {
  asAccessible,
  defineAsHook,
  definePrototype,
  type AsHook,
  type PropHandle,
} from '@proto.ui/core/authoring';

export type SeparatorOrientation = 'horizontal' | 'vertical';

export interface SeparatorRootHookResult {
  readonly orientation: PropHandle<SeparatorOrientation>;
  readonly decorative: PropHandle<boolean>;
}

// P-BASE-SEPARATOR-NO-INTERACTION: this protocol declares no focus, event, or command channel.
export const asSeparatorRoot: AsHook<SeparatorRootHookResult> =
  defineAsHook<SeparatorRootHookResult>({
    name: 'as-separator-root',
    setup(def) {
      const accessible = asAccessible();
      // P-BASE-SEPARATOR-ORIENTATION, P-BASE-SEPARATOR-DECORATIVE
      const props = def.props.define({
        orientation: {
          type: 'enum',
          empty: 'fallback',
          options: ['horizontal', 'vertical'],
          default: 'horizontal',
        },
        decorative: {
          type: 'boolean',
          empty: 'fallback',
          default: true,
        },
      });

      const role = def.derive<'' | 'separator'>('role', (read) =>
        read.get(props.decorative) ? '' : 'separator'
      );
      const a11yOrientation = def.derive<'' | SeparatorOrientation>('a11yOrientation', (read) =>
        read.get(props.decorative) ? '' : read.get(props.orientation)
      );

      // P-BASE-SEPARATOR-ORIENTATION
      def.expose.state('orientation', props.orientation);
      def.expose.state('decorative', props.decorative);
      // P-BASE-SEPARATOR-DECORATIVE, P-BASE-SEPARATOR-SEMANTIC
      accessible.role(role);
      accessible.state('orientation', a11yOrientation);
      accessible.tree({ hidden: props.decorative });

      return props;
    },
    projectHandle(_captured, setupResult) {
      return { ...setupResult, render: () => null } as SeparatorRootHookResult;
    },
  });

export const separatorRoot = definePrototype({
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
  name: 'base-separator-root',
  setup() {
    asSeparatorRoot();
    // P-BASE-SEPARATOR-CONTENTLESS: a separator cannot hide authored descendants.
    return () => null;
  },
});

export default separatorRoot;
