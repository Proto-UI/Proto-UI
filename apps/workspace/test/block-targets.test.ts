import { act, createElement, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { BlockTargets } from '../src/components/BlockTargets';
import { UI_TEXT } from '../src/i18n';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let container: HTMLDivElement | null = null;

function mountElement(element: ReactElement): HTMLDivElement {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root?.render(element);
  });
  return container;
}

afterEach(() => {
  if (root) {
    act(() => {
      root?.unmount();
    });
    root = null;
  }
  container?.remove();
  container = null;
  vi.restoreAllMocks();
});

describe('BlockTargets', () => {
  it('renders valid canonical targets and degrades malformed canonical targets to unclassified without throwing', () => {
    const onSelectEntity = vi.fn();
    const t = UI_TEXT.en;
    const host = mountElement(
      createElement(BlockTargets, {
        targets: [
          'activation:C-VALID-0001',
          'criterion:C-VALID-0001#C-VALID-0001-A',
          'implementation:T-MISSING-0001#runtime',
          'legacy plain text blocker',
          'activation:bad id',
          'criterion:C-VALID-0001',
          'implementation:T-MISSING-0001#a#b',
        ],
        entityIdSet: new Set(['C-VALID-0001']),
        t,
        onSelectEntity,
      })
    );

    const items = Array.from(host.querySelectorAll('li'));
    expect(items).toHaveLength(7);

    // Valid activation target links to entity in snapshot.
    const buttons = Array.from(host.querySelectorAll('button'));
    expect(buttons.map((b) => b.textContent)).toEqual(['C-VALID-0001', 'C-VALID-0001']);
    act(() => {
      buttons[0]?.click();
    });
    expect(onSelectEntity).toHaveBeenCalledWith('C-VALID-0001');

    // Valid criterion target shows code targetId; valid implementation with missing entity renders span + code.
    expect(items[1]?.textContent).toContain('#C-VALID-0001-A');
    expect(items[2]?.querySelector('button')).toBeNull();
    expect(items[2]?.textContent).toContain('T-MISSING-0001');
    expect(items[2]?.textContent).toContain('#runtime');

    // Legacy non-canonical and all malformed canonical targets degrade safely to unclassified.
    expect(items[3]?.textContent).toBe(`${t.unclassified}: legacy plain text blocker`);
    expect(items[4]?.textContent).toBe(`${t.unclassified}: activation:bad id`);
    expect(items[5]?.textContent).toBe(`${t.unclassified}: criterion:C-VALID-0001`);
    expect(items[6]?.textContent).toBe(`${t.unclassified}: implementation:T-MISSING-0001#a#b`);
  });
});
