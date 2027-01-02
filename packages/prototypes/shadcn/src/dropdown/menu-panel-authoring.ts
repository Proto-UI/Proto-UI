import { tw, type Definition, type ReadHandle, type StateHandle } from '@proto.ui/core/authoring';
import { setupShadcnStyleSelection04 } from '../style-scope/authoring';
import type { ShadcnStyleId } from '../style-scope/ids';
import { MENU_PROFILES } from './menu-recipes';

type MenuSide = 'top' | 'right' | 'bottom' | 'left';

/** Reflect the existing Base panel's open state and requested side. Base owns presence,
 * positioning, portal, keyboard navigation, and dismiss; there is only one of each. */
export function paintMenuPanel04(
  def: Definition,
  kind: 'dropdown' | 'context-menu',
  open: StateHandle<boolean>,
  side: ReadHandle<MenuSide>
) {
  const profile = setupShadcnStyleSelection04(def, kind === 'dropdown' ? 'nova' : 'new-york-v4');
  const scheme = def.meta.preference('preference.colorScheme');
  def.rule({
    when: () => true,
    style: tw(
      'z-50 bg-popover text-popover-foreground max-w-[var(--proto-ui-available-width)] max-h-[var(--proto-ui-available-height)] overflow-x-hidden overflow-y-auto outline-none transition-none'
    ),
  });
  const paintProfile = (id: ShadcnStyleId) => {
    const width =
      kind === 'dropdown'
        ? id === 'maia' || id === 'luma' || id === 'sera'
          ? 'min-w-48'
          : 'min-w-32'
        : MENU_PROFILES[`${id}-width`];
    def.rule({
      when: (read) => read.get(profile) === id,
      style: tw(MENU_PROFILES[`${id}-surface`], width, id === 'new-york-v4' ? '' : 'duration-100'),
    });
    if (id === 'rhea' || id === 'luma' || (id === 'maia' && kind === 'dropdown')) {
      def.rule({
        when: (read) => read.get(profile) === id && read.get(scheme) !== 'dark',
        style: tw('ring-foreground/5'),
      });
      def.rule({
        when: (read) => read.get(profile) === id && read.get(scheme) === 'dark',
        style: tw('ring-foreground/10'),
      });
    } else if (id === 'maia') {
      def.rule({ when: (read) => read.get(profile) === id, style: tw('ring-foreground/5') });
    }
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
  // Use Base's exposed state directly: the Adapter can keep its public
  // data-open selector, while static targets lower the same state themselves.
  def.rule({ when: open, style: tw('animate-in fade-in-0 zoom-in-95') });
  def.rule({ when: (read) => !read.get(open), style: tw('animate-out fade-out-0 zoom-out-95') });
  const paintSide = (placement: MenuSide, tokens: string) => {
    def.rule({ when: (read) => read.get(open) && read.get(side) === placement, style: tw(tokens) });
  };
  paintSide('bottom', 'slide-in-from-top-2');
  paintSide('top', 'slide-in-from-bottom-2');
  paintSide('left', 'slide-in-from-right-2');
  paintSide('right', 'slide-in-from-left-2');
}
