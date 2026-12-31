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
import { DIALOG_CONTEXT, DIALOG_FAMILY } from './authoring';

export type DialogContent = OverlayPresence & { open: DerivedHandle<boolean> };

/** The panel of a dialog. A library that draws it differently gives its timing. */
export function setupDialogContent(def: Definition, timing: OverlayTiming): DialogContent {
  def.anatomy.claim(DIALOG_FAMILY, { role: 'content' });
  const props = def.props.define({
    focusEntry: {
      type: 'enum',
      options: ['auto', 'manual', 'content'],
      default: 'auto',
      empty: 'fallback',
    },
  });
  const dialog = def.context.consumeOptional(DIALOG_CONTEXT);
  const open = def.derive<boolean>('open', (read) => {
    const facts = read.get(dialog);
    return facts.kind === 'some' && facts.value.open;
  });
  const alert = def.derive<boolean>('alert', (read) => {
    const facts = read.get(dialog);
    return facts.kind === 'some' && facts.value.alert;
  });
  const focusReason = def.derive<OverlayFocusReason>('contentFocusReason', (read) => {
    const facts = read.get(dialog);
    return facts.kind === 'some' ? facts.value.focusReason : 'programmatic';
  });
  def.expose.state('open', open);

  // P-BASE-DIALOG-CONTENT-AVAILABLE
  def.view.overlay({ open, availableSpace: true, layerRole: 'dialog-content' });
  // P-BASE-DIALOG-CONTENT-DISMISS, P-BASE-DIALOG-CONTENT-CONTROLLED
  const dismiss = def.action<[DismissReason], void>('dismiss', (run, reason) => {
    const roots = run.anatomy.order.partsOf(DIALOG_FAMILY, 'root');
    if (roots.length > 0)
      roots.at(0).call('request', false, reason, reason === 'escape' ? 'keyboard' : 'pointer');
  });
  const byPress = def.derive<boolean>('closesOnOutsidePress', (read) => !read.get(alert));
  def.view.boundary({ closeOnEscape: true, closeOnOutsidePress: byPress, onDismiss: dismiss });
  // P-BASE-DIALOG-CONTENT-FOCUS, P-BASE-DIALOG-CONTENT-ENTRY-POLICY,
  // P-BASE-DIALOG-CONTENT-CONTENT-ENTRY
  const entry = def.derive<'first' | 'container' | 'manual'>('focusEntryPoint', (read) => {
    const asked = read.get(props.focusEntry);
    return asked === 'content' ? 'container' : asked === 'manual' ? 'manual' : 'first';
  });
  def.view.focusScope({ entry, restore: 'previous', trap: true, loop: true, reason: focusReason });
  // P-BASE-DIALOG-CONTENT-PRESENCE
  const presence = setupOverlayPresence(def, open, timing);

  // A framework can attach the title before the content. The subscription reports only what follows.
  const hasTitle = def.state.define<boolean>('hasTitle', { initialize: () => false });
  def.lifecycle.onCreated(
    def.action('seekTitle', (run) => {
      if (run.get(dialog).kind === 'none') return;
      run.set(hasTitle, run.anatomy.order.partsOf(DIALOG_FAMILY, 'title').length > 0);
    })
  );
  def.anatomy.subscribeParts(DIALOG_FAMILY, 'title', (run, titles) =>
    run.set(hasTitle, titles.length > 0)
  );
  // P-BASE-DIALOG-CONTENT-A11Y-ROLE, P-BASE-DIALOG-CONTENT-A11Y-RELATIONS
  const role = def.derive<'dialog' | 'alertdialog'>('dialogRole', (read) =>
    read.get(alert) ? 'alertdialog' : 'dialog'
  );
  const label = def.derive<string>('label', (read) => {
    const facts = read.get(dialog);
    return read.get(hasTitle) || facts.kind === 'none' ? '' : facts.value.a11yLabel;
  });
  const modal = def.derive<boolean>('modal', () => true);
  const accessible = asAccessible();
  accessible.part(DIALOG_FAMILY, { key: 'content' });
  accessible.role(role);
  accessible.name(label);
  accessible.state('modal', modal);
  accessible.relation('labelledBy', {
    target: { kind: 'part', family: DIALOG_FAMILY, role: 'title', key: 'title' },
  });
  accessible.relation('describedBy', {
    target: { kind: 'part', family: DIALOG_FAMILY, role: 'description', key: 'description' },
  });
  def.rule({
    when: (read) => !read.get(open) && !read.get(presence.isPresent),
    style: tw('hidden'),
  });
  return { ...presence, open };
}

// P-BASE-DIALOG-CONTENT-AUTHORING-ENTRIES
export const asDialogContent: AsHook<DialogContent> = defineAsHook<DialogContent>({
  name: 'as-dialog-content',
  setup: (def) => setupDialogContent(def, { enterDuration: 300, leaveDuration: 200 }),
});

const dialogContent = definePrototype({
  name: 'base-dialog-content',
  setup() {
    asDialogContent();
    return (r) =>
      r.el(
        'div',
        {
          style: tw(
            'fixed z-50 left-[var(--proto-ui-available-region-center-x,50%)] top-[var(--proto-ui-available-region-center-y,50%)] max-w-[var(--proto-ui-available-region-width,100%)] max-h-[var(--proto-ui-available-region-height,100%)] overflow-y-auto -translate-x-1/2 -translate-y-1/2'
          ),
        },
        [r.slot()]
      );
  },
});

export default dialogContent;
