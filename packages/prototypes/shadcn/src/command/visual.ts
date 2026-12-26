import { COMMAND_PROFILES, COMMAND_MENU_PARTS } from './profiles';
export { COMMAND_PROFILES } from './profiles';
import { tw, type DefHandle, type RunHandle } from '@proto.ui/core';
import {
  SHADCN_STYLE_IDS,
  setupShadcnStyleScope,
  setupShadcnStyleSelection,
  type ShadcnStyleProps,
} from '../style-scope';
import type { CommandPresentationProps } from './types';
import { COMMAND_INPUT_PAINT } from './paint-context';
export { COMMAND_INPUT_PAINT };
export const COMMAND_PROJECTED_STYLES = SHADCN_STYLE_IDS;

export function setupCommandStyle<
  Props extends ShadcnStyleProps,
  Exposes = Record<string, unknown>,
>(def: DefHandle<Props, Exposes>, root = false) {
  if (root) setupShadcnStyleScope(def);
  return setupShadcnStyleSelection(def, 'new-york-v4');
}

export function setupCommandInputMode<
  Props extends ShadcnStyleProps,
  Exposes = Record<string, unknown>,
>(def: DefHandle<Props, Exposes>) {
  const command = def.state.bool('commandInputPaint', false);
  const sync = (run: RunHandle<Props>) => {
    command.set(
      run.context.tryRead(COMMAND_INPUT_PAINT)?.command === true,
      'reason: owned Command input wrapper'
    );
  };
  def.context.trySubscribe(COMMAND_INPUT_PAINT, sync);
  def.lifecycle.onCreated(sync);
  def.lifecycle.onMounted(sync);
  def.lifecycle.onUpdated(sync);
  return command;
}

export function setupCommandPresentation<
  Props extends ShadcnStyleProps & CommandPresentationProps,
  Exposes = Record<string, unknown>,
>(def: DefHandle<Props, Exposes>) {
  const cdef = def as unknown as DefHandle<ShadcnStyleProps & CommandPresentationProps>;
  cdef.props.define({
    presentation: { type: 'enum', options: ['default', 'menu'], empty: 'fallback' },
  });
  cdef.props.setDefaults({ presentation: 'default' });
}

/** Private wrapper-owned presentation, never optional prefix/Anatomy presence. */
export function setupCommandMenuInputMode(def: DefHandle<ShadcnStyleProps>) {
  const menu = def.state.bool('commandMenuInputPaint', false);
  const sync = (run: RunHandle<ShadcnStyleProps>) => {
    const paint = run.context.tryRead(COMMAND_INPUT_PAINT);
    menu.set(
      paint?.command === true && paint.presentation === 'menu',
      'reason: explicit Command wrapper menu presentation'
    );
  };
  def.context.trySubscribe(COMMAND_INPUT_PAINT, sync);
  def.lifecycle.onCreated(sync);
  def.lifecycle.onMounted(sync);
  def.lifecycle.onUpdated(sync);
  return menu;
}

export function setupCommandPartPaint<
  Props extends ShadcnStyleProps & { presentation?: 'default' | 'menu' },
  Exposes = Record<string, unknown>,
>(
  def: DefHandle<Props, Exposes>,
  part: 'root' | 'wrapper' | 'input' | 'item' | 'list',
  root = false
) {
  const style = setupCommandStyle(def, root);
  setupCommandPresentation(def);
  const cdef = def as unknown as DefHandle<
    ShadcnStyleProps & { presentation?: 'default' | 'menu' }
  >;
  cdef.rule({
    when: (w) => w.prop('presentation').eq('menu'),
    intent: (i) => i.feedback.style.use(tw(COMMAND_MENU_PARTS[part])),
  });
  for (const id of SHADCN_STYLE_IDS) {
    const tokens = COMMAND_PROFILES[id][part];
    if (tokens)
      cdef.rule({
        when: (w) => w.all(w.state(style).eq(id), w.prop('presentation').eq('default')),
        intent: (i) => i.feedback.style.use(tw(tokens)),
      });
  }
  return style;
}
