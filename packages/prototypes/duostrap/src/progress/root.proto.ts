import { definePrototype, tw, type RunHandle } from '@proto.ui/core';
import { type ProgressRootExposes, asProgressRoot } from '@proto.ui/prototypes-base/progress';
import {
  DUOSTRAP_PROGRESS_CONTEXT,
  DUOSTRAP_PROGRESS_VARIANTS,
  normalizeDuostrapProgressVariant,
  type DuostrapProgressRootProps,
} from './shared';
export default definePrototype<DuostrapProgressRootProps, ProgressRootExposes>({
  name: 'duostrap-progress-root',
  modules: asProgressRoot.modules,
  setup(def) {
    const inherited = asProgressRoot();
    def.props.define({
      variant: {
        type: 'enum',
        options: [...DUOSTRAP_PROGRESS_VARIANTS],
        empty: 'fallback',
      },
      dir: { type: 'enum', options: ['ltr', 'rtl'], empty: 'fallback' },
    });
    def.props.setDefaults({ variant: 'default' });
    def.context.provide(DUOSTRAP_PROGRESS_CONTEXT, { variant: 'default' });
    const syncVariant = (run: RunHandle<DuostrapProgressRootProps>) => {
      const next = normalizeDuostrapProgressVariant(run.props.getRaw().variant) ?? 'default';
      if (run.context.tryRead(DUOSTRAP_PROGRESS_CONTEXT)?.variant !== next) {
        run.context.update(DUOSTRAP_PROGRESS_CONTEXT, { variant: next });
      }
    };
    def.context.trySubscribe(DUOSTRAP_PROGRESS_CONTEXT);
    def.props.watchRaw(['variant'], syncVariant);
    def.lifecycle.onCreated(syncVariant);
    def.lifecycle.onMounted(syncVariant);
    def.lifecycle.onUpdated(syncVariant);
    // The semantic Root also carries .progress's 20px outer spacing. Label
    // and Value are Proto accessibility/readout parts, not upstream classes.
    def.feedback.style.use(
      tw(
        'flex w-full min-w-0 flex-wrap items-center gap-[5px] mb-[20px] font-sans text-[14px] leading-[20px] text-foreground'
      )
    );
    def.rule({
      when: (w) => w.prop('dir').eq('rtl'),
      intent: (i) => i.feedback.style.use(tw('direction-rtl')),
    });
    def.rule({
      when: (w) => w.prop('dir').eq('ltr'),
      intent: (i) => i.feedback.style.use(tw('direction-ltr')),
    });
    return inherited.render;
  },
});
