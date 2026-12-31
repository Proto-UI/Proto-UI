import {
  defineAsHook,
  definePrototype,
  tw,
  type AsHook,
  type Definition,
  type DerivedHandle,
} from '@proto.ui/core/authoring';
import {
  setupOverlayPresence,
  type OverlayPresence,
  type OverlayTiming,
} from '../behaviors/overlay-presence';
import { DIALOG_CONTEXT, DIALOG_FAMILY } from './authoring';

export type DialogMask = OverlayPresence & { open: DerivedHandle<boolean> };

/** What covers the page behind a dialog. A library that draws it differently gives its timing. */
export function setupDialogMask(def: Definition, timing: OverlayTiming): DialogMask {
  // P-BASE-DIALOG-MASK-MODAL
  def.anatomy.claim(DIALOG_FAMILY, { role: 'mask' });
  // P-BASE-DIALOG-MASK-PASSTHROUGH
  const props = def.props.define({
    passthrough: { type: 'boolean', default: false, empty: 'fallback' },
  });
  const dialog = def.context.consumeOptional(DIALOG_CONTEXT);
  const open = def.derive<boolean>('open', (read) => {
    const facts = read.get(dialog);
    return facts.kind === 'some' && facts.value.open;
  });
  // P-BASE-DIALOG-MASK-MODAL, P-BASE-DIALOG-MASK-NO-DISMISS
  def.view.overlay({ open, modal: true, layerRole: 'dialog-mask' });
  const mode = def.derive<'participating' | 'passthrough'>('hitMode', (read) =>
    read.get(props.passthrough) ? 'passthrough' : 'participating'
  );
  def.view.hitParticipation({ mode, role: 'mask', debugLabel: 'dialog-mask' });
  // P-BASE-DIALOG-MASK-PRESENCE
  const presence = setupOverlayPresence(def, open, timing);
  // A press on the mask must not take the focus that the closing content gives back.
  const passes = def.state.define<boolean>('passesPresses', {
    initialize: (read) => read.get(props.passthrough),
  });
  def.observe(
    props.passthrough,
    def.action('syncPasses', (run) => run.set(passes, run.get(props.passthrough)))
  );
  def.event.on(
    'pointer.down',
    def.action('keepFocus', () => {}),
    { preventDefault: (read) => !read.get(passes) }
  );
  def.rule({
    when: (read) => !read.get(open) && !read.get(presence.isPresent),
    style: tw('hidden'),
  });
  return { ...presence, open };
}

// P-BASE-DIALOG-MASK-AUTHORING-ENTRIES
export const asDialogMask: AsHook<DialogMask> = defineAsHook<DialogMask>({
  name: 'as-dialog-mask',
  setup: (def) => setupDialogMask(def, { enterDuration: 300, leaveDuration: 200 }),
});

const dialogMask = definePrototype({
  name: 'base-dialog-mask',
  setup(def) {
    asDialogMask();
    def.rule({ when: () => true, style: tw('fixed inset-0 z-40') });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default dialogMask;
