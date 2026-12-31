// @vitest-environment node
import { describe, expect, it } from 'vitest';
import type { AnchoredPositionConfig } from '@proto.ui/core';
import { resolveSelectAlignment, type SelectAlignmentInput } from '../src/select/alignment-intent';
import { solveTargetAlignment } from '../../../modules/positioning/src/geometry/target-alignment';

// Pure opaque identity fixtures, deliberately without DOM properties or methods.
const part = (id: string) => Object.freeze({ id });
const trigger = part('trigger');
const value = part('value');
const records = ['a', 'b', 'c'].map((name) =>
  Object.freeze({ value: name, disabled: false, row: part(name), text: part(`${name}-text`) })
);
const edge: AnchoredPositionConfig = Object.freeze({
  side: 'bottom',
  align: 'center',
  sideOffset: 4,
  alignOffset: 0,
  strategy: 'fixed',
  avoidCollisions: true,
  collisionBoundary: 'viewport',
  collisionPadding: 10,
});
type Input = SelectAlignmentInput<ReturnType<typeof part>>;
function input(overrides: Partial<Input> = {}): Input {
  return {
    ...(overrides.mode === 'popper'
      ? { mode: 'popper' as const, edge }
      : { mode: 'item-aligned' as const }),
    phase: overrides.phase ?? 'initial-settled',
    committed: overrides.committed ?? { kind: 'value', value: 'b' },
    records: overrides.records ?? records,
    reference: overrides.reference ?? { trigger, value },
  };
}
function selected(i: Input) {
  const result = resolveSelectAlignment(i);
  if (result.kind !== 'target-pair') throw new Error(result.kind);
  return result.targetAlignment;
}

describe('initial Select semantic alignment intent', () => {
  it('selects unique committed enabled value with its own text association', () => {
    const result = selected(input());
    expect(result.inlineReference).toBe(value);
    expect(result.blockReference).toBe(trigger);
    expect(result.inlineTarget).toBe(records[1].text);
    expect(result.blockTarget).toBe(records[1].row);
    expect(result).toMatchObject({ atStart: false, atEnd: false });
    expect(result.constraints).toEqual({
      boundary: 'layout-viewport',
      margin: 10,
      minimumTargetSpanCount: 5,
      inlineOverflow: 'preserve-start',
      expandOnScroll: true,
    });
    expect(result).not.toHaveProperty('value');
    expect(result).not.toHaveProperty('selectedIndex');
  });
  it.each([
    { kind: 'unset' as const },
    { kind: 'value' as const, value: 'unknown' },
    { kind: 'value' as const, value: '' },
  ])('uses first enabled on normal initial %j', (committed) => {
    const result = selected(input({ committed }));
    expect(result.blockTarget).toBe(records[0].row);
    expect(result).toMatchObject({ atStart: true, atEnd: false });
  });
  it('回退只记录可用候选，定位方案仍按原顺序包含禁用行', () => {
    const intent = resolveSelectAlignment(
      input({
        committed: { kind: 'unset' },
        records: [{ ...records[0], disabled: true }, records[1], { ...records[2], disabled: true }],
      })
    );
    if (intent.kind !== 'target-pair') throw new Error(intent.kind);
    expect(intent.fallbackValue).toBe('b');
    const target = intent.targetAlignment;
    expect(target).not.toHaveProperty('fallbackValue');
    expect(target.sizeMatch!.reference).toBe(trigger);
    expect(target.sizeMatch!.targets).toEqual(records.map((record) => record.row));
    expect(target.blockTarget).toBe(target.sizeMatch!.targets[1]);
    expect(target.inlineTarget).toBe(records[1].text);
    expect(target).toMatchObject({ atStart: false, atEnd: false });
  });
  it('未选行缺失时不提交残缺的全行尺寸集合', () => {
    expect(
      resolveSelectAlignment(input({ records: [{ ...records[0], row: null }, records[1]] }))
    ).toEqual({ kind: 'unresolved', reason: 'missing-row' });
  });
  it('marks only the actual final collection record as end', () => {
    expect(selected(input({ committed: { kind: 'value', value: 'c' } }))).toMatchObject({
      atStart: false,
      atEnd: true,
    });
  });
  it('explicit popper bypasses all target requirements and preserves config', () => {
    const result = resolveSelectAlignment(
      input({
        mode: 'popper',
        records: [],
        phase: 'unsettled',
        reference: { trigger: null, value: null },
      })
    );
    expect(result).toEqual({ kind: 'edge', config: edge });
    if (result.kind === 'edge') expect(result.config).toBe(edge);
  });
  it('does not substitute another item text when the selected associated text is absent', () => {
    expect(
      resolveSelectAlignment(
        input({ records: [records[0], { ...records[1], text: null }, records[2]] })
      )
    ).toEqual({ kind: 'unresolved', reason: 'missing-text' });
  });
  it('returns missing-row for an unmaterialized selected virtual target', () => {
    expect(
      resolveSelectAlignment(
        input({ records: [records[0], { ...records[1], row: null }, records[2]] })
      )
    ).toEqual({ kind: 'unresolved', reason: 'missing-row' });
  });
  it('keeps disabled selected compatibility unresolved before and after first enabled', () => {
    for (const index of [0, 2]) {
      const disabled = records.map((record, n) => ({ ...record, disabled: n === index }));
      expect(
        resolveSelectAlignment(
          input({ records: disabled, committed: { kind: 'value', value: records[index].value } })
        )
      ).toEqual({ kind: 'unresolved', reason: 'disabled-selected-compatibility' });
    }
  });
  it.each([
    [{ records: [] }, 'empty-collection'],
    [
      {
        records: records.map((record) => ({ ...record, disabled: true })),
        committed: { kind: 'unset' },
      },
      'all-disabled',
    ],
    [{ records: [...records, { ...records[0], row: part('duplicate') }] }, 'duplicate-value'],
    [{ reference: { trigger: null, value } }, 'missing-reference'],
    [{ reference: { trigger, value: null } }, 'missing-reference'],
    [{ phase: 'unsettled' }, 'unsettled'],
  ] as const)('returns named unresolved for %j', (overrides, reason) => {
    expect(resolveSelectAlignment(input(overrides))).toEqual({ kind: 'unresolved', reason });
  });
  it('reads only committed truth, not an unaccepted controlled proposal', () => {
    const pendingProposal = 'c';
    const committed = 'b';
    const result = selected(input({ committed: { kind: 'value', value: committed } }));
    expect(result.blockTarget).toBe(records[1].row);
    expect(result.blockTarget).not.toBe(
      records.find((record) => record.value === pendingProposal)?.row
    );
  });
  it('does not generalize normal initial fallback to an already-open unmatched value', () => {
    expect(
      resolveSelectAlignment(
        input({ phase: 'open-update', committed: { kind: 'value', value: 'unknown' } })
      )
    ).toEqual({ kind: 'unresolved', reason: 'open-update-compatibility' });
  });
  it('does not mutate records or freeze caller-owned opaque identities', () => {
    const unfrozenPart = { id: 'unfrozen' };
    const i = input({ reference: { trigger: unfrozenPart, value } });
    const snapshot = JSON.stringify(i);
    const result = selected(i);
    expect(JSON.stringify(i)).toBe(snapshot);
    expect(Object.isFrozen(unfrozenPart)).toBe(false);
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.sizeMatch)).toBe(true);
    expect(Object.isFrozen(result.sizeMatch!.targets)).toBe(true);
    expect(Object.isFrozen(result.constraints)).toBe(true);
  });
  it('declares constraints consumable by the shared solver without semantic values', () => {
    const intent = selected(input());
    const result = solveTargetAlignment(
      {
        direction: 'ltr',
        viewport: { width: 1000, height: 800 },
        reference: {
          left: 100,
          right: 260,
          top: 300,
          width: 160,
          height: 40,
        },
        surface: {
          left: 0,
          right: 200,
          width: 200,
          clientHeight: 600,
          borderTop: 1,
          borderBottom: 1,
          paddingTop: 0,
          paddingBottom: 0,
        },
        target: { offset: 150, height: 30, atStart: intent.atStart, atEnd: intent.atEnd },
        scrollport: {
          scrollHeight: 600,
          offsetTop: 0,
          height: 600,
          paddingTop: 0,
          paddingBottom: 0,
        },
      },
      intent.constraints
    );
    expect(result.kind).toBe('plan');
    if (result.kind === 'plan') {
      expect(result.plan.inline.inset).toBe(100);
      expect(result.plan.inline.minimumSpan).toBe(160);
    }
  });
});

describe('represented current Select value alignment intent', () => {
  // T-BASE-SELECT-CONTENT-0001-CASE-CURRENT-ALIGNMENT
  it('replaces the row and text together for the new committed enabled value', () => {
    const result = resolveSelectAlignment(
      input({ phase: 'open-update', committed: { kind: 'value', value: 'c' } })
    );
    expect(result.kind).toBe('target-pair');
    if (result.kind !== 'target-pair') throw new Error(result.kind);
    expect(result.targetAlignment.blockTarget).toBe(records[2].row);
    expect(result.targetAlignment.inlineTarget).toBe(records[2].text);
    expect(result.targetAlignment).toMatchObject({ atStart: false, atEnd: true });
    expect(result.fallbackValue).toBeNull();
  });
  it.each([{ kind: 'unset' as const }, { kind: 'value' as const, value: 'unknown' }])(
    'does not apply initial fallback to current %j',
    (committed) => {
      expect(resolveSelectAlignment(input({ phase: 'open-update', committed }))).toEqual({
        kind: 'unresolved',
        reason: 'open-update-compatibility',
      });
    }
  );
  it('does not resolve an unsettled update', () => {
    expect(resolveSelectAlignment(input({ phase: 'unsettled' }))).toEqual({
      kind: 'unresolved',
      reason: 'unsettled',
    });
  });
  it('keeps disabled selected compatibility unresolved', () => {
    expect(
      resolveSelectAlignment(
        input({ phase: 'open-update', records: [records[0], { ...records[1], disabled: true }] })
      )
    ).toEqual({ kind: 'unresolved', reason: 'disabled-selected-compatibility' });
  });
  it('requires the current registered text association', () => {
    expect(
      resolveSelectAlignment(
        input({ phase: 'open-update', records: [records[0], { ...records[1], text: null }] })
      )
    ).toEqual({ kind: 'unresolved', reason: 'missing-text' });
  });
  it('keeps duplicate semantic values unresolved', () => {
    expect(
      resolveSelectAlignment(input({ phase: 'open-update', records: [records[1], records[1]] }))
    ).toEqual({ kind: 'unresolved', reason: 'duplicate-value' });
  });
  it('leaves explicit popper unchanged even for unrepresented values', () => {
    expect(
      resolveSelectAlignment(
        input({ mode: 'popper', phase: 'open-update', committed: { kind: 'unset' } })
      )
    ).toEqual({ kind: 'edge', config: edge });
  });
});
