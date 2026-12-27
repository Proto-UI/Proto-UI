import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asToolbarRoot } from '@proto.ui/prototypes-base/toolbar';
import { setupShadcnStyleScope04 } from '../style-scope/authoring';
import { SHADCN_STYLE_IDS, type ShadcnStyleId } from '../style-scope/ids';

const ROOT_VARIANTS = ['default', 'ghost'] as const;

const ROOT_RADIUS_HORIZONTAL = {
  vega: 'rounded-lg',
  nova: 'rounded-xl',
  maia: 'rounded-[var(--pui-radius-4xl)]',
  lyra: 'rounded-none',
  mira: 'rounded-lg',
  luma: 'rounded-[var(--pui-radius-4xl)]',
  sera: 'rounded-none',
  rhea: 'rounded-[var(--pui-radius-2xl)]',
  'new-york-v4': 'rounded-lg',
} as const satisfies Record<ShadcnStyleId, string>;

const ROOT_RADIUS_VERTICAL = {
  vega: 'rounded-lg',
  nova: 'rounded-xl',
  maia: 'rounded-2xl',
  lyra: 'rounded-none',
  mira: 'rounded-lg',
  luma: 'rounded-2xl',
  sera: 'rounded-none',
  rhea: 'rounded-[var(--pui-radius-2xl)]',
  'new-york-v4': 'rounded-lg',
} as const satisfies Record<ShadcnStyleId, string>;

const toolbarRoot = definePrototype({
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'flex',
        vue3: 'flex',
        vue2: 'flex',
        'web-components': 'flex',
        gpui: 'row',
        flutter: 'row',
      },
    },
  },
  name: 'shadcn-toolbar-root',
  setup(def) {
    const props = def.props.define({
      variant: { type: 'enum', options: ROOT_VARIANTS, default: 'default', empty: 'fallback' },
    });

    const { disabled, orientation } = asToolbarRoot();
    const scope = setupShadcnStyleScope04(def);
    const style = def.derive<ShadcnStyleId>('shadcnToolbarRootStyle', (read) => {
      const next = read.get(scope);
      return next === 'inherit' ? 'rhea' : next;
    });

    def.rule({
      when: () => true,
      style: tw('flex w-fit min-w-0 gap-1 text-foreground'),
    });
    def.rule({
      when: (read) => read.get(orientation) === 'horizontal',
      style: tw('flex-row items-center'),
    });
    def.rule({
      when: (read) => read.get(orientation) === 'vertical',
      style: tw('flex-col items-stretch'),
    });
    def.rule({
      when: (read) => read.get(props.variant) === 'default',
      style: tw('border border-border bg-background p-1 shadow-xs'),
    });
    def.rule({
      when: (read) => read.get(props.variant) === 'ghost',
      style: tw('border border-transparent bg-transparent p-0 shadow-none'),
    });
    for (let i = 0; i < SHADCN_STYLE_IDS.length; i++) {
      const profile = SHADCN_STYLE_IDS[i]!;
      def.rule({
        when: (read) =>
          read.get(props.variant) === 'default' &&
          read.get(style) === profile &&
          read.get(orientation) === 'horizontal',
        style: tw(ROOT_RADIUS_HORIZONTAL[profile]),
      });
      def.rule({
        when: (read) =>
          read.get(props.variant) === 'default' &&
          read.get(style) === profile &&
          read.get(orientation) === 'vertical',
        style: tw(ROOT_RADIUS_VERTICAL[profile]),
      });
    }
    def.rule({
      when: (read) => read.get(props.variant) === 'default' && read.get(disabled),
      style: tw('bg-muted/50'),
    });
    return (r) => r.slot();
  },
});

export default toolbarRoot;
