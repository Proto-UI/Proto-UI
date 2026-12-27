import { definePrototype, tw } from '@proto.ui/core/authoring';
import { BAR_PRESS, BAR_RELEASE, asHeldBar } from '../held-bar.proto';
import { asTabsList, type TabsListProps } from '@proto.ui/prototypes-base/tabs';
import { EDGE } from '../overlay-surface';
import { LIQUID_GLASS_TABS_LIST_VARIANT } from './variant-context';

export { LIQUID_GLASS_TABS_LIST_VARIANT };

export type FamilyTabsListProps = TabsListProps & {
  appearance?: 'default' | 'underline';
  variant?: 'default' | 'line' | 'bar';
  material?: 'auto' | 'opaque';
  prominence?: 'regular' | 'prominent';
};

// Apple's tab bar in the iOS 26.2 simulator: 274 px wide, 288 while held.
const HELD_GROWTH = 14;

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
        options: ['default', 'line', 'bar'] as const,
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
    const profile = def.meta.preference('preference.controlProfile');
    const contrast = def.meta.preference('preference.contrast');
    const forcedColors = def.meta.preference('preference.forcedColors');
    def.context.provide(LIQUID_GLASS_TABS_LIST_VARIANT, (read) => ({
      variant: read.get(props.variant),
      prominence: read.get(props.prominence),
    }));

    // Borderless glass track; increased contrast or forced colors adds EDGE below.
    def.rule({
      when: (read) =>
        read.get(props.appearance) === 'default' && read.get(props.variant) === 'default',
      style: tw(
        'inline-flex box-border w-fit max-w-full overflow-x-auto items-center gap-0.5 bg-secondary p-1 font-sans text-secondary-foreground shadow-sm'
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
    // On macOS (fine pointer), match Apple's compact segmented track (concentric with 6px inner segments).
    def.rule({
      when: (read) =>
        read.get(props.appearance) === 'default' &&
        read.get(props.variant) === 'default' &&
        read.get(profile) === 'fine',
      style: tw('rounded-[8px] p-0.5'),
    });
    def.rule({
      when: (read) =>
        read.get(props.appearance) === 'default' &&
        read.get(props.variant) === 'default' &&
        read.get(props.prominence) === 'prominent',
      style: tw('bg-muted text-foreground'),
    });
    // The glass draws its own edge. Without it the shape needs a line.
    def.rule({
      when: (read) =>
        read.get(props.appearance) === 'default' &&
        read.get(props.variant) === 'default' &&
        (read.get(contrast) === 'more' || read.get(forcedColors) === 'active'),
      style: tw(EDGE),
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

    // Apple's tab bar: 62 px high, and three tabs make it 274 px wide.
    def.rule({
      when: (read) => read.get(props.appearance) === 'default' && read.get(props.variant) === 'bar',
      style: tw(
        'inline-flex box-border w-fit max-w-full items-center rounded-full bg-secondary px-2 py-1 font-sans text-secondary-foreground shadow-xl'
      ),
    });
    // The glass draws its own edge. Without it the shape needs a line.
    def.rule({
      when: (read) =>
        read.get(props.appearance) === 'default' &&
        read.get(props.variant) === 'bar' &&
        (read.get(contrast) === 'more' || read.get(forcedColors) === 'active'),
      style: tw(EDGE),
    });

    // Only the navigation List declares Liquid Glass material; Trigger/Content stay non-glass to avoid glass-on-glass stacking.
    def.view.material({
      source: { kind: 'in-app-backdrop' },
    });
    def.rule({
      when: (read) =>
        read.get(props.appearance) === 'default' &&
        ((read.get(props.variant) === 'default' && read.get(props.prominence) === 'regular') ||
          read.get(props.variant) === 'bar') &&
        read.get(props.material) === 'auto',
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
    const { held } = asHeldBar();
    const reducedMotion = def.meta.preference('preference.reducedMotion');
    const answers = def.derive(
      'answers',
      (read) =>
        read.get(held) &&
        read.get(props.appearance) === 'default' &&
        read.get(props.variant) !== 'line'
    );
    // Only the bar is a body of glass. A line of tabs has none.
    def.view.motion({
      grow: def.derive('grow', (read) =>
        read.get(answers) && read.get(reducedMotion) === 'no-preference' ? HELD_GROWTH : 0
      ),
      response: def.derive('response', (read) =>
        read.get(answers) ? BAR_PRESS.response : BAR_RELEASE.response
      ),
      damping: def.derive('damping', (read) =>
        read.get(answers) ? BAR_PRESS.damping : BAR_RELEASE.damping
      ),
      pull: def.derive('pull', (read) => (read.get(answers) ? 1 : 0)),
      light: def.derive('light', (read) =>
        read.get(answers) && read.get(contrast) !== 'more' && read.get(forcedColors) !== 'active'
          ? 1
          : 0
      ),
    });
    return (r) => r.slot();
  },
});

export default tabsList;
