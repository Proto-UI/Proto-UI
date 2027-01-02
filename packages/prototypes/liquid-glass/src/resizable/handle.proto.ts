import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asResizableHandle } from '@proto.ui/prototypes-base/resizable/handle/proto';
import { COMMAND_DISABLED, COMMAND_FOCUS } from '../interactive-surface';

export default definePrototype({
  name: 'liquid-glass-resizable-handle',
  setup(def) {
    const facts = asResizableHandle();
    const props = def.props.define({
      withHandle: { type: 'boolean', default: false, empty: 'fallback' },
      prominence: {
        type: 'enum',
        options: ['regular', 'prominent'],
        default: 'regular',
        empty: 'fallback',
      },
      material: { type: 'enum', options: ['auto', 'opaque'], default: 'auto', empty: 'fallback' },
    });
    const hovered = def.state.define<boolean>('hovered', { initialize: () => false });
    def.event.on(
      'pointer.enter',
      def.action('startGripHover', (run) => run.set(hovered, true))
    );
    const leave = def.action('endGripHover', (run) => run.set(hovered, false));
    def.event.on('pointer.leave', leave);
    def.lifecycle.onUnmounted(leave);
    const transparency = def.meta.preference('preference.reducedTransparency');
    const forcedColors = def.meta.preference('preference.forcedColors');
    const contrast = def.meta.preference('preference.contrast');
    const motion = def.meta.preference('preference.reducedMotion');
    const upright = def.derive<boolean>(
      'uprightDivider',
      (read) => read.get(facts.orientation) === 'vertical'
    );
    const optics = def.derive<boolean>(
      'opticalGrip',
      (read) =>
        read.get(props.material) === 'auto' &&
        !read.get(facts.disabled) &&
        read.get(transparency) === 'no-preference' &&
        read.get(forcedColors) === 'none' &&
        read.get(contrast) !== 'more'
    );
    const active = def.derive<boolean>(
      'activeGrip',
      (read) => !read.get(facts.disabled) && (read.get(hovered) || read.get(facts.dragging))
    );
    // A single pointer owner with three inert layers: seam, reflected light and physical bar.
    const seam = def.declareDecoration();
    const light = def.declareDecoration();
    const bar = def.declareDecoration();
    def.rule({
      when: () => true,
      style: tw(
        'relative flex shrink-0 items-center justify-center bg-border text-foreground outline-none select-none touch-none transition-colors'
      ),
    });
    def.rule({
      when: () => true,
      target: seam,
      style: tw('absolute z-10 pointer-events-none select-none bg-secondary'),
    });
    def.rule({ when: (read) => !read.get(props.withHandle), target: seam, style: tw('hidden') });
    def.rule({
      when: () => true,
      target: light,
      style: tw('absolute z-10 pointer-events-none select-none rounded-full opacity-0'),
    });
    def.rule({ when: (read) => !read.get(props.withHandle), target: light, style: tw('hidden') });
    def.rule({
      when: () => true,
      target: bar,
      style: tw('absolute z-10 pointer-events-none select-none rounded-full bg-foreground/60'),
    });
    def.rule({ when: (read) => !read.get(props.withHandle), target: bar, style: tw('hidden') });
    // Stretch across content-sized flex rows/columns. The minimum also fills a
    // block wrapper in WC, without making a percentage the flex item's size.
    def.rule({ when: (read) => read.get(upright), style: tw('w-px self-stretch min-h-full') });
    def.rule({ when: (read) => read.get(upright), target: seam, style: tw('w-[10px] h-full') });
    def.rule({ when: (read) => read.get(upright), target: light, style: tw('w-[10px] h-[56px]') });
    def.rule({ when: (read) => read.get(upright), target: bar, style: tw('w-1 h-12') });
    def.rule({ when: (read) => !read.get(upright), style: tw('h-px self-stretch min-w-full') });
    def.rule({ when: (read) => !read.get(upright), target: seam, style: tw('h-[10px] w-full') });
    def.rule({ when: (read) => !read.get(upright), target: light, style: tw('h-[10px] w-[56px]') });
    def.rule({ when: (read) => !read.get(upright), target: bar, style: tw('h-1 w-12') });
    def.rule({
      when: (read) => read.get(upright) && !read.get(facts.disabled),
      style: tw('cursor-ew-resize'),
    });
    def.rule({
      when: (read) => !read.get(upright) && !read.get(facts.disabled),
      style: tw('cursor-ns-resize'),
    });
    def.rule({ when: (read) => read.get(optics), style: tw('bg-border/60') });
    def.rule({
      when: (read) => read.get(optics),
      target: seam,
      style: tw('bg-foreground/10 backdrop-blur-xs'),
    });
    def.rule({
      when: (read) => read.get(optics),
      target: light,
      style: tw(
        'bg-[radial-gradient(ellipse_at_35%_30%,rgb(255_255_255/60%),transparent_72%)] shadow-[0_0.75px_10.5px_rgb(0_0_0/13%)]'
      ),
    });
    def.rule({ when: (read) => read.get(active), target: bar, style: tw('bg-foreground/80') });
    def.rule({ when: (read) => read.get(active), target: light, style: tw('opacity-70') });
    def.rule({
      when: (read) => read.get(props.prominence) === 'prominent',
      target: bar,
      style: tw('bg-primary'),
    });
    def.rule({ when: (read) => read.get(facts.dragging), target: light, style: tw('opacity-100') });
    def.rule({
      when: (read) => read.get(motion) === 'no-preference',
      target: light,
      style: tw(
        'transition-[color,background-color,border-color,box-shadow,transform,opacity] ease-[cubic-bezier(0.2,0.1,0.25,1.09)] duration-350'
      ),
    });
    def.rule({
      when: (read) => read.get(motion) === 'no-preference' && read.get(facts.dragging),
      target: light,
      style: tw('scale-[1.18] duration-200'),
    });
    def.rule({
      when: (read) => read.get(facts.focusVisible),
      style: tw(`z-10 bg-ring ${COMMAND_FOCUS}`),
    });
    def.rule({
      when: (read) => read.get(facts.disabled),
      style: tw(`${COMMAND_DISABLED} bg-muted`),
    });
    return (r) =>
      r.el('div', {}, [
        r.el('span', {
          style: tw('absolute block w-full h-full min-w-4 min-h-4 z-10 select-none'),
        }),
        r.decoration(seam),
        r.decoration(light),
        r.decoration(bar),
        r.slot(),
      ]);
  },
});
