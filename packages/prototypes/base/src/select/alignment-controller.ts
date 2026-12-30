import type {
  OrderedParts,
  PartView,
  TargetAlignmentRequest,
  TargetAlignmentStatus,
} from '@proto.ui/core/authoring';
import type { SelectFamily } from './authoring';
import type { SelectContextValue } from './shared';
import { selectAlignmentIndex, SELECT_ALIGNMENT_CONSTRAINTS } from "./alignment-selection";
import { text } from "@proto.ui/core/authoring";

function available<T>(value:T | null): value is T {return !Object.is(value,null);}

export type SelectAlignmentPart = PartView<SelectFamily['item']>;
export type SelectAlignmentParts = OrderedParts<SelectFamily['item']>;
export type SelectAlignmentMode = 'popper' | 'item-aligned';

export type SelectAlignmentItemRecord = Readonly<{
  value: string;
  textValue: string;
  disabled: boolean;
  hasSnapshot: boolean;
  rowId: string;
  row: SelectAlignmentPart;
  text: SelectAlignmentPart | null;
}>;

export type SelectPresentationPhase =
  | 'unsettled'
  | 'legacy'
  | 'popper'
  | 'full-pending'
  | 'valid'
  | 'structure-invalid'
  | 'unsupported-selection'
  | 'geometry-unavailable';

export type SelectAlignmentHost<Run> = Readonly<{
  readContext(run: Run): SelectContextValue | null;
  position(run: Run): SelectAlignmentMode | "auto";
  precise(run: Run): boolean;
  partsOf(
    run: Run,
    role: keyof SelectFamily & string
  ): OrderedParts<SelectFamily[keyof SelectFamily]>;
  descendantsOf(
    run: Run,
    row: SelectAlignmentPart,
    role: 'item-text'
  ): OrderedParts<SelectFamily['item-text']>;
  readItem(run: Run, row: SelectAlignmentPart): SelectAlignmentItemRecord;
  canRegister(run: Run): boolean;
  registerAlignment(run: Run, request: TargetAlignmentRequest | null): void;
  changed(run: Run, controller: SelectAlignmentController): void;
  applied(
    run: Run,
    rowId: string,
    current: (checkRun?: Run) => boolean,
    admission: {
      preserveFocus: boolean;
      accept(): boolean;
    }
  ): void;
}>;

type RegistrationContext<Run> = {
  id: number;
  ctx: SelectContextValue;
  revision: number;
  mode: SelectAlignmentMode;
};

type FocusShape = string;
type InitialFallback = { rootValue: string; candidateValue: string; structureVersion: number };

type Applied<Run> = {
  id: number;
  rowId: string;
  fallback: InitialFallback | null;
  focusShape: FocusShape;
  preserveFocus: boolean;
  spec: RegistrationContext<Run>;
};

type PendingRegistration<Run> = RegistrationContext<Run> & {
  recordsSignature: string;
  recordCount: number;
  nonemptyValueCount: number;
  blockTargetId: string;
  fallback: InitialFallback | null;
  focusShape: FocusShape;
  preserveFocus: boolean;
};

export type SelectAlignmentController<Run = unknown> = {
  getMode(run: Run): SelectAlignmentMode;
  getPhase(): SelectPresentationPhase;
  getSurfacePaint(): boolean;
  getDiagnostic(): string;
  retainsPendingFocusScope(): boolean;
  reconcile(run: Run, structural?: boolean): void;
  deliver(run: Run): void;
  handleAlignmentStatus(run: Run, status: TargetAlignmentStatus): void;
  structureChanged(run: Run): void;
  mounted(run: Run): void;
  updated(run: Run): void;
  unmounted(): void;
  dispose(run: Run): void;
};

/** Private semantic controller; Content alone applies presence, gate and focus effects. */
export function createSelectAlignmentController<Run>(options: {
  host: SelectAlignmentHost<Run>;
}): SelectAlignmentController<Run> {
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
  let pendingRegistration = false;
  let rejectedGeometry: {
    recordCount: number;
    nonemptyValueCount: number;
    recordsSignature: string;
  } | null = null;
  // A policy-only remeasurement confirms layout without acquiring a new entry-focus right.
  // Retain only semantic scalars and structural generation, never DOM targets or measurements.
  let lastAcceptedFocusShape = "";
  let lastObservedFocusValue = "";
  let lastObservedFocusMode: string = "";
  let initialFallback: InitialFallback | null = null;
  let applied: Applied<Run> | null = null;
  let registration: PendingRegistration<Run> | null = null;

  const isCurrent = (run: Run, spec: RegistrationContext<Run>) => {
    if (disposed || spec.id !== request) return false;
    const latest = options.host.readContext(run);
    if (!available(latest)) return false;
    return (
      latest.open &&
      latest.value === spec.ctx.value &&
      (latest.collectionRevision ?? 0) === spec.revision &&
      readMode(run) === spec.mode
    );
  };
  const readMode = (run: Run): 'popper' | 'item-aligned' => {
    const wanted = options.host.position(run) ?? 'popper';
    if (wanted !== 'auto') return wanted;
    const precise = options.host.precise(run);
    return precise && withdrawn !== cycle ? 'item-aligned' : 'popper';
  };
  /** `auto` asks for nothing that an author has to repair, so it takes the other placement. */
  const withdraw = (run: Run) => {
    if (options.host.position(run) !== 'auto') return false;
    withdrawn = cycle;
    phase = 'unsettled';
    lastKey = '';
    reconcile(run, true);
    return true;
  };
  const notify = (run: Run, next: SelectPresentationPhase, reason = '') => {
    // An aborted presentation cannot lend its old entry rights to a later repair.
    if (next !== 'valid' && next !== 'full-pending') lastAcceptedFocusShape = "";
    if (next === 'valid') rejectedGeometry = null;
    phase = next;
    diagnostic = reason;
    options.host.changed(run, controller);
  };
  const clear = (run: Run) => {
    const id = ++request;
    applied = null;
    registration = null;
    pendingRegistration = false;
    options.host.registerAlignment(run, null);
    return id;
  };
  const prepareDetachedView = (run: Run) => {
    // The parked children express author intent, but the next lease and entry
    // must use the parts committed by the returning presentation.
    settled = false;
    lastKey = '';
    pendingRegistration = false;
    notify(run, 'unsettled');
  };
  let delivering = false;
  const deliver = (run: Run) => {
    const next = applied;
    if (delivering || !mounted || !available(next) || !isCurrent(run, next.spec)) return;
    delivering = true;
    let completedNormally = false;
    try {
      let accepted = false;
      options.host.applied(
        run,
        next.rowId,
        (checkRun?: Run) => mounted && isCurrent(checkRun ?? run, next.spec),
        {
          preserveFocus: next.preserveFocus,
          accept() {
            if (!mounted || !isCurrent(run, next.spec)) return false;
            if (accepted) return true;
            accepted = true;
            // Content confirms readiness before any focus callback can reenter.
            lastAcceptedFocusShape = next.focusShape;
            if (initial) initialFallback = next.fallback;
            initial = false;
            if (available(applied) && applied.id === next.id) applied = null;
            return true;
          },
        }
      );
      completedNormally = true;
    } finally {
      delivering = false;
      // A focus callback may synchronously complete a newer request. Drain only
      // that successor, never spin the same rejected admission or replace an error.
      if (completedNormally && available(applied) && applied.id !== next.id) deliver(run);
    }
  };
  const reconcile = (run: Run, structural = false) => {
    if (disposed) return;
    const ctx = options.host.readContext(run);
    if (!available(ctx)) return;
    if (ctx.open && !wasOpen) ++cycle;
    const mode = readMode(run);
    // 同批打开和赋值可先后发布。首个定位请求发出后再换值才算打开期间更新。
    if (wasOpen && phase === 'full-pending' && ctx.value !== lastObservedFocusValue)
      initial = false;
    // A semantic excursion retires the old focus exemption immediately, even
    // when its request stays pending or cannot be admitted. Returning to an old
    // value later is a genuine value replacement, not a sizing-only refresh.
    if (ctx.value !== lastObservedFocusValue || mode !== lastObservedFocusMode)
      lastAcceptedFocusShape = "";
    lastObservedFocusValue = ctx.value;
    lastObservedFocusMode = mode;
    const revision = ctx.collectionRevision ?? 0;
    if (
      available(initialFallback) &&
      (mode !== 'item-aligned' ||
        initialFallback.rootValue !== ctx.value ||
        initialFallback.structureVersion !== structureVersion)
    ) {
      initialFallback = null;
    }
    if (!ctx.open) {
      if (wasOpen) clear(run);
      wasOpen = false;
      rejectedGeometry = null;
      initial = true;
      initialFallback = null;
      lastAcceptedFocusShape = "";
      pendingRegistration = false;
      registration = null;
      lastKey = '';
      return;
    }
    const reopened = !wasOpen;
    if (!wasOpen) {
      wasOpen = true;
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
    const key = `${cycle}:${structureVersion}:${revision}:${options.host.position(run)}:${mode}:${ctx.value}`;
    if (key === lastKey && !pendingRegistration) return;
    if (key === lastKey && pendingRegistration && !options.host.canRegister(run)) return;
    lastKey = key;
    lastRevision = revision;
    const id = clear(run);
    const spec: RegistrationContext<Run> = { id, ctx, revision, mode };
    if (!isCurrent(run, spec)) return;
    const triggers = options.host.partsOf(run, 'trigger');
    const surfaces = options.host.partsOf(run, 'surface');
    const viewports = options.host.partsOf(run, 'viewport');
    const texts = options.host.partsOf(run, 'item-text');
    surfacePaint = surfaces.length === 1;
    if (mode === 'popper' && (surfaces.length !== 1 || triggers.length !== 1)) {
      notify(run, 'popper');
      return;
    }
    if (mode !== 'popper' && surfaces.length === 0 && viewports.length === 0 && texts.length === 0) {
      if (withdraw(run)) return;
      if (!recoveringGeometry) notify(run, 'legacy');
      return;
    }
    const values = options.host.partsOf(run, 'value');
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
    const rows = options.host.partsOf(run, 'item') as SelectAlignmentParts;
    let firstEnabled = -1;
    let nonemptyValueCount = 0;
    let missingText = false;
    let recordsSignature = "";
    for (let index = 0; index < rows.length; index += 1) {
      const row = rows.at(index);
      const item = options.host.readItem(run,row);
      if(recoveringGeometry && !item.hasSnapshot)return;
      if(!item.disabled && firstEnabled < 0) firstEnabled=index;
      if(item.value !== "") nonemptyValueCount++;
      if(mode!=="popper" && options.host.descendantsOf(run,row,"item-text").length !== 1)missingText=true;
      const encoded = row.get("alignmentEntry") ?? "";
      recordsSignature += text.fromNumber(text.utf16Length(encoded)) + ":" + encoded;
    }
    if (!isCurrent(run,spec)) return;
    const previous = rejectedGeometry;
    if(recoveringGeometry && !mounted && !structural && available(previous) && (rows.length !== previous.recordCount || nonemptyValueCount < previous.nonemptyValueCount || recordsSignature === previous.recordsSignature))return;
    const focusShape = `${cycle}:${structureVersion}:${ctx.rootId}:${mode}:${ctx.value}:${recordsSignature}`;
    if(lastAcceptedFocusShape !== focusShape)lastAcceptedFocusShape="";
    if (missingText) {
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
        if (!isCurrent(run, spec)) return;
        notify(run, 'valid');
        if (!isCurrent(run, spec)) return;
        applied = { id, rowId: "", fallback: null, focusShape, preserveFocus, spec };
        deliver(run);
      };
      // Semantic readiness only: a popper Select matches no physical size.
      complete();
      return;
    }
    const retainedFallback =
      !initial &&
      available(initialFallback) &&
      initialFallback.rootValue === ctx.value &&
      initialFallback.structureVersion === structureVersion
        ? initialFallback
        : null;
    const value = available(retainedFallback) ? retainedFallback.candidateValue : ctx.value;
    const decision = selectAlignmentIndex(rows.values("liveValue"), firstEnabled, value, available(retainedFallback) || value !== "",initial);
    if(decision.kind !== "candidate" || rows.at(decision.index).get("liveDisabled")){
      if(withdraw(run)||recoveringGeometry)return;
      const reason=decision.kind==="candidate"?"disabled-selected-compatibility":decision.kind;
      notify(run,"unsupported-selection",`select.selection.${reason}`);
      return;
    }
    if (recoveringGeometry && !mounted) {
      prepareDetachedView(run);
      return;
    }
    const target = rows.at(decision.index);
    const fallback = decision.fallback ? {rootValue:ctx.value, candidateValue:target.get("liveValue"),structureVersion} : null;
    const preserveFocus = !initial && lastAcceptedFocusShape === focusShape;
    notify(run, 'full-pending');
    if (!isCurrent(run, spec)) return;
    if (!options.host.canRegister(run)) {
      pendingRegistration = true;
      return;
    }
    pendingRegistration = false;
    const blockTargetId = target.id();
    registration = {
      ...spec,
      recordsSignature,
      recordCount: rows.length,
      nonemptyValueCount,
      blockTargetId,
      fallback,
      focusShape,
      preserveFocus,
    };
    const alignmentRequest: TargetAlignmentRequest = {
      surface: surfaces.at(0),scrollport:viewports.at(0),
      blockReference:triggers.at(0),inlineReference:values.at(0),blockTarget:target,inlineTarget:options.host.descendantsOf(run,target,"item-text").at(0),
      atStart:decision.index===0,atEnd:decision.index===rows.length-1, constraints:SELECT_ALIGNMENT_CONSTRAINTS,
      ...(options.host.position(run)==="auto"?{inlineStart:"target" as const}:{sizeMatch:{reference:triggers.at(0),targets:rows}}),
    };
    options.host.registerAlignment(run, alignmentRequest);
  };
  const handleAlignmentStatus = (run: Run, status: TargetAlignmentStatus) => {
    const pending = registration;
    if (!available(pending) || !isCurrent(run, pending)) return;
    if (status.status === 'pending-target') return;
    if (status.status === 'unavailable') {
      clear(run);
      if (withdraw(run)) return;
      if (status.reason !== 'invalid-association')
        rejectedGeometry = {
          recordCount: pending.recordCount,
          nonemptyValueCount: pending.nonemptyValueCount,
          recordsSignature: pending.recordsSignature,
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
    if (!isCurrent(run, pending)) return;
    applied = {
      id: pending.id,
      rowId: pending.blockTargetId,
      fallback: pending.fallback,
      focusShape: pending.focusShape,
      preserveFocus: pending.preserveFocus,
      spec: { id: pending.id, ctx: pending.ctx, revision: pending.revision, mode: pending.mode },
    };
    deliver(run);
  };
  const controller: SelectAlignmentController<Run> = {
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
      return phase === 'full-pending' && lastAcceptedFocusShape !== "";
    },
    reconcile,
    deliver,
    handleAlignmentStatus,
    structureChanged(run) {
      ++structureVersion;
      lastAcceptedFocusShape = "";
      structureDirty = true;
      reconcile(run, true);
    },
    mounted(run) {
      if (disposed) return;
      mounted = true;
      deliver(run);
    },
    updated(run) {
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
      registration = null;
      pendingRegistration = false;
      lastAcceptedFocusShape = "";
    },
    dispose(run) {
      disposed = true;
      lastAcceptedFocusShape = "";
      clear(run);
    },
  };
  return controller;
}
