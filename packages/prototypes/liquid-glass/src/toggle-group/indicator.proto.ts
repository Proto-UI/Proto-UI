import { definePrototype, delay, tw } from '@proto.ui/core/authoring';
import { asToggleGroupIndicator } from '@proto.ui/prototypes-base/toggle-group/indicator/proto';
import { SEGMENTS_FAMILY, TOGGLE_GROUP_VISUAL_CONTEXT } from './visual';

// Apple's selected segment, 96 x 28 at rest and 121 x 44 while it is off the track. The springs are
// fitted to the layers of the iOS 26.2 simulator.
const GROWTH = { grow: 25, growAcross: 16 };
const LIFT = { response: 0.28, damping: 1 };
const LAND = { response: 0.28, damping: 0.92 };
const FADE = { in: { response: 0.26, damping: 1 }, out: LAND };
// After a choice the mark stays glass until it is almost there, and turns white on arrival.
const LINGER_MS = 170;

/** The mark of the one selected segment. It lies under the labels and goes to a new choice. */
export default definePrototype({
  name: 'liquid-glass-toggle-group-indicator',
  setup(def) {
    const { offset, placed, moved, orientation, direction, dragging } = asToggleGroupIndicator();
    def.anatomy.claim(SEGMENTS_FAMILY, { role: 'indicator' });
    const visual = def.context.consumeOptional(TOGGLE_GROUP_VISUAL_CONTEXT);
    const profile = def.meta.preference('preference.controlProfile');
    const reducedMotion = def.meta.preference('preference.reducedMotion');
    const colorScheme = def.meta.preference('preference.colorScheme');

    // The curve stays within 1.1 % of Apple's slide, a spring of response 0.42 and damping 0.88.
    def.rule({
      when: () => true,
      style: tw(
        'absolute left-[calc(2px_+_(100%_-_4px)_*_var(--pui-offset)_/_100)] top-0.5 bottom-0.5 block box-border w-[calc((100%_-_4px)_*_var(--pui-extent)_/_100)] rounded-full border border-transparent bg-segmented-selected text-foreground pointer-events-none'
      ),
    });
    def.rule({
      when: (read) => read.get(orientation) === 'vertical',
      style: tw(
        'left-0.5 right-0.5 bottom-auto top-[calc(2px_+_(100%_-_4px)_*_var(--pui-offset)_/_100)] w-auto h-[calc((100%_-_4px)_*_var(--pui-extent)_/_100)] rounded-[14px]'
      ),
    });
    const fine = def.derive('fine', (read) => read.get(profile) === 'fine');
    def.rule({
      when: (read) => read.get(fine) && read.get(orientation) === 'horizontal',
      style: tw(
        'left-[calc(var(--pui-offset)*1%)] top-0 bottom-0 w-[calc(var(--pui-extent)*1%)] rounded-[6px]'
      ),
    });
    def.rule({
      when: (read) => read.get(fine) && read.get(orientation) === 'vertical',
      style: tw(
        'top-[calc(var(--pui-offset)*1%)] left-0 right-0 h-[calc(var(--pui-extent)*1%)] rounded-[6px]'
      ),
    });
    const mirrored = def.derive(
      'mirrored',
      (read) => read.get(direction) === 'rtl' && read.get(orientation) === 'horizontal'
    );
    def.rule({
      when: (read) => read.get(mirrored) && !read.get(fine),
      style: tw('left-auto right-[calc(2px_+_(100%_-_4px)_*_var(--pui-offset)_/_100)]'),
    });
    def.rule({
      when: (read) => read.get(mirrored) && read.get(fine),
      style: tw('left-auto right-[calc(var(--pui-offset)*1%)]'),
    });
    def.rule({ when: (read) => !read.get(placed), style: tw('hidden') });
    def.rule({
      when: (read) =>
        read.get(moved) &&
        read.get(reducedMotion) === 'no-preference' &&
        read.get(orientation) === 'horizontal' &&
        read.get(direction) === 'ltr',
      style: tw('transition-[left] duration-400 ease-[cubic-bezier(0.2,0.1,0.25,1.09)]'),
    });
    def.rule({
      when: (read) =>
        read.get(moved) &&
        read.get(reducedMotion) === 'no-preference' &&
        read.get(orientation) === 'vertical',
      style: tw('transition-[top] duration-400 ease-[cubic-bezier(0.2,0.1,0.25,1.09)]'),
    });
    def.rule({
      when: (read) =>
        read.get(moved) && read.get(reducedMotion) === 'no-preference' && read.get(mirrored),
      style: tw('transition-[right] duration-400 ease-[cubic-bezier(0.2,0.1,0.25,1.09)]'),
    });
    // Apple's mark is 76 to 88 ms behind the finger over the whole way. A straight transition that
    // begins anew at every step gives that lag.
    const pulled = def.derive(
      'pulled',
      (read) => read.get(dragging) && read.get(reducedMotion) === 'no-preference'
    );
    def.rule({
      when: (read) =>
        read.get(pulled) && read.get(orientation) === 'horizontal' && !read.get(mirrored),
      style: tw('transition-[left] duration-100 ease-linear'),
    });
    def.rule({
      when: (read) => read.get(pulled) && read.get(mirrored),
      style: tw('transition-[right] duration-100 ease-linear'),
    });
    def.rule({
      when: (read) => read.get(pulled) && read.get(orientation) === 'vertical',
      style: tw('transition-[top] duration-100 ease-linear'),
    });
    // Apple marks it with the accent colour in a window, and flat.
    const prominent = def.derive('prominent', (read) => {
      const group = read.get(visual);
      if (read.get(fine)) return true;
      return group.kind === 'some' && group.value.variant === 'prominent';
    });
    def.rule({ when: (read) => read.get(prominent), style: tw('bg-primary') });

    const lifted = def.state.define<boolean>('lifted', { initialize: () => false });
    // At rest Apple's dark mark lets the page through. The glass needs an opaque fill to fall back to.
    def.rule({
      when: (read) => read.get(colorScheme) === 'dark' && !read.get(prominent) && !read.get(lifted),
      style: tw('bg-segmented-mark/47'),
    });
    const letGo = def.task('letGo', { policy: 'latest', lifetime: 'view' }, async (task) => {
      await task.await(delay, LINGER_MS);
      task.set(lifted, false);
    });
    const hold = def.action('hold', (run) => {
      run.cancel(letGo);
      run.set(lifted, !run.get(prominent));
    });
    def.expose.action('hold', hold);
    const release = def.action('release', (run) => {
      if (run.get(lifted)) run.start(letGo);
    });
    // The hand may leave the group and still hold the mark.
    def.event.onGlobal('pointer.up', release);
    def.event.onGlobal('pointer.cancel', release);
    def.observe(
      offset,
      def.action('rise', (run) => {
        if (!run.get(moved) || run.get(prominent)) return;
        run.set(lifted, true);
        run.start(letGo);
      })
    );
    const grows = def.derive(
      'grows',
      (read) => read.get(lifted) && read.get(reducedMotion) === 'no-preference'
    );
    def.view.motion({
      grow: def.derive('grow', (read) => (read.get(grows) ? GROWTH.grow : 0)),
      growAcross: def.derive('growAcross', (read) => (read.get(grows) ? GROWTH.growAcross : 0)),
      response: def.derive('response', (read) =>
        read.get(lifted) ? LIFT.response : LAND.response
      ),
      damping: def.derive('damping', (read) => (read.get(lifted) ? LIFT.damping : LAND.damping)),
    });
    def.view.material({ source: { kind: 'in-app-backdrop' } });
    const glassy = def.derive('glassy', (read) => {
      const group = read.get(visual);
      return read.get(lifted) && group.kind === 'some' && group.value.material === 'auto';
    });
    // Apple's glass shows the track smaller here, so the page appears above and below.
    def.rule({
      when: (read) => read.get(glassy) && read.get(reducedMotion) === 'no-preference',
      material: {
        intent: 'liquid-glass',
        variant: 'lens',
        thickness: 'thin',
        fade: FADE,
        minify: { x: 0.965, y: 0.81, rest: 96 / 121 },
        // Apple bends the labels at the round ends and keeps their size.
        labels: { grow: 1 },
      },
    });
    def.rule({
      when: (read) => read.get(glassy) && read.get(reducedMotion) !== 'no-preference',
      material: { intent: 'liquid-glass', variant: 'lens', thickness: 'thin', fade: FADE },
    });

    return (r) => r.el('div', {}, [r.slot()]);
  },
});
