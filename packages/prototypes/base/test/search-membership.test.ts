import { expect, it } from 'vitest';
import { indexedSearchList, searchIncludes } from '../src/search-primitives/membership';

it('shares one membership pass across subscribers and keeps ordered values serializable', () => {
  const source = Array.from({ length: 1024 }, (_, i) => 'option-' + i);
  let reads = 0;
  const snapshot = indexedSearchList(
    new Proxy([...source], {
      get(target, key, receiver) {
        if (typeof key === 'string' && /^\d+$/.test(key)) reads++;
        return Reflect.get(target, key, receiver);
      },
    })
  );
  const hits = source.filter((value) => searchIncludes(snapshot, value));
  expect(hits).toEqual(source);
  expect(searchIncludes(snapshot, 'missing')).toBe(false);
  expect(reads).toBeLessThanOrEqual(source.length);
  expect(JSON.parse(JSON.stringify(snapshot))).toEqual(source);
});

it('does not memoize mutable lists supplied by custom providers', () => {
  const values = ['one', 'two'];
  const owned = indexedSearchList([...values], values);
  expect(owned).not.toBe(values);
  expect(searchIncludes(values, 'two')).toBe(true);
  values[1] = 'three';
  expect(searchIncludes(owned, 'two')).toBe(true);
  expect(searchIncludes(values, 'two')).toBe(false);
  expect(searchIncludes(values, 'three')).toBe(true);
});

it('reuses only ordered matches and preserves earlier snapshots across replacements', () => {
  for (const values of [[], ['one']]) {
    const snapshot = indexedSearchList([...values]);
    expect(Object.isFrozen(snapshot)).toBe(true);
    expect(indexedSearchList([...values], snapshot)).toBe(snapshot);
  }
  const first = indexedSearchList(['one', 'two']);
  expect(indexedSearchList(['one', 'two'], first)).toBe(first);
  const reordered = indexedSearchList(['two', 'one'], first);
  expect(reordered).toEqual(['two', 'one']);
  const next = indexedSearchList(['two', 'three'], reordered);
  expect(searchIncludes(next, 'one')).toBe(false);
  expect(searchIncludes(first, 'one')).toBe(true);
});

it('只为已冻结的跨组件列表建立一次成员索引', () => {
  let reads = 0;
  const values = Object.freeze(Array.from({ length: 128 }, (_, i) => `item-${i}`));
  const received = new Proxy(values, {
    get(target, key, receiver) {
      if (typeof key === 'string' && /^\d+$/.test(key)) reads++;
      return Reflect.get(target, key, receiver);
    },
  });
  for (const value of values) expect(searchIncludes(received, value)).toBe(true);
  expect(searchIncludes(received, 'absent')).toBe(false);
  expect(reads).toBeLessThanOrEqual(values.length);
});
