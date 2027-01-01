import {
  equals,
  list,
  type ActionContext,
  type Definition,
  type Option,
  type ReadHandle,
  type StateHandle,
  type TargetAlignmentStatus,
} from '@proto.ui/core/authoring';
import { SELECT_FAMILY, type SelectContextValue } from './shared';
import { selectAlignmentIndex } from './alignment-selection';

/** 只保存已提交的标量与行快照。部件凭据只在发出定位请求的动作内有效。 */
export function createSelectAlignmentController(
  def: Pick<Definition, 'state'>,
  host: {
    context: ReadHandle<Option<SelectContextValue>>;
    position: ReadHandle<string>;
    precise: ReadHandle<boolean>;
    mounted: ReadHandle<boolean>;
    layerReady: ReadHandle<boolean>;
    alignmentFull: StateHandle<boolean>;
    placedBy: StateHandle<string>;
    diagnostic: StateHandle<string>;
    applied(run: ActionContext, rowId: string): void;
  }
) {
  const phase = def.state.define<string>('alignmentPhase', { initialize: () => 'unsettled' });
  const settled = def.state.define<boolean>('alignmentSettled', { initialize: () => false });
  const wasOpen = def.state.define<boolean>('alignmentOpen', { initialize: () => false });
  const initial = def.state.define<boolean>('alignmentInitial', { initialize: () => true });
  const withdrawn = def.state.define<boolean>('alignmentWithdrawn', { initialize: () => false });
  const pending = def.state.define<boolean>('alignmentPending', { initialize: () => false });
  const fallback = def.state.define<boolean>('alignmentFallback', { initialize: () => false });
  const fallbackValue = def.state.define<string>('alignmentFallbackValue', {
    initialize: () => '',
  });
  const lastValue = def.state.define<string>('alignmentValue', { initialize: () => '' });
  const lastPosition = def.state.define<string>('alignmentPosition', { initialize: () => '' });
  const revision = def.state.define<number>('alignmentRevision', { initialize: () => -1 });
  const rowId = def.state.define<string>('alignmentRow', { initialize: () => '' });
  const surfaceId = def.state.define<string>('alignmentSurface', { initialize: () => '' });
  const records = def.state.define<string[]>('alignmentRecords', { initialize: () => [] });
  const accepted = def.state.define<boolean>('alignmentAccepted', { initialize: () => false });
  const preserve = def.state.define<boolean>('alignmentPreserveFocus', { initialize: () => false });
  const notify = (run: ActionContext, next: string, reason: string) => {
    run.set(phase, next);
    run.set(host.diagnostic, reason);
    if (next !== 'valid' && next !== 'full-pending') run.set(accepted, false);
  };
  const accept = (run: ActionContext, target: string) => {
    notify(run, 'valid', '');
    run.set(initial, false);
    run.set(accepted, true);
    if (run.get(host.mounted) && !run.get(preserve)) host.applied(run, target);
  };
  const popper = (run: ActionContext, complete: boolean) => {
    run.set(host.placedBy, 'popper');
    run.set(fallback, false);
    if (complete) accept(run, '');
    else notify(run, 'popper', '');
  };
  const reject = (run: ActionContext, kind: string, reason: string) => {
    if (run.get(host.position) === 'auto') {
      run.set(withdrawn, true);
      popper(run, run.get(host.alignmentFull));
    } else notify(run, kind, reason);
  };
  const reconcile = (run: ActionContext, structural: boolean) => {
    const current = run.get(host.context);
    if (current.kind === 'none') return;
    const ctx = current.value;
    const position = run.get(host.position);
    const reopening = !run.get(wasOpen);
    if (reopening) run.set(withdrawn, false);
    const align =
      position === 'item-aligned' ||
      (position === 'auto' && run.get(host.precise) && !run.get(withdrawn));
    const mode = align ? 'item-aligned' : 'popper';
    const changedMode = run.get(host.placedBy) !== mode;
    run.set(host.placedBy, mode);
    if (!ctx.open) {
      if (!reopening) run.targetAlignment(null);
      run.set(wasOpen, false);
      run.set(initial, true);
      run.set(fallback, false);
      run.set(pending, false);
      run.set(accepted, false);
      run.set(revision, -1);
      return;
    }
    run.set(wasOpen, true);
    const previous = run.get(phase);
    if (reopening && previous === 'geometry-unavailable' && !run.get(host.mounted)) {
      // The next attempt uses the parts of the view that comes back, not those of the one that left.
      run.set(settled, false);
      notify(run, 'unsettled', '');
      return;
    }
    const changedValue = ctx.value !== run.get(lastValue);
    if (!reopening && previous === 'full-pending' && changedValue) run.set(initial, false);
    if (changedValue || structural || !align) run.set(fallback, false);
    if (!run.get(settled)) return;
    const recovering = previous === 'geometry-unavailable' && !reopening && align;
    const changedRevision = ctx.collectionRevision !== run.get(revision);
    if (previous === 'structure-invalid' && !structural && !changedRevision && align && !reopening)
      return;
    if (
      !structural &&
      !reopening &&
      !changedMode &&
      !changedRevision &&
      position === run.get(lastPosition) &&
      !changedValue &&
      !run.get(pending)
    )
      return;
    if (
      recovering &&
      !structural &&
      !changedRevision &&
      run.get(host.diagnostic) !== 'select.geometry.unsupported-size-mode'
    )
      return;
    const rows = run.anatomy.order.partsOf(SELECT_FAMILY, 'item');
    const entries = rows.values('alignmentEntry');
    const refused =
      previous === 'structure-invalid' ||
      previous === 'unsupported-selection' ||
      previous === 'geometry-unavailable';
    // A refusal hides the content, and its parts leave with it. That is no new structure.
    if (refused && align && !reopening && rows.length === 0) return;
    const same = equals(entries, run.get(records));
    const surfaces = run.anatomy.order.partsOf(SELECT_FAMILY, 'surface');
    const surfaceNow = surfaces.length === 1 ? surfaces.at(0).id() : '';
    if (recovering && !run.get(host.mounted)) {
      // A host can build all parts anew when the view leaves. That is no repair by the author, and
      // trying again would close and open without an end.
      if (
        rows.length !== run.get(records).length ||
        rows.indexOfState('snapshotEntry', '') >= 0 ||
        (same && !(structural && surfaceNow === run.get(surfaceId)))
      )
        return;
      run.set(settled, false);
      notify(run, 'unsettled', '');
      return;
    }
    const retain = run.get(accepted) && same && !structural && !changedValue && !changedMode;
    run.set(preserve, retain);
    run.set(accepted, retain);
    run.set(lastValue, ctx.value);
    run.set(lastPosition, position);
    run.set(revision, ctx.collectionRevision);
    run.set(records, list.copy(entries));
    run.set(surfaceId, surfaceNow);
    run.set(pending, false);
    run.targetAlignment(null);
    const triggers = run.anatomy.order.partsOf(SELECT_FAMILY, 'trigger');
    const viewports = run.anatomy.order.partsOf(SELECT_FAMILY, 'viewport');
    const texts = run.anatomy.order.partsOf(SELECT_FAMILY, 'item-text');
    const values = run.anatomy.order.partsOf(SELECT_FAMILY, 'value');
    const complete = surfaces.length === 1 && triggers.length === 1;
    run.set(host.alignmentFull, surfaces.length === 1);
    if (!align) {
      popper(run, complete);
      return;
    }
    if (surfaces.length === 0 && viewports.length === 0 && texts.length === 0) {
      reject(run, 'legacy', '');
      return;
    }
    if (!complete || viewports.length !== 1 || values.length !== 1) {
      if (!recovering)
        reject(run, 'structure-invalid', 'select.structure.missing-or-ambiguous-parts');
      return;
    }
    const retained = run.get(fallback) && !run.get(initial);
    const value = retained ? run.get(fallbackValue) : ctx.value;
    const decision = selectAlignmentIndex(
      rows.values('liveValue'),
      rows.indexOfState('liveDisabled', false),
      value,
      retained || value !== '',
      run.get(initial)
    );
    // The row that is shown needs exactly one text, which is read below. The others are only counted:
    // each row that watches its own texts makes a long list slow.
    if (texts.length !== rows.length) {
      if (!recovering)
        reject(run, 'structure-invalid', 'select.structure.missing-or-ambiguous-item-text');
      return;
    }
    if (decision.kind !== 'candidate') {
      if (!recovering) reject(run, 'unsupported-selection', 'select.selection.' + decision.kind);
      return;
    }
    const target = rows.at(decision.index);
    if (target.get('liveDisabled')) {
      if (!recovering)
        reject(run, 'unsupported-selection', 'select.selection.disabled-selected-compatibility');
      return;
    }
    const labels = run.anatomy.order.descendantsOf(SELECT_FAMILY, target, 'item-text');
    if (labels.length !== 1) {
      reject(run, 'structure-invalid', 'select.structure.missing-or-ambiguous-item-text');
      return;
    }
    if (decision.fallback) {
      run.set(fallback, true);
      run.set(fallbackValue, target.get('liveValue'));
    }
    notify(run, 'full-pending', '');
    if (!run.get(host.mounted) || !run.get(host.layerReady)) {
      run.set(pending, true);
      return;
    }
    run.set(rowId, target.id());
    const surface = surfaces.at(0);
    const scrollport = viewports.at(0);
    const blockReference = triggers.at(0);
    const inlineReference = values.at(0);
    const inlineTarget = labels.at(0);
    const atStart = decision.index === 0;
    const atEnd = decision.index === rows.length - 1;
    if (position === 'auto') {
      run.targetAlignment({
        surface,
        scrollport,
        blockReference,
        inlineReference,
        blockTarget: target,
        inlineTarget,
        atStart,
        atEnd,
        inlineStart: 'target',
        constraints: {
          boundary: 'layout-viewport',
          margin: 10,
          minimumTargetSpanCount: 5,
          inlineOverflow: 'preserve-start',
          expandOnScroll: true,
        },
      });
    } else {
      run.targetAlignment({
        surface,
        scrollport,
        blockReference,
        inlineReference,
        blockTarget: target,
        inlineTarget,
        atStart,
        atEnd,
        sizeMatch: { reference: blockReference, targets: rows },
        constraints: {
          boundary: 'layout-viewport',
          margin: 10,
          minimumTargetSpanCount: 5,
          inlineOverflow: 'preserve-start',
          expandOnScroll: true,
        },
      });
    }
  };
  const handleAlignmentStatus = (run: ActionContext, status: TargetAlignmentStatus) => {
    const current = run.get(host.context);
    if (
      current.kind === 'none' ||
      !current.value.open ||
      !run.get(host.mounted) ||
      run.get(pending) ||
      current.value.value !== run.get(lastValue) ||
      current.value.collectionRevision !== run.get(revision)
    )
      return;
    switch (status.status) {
      case 'unavailable':
        run.targetAlignment(null);
        if (status.reason === 'invalid-association')
          reject(run, 'structure-invalid', 'select.structure.invalid-association');
        else reject(run, 'geometry-unavailable', 'select.geometry.' + status.reason);
        break;
      case 'applied':
        if (run.get(phase) === 'full-pending') accept(run, run.get(rowId));
        break;
    }
  };
  const updated = (run: ActionContext) => {
    const first = !run.get(settled);
    run.set(settled, true);
    reconcile(run, first);
  };
  const unmounted = (run: ActionContext) => {
    const previous = run.get(phase);
    if (
      previous !== 'structure-invalid' &&
      previous !== 'unsupported-selection' &&
      previous !== 'geometry-unavailable'
    )
      run.set(settled, false);
    run.set(accepted, false);
    run.set(pending, false);
  };
  return { phase, preserve, reconcile, handleAlignmentStatus, updated, unmounted };
}
