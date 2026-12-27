import {
  asAccessible,
  type ActionContext,
  type Definition,
  type PressCommitFacts,
} from '@proto.ui/core/authoring';
import { setupOverlayCommand, type OverlayCommand } from '../behaviors/overlay-command';
import type { ButtonDisabledOwner } from '../button/button.proto';
import { DRAWER_CONTEXT, DRAWER_FAMILY } from './authoring';

export type DrawerCommand = OverlayCommand;

/**
 * Drawer-owned command substrate shared by Trigger and Close. It deliberately
 * consumes core authoring primitives rather than the Button prototype protocol,
 * preserving independent Base prototype ownership.
 */
export function setupDrawerCommand(def: Definition, role: 'trigger' | 'close'): DrawerCommand {
  def.anatomy.claim(DRAWER_FAMILY, { role });
  const drawer = def.context.consumeOptional(DRAWER_CONTEXT);
  const familyDisabled = def.derive<boolean>('drawerDisabled', (read) => {
    const facts = read.get(drawer);
    return facts.kind === 'some' ? facts.value.disabled : false;
  });
  const command = setupOverlayCommand(def, familyDisabled);
  const accessible = asAccessible();
  const isTrigger = role === 'trigger';
  if (isTrigger) {
    const expanded = def.derive<boolean>('drawerExpanded', (read) => {
      const facts = read.get(drawer);
      return facts.kind === 'some' ? facts.value.open && facts.value.contentAdmitted : false;
    });
    const controls = def.derive<string>('drawerContentId', (read) => {
      const facts = read.get(drawer);
      return facts.kind === 'some' ? facts.value.rootId + '-content' : '';
    });
    const hasPopup = def.derive<'dialog'>('drawerHasPopup', () => 'dialog');
    accessible.state('expanded', expanded);
    accessible.state('hasPopup', hasPopup);
    accessible.relation('controls', { target: controls });
  }

  const request = isTrigger
    ? (run: ActionContext, source: 'keyboard' | 'pointer') => {
        run.set(command.pressed, false);
        if (run.get(command.disabled)) return;
        const facts = run.get(drawer);
        if (facts.kind === 'some') {
          const roots = run.anatomy.order.partsOf(DRAWER_FAMILY, 'root');
          if (roots.length === 0) return;
          roots.at(0).call('requestFromCommand', !facts.value.open, 'trigger.press', source);
        }
      }
    : (run: ActionContext, source: 'keyboard' | 'pointer') => {
        run.set(command.pressed, false);
        if (run.get(command.disabled)) return;
        const facts = run.get(drawer);
        if (facts.kind === 'none') return;
        const roots = run.anatomy.order.partsOf(DRAWER_FAMILY, 'root');
        if (roots.length === 0) return;
        roots.at(0).call('requestFromCommand', false, 'close.press', source);
      };
  accessible.action(
    'activate',
    def.action('activate', (run) => request(run, 'pointer'))
  );
  def.event.on(
    'press.commit',
    def.action<[PressCommitFacts], void>('pressCommit', (run, press) =>
      request(run, press.key === '' ? 'pointer' : 'keyboard')
    )
  );
  return command;
}

/** Add Drawer command relationships to an existing control without creating a
 * second role, focus stop, input schema or physical carrier. */
export function setupDrawerTriggerCommand(def: Definition, button: ButtonDisabledOwner): void {
  def.anatomy.claim(DRAWER_FAMILY, { role: 'trigger' });
  const drawer = def.context.consumeOptional(DRAWER_CONTEXT);
  const inheritedDisabled = def.derive<boolean>('drawerCommandDisabled', (read) => {
    const facts = read.get(drawer);
    return facts.kind === 'some' && facts.value.disabled;
  });
  button.configureDisabled(inheritedDisabled);
  const expanded = def.derive<boolean>('drawerCommandExpanded', (read) => {
    const facts = read.get(drawer);
    return facts.kind === 'some' && facts.value.open && facts.value.contentAdmitted;
  });
  const controls = def.derive<string>('drawerCommandControls', (read) => {
    const facts = read.get(drawer);
    return facts.kind === 'some' ? facts.value.rootId + '-content' : '';
  });
  const popup = def.derive<'dialog'>('drawerCommandPopup', () => 'dialog');
  const accessible = asAccessible();
  accessible.state('expanded', expanded);
  accessible.state('hasPopup', popup);
  accessible.relation('controls', { target: controls });
  def.event.on(
    'press.commit',
    def.action<[PressCommitFacts], void>('requestDrawer', (run, event) => {
      const facts = run.get(drawer);
      if (run.get(button.disabled) || facts.kind === 'none' || facts.value.disabled) return;
      const roots = run.anatomy.order.partsOf(DRAWER_FAMILY, 'root');
      if (roots.length > 0)
        roots
          .at(0)
          .call(
            'requestFromCommand',
            !facts.value.open,
            'trigger.press',
            event.key === '' ? 'pointer' : 'keyboard'
          );
    })
  );
}

/** Close-only companion for a Button carrier; Button keeps its click expose. */
export function setupDrawerCloseCommand(def: Definition, button: ButtonDisabledOwner): void {
  def.anatomy.claim(DRAWER_FAMILY, { role: 'close' });
  const drawer = def.context.consumeOptional(DRAWER_CONTEXT);
  const inheritedDisabled = def.derive<boolean>('drawerCommandDisabled', (read) => {
    const facts = read.get(drawer);
    return facts.kind === 'some' && facts.value.disabled;
  });
  button.configureDisabled(inheritedDisabled);
  def.event.on(
    'press.commit',
    def.action<[PressCommitFacts], void>('closeDrawer', (run, event) => {
      const facts = run.get(drawer);
      if (run.get(button.disabled) || facts.kind === 'none' || facts.value.disabled) return;
      const roots = run.anatomy.order.partsOf(DRAWER_FAMILY, 'root');
      if (roots.length > 0)
        roots
          .at(0)
          .call(
            'requestFromCommand',
            false,
            'close.press',
            event.key === '' ? 'pointer' : 'keyboard'
          );
    })
  );
}
