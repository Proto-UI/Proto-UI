import { tw, type Definition } from '@proto.ui/core/authoring';
import type { DrawerCommand } from '@proto.ui/prototypes-base/drawer/trigger/proto';
import { setupShadcnStyleSelection04 } from '../style-scope/authoring';
import {
  SHADCN_BUTTON_BASE_TOKENS,
  SHADCN_BUTTON_OUTLINE_VARIANT_TOKENS,
  SHADCN_BUTTON_DEFAULT_SIZE_TOKENS,
  SHADCN_BUTTON_WRAP_DEFAULT_SIZE_TOKENS,
  SHADCN_BUTTON_OUTLINE_HOVER_TOKENS,
  SHADCN_BUTTON_FOCUS_TOKENS,
  SHADCN_BUTTON_DISABLED_TOKENS,
} from '../button/paint';

/** Existing New York demo-Button appearance is retained as a Proto extension.
 * The modern upstream Trigger and Close are headless, so selecting one of
 * those profiles withdraws this paint without changing the Drawer command.
 */
export function setupDrawerCommandPaint(def: Definition, state: DrawerCommand) {
  const props = def.props.define({
    wrap: { type: 'boolean', default: false, empty: 'fallback' },
  });
  const style = setupShadcnStyleSelection04(def, 'new-york-v4');
  def.rule({
    when: (read) => read.get(style) === 'new-york-v4',
    style: tw(SHADCN_BUTTON_BASE_TOKENS, SHADCN_BUTTON_OUTLINE_VARIANT_TOKENS),
  });
  def.rule({
    when: (read) => read.get(style) === 'new-york-v4' && !read.get(props.wrap),
    style: tw(SHADCN_BUTTON_DEFAULT_SIZE_TOKENS),
  });
  def.rule({
    when: (read) => read.get(style) === 'new-york-v4' && read.get(props.wrap),
    style: tw(SHADCN_BUTTON_WRAP_DEFAULT_SIZE_TOKENS),
  });
  def.rule({
    when: (read) =>
      read.get(style) === 'new-york-v4' && read.get(state.hovered) && !read.get(state.disabled),
    style: tw(SHADCN_BUTTON_OUTLINE_HOVER_TOKENS),
  });
  def.rule({
    when: (read) => read.get(style) === 'new-york-v4' && read.get(state.focusVisible),
    style: tw(SHADCN_BUTTON_FOCUS_TOKENS),
  });
  def.rule({
    when: (read) => read.get(style) === 'new-york-v4' && read.get(state.disabled),
    style: tw(SHADCN_BUTTON_DISABLED_TOKENS),
  });
}
