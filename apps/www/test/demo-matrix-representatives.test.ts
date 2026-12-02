import { describe, expect, it } from 'vitest';
import {
  prototypeIdsFromDemoSource,
  release03Representatives,
  selectRepresentativeDemos,
} from './demo-matrix-representatives';

describe('0.3 Demo Matrix representatives', () => {
  it('reads static prototype ids without executing a demo', () => {
    const ids = prototypeIdsFromDemoSource(`
      export default {
        root: {
          kind: 'proto', prototypeId: 'base-button',
          children: [{ kind: 'proto', prototypeId: "shadcn-dialog" }],
        },
        unrelated: { prototypeId: 'liquid-glass-button' },
      };
    `);
    expect([...ids].sort()).toEqual(['base-button', 'liquid-glass-button', 'shadcn-dialog']);
  });

  it('selects a deterministic maximum-coverage set and prefers canonical demos on ties', () => {
    const entries = [
      { id: 'demo-z-combination', prototypeIds: ['base-a', 'base-b'] },
      { id: 'demo-base-a', prototypeIds: ['base-a'] },
      { id: 'demo-base-b', prototypeIds: ['base-b'] },
      { id: 'demo-extra', prototypeIds: ['base-c'] },
    ];
    const first = selectRepresentativeDemos(entries);
    expect(first).toEqual({
      selected: ['demo-extra', 'demo-z-combination'],
      covered: ['base-a', 'base-b', 'base-c'],
    });
    expect(selectRepresentativeDemos([...entries].reverse())).toEqual(first);
  });

  it('covers every committed-family prototype within the Matrix initialization budget', () => {
    const selection = release03Representatives();
    expect(selection.demos).toBeGreaterThan(0);
    expect(selection.covered.length).toBeGreaterThan(0);
    expect(selection.covered.length).toBe(selection.prototypes);
    expect(new Set(selection.selected).size).toBe(selection.selected.length);
    // The CI measurement was 4.27 previewers/s. Keep the representative set
    // below 600 previewers so the original 180s phase retains margin.
    expect(selection.selected.length * 4).toBeLessThanOrEqual(600);
  });
});
