import { tw, type Definition, type DerivedHandle } from '@proto.ui/core/authoring';
import { setupOverlayPresence, type OverlayPresence, type OverlayTiming } from './overlay-presence';

export type ModalMask = OverlayPresence & { open: DerivedHandle<boolean> };

/** What covers the page behind a modal layer. It owns neither `open` nor its dismissal. */
export function setupModalMask(
  def: Definition,
  open: DerivedHandle<boolean>,
  layerRole: string,
  timing: OverlayTiming
): ModalMask {
  const props = def.props.define({
    passthrough: { type: 'boolean', default: false, empty: 'fallback' },
  });
  def.view.overlay({ open, modal: true, layerRole });
  const mode = def.derive<'participating' | 'passthrough'>('hitMode', (read) =>
    read.get(props.passthrough) ? 'passthrough' : 'participating'
  );
  def.view.hitParticipation({ mode, role: 'mask', debugLabel: layerRole });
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
