import { definePrototype, tw, type Prototype } from '@proto.ui/core/authoring';
import { asSelectContent } from '@proto.ui/prototypes-base/select';
import { setupShadcnStyleSelection04 } from '../style-scope/authoring';
import { baseFact, SELECT_VISUAL_04 } from './visual-authoring';
import { useSelectContentPolicy } from './style';
import type { ShadcnSelectContentExposes, ShadcnSelectContentProps } from './types';

const selectContent = definePrototype({
  name: 'shadcn-select-content',
  setup(def) {
    const select = asSelectContent();
    useSelectContentPolicy(select);
    const style = setupShadcnStyleSelection04(def, 'new-york-v4');
    const { position, side } = def.props.define({
      position: {
        type: 'enum',
        empty: 'fallback',
        options: ['popper', 'item-aligned'],
        default: 'item-aligned',
      },
      side: {
        type: 'enum',
        empty: 'fallback',
        options: ['top', 'right', 'bottom', 'left'],
        default: 'bottom',
      },
    });
    // P-SHADCN-SELECT-CONTENT-TRANSITION
    select.asTransition.configure({ enterDuration: 150, leaveDuration: 0, interrupt: 'reverse' });
    const open = baseFact(def, 'open', select.stateHandles.open, true);
    const full = baseFact(def, 'alignmentFull', select.stateHandles.alignmentFull, true);
    const phase = baseFact(def, 'transitionState', select.asTransition.transitionState, true);
    def.context.provide(SELECT_VISUAL_04, (read) => ({
      phase: read.get(phase),
      position: read.get(position),
      side: read.get(position) === 'popper' ? read.get(side) : '',
    }));
    def.rule({ when: (read) => read.get(full), style: tw('flex flex-col') });
    def.rule({
      when: (read) => read.get(full) && read.get(position) === 'popper',
      style: tw('max-h-[var(--proto-ui-available-height)]'),
    });
    // P-SHADCN-SELECT-CONTENT-CURRENT-VISUAL-SURFACE
    const standalone = def.derive(
      'standalone',
      (read) => read.get(style) === 'new-york-v4' && !read.get(full)
    );
    def.rule({
      when: (read) => read.get(standalone),
      style: tw(
        'relative z-50 w-[var(--proto-ui-anchor-width)] min-w-[var(--proto-ui-anchor-width)] max-h-[var(--proto-ui-available-height)] overflow-x-hidden overflow-y-auto rounded-md border border-border bg-popover p-1 text-popover-foreground shadow-md outline-none transition-none duration-150'
      ),
    });
    // P-SHADCN-SELECT-CONTENT-OPEN-AND-SIDE-STYLES
    def.rule({
      when: (read) =>
        read.get(standalone) && (read.get(phase) === 'entering' || read.get(phase) === 'entered'),
      style: tw('animate-in fade-in-0 zoom-in-95'),
    });
    def.rule({
      when: (read) => read.get(standalone) && !read.get(open),
      style: tw('animate-out fade-out-0 zoom-out-95'),
    });
    for (const [placement, tokens] of [
      ['bottom', 'slide-in-from-top-2'],
      ['top', 'slide-in-from-bottom-2'],
      ['left', 'slide-in-from-right-2'],
      ['right', 'slide-in-from-left-2'],
    ] as const) {
      def.rule({
        when: (read) =>
          read.get(standalone) &&
          read.get(open) &&
          read.get(position) === 'popper' &&
          read.get(side) === placement,
        style: tw(tokens),
      });
    }
    // 首次更新后，Base 才能确认 Surface、Viewport、ItemText 是否已全部挂载。
    let committed = false;
    const validate = def.action('validateComposition', (run) => {
      if (!committed) return;
      const profile = run.get(style);
      if (
        select.stateHandles.open.get() &&
        profile !== 'new-york-v4' &&
        !select.stateHandles.alignmentFull.get()
      )
        throw new Error(
          `[shadcn-select] ${profile} requires the complete Select Surface/Viewport/ItemText composition.`
        );
    });
    def.lifecycle.onUpdated(
      def.action('commitComposition', () => {
        committed = true;
      })
    );
    def.lifecycle.onUpdated(validate);
    def.lifecycle.onUnmounted(
      def.action('clearComposition', () => {
        committed = false;
      })
    );
    def.observe(style, validate);
    return (r) => r.slot();
  },
}) as Prototype<ShadcnSelectContentProps, ShadcnSelectContentExposes>;

export default selectContent;
