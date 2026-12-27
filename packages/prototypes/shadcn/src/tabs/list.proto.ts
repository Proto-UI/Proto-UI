import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asTabsList } from '@proto.ui/prototypes-base/tabs';
import { setupShadcnStyleScope04 } from '../style-scope/authoring';
import type { ShadcnStyleId } from '../style-scope/ids';
import { TABS_LIST_VARIANT } from './visual-authoring';

const tabsList = definePrototype({
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'inline-flex',
        vue3: 'inline-flex',
        vue2: 'inline-flex',
        'web-components': 'inline-flex',
        gpui: 'row',
        flutter: 'row',
      },
    },
  },
  name: 'shadcn-tabs-list',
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
    const scope = setupShadcnStyleScope04(def);
    const style = def.derive<ShadcnStyleId>('tabsListResolvedStyle', (read) => {
      const next = read.get(scope);
      return next === 'inherit' ? 'new-york-v4' : next;
    });
    def.context.provide(TABS_LIST_VARIANT, (read) => ({ variant: read.get(props.variant) }));
    def.rule({
      when: (read) => read.get(props.appearance) === 'default',
      style: tw('inline-flex w-fit items-center justify-center p-[3px] text-muted-foreground'),
    });
    def.rule({
      when: (read) =>
        read.get(props.appearance) === 'default' &&
        (read.get(style) === 'vega' ||
          read.get(style) === 'nova' ||
          read.get(style) === 'mira' ||
          read.get(style) === 'new-york-v4'),
      style: tw('rounded-lg'),
    });
    def.rule({
      when: (read) => read.get(props.appearance) === 'default' && read.get(style) === 'maia',
      style: tw('rounded-[var(--pui-radius-4xl)]'),
    });
    def.rule({
      when: (read) => read.get(props.appearance) === 'default' && read.get(style) === 'lyra',
      style: tw('rounded-none'),
    });
    def.rule({
      when: (read) => read.get(props.appearance) === 'default' && read.get(style) === 'luma',
      style: tw('rounded-full'),
    });
    def.rule({
      when: (read) => read.get(props.appearance) === 'default' && read.get(style) === 'rhea',
      style: tw('rounded-2xl'),
    });
    def.rule({
      when: (read) =>
        read.get(props.appearance) === 'default' &&
        (read.get(style) === 'luma' || read.get(style) === 'sera'),
      style: tw('p-1'),
    });
    def.rule({
      when: (read) =>
        read.get(props.appearance) === 'default' &&
        read.get(orientation) === 'horizontal' &&
        (read.get(style) === 'vega' ||
          read.get(style) === 'maia' ||
          read.get(style) === 'luma' ||
          read.get(style) === 'new-york-v4'),
      style: tw('h-9'),
    });
    def.rule({
      when: (read) =>
        read.get(props.appearance) === 'default' &&
        read.get(orientation) === 'horizontal' &&
        (read.get(style) === 'nova' ||
          read.get(style) === 'lyra' ||
          read.get(style) === 'mira' ||
          read.get(style) === 'rhea'),
      style: tw('h-8'),
    });
    def.rule({
      when: (read) =>
        read.get(props.appearance) === 'default' &&
        read.get(orientation) === 'horizontal' &&
        read.get(style) === 'sera',
      style: tw('h-10'),
    });
    def.rule({
      when: (read) =>
        read.get(props.appearance) === 'default' &&
        read.get(orientation) === 'vertical' &&
        (read.get(style) === 'maia' || read.get(style) === 'luma'),
      style: tw('rounded-2xl'),
    });
    def.rule({
      when: (read) =>
        read.get(props.appearance) === 'default' &&
        read.get(orientation) === 'vertical' &&
        read.get(style) === 'rhea',
      style: tw('p-1'),
    });
    def.rule({
      when: (read) =>
        read.get(props.appearance) === 'default' && read.get(props.variant) === 'default',
      style: tw('bg-muted'),
    });
    def.rule({
      when: (read) =>
        read.get(props.appearance) === 'default' && read.get(props.variant) === 'line',
      style: tw('gap-1 bg-transparent'),
    });
    def.rule({
      when: (read) =>
        read.get(props.appearance) === 'default' &&
        read.get(props.variant) === 'line' &&
        read.get(style) !== 'sera',
      style: tw('rounded-none'),
    });
    def.rule({
      when: (read) =>
        read.get(props.appearance) === 'default' && read.get(orientation) === 'vertical',
      style: tw('h-fit flex-col'),
    });
    def.rule({
      when: (read) => read.get(props.appearance) === 'underline',
      style: tw(
        'flex w-full min-w-0 h-auto flex-nowrap items-center justify-start gap-6 overflow-x-auto border-0 rounded-none bg-transparent p-0 text-muted-foreground shadow-none'
      ),
    });
    return (r) => r.slot();
  },
});

export default tabsList;
