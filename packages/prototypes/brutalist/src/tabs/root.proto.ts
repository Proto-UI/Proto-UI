import { definePrototype, tw } from '@proto.ui/core';
import { asTabsRoot, TABS_CONTEXT } from '@proto.ui/prototypes-base/tabs';
import { BRUTALIST_TABS_LIST_VARIANT } from './list.proto';
import type { BrutalistTabsRootExposes, BrutalistTabsRootProps } from './types';

const tabsRoot = definePrototype<BrutalistTabsRootProps, BrutalistTabsRootExposes>({
  // P-BRUTALIST-TABS-ENTRY
  name: 'brutalist-tabs-root',
  setup(def) {
    // P-BRUTALIST-TABS-BASE-INHERITANCE
    asTabsRoot();
    // A nested Tabs domain must not consume an outer List's visual variant.
    def.context.provide(BRUTALIST_TABS_LIST_VARIANT, { variant: 'default' });
    const orientation = def.state.enum('brutalistTabsVisualOrientation', 'horizontal', {
      options: ['horizontal', 'vertical'],
    });
    const syncOrientation = (run: import('@proto.ui/core').RunHandle<BrutalistTabsRootProps>) => {
      orientation.set(
        (run.context.tryRead(TABS_CONTEXT as never) as { orientation: 'horizontal' | 'vertical' })
          .orientation,
        'reason: observe Base Tabs orientation for paint'
      );
    };
    def.context.trySubscribe(TABS_CONTEXT as never, (_run, next) => {
      orientation.set(
        (next as { orientation: 'horizontal' | 'vertical' }).orientation,
        'reason: observe Base Tabs orientation for paint'
      );
    });
    def.lifecycle.onCreated(syncOrientation);
    def.lifecycle.onMounted(syncOrientation);
    def.lifecycle.onUpdated(syncOrientation);
    // P-BRUTALIST-TABS-VISUAL-GRAMMAR — carries inherited text-foreground and adapts axis to Base orientation.
    def.feedback.style.use(tw('flex gap-3 text-foreground'));
    def.rule({
      when: (w) => w.state(orientation).eq('horizontal'),
      intent: (i) => i.feedback.style.use(tw('flex-col')),
    });
    def.rule({
      when: (w) => w.state(orientation).eq('vertical'),
      intent: (i) => i.feedback.style.use(tw('flex-row items-start')),
    });
  },
});

export default tabsRoot;
