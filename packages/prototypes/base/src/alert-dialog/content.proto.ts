import {
  asAccessible,
  defineAsHook,
  definePrototype,
  tw,
  type AsHook,
  type Definition,
  type DerivedHandle,
  type DismissReason,
} from '@proto.ui/core/authoring';
import {
  setupOverlayPresence,
  type OverlayPresence,
  type OverlayTiming,
} from '../behaviors/overlay-presence';
import type { OverlayFocusReason } from '../behaviors/overlay-root';
import { ALERT_DIALOG_CONTEXT, ALERT_DIALOG_FAMILY } from './authoring';

export type AlertDialogContent = OverlayPresence & { open: DerivedHandle<boolean> };

/** The panel of an alert dialog. A library that draws it differently gives its timing. */
export function setupAlertDialogContent(
  def: Definition,
  timing: OverlayTiming
): AlertDialogContent {
  def.anatomy.claim(ALERT_DIALOG_FAMILY, { role: 'content' });
  const dialog = def.context.consumeOptional(ALERT_DIALOG_CONTEXT);
  const open = def.derive<boolean>('open', (read) => {
    const facts = read.get(dialog);
    return facts.kind === 'some' && facts.value.open;
  });
  const focusReason = def.derive<OverlayFocusReason>('contentFocusReason', (read) => {
    const facts = read.get(dialog);
    return facts.kind === 'some' ? facts.value.focusReason : 'programmatic';
  });
  def.expose.state('open', open);

  // A framework can attach a title before the content. The subscription reports only what follows.
  const hasTitle = def.state.define<boolean>('hasTitle', { initialize: () => false });
  def.lifecycle.onCreated(
    def.action('seekTitle', (run) => {
      if (run.get(dialog).kind === 'none') return;
      run.set(hasTitle, run.anatomy.order.partsOf(ALERT_DIALOG_FAMILY, 'title').length > 0);
    })
  );
  def.anatomy.subscribeParts(ALERT_DIALOG_FAMILY, 'title', (run, titles) =>
    run.set(hasTitle, titles.length > 0)
  );

  def.view.overlay({ open, availableSpace: true, layerRole: 'alert-dialog-content' });
  // An alert waits for an answer: a press outside does not close it.
  const dismiss = def.action<[DismissReason], void>('dismiss', (run, reason) => {
    const roots = run.anatomy.order.partsOf(ALERT_DIALOG_FAMILY, 'root');
    if (roots.length > 0)
      roots.at(0).call('request', false, reason, reason === 'escape' ? 'keyboard' : 'pointer');
  });
  def.view.boundary({ closeOnEscape: true, closeOnOutsidePress: false, onDismiss: dismiss });
  def.view.focusScope({
    entry: 'first',
    restore: 'previous',
    trap: true,
    loop: true,
    reason: focusReason,
  });
  const presence = setupOverlayPresence(def, open, timing);

  const label = def.derive<string>('label', (read) => {
    const facts = read.get(dialog);
    return read.get(hasTitle) || facts.kind === 'none' ? '' : facts.value.a11yLabel;
  });
  const modal = def.derive<boolean>('modal', () => true);
  const accessible = asAccessible();
  accessible.part(ALERT_DIALOG_FAMILY, { key: 'content' });
  accessible.role('alertdialog');
  accessible.name(label);
  accessible.state('modal', modal);
  accessible.relation('labelledBy', {
    target: { kind: 'part', family: ALERT_DIALOG_FAMILY, role: 'title', key: 'title' },
  });
  accessible.relation('describedBy', {
    target: { kind: 'part', family: ALERT_DIALOG_FAMILY, role: 'description', key: 'description' },
  });
  def.rule({
    when: (read) => !read.get(open) && !read.get(presence.isPresent),
    style: tw('hidden'),
  });
  return { ...presence, open };
}

export const asAlertDialogContent: AsHook<AlertDialogContent> = defineAsHook<AlertDialogContent>({
  name: 'as-alert-dialog-content',
  setup: (def) => setupAlertDialogContent(def, { enterDuration: 300, leaveDuration: 200 }),
});

const alertDialogContent = definePrototype({
  name: 'base-alert-dialog-content',
  setup() {
    asAlertDialogContent();
    return (r) =>
      r.el(
        'div',
        {
          style: tw(
            'fixed left-[var(--proto-ui-available-region-center-x,50%)] top-[var(--proto-ui-available-region-center-y,50%)] max-w-[var(--proto-ui-available-region-width,100%)] max-h-[var(--proto-ui-available-region-height,100%)] overflow-y-auto -translate-x-1/2 -translate-y-1/2'
          ),
        },
        [r.slot()]
      );
  },
});

export default alertDialogContent;
