import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asTabsList, type TabsListProps } from '@proto.ui/prototypes-base/tabs';
import { LIQUID_GLASS_TABS_LIST_VARIANT } from './variant-context';

export { LIQUID_GLASS_TABS_LIST_VARIANT };

export type FamilyTabsListProps = TabsListProps & {
  appearance?: 'default' | 'underline';
  variant?: 'default' | 'line';
  material?: 'auto' | 'opaque';
  prominence?: 'regular' | 'prominent';
};

const tabsList = definePrototype({
  name: 'liquid-glass-tabs-list',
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
      material: {
        type: 'enum',
        options: ['auto', 'opaque'] as const,
        default: 'auto',
        empty: 'fallback',
      },
      prominence: {
        type: 'enum',
        options: ['regular', 'prominent'] as const,
        default: 'regular',
        empty: 'fallback',
      },
    });
    const { orientation } = asTabsList();
    def.context.provide(LIQUID_GLASS_TABS_LIST_VARIANT, (read) => ({
      variant: read.get(props.variant),
    }));

    def.rule({
      when: (read) =>
        read.get(props.appearance) === 'default' && read.get(props.variant) === 'default',
      style: tw(
        'inline-flex w-fit max-w-full overflow-x-auto items-center gap-1 border border-border bg-secondary p-1 text-secondary-foreground ring-1 ring-inset ring-foreground/10 shadow-sm'
      ),
    });
    def.rule({
      when: (read) =>
        read.get(props.appearance) === 'default' &&
        read.get(props.variant) === 'default' &&
        read.get(orientation) === 'horizontal',
      style: tw('rounded-full'),
    });
    def.rule({
      when: (read) =>
        read.get(props.appearance) === 'default' &&
        read.get(props.variant) === 'default' &&
        read.get(orientation) === 'vertical',
      style: tw('shrink-0 flex-col items-stretch rounded-2xl'),
    });
    def.rule({
      when: (read) =>
        read.get(props.appearance) === 'default' &&
        read.get(props.variant) === 'default' &&
        read.get(props.prominence) === 'prominent',
      style: tw('bg-muted text-foreground border-primary/40 ring-primary/20'),
    });
    def.rule({
      when: (read) =>
        read.get(props.appearance) === 'default' &&
        read.get(props.variant) === 'line' &&
        read.get(orientation) === 'horizontal',
      style: tw(
        'flex w-full min-w-0 h-auto flex-nowrap items-center justify-start gap-6 overflow-x-auto border-0 rounded-none bg-transparent p-0 text-muted-foreground shadow-none'
      ),
    });
    def.rule({
      when: (read) =>
        read.get(props.appearance) === 'default' &&
        read.get(props.variant) === 'line' &&
        read.get(orientation) === 'vertical',
      style: tw(
        'flex min-w-0 shrink-0 h-auto flex-col items-stretch justify-start gap-2 border-0 rounded-none bg-transparent p-0 text-muted-foreground shadow-none'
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

    // Only the navigation List declares Liquid Glass material; Trigger/Content stay non-glass to avoid glass-on-glass stacking.
    def.view.material({
      source: { kind: 'in-app-backdrop' },
    });
    def.rule({
      when: (read) =>
        read.get(props.appearance) === 'default' &&
        read.get(props.variant) === 'default' &&
        read.get(props.material) === 'auto' &&
        read.get(props.prominence) === 'regular',
      material: { intent: 'liquid-glass', variant: 'regular' },
    });
    def.rule({
      when: (read) =>
        read.get(props.appearance) === 'default' &&
        read.get(props.variant) === 'default' &&
        read.get(props.material) === 'auto' &&
        read.get(props.prominence) === 'prominent',
      material: {
        intent: 'liquid-glass',
        variant: 'regular',
        tint: 'style-fill',
      },
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default tabsList;
