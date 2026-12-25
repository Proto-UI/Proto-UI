import { tw, type DefHandle, type RenderFn, type State } from '@proto.ui/core';
import type {
  SelectTriggerAsHookContract,
  SelectTriggerProps,
} from '@proto.ui/prototypes-base/select';
import { setupGlassCommand } from '../glass-command';

/** Shared liquid-glass Select trigger projection; Base owns interaction, Field owns invalid. */
export function setupSelectTriggerVisual(
  def: DefHandle<SelectTriggerProps>,
  state: SelectTriggerAsHookContract['state'],
  invalid?: State<boolean>
): RenderFn {
  setupGlassCommand(def, state);
  def.feedback.style.use(tw('min-w-0 max-w-full justify-between whitespace-normal text-start'));
  if (invalid) {
    def.rule({
      when: (w) => w.state(invalid).eq(true),
      intent: (i) => i.feedback.style.use(tw('border-2 border-destructive')),
    });
  }
  return (renderer) => [
    renderer.r.slot(),
    renderer.el(
      'span',
      { style: tw('pointer-events-none flex size-4 shrink-0 items-center justify-center') },
      renderer.svg.root(
        {
          viewBox: '0 0 24 24',
          'aria-hidden': 'true',
          width: 16,
          height: 16,
          fill: 'none',
          stroke: 'currentColor',
          strokeWidth: 2,
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
        },
        renderer.svg.path({ d: 'm7 15 5 5 5-5M7 9l5-5 5 5' })
      )
    ),
  ];
}
