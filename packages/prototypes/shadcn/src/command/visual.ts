import { COMMAND_PROFILES, COMMAND_MENU_PARTS } from './profiles';
export { COMMAND_PROFILES } from './profiles';
import { defineHook, type DefHandle, type RunHandle } from '@proto.ui/core';
import { tw, type Definition } from '@proto.ui/core/authoring';
import { setupShadcnStyleSelection04 } from '../style-scope/authoring';
import { setupBaseStyleScope } from '../combobox/base-facts';
import { SHADCN_STYLE_IDS, normalizeShadcnStyle, type ShadcnStyleProps } from '../style-scope';
import { COMMAND_INPUT_PAINT } from './paint-context';
export { COMMAND_INPUT_PAINT };
export const COMMAND_PROJECTED_STYLES = SHADCN_STYLE_IDS;

const validateCommandProfile = defineHook<ShadcnStyleProps>({
  name: 'validate-command-profile',
  setup(def) {
    def.props.watchRawAll((run) => {
      normalizeShadcnStyle(run.props.getRaw().styleProfile);
    });
  },
});

export function setupCommandStyle(def: Definition, root = false) {
  validateCommandProfile();
  if (!root) return setupShadcnStyleSelection04(def, 'new-york-v4');
  const scope = setupBaseStyleScope(def);
  return def.derive('commandStyle', (read) => {
    const style = read.get(scope);
    return style === 'inherit' ? 'new-york-v4' : style;
  });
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

export function setupCommandPresentation(def: Definition) {
  return def.props.define({
    presentation: {
      type: 'enum',
      options: ['default', 'menu'],
      empty: 'fallback',
      default: 'default',
    },
  }).presentation;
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

export function setupCommandPartPaint(
  def: Definition,
  part: 'root' | 'wrapper' | 'input' | 'item' | 'list',
  root = false
) {
  const style = setupCommandStyle(def, root);
  const presentation = setupCommandPresentation(def);
  def.rule({
    when: (read) => read.get(presentation) === 'menu',
    style: tw(COMMAND_MENU_PARTS[part]),
  });
  for (const id of SHADCN_STYLE_IDS) {
    const tokens = COMMAND_PROFILES[id][part];
    if (tokens)
      def.rule({
        when: (read) => read.get(style) === id && read.get(presentation) === 'default',
        style: tw(tokens),
      });
  }
  return { style, presentation };
}
