import { tw, type Definition, type ReadHandle, type StateHandle } from '@proto.ui/core/authoring';
import { setupShadcnStyleSelection04 } from '../style-scope/authoring';
import type { ShadcnStyleId } from '../style-scope/ids';
import { MENU_PROFILES } from './menu-recipes';

/** Paint Base's one roving item. A stationary hover must not leave the old row selected. */
export function paintMenuItem04(
  def: Definition,
  kind: 'dropdown' | 'context-menu',
  active: StateHandle<boolean>,
  disabled: StateHandle<boolean>,
  focused: ReadHandle<boolean>,
  focusVisible: ReadHandle<boolean>,
  pressed: StateHandle<boolean>
) {
  const style = setupShadcnStyleSelection04(def, 'new-york-v4');
  const { inset, variant } = def.props.define({
    inset: { type: 'boolean', empty: 'fallback', default: false },
    variant: {
      type: 'enum',
      options: ['default', 'destructive'],
      empty: 'fallback',
      default: 'default',
    },
  });
  const scheme = def.meta.preference('preference.colorScheme');
  def.rule({
    when: () => true,
    style: tw(
      'relative flex min-w-0 cursor-default select-none items-center outline-none break-words'
    ),
  });
  const paintProfile = (id: ShadcnStyleId) => {
    def.rule({
      when: (r) => r.get(style) === id,
      style: tw(MENU_PROFILES[`${id}-item`], MENU_PROFILES[`${id}-right`]),
    });
    def.rule({
      when: (r) => r.get(style) === id && !r.get(inset),
      style: tw(MENU_PROFILES[`${id}-left`]),
    });
    def.rule({
      when: (r) => r.get(style) === id && r.get(inset),
      style: tw(MENU_PROFILES[`${id}-inset`]),
    });
  };
  paintProfile('vega');
  paintProfile('nova');
  paintProfile('maia');
  paintProfile('lyra');
  paintProfile('mira');
  paintProfile('luma');
  paintProfile('sera');
  paintProfile('rhea');
  paintProfile('new-york-v4');
  const highlighted = def.derive(
    'highlighted',
    (r) =>
      r.get(focused) ||
      r.get(focusVisible) ||
      (r.get(active) && (kind === 'dropdown' || !r.get(disabled)))
  );
  const destructiveHighlight = def.derive(
    'destructiveHighlight',
    (r) => r.get(variant) === 'destructive' && r.get(highlighted)
  );
  def.rule({
    when: (r) => r.get(variant) === 'default' && r.get(highlighted),
    style: tw('bg-accent text-accent-foreground'),
  });
  def.rule({ when: (r) => r.get(variant) === 'destructive', style: tw('text-destructive') });
  def.rule({
    when: (r) => r.get(destructiveHighlight),
    style: tw('bg-destructive/10 text-destructive'),
  });
  def.rule({
    when: (r) => r.get(destructiveHighlight) && r.get(scheme) === 'dark',
    style: tw('bg-destructive/20'),
  });
  if (kind === 'dropdown') {
    // Keep the real press transition subscribed even when focus is unchanged:
    // a pointer press also refreshes the current document theme.
    def.rule({
      when: (r) => r.get(pressed) && r.get(variant) === 'destructive' && r.get(scheme) !== 'dark',
      style: tw('bg-destructive/10 text-destructive'),
    });
    def.rule({
      when: (r) => r.get(pressed) && r.get(variant) === 'destructive' && r.get(scheme) === 'dark',
      style: tw('bg-destructive/20 text-destructive'),
    });
    def.rule({
      when: (r) => r.get(style) === 'new-york-v4' && r.get(variant) === 'default' && r.get(pressed),
      style: tw('bg-accent/80'),
    });
  }
  def.rule({ when: disabled, style: tw('pointer-events-none opacity-50') });
}
