import { expect, it } from 'vitest';
import { AdaptToWebComponent, setElementProps } from '@proto.ui/adapter-web-component';
import {
  tableRoot,
  tableRow,
  tableHeaderCell,
  tableCell,
} from '../../../prototypes/base/src/table';

for (const prototype of [tableRoot, tableRow, tableHeaderCell, tableCell])
  AdaptToWebComponent(prototype);
const flush = async () => {
  for (let i = 0; i < 16; i++) await Promise.resolve();
};
const surface = (host: HTMLElement) => host.querySelector<HTMLElement>('[part=surface]')!;
async function table() {
  const root = document.createElement(tableRoot.name);
  const heading = document.createElement(tableRow.name);
  const header = document.createElement(tableHeaderCell.name);
  setElementProps(header, { headerKey: 'label', headerKind: 'column' });
  heading.append(header);
  const row = document.createElement(tableRow.name);
  const cell = document.createElement(tableCell.name);
  setElementProps(cell, { headers: ['label'] });
  row.append(cell);
  root.append(heading, row);
  document.body.append(root);
  await flush();
  expect(surface(cell).getAttribute('role')).toBe('cell');
  return { root, row, cell, header };
}

it('retained declared cells rebind their semantics with a moved row and keep their carrier identity', async () => {
  const left = await table(),
    right = await table();
  const carrier = surface(left.cell),
    id = carrier.id;
  try {
    for (const [destination, expectedIndex] of [
      [right, '3'],
      [left, '2'],
    ] as const) {
      destination.root.append(left.row);
      await flush();
      expect(surface(left.cell)).toBe(carrier);
      expect(carrier.getAttribute('role')).toBe('cell');
      expect(carrier.getAttribute('aria-rowindex')).toBe(expectedIndex);
      expect(carrier.getAttribute('aria-labelledby')).toBe(
        `${surface(destination.header).id} ${id}`
      );
      expect(carrier.isConnected).toBe(true);
    }
  } finally {
    left.root.remove();
    right.root.remove();
    await flush();
  }
});
