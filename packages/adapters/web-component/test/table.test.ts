import { describe, expect, it } from 'vitest';
import {
  tableCaption,
  tableCell,
  tableHeaderCell,
  tableRoot,
  tableRow,
} from '../../../prototypes/base/src/table';
import { AdaptToWebComponent, setElementProps } from '../src';

for (const prototype of [tableRoot, tableCaption, tableRow, tableHeaderCell, tableCell]) {
  AdaptToWebComponent(prototype);
}

// Table semantics belong to the declared native carrier, not its custom-element shell.
const carriers = new WeakMap<HTMLElement, HTMLElement>();
function surface(host: HTMLElement): HTMLElement {
  const carrier = carriers.get(host) ?? host.querySelector<HTMLElement>('[part="surface"]')!;
  carriers.set(host, carrier);
  return carrier;
}
async function flush(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

function element(tag: string): HTMLElement {
  return document.createElement(tag);
}

describe('web-component Table A11y projection', () => {
  it('materializes ordered one-based facts and clears invalid structure', async () => {
    const root = element('base-table-root');
    const caption = element('base-table-caption');
    const headerRow = element('base-table-row');
    const dataRow = element('base-table-row');
    const quarter = element('base-table-header-cell');
    const owner = element('base-table-header-cell');
    const cell = element('base-table-cell');
    caption.textContent = 'Accounts';
    quarter.textContent = 'Quarter';
    owner.textContent = 'Owner';
    cell.textContent = 'Ada';
    setElementProps(quarter, { headerKey: 'quarter', headerKind: 'column' });
    setElementProps(owner, { headerKey: 'owner', headerKind: 'row' });
    setElementProps(cell, { headers: ['owner', 'quarter'] });
    headerRow.append(quarter);
    dataRow.append(owner, cell);
    root.append(caption, headerRow, dataRow);
    document.body.append(root);

    try {
      await flush();
      expect(surface(root).getAttribute('role')).toBe('table');
      expect(surface(root).getAttribute('aria-rowcount')).toBe('2');
      expect(surface(root).getAttribute('aria-colcount')).toBe('2');
      expect(surface(root).getAttribute('aria-labelledby')).toBe(surface(caption).id);
      expect(surface(headerRow).getAttribute('role')).toBe('row');
      expect(surface(headerRow).getAttribute('aria-rowindex')).toBe('1');
      expect(surface(dataRow).getAttribute('role')).toBe('row');
      expect(surface(dataRow).getAttribute('aria-rowindex')).toBe('2');
      expect(surface(quarter).getAttribute('role')).toBe('columnheader');
      expect(surface(quarter).getAttribute('aria-rowindex')).toBe('1');
      expect(surface(quarter).getAttribute('aria-colindex')).toBe('1');
      expect(surface(owner).getAttribute('role')).toBe('rowheader');
      expect(surface(owner).getAttribute('aria-rowindex')).toBe('2');
      expect(surface(owner).getAttribute('aria-colindex')).toBe('1');
      expect(surface(cell).getAttribute('role')).toBe('cell');
      expect(surface(cell).getAttribute('aria-rowindex')).toBe('2');
      expect(surface(cell).getAttribute('aria-colindex')).toBe('2');
      expect(surface(cell).getAttribute('aria-rowspan')).toBe('1');
      expect(surface(cell).getAttribute('aria-colspan')).toBe('1');
      expect(surface(cell).id).not.toBe('');
      expect(surface(cell).getAttribute('aria-labelledby')).toBe(
        `${surface(owner).id} ${surface(quarter).id} ${surface(cell).id}`
      );

      const orphan = element('base-table-cell');
      setElementProps(orphan, { headers: ['quarter'] });
      root.append(orphan);
      await flush();
      for (const part of [root, caption, headerRow, dataRow, quarter, owner, cell, orphan]) {
        expect(surface(part).getAttribute('role')).toBeNull();
      }
      expect(surface(root).hasAttribute('aria-rowcount')).toBe(false);
      expect(surface(root).hasAttribute('aria-colcount')).toBe(false);
      expect(surface(cell).hasAttribute('aria-rowindex')).toBe(false);
      expect(surface(cell).hasAttribute('aria-colindex')).toBe(false);
      expect(surface(cell).hasAttribute('aria-labelledby')).toBe(false);
    } finally {
      root.remove();
      await flush();
    }
  });
});
