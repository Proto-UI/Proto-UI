import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asToggleGroupIndicator } from '@proto.ui/prototypes-base/toggle-group/indicator/proto';
import { SEGMENTS_FAMILY, TOGGLE_GROUP_VISUAL_CONTEXT } from './visual';

// Apple's selected segment, 96 x 28 at rest and 121 x 44 while it is off the track. The springs are
// fitted to the layers of the iOS 26.2 simulator.
const GROWTH = { grow: 25, growAcross: 16 };
const LIFT = { response: 0.28, damping: 1 };
const LAND = { response: 0.28, damping: 0.92 };
const FADE = { in: { response: 0.26, damping: 1 }, out: LAND };

/** The mark of the one selected segment. It lies under the labels and goes to a new choice. */
export default definePrototype({
  name: 'liquid-glass-toggle-group-indicator',
  setup(def) {
    const { placed, moved, orientation } = asToggleGroupIndicator();
    def.anatomy.claim(SEGMENTS_FAMILY, { role: 'indicator' });
    const visual = def.context.consumeOptional(TOGGLE_GROUP_VISUAL_CONTEXT);
    const reducedMotion = def.meta.preference('preference.reducedMotion');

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
    def.rule({ when: (read) => !read.get(placed), style: tw('hidden') });
    def.rule({
      when: (read) =>
        read.get(moved) &&
        read.get(reducedMotion) === 'no-preference' &&
        read.get(orientation) === 'horizontal',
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
      when: (read) => {
        const group = read.get(visual);
        return group.kind === 'some' && group.value.variant === 'prominent';
      },
      style: tw('bg-primary'),
    });

    const lifted = def.derive('lifted', (read) => {
      const group = read.get(visual);
      return group.kind === 'some' && group.value.lifted;
    });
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
    def.rule({
      when: (read) => {
        const group = read.get(visual);
        return group.kind === 'some' && group.value.material === 'auto' && group.value.lifted;
      },
      material: { intent: 'liquid-glass', variant: 'lens', fade: FADE },
    });

    return (r) => r.el('div', {}, [r.slot()]);
  },
});
