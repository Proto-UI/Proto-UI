import { definePrototype, tw } from '@proto.ui/core';
import { BRUTALIST_CONTROL_TOKENS } from '../style';
import { asDropdownContent } from '@proto.ui/prototypes-base/dropdown';
import type { BrutalistDropdownContentExposes, BrutalistDropdownContentProps } from './types';

const dropdownContent = definePrototype<
  BrutalistDropdownContentProps,
  BrutalistDropdownContentExposes
>({
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'flex',
        vue3: 'flex',
        vue2: 'flex',
        'web-components': 'flex',
        gpui: 'row',
        flutter: 'row',
      },
    },
  },
  name: 'brutalist-dropdown-content',
  modules: asDropdownContent.modules,
  setup(def) {
    // P-BRUTALIST-DROPDOWN-MENU-CONTENT-BASE-INHERITANCE
    const dropdown = asDropdownContent();
    // P-BRUTALIST-DROPDOWN-MENU-CONTENT-ANCHOR-TRANSFORM
    // The Brutalist trigger carries decorative hover-lift / press transforms;
    // anchored menus track the trigger's layout position instead.
    def.props.setDefaults({ excludeAnchorTranslation: true });
    // P-BRUTALIST-DROPDOWN-MENU-CONTENT-TRANSITION
    dropdown.asTransition.configure({
      enterDuration: 150,
      leaveDuration: 100,
      interrupt: 'reverse',
    });
    const { open } = dropdown.stateHandles;
    const { transitionState } = dropdown.asTransition;

    // P-BRUTALIST-DROPDOWN-MENU-CONTENT-VISUAL-GRAMMAR: high-contrast Neo-Brutalist paper surface with 2px black frame and 4px offset shadow.
    def.feedback.style.use(
      tw(
        `z-50 flex flex-col gap-0.5 max-h-[var(--proto-ui-available-height)] min-w-32 overflow-x-hidden overflow-y-auto p-1.5 outline-none transition-none duration-150 ${BRUTALIST_CONTROL_TOKENS}`
      )
    );
    // P-BRUTALIST-DROPDOWN-MENU-CONTENT-TRANSITION
    // Enter binds only to 'entering' (never settled 'entered') so a live
    // reduced-motion round trip cannot restart the entrance animation.
    def.rule({
      when: (w) =>
        w.all(
          w.state(transitionState).eq('entering'),
          w.not(w.meta('preference.reducedMotion').eq('reduce'))
        ),
      intent: (i) => i.feedback.style.use(tw('animate-in fade-in-0 zoom-in-95 duration-150')),
    });
    def.rule({
      when: (w) =>
        w.all(w.state(open).eq(false), w.not(w.meta('preference.reducedMotion').eq('reduce'))),
      intent: (i) => i.feedback.style.use(tw('animate-out fade-out-0 zoom-out-95 duration-100')),
    });
    def.rule({
      when: (w) =>
        w.all(
          w.any(w.state(transitionState).eq('entering'), w.state(open).eq(false)),
          w.prop('side').eq('bottom'),
          w.not(w.meta('preference.reducedMotion').eq('reduce'))
        ),
      intent: (i) => i.feedback.style.use(tw('slide-in-from-top-2')),
    });
    def.rule({
      when: (w) =>
        w.all(
          w.any(w.state(transitionState).eq('entering'), w.state(open).eq(false)),
          w.prop('side').eq('top'),
          w.not(w.meta('preference.reducedMotion').eq('reduce'))
        ),
      intent: (i) => i.feedback.style.use(tw('slide-in-from-bottom-2')),
    });
    def.rule({
      when: (w) =>
        w.all(
          w.any(w.state(transitionState).eq('entering'), w.state(open).eq(false)),
          w.prop('side').eq('left'),
          w.not(w.meta('preference.reducedMotion').eq('reduce'))
        ),
      intent: (i) => i.feedback.style.use(tw('slide-in-from-right-2')),
    });
    def.rule({
      when: (w) =>
        w.all(
          w.any(w.state(transitionState).eq('entering'), w.state(open).eq(false)),
          w.prop('side').eq('right'),
          w.not(w.meta('preference.reducedMotion').eq('reduce'))
        ),
      intent: (i) => i.feedback.style.use(tw('slide-in-from-left-2')),
    });
    def.rule({
      when: (w) => w.meta('preference.reducedMotion').eq('reduce'),
      intent: (i) => i.feedback.style.use(tw('animate-none transition-none')),
    });
  },
});

/** P-BRUTALIST-DROPDOWN-MENU-CONTENT-ENTRY */

export default dropdownContent;
