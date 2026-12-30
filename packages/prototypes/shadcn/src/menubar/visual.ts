import { tw, type DefHandle, type State } from '@proto.ui/core';
import { SHADCN_STYLE_IDS } from '../style-scope';
import { setupMenuStyle } from '../dropdown/visual';
import type { MenubarTriggerProps } from './types';
import { PROFILES } from './recipes';

export function setupMenubarTriggerPaint(
  def: DefHandle<MenubarTriggerProps>,
  states: {
    disabled: State<boolean>;
    focused: State<boolean>;
    focusVisible: State<boolean>;
    expanded: State<boolean>;
  }
) {
  const style = setupMenuStyle(def);
  def.feedback.style.use(
    tw('flex min-w-0 cursor-default items-center font-medium outline-none select-none')
  );
  for (const id of SHADCN_STYLE_IDS) {
    def.rule({
      when: (w) => w.state(style).eq(id),
      intent: (i) => i.feedback.style.use(tw(PROFILES[id].trigger)),
    });
  }
  def.rule({
    when: (w) => w.all(w.not(w.state(style).eq('new-york-v4')), w.state(states.expanded).eq(true)),
    intent: (i) => i.feedback.style.use(tw('bg-muted')),
  });
  // Base's focusable ownership supplies focused on actual pointer/keyboard
  // entry. A distinct hovered fact is not manufactured from DOM ancestry.
  def.rule({
    when: (w) =>
      w.all(
        w.state(style).eq('new-york-v4'),
        w.any(w.state(states.focused).eq(true), w.state(states.expanded).eq(true))
      ),
    intent: (i) => i.feedback.style.use(tw('bg-accent text-accent-foreground')),
  });
  // Expanded paint is not a closed-trigger keyboard focus affordance.
  // Provide closed focus-visible feedback across all modern profiles.
  def.rule({
    when: (w) =>
      w.all(w.not(w.state(style).eq('new-york-v4')), w.state(states.focusVisible).eq(true)),
    intent: (i) =>
      i.feedback.style.use(tw('ring-2 ring-inset ring-ring forced-colors-focus-outline')),
  });
  def.rule({
    when: (w) => w.state(states.disabled).eq(true),
    intent: (i) => i.feedback.style.use(tw('pointer-events-none opacity-50')),
  });
}
