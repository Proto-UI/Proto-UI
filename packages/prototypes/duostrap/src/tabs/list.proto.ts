import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asTabsList, type TabsListProps } from '@proto.ui/prototypes-base/tabs';
import { DUOSTRAP_TABS_LIST_VARIANT } from './variant-context';

export { DUOSTRAP_TABS_LIST_VARIANT };

export type FamilyTabsListProps = TabsListProps & {
  appearance?: 'default' | 'underline';
  variant?: 'default' | 'line';
};

const tabsList = definePrototype({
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
  name: 'duostrap-tabs-list',
  setup(def) {
    const props = def.props.define({
      appearance: {
        type: 'enum',
        options: ['default', 'underline'] as const,
        default: 'default',
        empty: 'fallback',
      },
      variant: {
        type: 'enum',
        options: ['default', 'line'] as const,
        default: 'default',
        empty: 'fallback',
      },
    });
    const { orientation } = asTabsList();
    const colorScheme = def.meta.preference('preference.colorScheme');
    def.context.provide(DUOSTRAP_TABS_LIST_VARIANT, (read) => ({
      variant: read.get(props.variant),
    }));
    def.rule({
      when: (read) =>
        read.get(props.appearance) === 'default' &&
        read.get(props.variant) === 'default' &&
        read.get(orientation) === 'horizontal',
      style: tw('flex w-full min-w-0 max-w-full flex-wrap items-end border-b border-[#ddd]'),
    });
    def.rule({
      when: (read) =>
        read.get(props.appearance) === 'default' &&
        read.get(props.variant) === 'default' &&
        read.get(orientation) === 'vertical',
      style: tw('flex min-w-0 shrink-0 flex-col items-stretch border-r border-[#ddd]'),
    });
    def.rule({
      when: (read) =>
        read.get(props.appearance) === 'default' &&
        read.get(props.variant) === 'default' &&
        read.get(colorScheme) === 'dark',
      style: tw('border-border'),
    });
    def.rule({
      when: (read) =>
        read.get(props.appearance) === 'default' &&
        read.get(props.variant) === 'line' &&
        read.get(orientation) === 'horizontal',
      style: tw(
        'flex w-full min-w-0 h-auto flex-nowrap items-center justify-start gap-6 overflow-x-auto border-0 border-b border-border rounded-none bg-transparent p-0 text-muted-foreground shadow-none'
      ),
    });
    def.rule({
      when: (read) =>
        read.get(props.appearance) === 'default' &&
        read.get(props.variant) === 'line' &&
        read.get(orientation) === 'vertical',
      style: tw(
        'flex min-w-0 shrink-0 h-auto flex-col items-stretch justify-start gap-2 border-0 border-r border-border rounded-none bg-transparent p-0 text-muted-foreground shadow-none'
      ),
    });
    def.rule({
      when: (read) =>
        read.get(props.appearance) === 'underline' && read.get(orientation) === 'horizontal',
      style: tw(
        'flex w-full min-w-0 h-auto flex-nowrap items-center justify-start gap-6 overflow-x-auto border-0 rounded-none bg-transparent p-0 text-muted-foreground shadow-none'
      ),
    });
    def.rule({
      when: (read) =>
        read.get(props.appearance) === 'underline' && read.get(orientation) === 'vertical',
      style: tw(
        'flex min-w-0 shrink-0 h-auto flex-col items-stretch justify-start gap-2 border-0 rounded-none bg-transparent p-0 text-muted-foreground shadow-none'
      ),
    });
    return (r) => r.slot();
  },
});

export default tabsList;
