import {
  asAccessible,
  asFocusable,
  asTrigger,
  type ActionContext,
  type Definition,
  type PressCommitFacts,
} from '@proto.ui/core/authoring';
import type { OverlayCommand } from '../behaviors/overlay-command';
import { DRAWER_CONTEXT, DRAWER_FAMILY } from './authoring';

export type DrawerCommand = OverlayCommand;

/**
 * Button command shared by Drawer Trigger and Close. Root stays the owner of
 * open state; commands only submit requests through the family bridge action.
 */
export function setupDrawerCommand(def: Definition, role: 'trigger' | 'close'): DrawerCommand {
  def.anatomy.claim(DRAWER_FAMILY, { role });
  asTrigger();
  const props = def.props.define({
    disabled: { type: 'boolean', default: false, empty: 'fallback' },
  });
  const context = def.context.consumeOptional(DRAWER_CONTEXT);
  const disabled = def.state.define<boolean>('disabled', {
    initialize: (read) => read.get(props.disabled),
  });
  const hovered = def.state.define<boolean>('hovered', { initialize: () => false });
  const pressed = def.state.define<boolean>('pressed', { initialize: () => false });
  const focus = asFocusable();
  focus.configure({ disabled });

  def.expose.state('disabled', disabled);
  def.expose.state('hovered', hovered);
  def.expose.state('focused', focus.focused);
  def.expose.state('focusVisible', focus.focusVisible);
  def.expose.state('pressed', pressed);
  def.expose.method('focusSelf', focus.focusSelf);

  const accessible = asAccessible();
  accessible.role('button');
  accessible.nameFromContent();
  accessible.state('disabled', disabled);

  const isTrigger = role === 'trigger';
  if (isTrigger) {
    const expanded = def.derive<boolean>('drawerExpanded', (read) => {
      const owner = read.get(context);
      return owner.kind === 'some' && owner.value.open && owner.value.contentAdmitted;
    });
    const controls = def.derive<string>('drawerContentId', (read) => {
      const owner = read.get(context);
      return owner.kind === 'some' ? owner.value.rootId + '-content' : '';
    });
    const popup = def.derive<'dialog'>('drawerHasPopup', () => 'dialog');
    accessible.state('expanded', expanded);
    accessible.state('hasPopup', popup);
    accessible.relation('controls', { target: controls });
  }

  const sync = def.action('syncDisabled', (run) => {
    const owner = run.get(context);
    const next = run.get(props.disabled) || (owner.kind === 'some' && owner.value.disabled);
    run.set(disabled, next);
    if (next) {
      run.set(hovered, false);
      run.set(pressed, false);
    }
  });
  def.observe([props.disabled, context], sync);
  def.lifecycle.onCreated(sync);

  const clear = def.action('clearInteraction', (run) => {
    run.set(hovered, false);
    run.set(pressed, false);
  });
  def.lifecycle.onUnmounted(clear);
  def.event.on('pointer.cancel', clear);
  def.event.on('pointer.leave', clear);
  def.event.on('press.cancel', clear);
  def.event.on(
    'pointer.enter',
    def.action('hover', (run) => {
      if (!run.get(disabled)) run.set(hovered, true);
    })
  );
  def.event.on(
    'pointer.down',
    def.action('press', (run) => {
      if (!run.get(disabled)) run.set(pressed, true);
    })
  );
  def.event.on(
    'pointer.up',
    def.action('release', (run) => run.set(pressed, false))
  );
  def.event.onGlobal(
    'key.down',
    def.action('preventSpace', () => {}),
    {
      preventDefault: (read, event) =>
        !read.get(disabled) && read.get(focus.focused) && event.key === ' ',
    }
  );

  const request = (run: ActionContext, source: 'keyboard' | 'pointer') => {
    run.set(pressed, false);
    if (run.get(disabled)) return;
    if (run.get(context).kind === 'none') return;
    const roots = run.anatomy.order.partsOf(DRAWER_FAMILY, 'root');
    if (roots.length === 0) return;
    roots
      .at(0)
      .call(
        'requestFromCommand',
        isTrigger ? 'toggle' : 'close',
        isTrigger ? 'trigger.press' : 'close.press',
        source
      );
  };
  accessible.action(
    'activate',
    def.action('activate', (run) => request(run, 'pointer'))
  );
  def.event.on(
    'press.commit',
    def.action<[PressCommitFacts], void>('commit', (run, event) => {
      request(run, event.key === '' ? 'pointer' : 'keyboard');
    })
  );

  return {
    disabled,
    hovered,
    pressed,
    focused: focus.focused,
    focusVisible: focus.focusVisible,
  };
}
