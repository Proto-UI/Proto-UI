import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asTabsList } from '@proto.ui/prototypes-base/tabs';
import { BRUTALIST_TABS_LIST_VARIANT } from './variant-context';

export { BRUTALIST_TABS_LIST_VARIANT };

const tabsList = definePrototype({
  name: 'brutalist-tabs-list',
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
    def.context.provide(BRUTALIST_TABS_LIST_VARIANT, (read) => ({
      variant: read.get(props.variant),
    }));
    def.rule({
      when: (read) =>
        read.get(props.appearance) === 'default' && read.get(props.variant) === 'default',
      style: tw(
        'inline-flex max-w-full overflow-x-auto gap-2 rounded-base border-2 border-black bg-background pl-1 pt-1 pr-2 pb-2 text-foreground shadow-[3px_3px_0_0_var(--pui-foreground)]'
      ),
    });
    def.rule({
      when: (read) =>
        read.get(props.appearance) === 'default' &&
        read.get(props.variant) === 'default' &&
        read.get(orientation) === 'horizontal',
      style: tw('h-14 items-center'),
    });
    def.rule({
      when: (read) =>
        read.get(props.appearance) === 'default' &&
        read.get(props.variant) === 'default' &&
        read.get(orientation) === 'vertical',
      style: tw('h-fit shrink-0 flex-col items-stretch'),
    });
    def.rule({
      when: (read) =>
        read.get(props.appearance) === 'default' &&
        read.get(props.variant) === 'line' &&
        read.get(orientation) === 'horizontal',
      style: tw(
        'flex w-full min-w-0 h-auto flex-nowrap items-center justify-start gap-6 overflow-x-auto border-0 border-b-2 border-black rounded-none bg-transparent p-0 text-muted-foreground shadow-none'
      ),
    });
    def.rule({
      when: (read) =>
        read.get(props.appearance) === 'default' &&
        read.get(props.variant) === 'line' &&
        read.get(orientation) === 'vertical',
      style: tw(
        'flex min-w-0 shrink-0 h-auto flex-col items-stretch justify-start gap-2 border-0 border-l-2 border-black rounded-none bg-transparent p-0 text-muted-foreground shadow-none'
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
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default tabsList;
