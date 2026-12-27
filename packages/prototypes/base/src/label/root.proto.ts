import {
  asControlLabel,
  defineAsHook,
  definePrototype,
  tw,
  type AsHook,
  type PropHandle,
} from '@proto.ui/core/authoring';

export interface LabelRootHookResult {
  readonly naming: PropHandle<boolean>;
  readonly activation: PropHandle<boolean>;
  readonly selection: PropHandle<'policy' | 'auto' | 'text' | 'none'>;
}

export const asLabelRoot: AsHook<LabelRootHookResult> = defineAsHook<LabelRootHookResult>({
  name: 'as-label-root',
  setup(def) {
    const props = def.props.define({
      naming: { type: 'boolean', empty: 'fallback', default: true },
      activation: { type: 'boolean', empty: 'fallback', default: true },
      selection: {
        type: 'enum',
        options: ['policy', 'auto', 'text', 'none'],
        empty: 'fallback',
        default: 'policy',
      },
    });

    asControlLabel().label({
      naming: props.naming,
      activation: props.activation,
    });

    def.rule({
      when: (read) => read.get(props.selection) === 'policy' && read.get(props.activation),
      style: tw('select-none'),
    });
    // Explicit overrides are subject-local affordance declarations, not a second
    // selection state machine; the shared semantic group keeps them last-wins.
    def.rule({
      when: (read) => read.get(props.selection) === 'auto',
      style: tw('select-auto'),
    });
    def.rule({
      when: (read) => read.get(props.selection) === 'text',
      style: tw('select-text'),
    });
    def.rule({
      when: (read) => read.get(props.selection) === 'none',
      style: tw('select-none'),
    });

    return props;
  },
});

export const labelRoot = definePrototype({
  rootSurface: {
    resolution: { kind: 'declared', tag: 'span' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'inline',
        vue3: 'inline',
        vue2: 'inline',
        'web-components': 'inline',
        gpui: 'box',
        flutter: 'box',
      },
    },
  },
  name: 'base-label-root',
  setup() {
    asLabelRoot();
    return (r) => r.slot();
  },
});

export default labelRoot;
