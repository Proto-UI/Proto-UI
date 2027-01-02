import { afterEach, expect, it, vi } from 'vitest';
import { AdaptToWebComponent, setElementProps } from '@proto.ui/adapter-web-component';
import { Data, Grid, Header, Row } from '../../../compiler/test/fixtures/mixed-table-grid.proto';

for (const part of [Grid, Row, Header, Data]) AdaptToWebComponent(part as any);

const make = (name: string, text = '') => {
  const element = document.createElement(name) as any;
  element.textContent = text;
  return element;
};
const settle = async () => {
  await vi.advanceTimersByTimeAsync(0);
  for (let count = 0; count < 10; count++) await Promise.resolve();
};

afterEach(async () => {
  document.body.replaceChildren();
  await settle();
  vi.useRealTimers();
});

it('uses the real mixed Table authoring query over Adapter anatomy without replacing the cell on reorder', async () => {
  vi.useFakeTimers();
  const grid = make(Grid.name);
  const row1 = make(Row.name);
  const row2 = make(Row.name);
  const header = make(Header.name, 'H');
  const d1 = make(Data.name, 'D1');
  const d2 = make(Data.name, 'D2');
  row1.append(header, d1);
  row2.append(d2);
  grid.append(row1, row2);
  document.body.append(grid);
  await settle();
  row1.getExposes().syncRow();
  row2.getExposes().syncRow();
  await settle();

  const d2Api = d2.getExposes();
  d2Api.inspect();
  await settle();
  expect(d2Api.columnIndex.get()).toBe(3);
  row1.append(header);
  await settle();
  d2Api.inspect();
  await settle();
  expect(d2Api.columnIndex.get()).toBe(1);
  expect(row2.firstElementChild).toBe(d2);
  setElementProps(header, { rowSpan: 3, colSpan: 2 });
  await settle();
  d2Api.inspect();
  expect(d2Api.columnIndex.get()).toBe(0);
  grid.remove();
  await settle();
  expect([grid, header, d2].every((part) => !part.isConnected)).toBe(true);
});
