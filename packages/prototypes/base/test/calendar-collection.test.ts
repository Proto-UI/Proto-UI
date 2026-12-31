import { expect, it } from 'vitest';
import { AdaptToWebComponent, setElementProps } from '@proto.ui/adapter-web-component';
import { calendarDay, calendarRoot } from '../src/calendar';

AdaptToWebComponent(calendarRoot, { registerAs: 'ordered-calendar-root' });
AdaptToWebComponent(calendarDay, { registerAs: 'ordered-calendar-day' });

async function flush() {
  for (let i = 0; i < 20; i++) await Promise.resolve();
}

it('keeps the owner collection and day positions in sync across date changes and removal', async () => {
  const root = document.createElement('ordered-calendar-root') as any;
  setElementProps(root, { month: '2026-10' });
  const first = document.createElement('ordered-calendar-day') as any;
  const last = document.createElement('ordered-calendar-day') as any;
  setElementProps(first, { date: '2026-10-02' });
  setElementProps(last, { date: '2026-10-01', disabled: true });
  root.append(first, last);
  document.body.append(root);
  try {
    await flush();
    const owner = root.getExposes();
    const item = last.getExposes();
    expect(owner.count.get()).toBe(2);
    expect(owner.getCollectionCount()).toBe(2);
    expect(owner.getCollectionItems()).toEqual([
      { index: 0, total: 2, first: true, last: false, value: '2026-10-02', disabled: false },
      { index: 1, total: 2, first: false, last: true, value: '2026-10-01', disabled: true },
    ]);
    expect(item.getCollectionItem()).toEqual(owner.getCollectionItems()[1]);
    first.remove();
    setElementProps(last, { date: '2026-10-03' });
    await flush();
    expect(owner.count.get()).toBe(1);
    expect(item.collectionFirst.get()).toBe(true);
    expect(item.collectionLast.get()).toBe(true);
    expect(item.collectionIndex.get()).toBe(0);
    expect(item.collectionTotal.get()).toBe(1);
    expect(item.getCollectionItem()).toEqual({
      index: 0,
      total: 1,
      first: true,
      last: true,
      value: '2026-10-03',
      disabled: false,
    });
    expect(owner.getCollectionItems()).toEqual([item.getCollectionItem()]);
  } finally {
    root.remove();
    await flush();
  }
});
