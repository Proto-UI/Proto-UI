import type { AnatomyPartView, OverlayHandle, RunHandle } from '@proto.ui/core';
import type { SelectContentProps } from './types';
import { SELECT_CONTEXT, SELECT_FAMILY } from './shared';
import { resolveSelectAlignment } from './alignment-intent';

type Run = RunHandle<SelectContentProps>;
export type SelectPresentationPhase =
  | 'unsettled'
  | 'legacy'
  | 'popper'
  | 'full-pending'
  | 'valid'
  | 'structure-invalid'
  | 'unsupported-selection'
  | 'geometry-unavailable';

/** Private semantic controller; Content alone applies presence, gate and focus effects. */
export function createSelectAlignmentController(options: {
  overlay: Pick<OverlayHandle<SelectContentProps>, 'registerTargetAlignment'>;
  changed(run: Run): void;
  applied(
    run: Run,
    row: AnatomyPartView | null,
    current: () => boolean,
    admission: {
      preserveFocus: boolean;
      accept(): boolean;
    }
  ): void;
}) {
  let phase: SelectPresentationPhase = 'unsettled';
  let diagnostic = '';
  let surfacePaint = false;
  let settled = false;
  let mounted = false;
  let disposed = false;
  let structureVersion = 0;
  let structureDirty = true;
  let request = 0;
  let lastKey = '';
  let lastRevision = -1;
  let cycle = 0;
  /** The opening whose parts or selection do not allow what `auto` would like. */
  let withdrawn = -1;
  let wasOpen = false;
  let initial = true;
  let rejectedGeometry: {
    recordCount: number;
    nonemptyValueCount: number;
    recordsSignature: string;
  } | null = null;
  // A policy-only remeasurement confirms layout without acquiring a new entry-focus right.
  // Retain only semantic scalars and structural generation, never DOM targets or measurements.
  type FocusShape = string;
  let lastAcceptedFocusShape: FocusShape | null = null;
  let lastObservedFocusValue: string | null = null;
  let lastObservedFocusMode: string | null = null;
  type InitialFallback = { rootValue: string; candidateValue: string; structureVersion: number };
  let initialFallback: InitialFallback | null = null;
  let applied: {
    id: number;
    run: Run;
    row: AnatomyPartView | null;
    fallback: InitialFallback | null;
    focusShape: FocusShape;
    preserveFocus: boolean;
    current(): boolean;
  } | null = null;

  const readContext = (run: Run) => {
    try {
      return run.context.read(SELECT_CONTEXT);
    } catch (error) {
      if ((error as { code?: string })?.code === 'CONTEXT_DISCONNECTED') return null;
      throw error;
    }
  };
  const readMode = (run: Run): 'popper' | 'item-aligned' => {
    const wanted = run.props.get().position ?? 'popper';
    if (wanted !== 'auto') return wanted;
    const precise = run.meta?.get('preference.controlProfile') === 'fine';
    return precise && withdrawn !== cycle ? 'item-aligned' : 'popper';
  };
  /** `auto` asks for nothing that an author has to repair, so it takes the other placement. */
  const withdraw = (run: Run) => {
    if (run.props.get().position !== 'auto') return false;
    withdrawn = cycle;
    phase = 'unsettled';
    lastKey = '';
    reconcile(run, true);
    return true;
  };
  const notify = (run: Run, next: SelectPresentationPhase, reason = '') => {
    // An aborted presentation cannot lend its old entry rights to a later repair.
    if (next !== 'valid' && next !== 'full-pending') lastAcceptedFocusShape = null;
    if (next === 'valid') rejectedGeometry = null;
    phase = next;
    diagnostic = reason;
    options.changed(run);
  };
  const clear = () => {
    const id = ++request;
    applied = null;
    options.overlay.registerTargetAlignment(null);
    return id;
  };
  const prepareDetachedView = (run: Run) => {
    // The parked children express author intent, but the next lease and entry
    // must use the parts committed by the returning presentation.
    settled = false;
    lastKey = '';
    notify(run, 'unsettled');
  };
  let delivering = false;
  const deliver = () => {
    const next = applied;
    if (delivering || !mounted || !next || !next.current()) return;
    delivering = true;
    let completedNormally = false;
    try {
      let accepted = false;
      options.applied(next.run, next.row, () => mounted && next.current(), {
        preserveFocus: next.preserveFocus,
        accept() {
          if (!mounted || !next.current()) return false;
          if (accepted) return true;
          accepted = true;
          // Content confirms readiness before any focus callback can reenter.
          lastAcceptedFocusShape = next.focusShape;
          if (initial) initialFallback = next.fallback;
          initial = false;
          if (applied === next) applied = null;
          return true;
        },
      });
      completedNormally = true;
    } finally {
      delivering = false;
      // A focus callback may synchronously complete a newer request. Drain only
      // that successor, never spin the same rejected admission or replace an error.
      if (completedNormally && applied && applied !== next) deliver();
    }
  };
  const reconcile = (run: Run, structural = false) => {
    if (disposed) return;
    const ctx = readContext(run);
    if (!ctx) return;
    const mode = readMode(run);
    // 同批打开和赋值可先后发布。首个定位请求发出后再换值才算打开期间更新。
    if (wasOpen && phase === 'full-pending' && ctx.value !== lastObservedFocusValue)
      initial = false;
    // A semantic excursion retires the old focus exemption immediately, even
    // when its request stays pending or cannot be admitted. Returning to an old
    // value later is a genuine value replacement, not a sizing-only refresh.
    if (ctx.value !== lastObservedFocusValue || mode !== lastObservedFocusMode)
      lastAcceptedFocusShape = null;
    lastObservedFocusValue = ctx.value;
    lastObservedFocusMode = mode;
    const revision = ctx.collectionRevision ?? 0;
    if (
      initialFallback &&
      (mode !== 'item-aligned' ||
        initialFallback.rootValue !== ctx.value ||
        initialFallback.structureVersion !== structureVersion)
    ) {
      initialFallback = null;
    }
    if (!ctx.open) {
      if (wasOpen) clear();
      wasOpen = false;
      rejectedGeometry = null;
      initial = true;
      initialFallback = null;
      lastAcceptedFocusShape = null;
      lastKey = '';
      return;
    }
    const reopened = !wasOpen;
    if (!wasOpen) {
      wasOpen = true;
      ++cycle;
      initial = true;
    }
    if (reopened && !mounted && phase === 'geometry-unavailable') {
      prepareDetachedView(run);
      return;
    }
    if (!settled) return;
    if (phase === 'structure-invalid' && !structural && mode !== 'popper') return;
    const recoveringGeometry = phase === 'geometry-unavailable' && !reopened && mode !== 'popper';
    if (
      recoveringGeometry &&
      diagnostic !== 'select.geometry.unsupported-size-mode' &&
      !structural &&
      revision === lastRevision
    )
      return;
    const key = `${cycle}:${structureVersion}:${revision}:${mode}:${ctx.value}`;
    if (key === lastKey) return;
    lastKey = key;
    lastRevision = revision;
    const id = clear();
    const current = () => {
      if (disposed || id !== request) return false;
      const latest = readContext(run);
      if (!latest) return false;
      return (
        latest.open &&
        latest.value === ctx.value &&
        (latest.collectionRevision ?? 0) === revision &&
        readMode(run) === mode
      );
    };
    if (!current()) return;
    const parts = run.anatomy.parts(SELECT_FAMILY);
    const role = (name: string) => parts.filter((part) => part.role === name);
    const triggers = role('trigger');
    const surfaces = role('surface'),
      viewports = role('viewport'),
      texts = role('item-text');
    surfacePaint = surfaces.length === 1;
    if (mode === 'popper' && (surfaces.length !== 1 || triggers.length !== 1)) {
      notify(run, 'popper');
      return;
    }
    if (mode !== 'popper' && !surfaces.length && !viewports.length && !texts.length) {
      if (withdraw(run)) return;
      if (!recoveringGeometry) notify(run, 'legacy');
      return;
    }
    const values = role('value');
    if (
      mode !== 'popper' &&
      (surfaces.length !== 1 ||
        viewports.length !== 1 ||
        triggers.length !== 1 ||
        values.length !== 1)
    ) {
      if (withdraw(run)) return;
      if (!recoveringGeometry)
        notify(run, 'structure-invalid', 'select.structure.missing-or-ambiguous-parts');
      return;
    }
    const rows = run.anatomy.order.partsOf(SELECT_FAMILY, 'item');
    const records = rows.map((row) => {
      const snapshot = (
        row.getExpose('getCollectionItem') as
          | (() => { value: string; textValue?: unknown; disabled: boolean })
          | null
      )?.();
      const text = run.anatomy.descendantsOf(SELECT_FAMILY, row, 'item-text');
      return {
        value: snapshot?.value ?? '',
        textValue: String(snapshot?.textValue ?? ''),
        disabled: snapshot?.disabled ?? true,
        hasSnapshot: snapshot !== null && snapshot !== undefined,
        row,
        text: text.length === 1 ? text[0] : null,
      };
    });
    if (!current()) return;
    // A replacing view can register a row before its collection expose is
    // ready. The temporary default record is not evidence of an author repair.
    if (recoveringGeometry && records.some((record) => !record.hasSnapshot)) return;
    const recordScalars = records.map(({ value, textValue, disabled }) => [
      value,
      textValue,
      disabled,
    ]);
    // Detaching can remove or recreate presentation-owned claims. A collection
    // notification alone can retry a detached view only with a real scalar edit
    // to a complete list, not an intermediate count or the same re-created list.
    const previousGeometry = rejectedGeometry;
    if (
      recoveringGeometry &&
      !mounted &&
      !structural &&
      previousGeometry &&
      (records.length !== previousGeometry.recordCount ||
        records.filter((record) => record.value !== '').length <
          previousGeometry.nonemptyValueCount ||
        JSON.stringify(recordScalars) === previousGeometry.recordsSignature)
    )
      return;
    // Anatomy wrappers are fresh views, not identities. Structural generation
    // and ordered non-sizing scalars must remain continuously unchanged.
    const focusShape: FocusShape = JSON.stringify([
      cycle,
      structureVersion,
      ctx.rootId,
      ctx.value,
      mode,
      recordScalars,
    ]);
    if (lastAcceptedFocusShape !== focusShape) lastAcceptedFocusShape = null;
    if (mode !== 'popper' && records.some((record) => !record.text)) {
      if (withdraw(run)) return;
      if (!recoveringGeometry)
        notify(run, 'structure-invalid', 'select.structure.missing-or-ambiguous-item-text');
      return;
    }
    if (mode === 'popper') {
      const preserveFocus = !initial && lastAcceptedFocusShape === focusShape;
      const complete = () => {
        // A previous popper request may already have reached valid. The new
        // request still owns a fresh admission (including close/reopen); its
        // identity, not the previous presentation phase, decides delivery.
        if (!current()) return;
        notify(run, 'valid');
        if (!current()) return;
        applied = { id, run, row: null, fallback: null, focusShape, preserveFocus, current };
        deliver();
      };
      // Semantic readiness only: a popper Select matches no physical size.
      complete();
      return;
    }
    const retainedFallback =
      !initial &&
      initialFallback &&
      initialFallback.rootValue === ctx.value &&
      initialFallback.structureVersion === structureVersion
        ? initialFallback
        : null;
    const intent = resolveSelectAlignment({
      mode,
      phase: initial ? 'initial-settled' : 'open-update',
      committed: retainedFallback
        ? { kind: 'value', value: retainedFallback.candidateValue }
        : ctx.value
          ? { kind: 'value', value: ctx.value }
          : { kind: 'unset' },
      records,
      ownSize: run.props.get().position === 'auto',
      reference: { trigger: triggers[0] ?? null, value: values[0] ?? null },
    });
    if (intent.kind !== 'target-pair') {
      if (withdraw(run)) return;
      if (recoveringGeometry) return;
      const reason = intent.kind === 'unresolved' ? intent.reason : 'unexpected-edge';
      const structuralFailure = ['missing-row', 'missing-text', 'missing-reference'].includes(
        reason
      );
      notify(
        run,
        structuralFailure ? 'structure-invalid' : 'unsupported-selection',
        `select.${structuralFailure ? 'structure' : 'selection'}.${reason}`
      );
      return;
    }
    if (recoveringGeometry && !mounted) {
      prepareDetachedView(run);
      return;
    }
    const fallback =
      intent.fallbackValue === null
        ? null
        : { rootValue: ctx.value, candidateValue: intent.fallbackValue, structureVersion };
    const preserveFocus = !initial && lastAcceptedFocusShape === focusShape;
    notify(run, 'full-pending');
    if (!current()) return;
    options.overlay.registerTargetAlignment({
      family: SELECT_FAMILY,
      surface: surfaces[0]!,
      scrollport: viewports[0]!,
      ...intent.targetAlignment,
      onAlignment(status) {
        if (!current()) return;
        if (status.status === 'pending-target') return;
        if (status.status === 'unavailable') {
          clear();
          if (withdraw(run)) return;
          if (status.reason !== 'invalid-association')
            rejectedGeometry = {
              recordCount: records.length,
              nonemptyValueCount: records.filter((record) => record.value !== '').length,
              recordsSignature: JSON.stringify(recordScalars),
            };
          notify(
            run,
            status.reason === 'invalid-association' ? 'structure-invalid' : 'geometry-unavailable',
            `select.${status.reason === 'invalid-association' ? 'structure' : 'geometry'}.${status.reason}`
          );
          return;
        }
        if (phase === 'valid') return;
        notify(run, 'valid');
        if (!current()) return;
        applied = {
          id,
          run,
          row: intent.targetAlignment.blockTarget,
          fallback,
          focusShape,
          preserveFocus,
          current,
        };
        deliver();
      },
    });
  };
  return {
    getMode: readMode,
    getPhase() {
      return phase;
    },
    getSurfacePaint() {
      return surfacePaint;
    },
    getDiagnostic() {
      return diagnostic;
    },
    retainsPendingFocusScope() {
      // Before full-pending, reconcile checked the current ordered non-sizing
      // shape against the last accepted entry. No new focus request is granted.
      return phase === 'full-pending' && lastAcceptedFocusShape !== null;
    },
    reconcile,
    deliver,
    structureChanged(run: Run) {
      ++structureVersion;
      lastAcceptedFocusShape = null;
      structureDirty = true;
      reconcile(run, true);
    },
    mounted(run: Run) {
      if (disposed) return;
      mounted = true;
      run.update();
      deliver();
    },
    updated(run: Run) {
      if (disposed) return;
      const structural = !settled || structureDirty;
      settled = true;
      structureDirty = false;
      reconcile(run, structural);
    },
    unmounted() {
      mounted = false;
      // Blocked admission can recover through an explicit structural or policy repair.
      if (!['structure-invalid', 'unsupported-selection', 'geometry-unavailable'].includes(phase))
        settled = false;
      ++request;
      lastKey = '';
      applied = null;
      lastAcceptedFocusShape = null;
    },
    dispose() {
      disposed = true;
      lastAcceptedFocusShape = null;
      clear();
    },
  };
}
