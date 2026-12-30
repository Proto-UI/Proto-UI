import { definePrototype, tw } from '@proto.ui/core/authoring';
import { defineBaseVisual, type Prototype } from '../field/base-projection';
import { asTransition, type TransitionHandles } from '@proto.ui/prototypes-base/transition';
import {
  asAccordionContent,
  type AccordionContentProps,
  type AccordionContentExposes,
} from '@proto.ui/prototypes-base/accordion';

// 旧 Transition 通过 Core 捕获 Base 的公开 action，保持退出期间的可见性。
const useDisclosure = defineBaseVisual<
  AccordionContentProps,
  AccordionContentExposes,
  [TransitionHandles]
>('brutalist-accordion-disclosure', (def, transition) => {
  asAccordionContent().bindPresence(transition);
  def.props.watch(['keepMounted'], (run) =>
    transition.retainClosedView(Boolean(run.props.get().keepMounted))
  );
  def.lifecycle.onCreated((run) =>
    transition.retainClosedView(Boolean(run.props.get().keepMounted))
  );
  def.feedback.style.presence({
    owner: transition.presentationOwner,
    closed: { blockSize: 0 },
    entered: { blockSize: 'intrinsic' },
    easing: [0.2, 0, 0, 1],
  });
});

const prototype = definePrototype({
  name: 'brutalist-accordion-content',
  setup(def) {
    const transition = asTransition();
    const disclosure = useDisclosure(transition);
    const sync = disclosure.getMethod?.('__disclosurePresenceSync');
    if (typeof sync !== 'function')
      throw new Error('[brutalist-accordion] Missing Base presence action.');
    transition.isPresent.watch((_run, event) => {
      if (event.type === 'next') sync(transition.isPresent.get());
    });
    transition.configure({
      enterDuration: 200,
      leaveDuration: 150,
      interrupt: 'reverse',
      completion: { kind: 'presentation', timeoutMs: 300 },
    });
    def.rule({
      when: () => true,
      style: tw('block min-w-0 bg-secondary-background text-foreground font-sans font-medium'),
    });
    return (renderer) =>
      renderer.el(
        'div',
        {
          style: tw(
            'border-t-2 border-border p-4 text-sm leading-relaxed break-words overflow-x-auto'
          ),
        },
        [renderer.slot()]
      );
  },
});

export default prototype as Prototype<AccordionContentProps, AccordionContentExposes>;
