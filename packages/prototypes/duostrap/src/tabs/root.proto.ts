import { definePrototype, tw, type RunHandle } from '@proto.ui/core';
import {
  asTabsRoot,
  TABS_CONTEXT,
  type TabsRootProps,
  type TabsRootExposes,
} from '@proto.ui/prototypes-base/tabs';
import { DUOSTRAP_TABS_LIST_VARIANT } from './list.proto';

export default definePrototype<TabsRootProps, TabsRootExposes>({
  name: 'duostrap-tabs-root',
  setup(def) {
    asTabsRoot();
    // A nested Tabs domain must not consume an outer List's visual variant.
    def.context.provide(DUOSTRAP_TABS_LIST_VARIANT, { variant: 'default' });
    const orientation = def.state.enum('duostrapTabsVisualOrientation', 'horizontal', {
      options: ['horizontal', 'vertical'],
    });
    const syncOrientation = (run: RunHandle<TabsRootProps>) => {
      orientation.set(
        (
          run.context.tryRead(TABS_CONTEXT as never) as {
            orientation: 'horizontal' | 'vertical';
          }
        ).orientation,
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
    def.feedback.style.use(tw('flex min-w-0 gap-3 text-foreground'));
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
