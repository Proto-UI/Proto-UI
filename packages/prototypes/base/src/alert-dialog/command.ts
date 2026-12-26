import {
  asAccessible,
  createAnatomyFamily,
  createContextKey,
  type AnatomyFamily,
  type ActionContext,
  type Definition,
  type PressCommitFacts,
} from '@proto.ui/core/authoring';
import { setupOverlayCommand, type OverlayCommand } from '../behaviors/overlay-command';

export const ALERT_DIALOG_FAMILY = createAnatomyFamily('base-alert-dialog', {
  roles: {
    root: { actions: { requestFromCommand: ['boolean', 'string', 'string'] } },
    trigger: {},
    mask: {},
    content: {},
    title: {},
    description: {},
    header: {},
    footer: {},
    action: {},
    cancel: {},
  },
  cardinality: {
    root: { min: 1, max: 1 },
    trigger: { min: 0, max: 100 },
    mask: { min: 0, max: 1 },
    content: { min: 0, max: 1 },
    title: { min: 0, max: 1 },
    description: { min: 0, max: 1 },
    header: { min: 0, max: 1 },
    footer: { min: 0, max: 1 },
    action: { min: 0, max: 100 },
    cancel: { min: 0, max: 100 },
  },
  relations: [
    { kind: 'contains', parent: 'root', child: 'trigger' },
    { kind: 'contains', parent: 'root', child: 'mask' },
    { kind: 'contains', parent: 'root', child: 'content' },
    { kind: 'contains', parent: 'content', child: 'title' },
    { kind: 'contains', parent: 'content', child: 'description' },
    { kind: 'contains', parent: 'content', child: 'header' },
    { kind: 'contains', parent: 'content', child: 'footer' },
    { kind: 'contains', parent: 'content', child: 'cancel' },
    { kind: 'contains', parent: 'content', child: 'action' },
  ],
});

export type AlertDialogFamily =
  typeof ALERT_DIALOG_FAMILY extends AnatomyFamily<infer R> ? R : never;

export const ALERT_DIALOG_COMMAND_CONTEXT = createContextKey<{
  rootId: string;
  open: boolean;
  disabled: boolean;
}>('base-alert-dialog');

export type AlertDialogCommand = OverlayCommand;

export function setupAlertDialogCommand(
  def: Definition,
  role: 'trigger' | 'action' | 'cancel'
): AlertDialogCommand {
  def.anatomy.claim(ALERT_DIALOG_FAMILY, { role });
  const dialog = def.context.consumeOptional(ALERT_DIALOG_COMMAND_CONTEXT);
  const familyDisabled = def.derive<boolean>('dialogDisabled', (read) => {
    const facts = read.get(dialog);
    return facts.kind === 'some' && facts.value.disabled;
  });
  const command = setupOverlayCommand(def, familyDisabled);
  const accessible = asAccessible();
  if (role === 'trigger') {
    const expanded = def.derive<boolean>('expanded', (read) => {
      const facts = read.get(dialog);
      return facts.kind === 'some' && facts.value.open;
    });
    const controls = def.derive<string>('controls', (read) => {
      const facts = read.get(dialog);
      return facts.kind === 'some' ? facts.value.rootId + '-content' : '';
    });
    const hasPopup = def.derive<'dialog'>('hasPopup', () => 'dialog');
    accessible.state('expanded', expanded);
    accessible.state('hasPopup', hasPopup);
    accessible.relation('controls', { target: controls });
  }

  const request = (run: ActionContext, source: 'keyboard' | 'pointer', reason: string) => {
    const facts = run.get(dialog);
    if (facts.kind === 'none') return;
    const roots = run.anatomy.order.partsOf(ALERT_DIALOG_FAMILY, 'root');
    if (roots.length === 0) return;
    roots
      .at(0)
      .call('requestFromCommand', reason === 'trigger.press' && !facts.value.open, reason, source);
  };
  if (role === 'action') {
    const action = def.expose.event<{ reason: string }>('action');
    const commit = (run: ActionContext, source: 'keyboard' | 'pointer') => {
      run.set(command.pressed, false);
      if (run.get(command.disabled)) return;
      run.emit(action, { reason: 'action.press' });
      request(run, source, 'action.press');
    };
    accessible.action(
      'activate',
      def.action('activate', (run) => commit(run, 'pointer'))
    );
    def.event.on(
      'press.commit',
      def.action<[PressCommitFacts], void>('pressCommit', (run, press) =>
        commit(run, press.key === '' ? 'pointer' : 'keyboard')
      )
    );
  } else {
    const reason = role === 'trigger' ? 'trigger.press' : 'cancel.press';
    const commit = (run: ActionContext, source: 'keyboard' | 'pointer') => {
      run.set(command.pressed, false);
      if (!run.get(command.disabled)) request(run, source, reason);
    };
    accessible.action(
      'activate',
      def.action('activate', (run) => commit(run, 'pointer'))
    );
    def.event.on(
      'press.commit',
      def.action<[PressCommitFacts], void>('pressCommit', (run, press) =>
        commit(run, press.key === '' ? 'pointer' : 'keyboard')
      )
    );
  }
  return command;
}
