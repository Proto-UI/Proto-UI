import { definePrototype, delay, tw } from '@proto.ui/core/authoring';
import { asTabsIndicator } from '@proto.ui/prototypes-base/tabs';
import { HELD } from '../slider/knob-tokens';
import { LIQUID_GLASS_TABS_LIST_VARIANT } from './variant-context';

// Apple's lens of a tab bar, 94 x 54 at rest and 116 x 73.5 while it is held, in a bar that is then
// 5.1 % larger. The springs are fitted to the layers of the iOS 26.2 simulator.
const GROWTH = { grow: 16.4, growAcross: 15.9 };
const LIFT = { response: 0.29, damping: 0.85 };
const LAND = { response: 0.33, damping: 0.81 };
// Its way to a tab, and behind a finger, which it then follows about 0.1 s later. After a drag it goes
// on with its speed to the tab.
const GO = { response: 0.37, damping: 0.9 };
const DROP = { response: 0.41, damping: 0.88 };
const FADE = { in: { response: 0.28, damping: 0.96 }, out: { response: 0.26, damping: 0.98 } };
// A tap is enough to lift it. It is largest after about 0.24 s. A longer hold lets it down at once.
const RISE_MS = 240;
// By then it lies at its tab again.
const LAND_MS = 600;

/** The lens of a tab bar. It lies under the labels. The other lists mark the selected tab on the Trigger and draw nothing here. */
export default definePrototype({
  name: 'liquid-glass-tabs-indicator',
  setup(def) {
    const { offset, extent, placed, moved, held, direction } = asTabsIndicator();
    const list = def.context.consumeOptional(LIQUID_GLASS_TABS_LIST_VARIANT);
    const colorScheme = def.meta.preference('preference.colorScheme');
    const contrast = def.meta.preference('preference.contrast');
    const reducedMotion = def.meta.preference('preference.reducedMotion');
    const bar = def.derive('bar', (read) => {
      const own = read.get(list);
      return own.kind === 'some' && own.value.variant === 'bar';
    });
    const lifted = def.state.define<boolean>('lifted', { initialize: () => false });
    const dropped = def.state.define<boolean>('dropped', { initialize: () => false });
    const rising = def.state.define<boolean>('rising', { initialize: () => false });
    const rise = def.task('rise', { policy: 'latest', lifetime: 'view' }, async (task) => {
      await task.await(delay, RISE_MS);
      task.set(rising, false);
      if (!task.get(held)) task.set(lifted, false);
    });
    const land = def.task('land', { policy: 'latest', lifetime: 'view' }, async (task) => {
      await task.await(delay, LAND_MS);
      task.set(dropped, false);
    });
    def.observe(
      held,
      def.action('followHand', (run) => {
        if (!run.get(bar)) return;
        if (run.get(held)) {
          run.set(lifted, true);
          run.set(rising, true);
          run.set(dropped, false);
          run.start(rise);
        } else if (!run.get(rising)) {
          run.set(lifted, false);
          run.set(dropped, true);
          run.start(land);
        }
      })
    );
    def.observe(
      offset,
      def.action('riseToChoice', (run) => {
        // A hand that has just let go chose this place.
        if (!run.get(bar) || !run.get(moved) || run.get(held) || run.get(dropped)) return;
        run.set(lifted, true);
        run.set(rising, true);
        run.start(rise);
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

    const grows = def.derive(
      'grows',
      (read) => read.get(lifted) && read.get(reducedMotion) === 'no-preference'
    );
    // The rules above lay the lens out at its tab. The spring draws the way there, in widths of the
    // lens, which is 8 px wider than the tabs are apart.
    const at = def.derive('at', (read) => {
      const share = read.get(extent);
      const tabs = read.get(bar) && share > 0 ? read.get(offset) / share : 0;
      return read.get(direction) === 'rtl' ? -tabs : tabs;
    });
    const goes = def.derive('goes', (read) => read.get(moved) || read.get(held));
    def.view.motion({
      laidOut: 1,
      slideX: at,
      offsetX: def.derive('overlap', (read) => -8 * read.get(at)),
      // A first place, and one after tabs came or went, is no way to go.
      placeResponse: def.derive('placeResponse', (read) =>
        !read.get(goes) ? 0 : read.get(dropped) ? DROP.response : GO.response
      ),
      placeDamping: def.derive('placeDamping', (read) =>
        read.get(dropped) ? DROP.damping : GO.damping
      ),
      grow: def.derive('grow', (read) => (read.get(grows) ? GROWTH.grow : 0)),
      growAcross: def.derive('growAcross', (read) => (read.get(grows) ? GROWTH.growAcross : 0)),
      // Only behind a hand. Apple's taps follow no rule that we could find.
      stretch: def.derive('stretch', (read) =>
        read.get(grows) && read.get(held) ? HELD.stretch : 0
      ),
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
