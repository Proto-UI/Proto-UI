import { tw, type DefHandle, type RenderFn, type State } from '@proto.ui/core';
import type {
  SelectTriggerAsHookContract,
  SelectTriggerProps,
} from '@proto.ui/prototypes-base/select';
import { COMMAND_FOCUS, COMMAND_DISABLED } from '../interactive-surface';
import { EDGE, FILL_DISABLED_GLASS, FILL_REGULAR, GLASS_COMMAND } from '../overlay-surface';

/** Shared liquid-glass Select trigger projection; Base owns interaction, Field owns invalid. */
export function setupSelectTriggerVisual(
  def: DefHandle<SelectTriggerProps>,
  state: SelectTriggerAsHookContract['state'],
  invalid?: State<boolean>
): RenderFn {
  const { pressed, focusVisible, disabled } = state;
  // Shared typed optical intent; host realization is independently evidenced.
  // Never substitute adaptive/native blur for an explicit liquid-glass request.
  def.feedback.material.declare({
    version: 2,
    shape: { kind: 'rounded-rect', geometry: 'style' },
    source: { kind: 'in-app-backdrop' },
    fallback: { fill: 'style', foreground: 'style' },
  });
  // The Host suppresses motion for restrictive or unknown preferences without
  // replacing this complete candidate or losing the neutral contact carrier.
  for (const isPressed of [false, true]) {
    def.rule({
      when: (w) => w.all(w.state(pressed).eq(isPressed), w.state(disabled).eq(false)),
      intent: (i) =>
        i.feedback.material.use({
          intent: 'liquid-glass',
          deformation: {
            kind: 'press',
            phase: isPressed ? 'pressed' : 'rest',
            contact: 'pointer',
          },
        }),
    });
  }

  def.feedback.style.use(
    tw(
      GLASS_COMMAND,
      FILL_REGULAR,
      'min-w-0 max-w-full justify-between whitespace-normal text-start'
    )
  );
  // The glass draws its own edge. Without it the shape needs a line.
  def.rule({
    when: (w) =>
      w.any(
        w.meta('preference.contrast').eq('more'),
        w.meta('preference.forcedColors').eq('active')
      ),
    intent: (i) => i.feedback.style.use(tw(EDGE)),
  });
  def.rule({
    when: (w) => w.state(focusVisible).eq(true),
    intent: (i) => i.feedback.style.use(tw(COMMAND_FOCUS)),
  });
  def.rule({
    when: (w) => w.state(disabled).eq(true),
    intent: (i) => i.feedback.style.use(tw(COMMAND_DISABLED, FILL_DISABLED_GLASS)),
  });
  // A disabled glass command stays glass and does not react to touch.
  def.rule({
    when: (w) => w.state(disabled).eq(true),
    intent: (i) => i.feedback.material.use({ intent: 'liquid-glass' }),
  });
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
