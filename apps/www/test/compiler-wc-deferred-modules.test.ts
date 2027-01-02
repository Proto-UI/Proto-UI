// @vitest-environment node
import { expect, it } from 'vitest';
import { shouldDeferWcModule } from '../scripts/generate-compiled-components.mjs';

it('defers every virtual WC even if it is a regular preview and its family is unknown', () => {
  for (const part of ['root', 'input', 'label', 'increment', 'decrement']) {
    const id = `duostrap-number-field-${part}`;
    expect(shouldDeferWcModule(id, false, false)).toBe(true);
    expect(shouldDeferWcModule(id, true, false)).toBe(false);
  }
  expect(shouldDeferWcModule('future-family-label', false, false)).toBe(true);
});

it('preserves eager disk modules and existing deferred disk cohorts', () => {
  expect(shouldDeferWcModule('base-button', true, false)).toBe(false);
  expect(shouldDeferWcModule('base-button', true, true)).toBe(true);
  for (const id of [
    'shadcn-progress-root',
    'brutalist-textarea-root',
    'duostrap-resizable-root',
    'liquid-glass-future',
  ]) {
    expect(shouldDeferWcModule(id, true, false)).toBe(true);
  }
});
