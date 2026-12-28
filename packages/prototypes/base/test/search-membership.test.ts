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
  expect(searchIncludes(values, 'two')).toBe(true);
  values[1] = 'three';
  expect(searchIncludes(values, 'two')).toBe(false);
  expect(searchIncludes(values, 'three')).toBe(true);
});
