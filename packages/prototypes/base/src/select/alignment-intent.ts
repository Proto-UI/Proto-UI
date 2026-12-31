import { selectAlignmentIndex, SELECT_ALIGNMENT_CONSTRAINTS } from './alignment-selection';
/** 只转交调用方的部件引用，选择策略无需读取宿主或调用部件方法。 */
export type SelectAlignmentEdge = Readonly<{
  side: 'top' | 'right' | 'bottom' | 'left';
  align: 'start' | 'center' | 'end';
  sideOffset: number;
  alignOffset: number;
  strategy: 'fixed' | 'absolute';
  avoidCollisions: boolean;
  collisionBoundary: 'clippingAncestors' | 'viewport';
  collisionPadding: number;
}>;

export type SelectAlignmentInput<Part extends object> = Readonly<{
  phase: 'initial-settled' | 'unsettled' | 'open-update';
  committed: Readonly<{ kind: 'unset' }> | Readonly<{ kind: 'value'; value: string }>;
  records: readonly Readonly<{
    value: string;
    disabled: boolean;
    row: Part | null;
    text: Part | null;
  }>[];
  reference: Readonly<{ trigger: Part | null; value: Part | null }>;
  /** Rows keep their own size, and the text of the chosen one lies on the text of the trigger. */
  ownSize?: boolean;
}> &
  (Readonly<{ mode: 'popper'; edge: SelectAlignmentEdge }> | Readonly<{ mode: 'item-aligned' }>);

type Unresolved = Readonly<{
  kind: 'unresolved';
  reason:
    | 'unsettled'
    | 'open-update-compatibility'
    | 'empty-collection'
    | 'duplicate-value'
    | 'disabled-selected-compatibility'
    | 'all-disabled'
    | 'missing-row'
    | 'missing-text'
    | 'missing-reference';
}>;
const unresolved = (reason: Unresolved['reason']): Unresolved =>
  Object.freeze({ kind: 'unresolved', reason });

/** P-BASE-SELECT-CONTENT-INITIAL-ALIGNMENT-INTENT 和 CURRENT-ALIGNMENT-INTENT。 */
export function resolveSelectAlignment<Part extends object>(input: SelectAlignmentInput<Part>) {
  if (input.mode === 'popper') return Object.freeze({ kind: 'edge', config: input.edge });
  if (input.phase === 'unsettled') return unresolved('unsettled');
  const { records, committed, reference } = input;
  const decision = selectAlignmentIndex(
    records.map((record) => record.value),
    records.findIndex((record) => !record.disabled),
    committed.kind === 'value' ? committed.value : '',
    committed.kind === 'value',
    input.phase === 'initial-settled'
  );
  if (decision.kind !== 'candidate') return unresolved(decision.kind);
  const targets: Part[] = [];
  for (const record of records) {
    if (!record.row) return unresolved('missing-row');
    targets.push(record.row);
  }
  const index = decision.index;
  const candidate = records[index]!;
  if (candidate.disabled) return unresolved('disabled-selected-compatibility');
  if (!candidate.text) return unresolved('missing-text');
  if (!reference.trigger || !reference.value) return unresolved('missing-reference');
  // The rows take the size of the trigger, or keep their own and put the text on its text.
  const placement: Readonly<{
    inlineStart?: 'target';
    sizeMatch?: Readonly<{ reference: Part; targets: readonly Part[] }>;
  }> = input.ownSize
    ? { inlineStart: 'target' }
    : {
        sizeMatch: Object.freeze({
          reference: reference.trigger,
          targets: Object.freeze(targets),
        }),
      };
  return Object.freeze({
    kind: 'target-pair',
    // 首次回退只供 Content 在本轮确认后保留，宿主只接收中立的定位事实。
    fallbackValue: decision.fallback ? candidate.value : null,
    targetAlignment: Object.freeze({
      blockReference: reference.trigger,
      inlineReference: reference.value,
      blockTarget: targets[index]!,
      inlineTarget: candidate.text,
      atStart: index === 0,
      atEnd: index === records.length - 1,
      constraints: Object.freeze({ ...SELECT_ALIGNMENT_CONSTRAINTS }),
      ...placement,
    }),
  });
}
