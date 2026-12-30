import { definePrototype, delay, tw } from '@proto.ui/core/authoring';
import { asTabsIndicator } from '@proto.ui/prototypes-base/tabs';
import { HELD } from '../slider/knob-tokens';
import { LIQUID_GLASS_TABS_LIST_VARIANT } from './variant-context';

// Apple's lens of a tab bar, 94 x 54 at rest and 116 x 73.5 while it is held, in a bar that is then
// 5.1 % larger. The springs are fitted to the layers of the iOS 26.2 simulator.
const GROWTH = { grow: 16.4, growAcross: 15.9 };
const LIFT = { response: 0.29, damping: 0.85 };
const LAND = { response: 0.33, damping: 0.81 };
const FADE = { in: { response: 0.28, damping: 0.96 }, out: { response: 0.26, damping: 0.98 } };
// A tap is enough to lift it. It is largest after about 0.24 s.
const LINGER_MS = 170;

/** The lens of a tab bar. It lies under the labels. The other lists mark the selected tab on the Trigger and draw nothing here. */
export default definePrototype({
  name: 'liquid-glass-tabs-indicator',
  setup(def) {
    const { offset, placed, moved, held, dragging, direction } = asTabsIndicator();
    const list = def.context.consumeOptional(LIQUID_GLASS_TABS_LIST_VARIANT);
    const colorScheme = def.meta.preference('preference.colorScheme');
    const contrast = def.meta.preference('preference.contrast');
    const reducedMotion = def.meta.preference('preference.reducedMotion');
    const bar = def.derive('bar', (read) => {
      const own = read.get(list);
      return own.kind === 'some' && own.value.variant === 'bar';
    });
    const lifted = def.state.define<boolean>('lifted', { initialize: () => false });
    const letGo = def.task('letGo', { policy: 'latest', lifetime: 'view' }, async (task) => {
      await task.await(delay, LINGER_MS);
      task.set(lifted, false);
    });
    def.observe(
      held,
      def.action('followHand', (run) => {
        if (!run.get(bar)) return;
        if (run.get(held)) {
          run.cancel(letGo);
          run.set(lifted, true);
        } else {
          run.start(letGo);
        }
      })
    );
    def.observe(
      offset,
      def.action('rise', (run) => {
        if (!run.get(bar) || !run.get(moved) || run.get(held)) return;
        run.set(lifted, true);
        run.start(letGo);
      })
    );

    def.rule({ when: (read) => !read.get(bar) || !read.get(placed), style: tw('hidden') });
    def.rule({
      when: (read) => read.get(bar),
      style: tw(
        'absolute top-1 bottom-1 left-[calc(4px_+_(100%_-_16px)_*_var(--pui-offset)_/_100)] w-[calc(8px_+_(100%_-_16px)_*_var(--pui-extent)_/_100)] box-border rounded-full bg-foreground/9 pointer-events-none'
      ),
    });
    def.rule({
      when: (read) => read.get(bar) && read.get(colorScheme) === 'dark',
      style: tw('bg-foreground/18'),
    });
    def.rule({
      when: (read) => read.get(bar) && read.get(direction) === 'rtl',
      style: tw('left-auto right-[calc(4px_+_(100%_-_16px)_*_var(--pui-offset)_/_100)]'),
    });
    // What it falls back to when the glass is refused. The lens grows out of the fill above.
    def.rule({
      when: (read) => read.get(bar) && read.get(lifted),
      style: tw('bg-bar-selected text-primary-ink'),
    });
    def.rule({
      when: (read) => read.get(bar) && read.get(lifted) && read.get(contrast) === 'no-preference',
      style: tw('text-primary-bar'),
    });

    const slides = def.derive(
      'slides',
      (read) => read.get(moved) && read.get(reducedMotion) === 'no-preference'
    );
    // Both curves stay within 1.5 % of Apple's springs, 0.37 / 0.90 on a tap and 0.41 / 0.88 else.
    def.rule({
      when: (read) => read.get(slides) && read.get(direction) === 'ltr',
      style: tw('transition-[left] duration-400 ease-[cubic-bezier(0.2,0.1,0.25,1.09)]'),
    });
    def.rule({
      when: (read) => read.get(slides) && read.get(direction) === 'rtl',
      style: tw('transition-[right] duration-400 ease-[cubic-bezier(0.2,0.1,0.25,1.09)]'),
    });
    def.rule({ when: (read) => read.get(slides) && read.get(held), style: tw('duration-350') });
    // Apple's lens is about 0.1 s behind the finger over the whole way.
    const pulled = def.derive(
      'pulled',
      (read) => read.get(dragging) && read.get(reducedMotion) === 'no-preference'
    );
    def.rule({
      when: (read) => read.get(pulled) && read.get(direction) === 'ltr',
      style: tw('transition-[left] duration-120 ease-linear'),
    });
    def.rule({
      when: (read) => read.get(pulled) && read.get(direction) === 'rtl',
      style: tw('transition-[right] duration-120 ease-linear'),
    });

    const grows = def.derive(
      'grows',
      (read) => read.get(lifted) && read.get(reducedMotion) === 'no-preference'
    );
    def.view.motion({
      grow: def.derive('grow', (read) => (read.get(grows) ? GROWTH.grow : 0)),
      growAcross: def.derive('growAcross', (read) => (read.get(grows) ? GROWTH.growAcross : 0)),
      stretch: def.derive('stretch', (read) => (read.get(grows) ? HELD.stretch : 0)),
      response: def.derive('response', (read) =>
        read.get(lifted) ? LIFT.response : LAND.response
      ),
      damping: def.derive('damping', (read) => (read.get(lifted) ? LIFT.damping : LAND.damping)),
    });
    def.view.material({ source: { kind: 'in-app-backdrop' } });
    def.rule({
      when: (read) => {
        const own = read.get(list);
        return read.get(lifted) && own.kind === 'some' && own.value.material === 'auto';
      },
      material: {
        intent: 'liquid-glass',
        variant: 'lens',
        thickness: 'thin',
        // Fitted to Apple's held bar over a picture with hard edges, light and dark.
        minify: { x: 0.96, y: 0.888, rest: 94 / 116 },
        // Apple's icons and labels, in all three tabs.
        labels: { grow: 1.16 },
        fade: FADE,
      },
    });

    return (r) => r.el('div', {}, [r.slot()]);
  },
});
