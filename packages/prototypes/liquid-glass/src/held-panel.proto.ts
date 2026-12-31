import {
  createAnatomyFamily,
  defineAsHook,
  type AsHook,
  type Definition,
} from '@proto.ui/core/authoring';

/**
 * The light of a panel while a finger is on it or on one of its rows. The host lights a root only
 * while a pointer is down there, so the panel asks for light all the time.
 */
export function lightOf(def: Definition, share: number) {
  const contrast = def.meta.preference('preference.contrast');
  const forcedColors = def.meta.preference('preference.forcedColors');
  return def.derive('panelLight', (read) =>
    read.get(contrast) !== 'more' && read.get(forcedColors) !== 'active' ? share : 0
  );
}

/**
 * Apple's menu keeps its size while held. Its small pull is not here: the host places an open menu
 * with the same CSS property that the pull needs.
 */
export const asHeldMenu: AsHook<object> = defineAsHook<object>({
  name: 'as-liquid-glass-held-menu',
  setup(def) {
    def.view.motion({ scale: 1, response: 0.38, damping: 1, light: lightOf(def, 1) });
    return {};
  },
});

/**
 * Child commands inside an Alert or Dialog own the innermost pointer press. They report hold and
 * release with their part identity to the enclosing glass panel so the whole panel swells,
 * follows, and glows as one body, and clears automatically if the held child unmounts.
 */
export const DIALOG_PANEL_FAMILY = createAnatomyFamily('liquid-glass-dialog-panel', {
  roles: { root: { actions: { holdPart: ['string'], releasePart: ['string'] } }, part: {} },
  cardinality: { root: { min: 1, max: 1 }, part: { min: 0, max: '*' } },
  relations: [{ kind: 'contains', parent: 'root', child: 'part' }],
});

/**
 * Apple's iOS 26.2 alert (motion-magnet-Alert.log) swells by 1.50 % as one rigid body while held
 * on the panel or on its action buttons (0.30 / 0.62 press, 0.34 / 0.65 release), shifts lightly
 * towards a dragged finger (+0.51 pt across / -0.17 pt up for 100 pt -> pull 0.45), and lights
 * under the fingertip.
 */
export const asHeldDialog: AsHook<object> = defineAsHook<object>({
  name: 'as-liquid-glass-held-dialog',
  setup(def) {
    const selfHeld = def.state.define<boolean>('liquidGlassDialogSelfHeld', {
      initialize: () => false,
    });
    const heldPartId = def.state.define<string>('liquidGlassDialogHeldPartId', {
      initialize: () => '',
    });
    const held = def.derive(
      'liquidGlassDialogHeld',
      (read) => read.get(selfHeld) || read.get(heldPartId) !== ''
    );
    const reducedMotion = def.meta.preference('preference.reducedMotion');
    const contrast = def.meta.preference('preference.contrast');
    const forcedColors = def.meta.preference('preference.forcedColors');
    def.anatomy.claim(DIALOG_PANEL_FAMILY, { role: 'root' });
    const holdSelf = def.action('holdDialogSelf', (run) => run.set(selfHeld, true));
    const releaseSelf = def.action('releaseDialogSelf', (run) => run.set(selfHeld, false));
    const holdPart = def.action('holdDialogPart', (run, partId: string) =>
      run.set(heldPartId, partId)
    );
    const releasePart = def.action('releaseDialogPart', (run, partId: string) => {
      if (partId === '' || run.get(heldPartId) === partId) run.set(heldPartId, '');
    });
    const releaseAll = def.action('releaseDialogAll', (run) => {
      run.set(selfHeld, false);
      run.set(heldPartId, '');
    });
    def.expose.action('holdPart', holdPart);
    def.expose.action('releasePart', releasePart);
    def.anatomy.subscribeParts(DIALOG_PANEL_FAMILY, 'part', (run, parts) => {
      const activeId = run.get(heldPartId);
      if (activeId !== '' && parts.indexOfId(activeId) < 0) run.set(heldPartId, '');
    });
    def.event.on('pointer.down', holdSelf);
    def.event.on('pointer.up', releaseAll);
    def.event.on('pointer.leave', releaseSelf);
    def.event.on('pointer.cancel', releaseAll);
    def.event.on('press.cancel', releaseAll);
    def.event.onGlobal('pointer.up', releaseAll);
    def.event.onGlobal('pointer.cancel', releaseAll);
    def.lifecycle.onUnmounted(releaseAll);
    def.view.motion({
      scale: def.derive('dialogScale', (read) =>
        read.get(held) && read.get(reducedMotion) === 'no-preference' ? 1.015 : 1
      ),
      response: def.derive('dialogResponse', (read) => (read.get(held) ? 0.3 : 0.34)),
      damping: def.derive('dialogDamping', (read) => (read.get(held) ? 0.62 : 0.65)),
      pull: def.derive('dialogPull', (read) =>
        read.get(held) && read.get(reducedMotion) === 'no-preference' ? 0.45 : 0
      ),
      light: def.derive('dialogLight', (read) =>
        read.get(held) && read.get(contrast) !== 'more' && read.get(forcedColors) !== 'active'
          ? 1
          : 0
      ),
    });
    return {};
  },
});

/**
 * Connects an interactive button inside AlertDialog or Dialog to its enclosing glass panel. Leaving
 * the button while dragging intentionally does not release the panel; release happens on pointerup,
 * cancel, or when the held button unmounts (observed by the enclosing panel).
 */
export const asHeldDialogPart: AsHook<object> = defineAsHook<object>({
  name: 'as-liquid-glass-held-dialog-part',
  setup(def) {
    def.anatomy.claim(DIALOG_PANEL_FAMILY, { role: 'part' });
    const tellHold = def.action('tellDialogHold', (run) => {
      const panels = run.anatomy.order.partsOf(DIALOG_PANEL_FAMILY, 'root');
      if (panels.length > 0) {
        panels.at(0).call('holdPart', run.anatomy.order.idOfSelf(DIALOG_PANEL_FAMILY));
      }
    });
    const tellRelease = def.action('tellDialogRelease', (run) => {
      const panels = run.anatomy.order.partsOf(DIALOG_PANEL_FAMILY, 'root');
      if (panels.length > 0) {
        panels.at(0).call('releasePart', run.anatomy.order.idOfSelf(DIALOG_PANEL_FAMILY));
      }
    });
    def.event.on('pointer.down', tellHold);
    def.event.on('pointer.up', tellRelease);
    def.event.on('pointer.cancel', tellRelease);
    def.event.on('press.cancel', tellRelease);
    return {};
  },
});

export const SHEET_PANEL_FAMILY = createAnatomyFamily('liquid-glass-sheet-panel', {
  roles: { root: { actions: { holdPart: ['string'], releasePart: ['string'] } }, part: {} },
  cardinality: { root: { min: 1, max: 1 }, part: { min: 0, max: '*' } },
  relations: [{ kind: 'contains', parent: 'root', child: 'part' }],
});

/**
 * Apple's sheet grows by 0.87 % while a finger is on the sheet or its grabber handle. The first
 * spring is fitted to its layer. The layer comes back without passing its rest size, so the second
 * one is nearly without a swing.
 */
export const asHeldSheet: AsHook<object> = defineAsHook<object>({
  name: 'as-liquid-glass-held-sheet',
  setup(def) {
    const selfHeld = def.state.define<boolean>('liquidGlassSheetSelfHeld', {
      initialize: () => false,
    });
    const heldPartId = def.state.define<string>('liquidGlassSheetHeldPartId', {
      initialize: () => '',
    });
    const held = def.derive(
      'liquidGlassSheetHeld',
      (read) => read.get(selfHeld) || read.get(heldPartId) !== ''
    );
    const reducedMotion = def.meta.preference('preference.reducedMotion');
    def.anatomy.claim(SHEET_PANEL_FAMILY, { role: 'root' });
    const holdSelf = def.action('holdSheetSelf', (run) => run.set(selfHeld, true));
    const releaseSelf = def.action('releaseSheetSelf', (run) => run.set(selfHeld, false));
    const holdPart = def.action('holdSheetPart', (run, partId: string) =>
      run.set(heldPartId, partId)
    );
    const releasePart = def.action('releaseSheetPart', (run, partId: string) => {
      if (partId === '' || run.get(heldPartId) === partId) run.set(heldPartId, '');
    });
    const letGoAll = def.action('letSheetGoAll', (run) => {
      run.set(selfHeld, false);
      run.set(heldPartId, '');
    });
    def.expose.action('holdPart', holdPart);
    def.expose.action('releasePart', releasePart);
    def.anatomy.subscribeParts(SHEET_PANEL_FAMILY, 'part', (run, parts) => {
      const activeId = run.get(heldPartId);
      if (activeId !== '' && parts.indexOfId(activeId) < 0) run.set(heldPartId, '');
    });
    def.event.on('pointer.down', holdSelf);
    def.event.on('pointer.up', letGoAll);
    def.event.on('pointer.leave', releaseSelf);
    def.event.on('pointer.cancel', letGoAll);
    def.event.on('press.cancel', letGoAll);
    def.event.onGlobal('pointer.up', letGoAll);
    def.event.onGlobal('pointer.cancel', letGoAll);
    def.lifecycle.onUnmounted(letGoAll);
    def.view.motion({
      scale: def.derive('sheetScale', (read) =>
        read.get(held) && read.get(reducedMotion) === 'no-preference' ? 1.0087 : 1
      ),
      response: def.derive('sheetResponse', (read) => (read.get(held) ? 0.26 : 0.3)),
      damping: def.derive('sheetDamping', (read) => (read.get(held) ? 0.7 : 0.85)),
    });
    return {};
  },
});

/** Connects a sheet grabber handle to its enclosing sheet so pressing the grabber swells the sheet. */
export const asHeldSheetPart: AsHook<object> = defineAsHook<object>({
  name: 'as-liquid-glass-held-sheet-part',
  setup(def) {
    def.anatomy.claim(SHEET_PANEL_FAMILY, { role: 'part' });
    const tellHold = def.action('tellSheetHold', (run) => {
      const sheets = run.anatomy.order.partsOf(SHEET_PANEL_FAMILY, 'root');
      if (sheets.length > 0) {
        sheets.at(0).call('holdPart', run.anatomy.order.idOfSelf(SHEET_PANEL_FAMILY));
      }
    });
    const tellRelease = def.action('tellSheetRelease', (run) => {
      const sheets = run.anatomy.order.partsOf(SHEET_PANEL_FAMILY, 'root');
      if (sheets.length > 0) {
        sheets.at(0).call('releasePart', run.anatomy.order.idOfSelf(SHEET_PANEL_FAMILY));
      }
    });
    def.event.on('pointer.down', tellHold);
    def.event.on('pointer.up', tellRelease);
    def.event.on('pointer.leave', tellRelease);
    def.event.on('pointer.cancel', tellRelease);
    def.event.on('press.cancel', tellRelease);
    return {};
  },
});
