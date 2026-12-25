import { tw, type Definition, type DerivedHandle, type ReadHandle } from '@proto.ui/core/authoring';
import type { OverlayCommand } from '@proto.ui/prototypes-base/popover/trigger/proto';
import { SHADCN_STYLE_IDS, type ShadcnStyleId } from '../style-scope/ids';
import { setupShadcnStyleSelection04 } from '../style-scope/authoring';
import {
  SHADCN_ACTION_BASE,
  SHADCN_ACTION_TEXT,
  SHADCN_ACTION_RADIUS,
  SHADCN_ACTION_FOCUS,
  SHADCN_ACTION_SIZES,
  SHADCN_BUTTON_OUTLINE,
  SHADCN_BUTTON_OUTLINE_HOVER,
  SHADCN_MODERN_ACTION_STYLES,
} from '../button/profiles';
import {
  SHADCN_BUTTON_BASE_TOKENS,
  SHADCN_BUTTON_DEFAULT_SIZE_TOKENS,
  SHADCN_BUTTON_OUTLINE_VARIANT_TOKENS,
  SHADCN_BUTTON_OUTLINE_HOVER_TOKENS,
  SHADCN_BUTTON_FOCUS_TOKENS,
  SHADCN_BUTTON_DISABLED_TOKENS,
} from '../button/paint';

const DARK_OUTLINE = {
  vega: 'border-input bg-input/30',
  nova: 'border-input bg-input/30',
  maia: '',
  lyra: 'border-input bg-input/30',
  mira: 'bg-input/30',
  luma: 'bg-transparent',
  sera: '',
  rhea: 'bg-transparent',
  'new-york-v4': 'border-input bg-input/30',
} as const;
const DARK_OUTLINE_HOVER = {
  vega: 'bg-input/50',
  nova: 'bg-input/50',
  maia: 'bg-input/50',
  lyra: 'bg-input/50',
  mira: 'bg-input/50',
  luma: 'bg-input/30',
  sera: 'bg-input/30',
  rhea: 'bg-input/30',
  'new-york-v4': 'bg-input/50',
} as const;

/** Existing Proto command appearance, not an upstream Popover Close export.
 * The default keeps the independently adopted c2a67849 Nova density. Every
 * explicit modern profile maps its own default outline Button paint only.
 * No Button hook, event, variant/size API or second activation owner is added.
 */
export function setupPopoverCommandPaint(
  def: Definition,
  command: OverlayCommand,
  outlined: DerivedHandle<boolean>
): DerivedHandle<ShadcnStyleId> {
  const { disabled, hovered, focusVisible } = command;
  const style = setupShadcnStyleSelection04(def, 'nova');
  const colorScheme = def.meta.preference('preference.colorScheme');
  def.rule({
    when: (read) => read.get(outlined) && read.get(style) === 'new-york-v4',
    style: tw(
      SHADCN_BUTTON_BASE_TOKENS,
      SHADCN_BUTTON_DEFAULT_SIZE_TOKENS,
      SHADCN_BUTTON_OUTLINE_VARIANT_TOKENS
    ),
  });
  def.rule({
    when: (read) =>
      read.get(outlined) &&
      read.get(style) === 'new-york-v4' &&
      read.get(hovered) &&
      !read.get(disabled),
    style: tw(SHADCN_BUTTON_OUTLINE_HOVER_TOKENS),
  });
  for (let i = 0; i < SHADCN_MODERN_ACTION_STYLES.length; i++) {
    const profile = SHADCN_MODERN_ACTION_STYLES[i]!;
    def.rule({
      when: (read) => read.get(outlined) && read.get(style) === profile,
      style: tw(
        SHADCN_ACTION_BASE,
        SHADCN_ACTION_TEXT[profile],
        SHADCN_ACTION_RADIUS[profile],
        SHADCN_ACTION_SIZES[`${profile}-default`],
        SHADCN_BUTTON_OUTLINE[profile]
      ),
    });
    def.rule({
      when: (read) =>
        read.get(outlined) &&
        read.get(style) === profile &&
        read.get(hovered) &&
        !read.get(disabled),
      style: tw(SHADCN_BUTTON_OUTLINE_HOVER[profile]),
    });
  }
  for (let i = 0; i < SHADCN_STYLE_IDS.length; i++) {
    const profile = SHADCN_STYLE_IDS[i]!;
    def.rule({
      when: (read) =>
        read.get(outlined) && read.get(style) === profile && read.get(colorScheme) === 'dark',
      style: tw(DARK_OUTLINE[profile]),
    });
    def.rule({
      when: (read) =>
        read.get(outlined) &&
        read.get(style) === profile &&
        read.get(colorScheme) === 'dark' &&
        read.get(hovered) &&
        !read.get(disabled),
      style: tw(DARK_OUTLINE_HOVER[profile]),
    });
  }
  def.rule({
    when: (read) =>
      read.get(outlined) && read.get(style) === 'new-york-v4' && read.get(focusVisible),
    style: tw(SHADCN_BUTTON_FOCUS_TOKENS),
  });
  for (let i = 0; i < SHADCN_MODERN_ACTION_STYLES.length; i++) {
    const profile = SHADCN_MODERN_ACTION_STYLES[i]!;
    def.rule({
      when: (read) => read.get(outlined) && read.get(style) === profile && read.get(focusVisible),
      style: tw(SHADCN_ACTION_FOCUS[profile]),
    });
  }
  def.rule({
    when: (read) => read.get(disabled),
    style: tw(SHADCN_BUTTON_DISABLED_TOKENS),
  });
  return style;
}
